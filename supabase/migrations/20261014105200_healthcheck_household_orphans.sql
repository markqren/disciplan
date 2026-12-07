-- Newsletter health check: a group is only an orphan if it has one transaction
-- across the whole household. Counting only the recipient's rows treated
-- Mark's Venmo share of a Shilpa-paid, already-linked expense as an orphan.

CREATE OR REPLACE FUNCTION disciplan.run_data_health_check_scoped(
  p_owner        text   DEFAULT NULL,
  p_household_id bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
AS $function$
DECLARE
  orphaned_groups    JSONB;
  accrual_mismatches JSONB;
  missing_tags       JSONB;
  duplicates         JSONB;
BEGIN
  -- Household-wide member count; still only report groups the recipient is in.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('group_id', transaction_group_id, 'count', cnt)), '[]'::jsonb)
    INTO orphaned_groups
    FROM (
      SELECT g.transaction_group_id, COUNT(*) AS cnt
        FROM disciplan.transactions g
       WHERE g.transaction_group_id IS NOT NULL
         AND (p_household_id IS NULL OR g.household_id = p_household_id)
         AND EXISTS (
           SELECT 1
             FROM disciplan.transactions mine
            WHERE mine.transaction_group_id = g.transaction_group_id
              AND (p_owner        IS NULL OR mine.owner        = p_owner)
              AND (p_household_id IS NULL OR mine.household_id = p_household_id)
         )
       GROUP BY g.transaction_group_id
      HAVING COUNT(*) = 1
    ) sub;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', id, 'date', date, 'description', description, 'amount_usd', amount_usd,
           'daily_cost', daily_cost, 'service_days', service_days,
           'computed', ROUND((daily_cost * service_days)::numeric, 2),
           'delta', ROUND(ABS(daily_cost * service_days - amount_usd)::numeric, 2)
         ) ORDER BY ABS(daily_cost * service_days - amount_usd) DESC), '[]'::jsonb)
    INTO accrual_mismatches
    FROM (
      SELECT id, date, description, amount_usd, daily_cost, service_days
        FROM disciplan.transactions
       WHERE service_days > 0
         AND daily_cost IS NOT NULL
         AND ABS(daily_cost * service_days - amount_usd) > 0.02
         AND (p_owner        IS NULL OR owner        = p_owner)
         AND (p_household_id  IS NULL OR household_id = p_household_id)
       ORDER BY ABS(daily_cost * service_days - amount_usd) DESC
       LIMIT 20
    ) sub;

  SELECT COALESCE(jsonb_agg(DISTINCT to_jsonb(t.tag)), '[]'::jsonb)
    INTO missing_tags
    FROM disciplan.transactions t
   WHERE t.tag IS NOT NULL AND t.tag <> ''
     AND (p_owner        IS NULL OR t.owner        = p_owner)
     AND (p_household_id  IS NULL OR t.household_id = p_household_id)
     AND NOT EXISTS (SELECT 1 FROM disciplan.tags tg WHERE tg.name = t.tag);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'date', date, 'description', description, 'amount_usd', amount_usd,
           'payment_type', payment_type, 'count', cnt
         ) ORDER BY cnt DESC), '[]'::jsonb)
    INTO duplicates
    FROM (
      SELECT date, description, amount_usd, payment_type, COUNT(*) AS cnt
        FROM disciplan.transactions
       WHERE (p_owner        IS NULL OR owner        = p_owner)
         AND (p_household_id  IS NULL OR household_id = p_household_id)
       GROUP BY date, description, amount_usd, payment_type
      HAVING COUNT(*) > 1
       ORDER BY cnt DESC
       LIMIT 20
    ) sub;

  RETURN jsonb_build_object(
    'orphaned_groups',    orphaned_groups,
    'accrual_mismatches', accrual_mismatches,
    'missing_tags',       missing_tags,
    'duplicates',         duplicates
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION disciplan.run_data_health_check_scoped(text, bigint) TO authenticated, service_role;
