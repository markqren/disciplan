-- Multi-tag transactions. transactions.tags (text[]) is the source of truth;
-- transactions.tag mirrors tags[1] (or '') so views, the health check and Edge
-- Functions that still read the single column keep working. Writers may set
-- either column: tags wins when it changes; a legacy write to tag replaces the
-- first tag and keeps the rest. Tag summaries count a transaction in every tag
-- it carries, each with the overlap of its own tag window.

ALTER TABLE disciplan.transactions ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';

-- Backfill without writing an audit row per tagged transaction.
ALTER TABLE disciplan.transactions DISABLE TRIGGER zaudit_transactions;
UPDATE disciplan.transactions SET tags = ARRAY[tag]
WHERE coalesce(tag, '') <> '' AND tags = '{}';
ALTER TABLE disciplan.transactions ENABLE TRIGGER zaudit_transactions;

CREATE INDEX IF NOT EXISTS transactions_tags_gin ON disciplan.transactions USING gin (tags);

CREATE OR REPLACE FUNCTION disciplan.normalize_tags(p_tags text[])
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = disciplan, public AS $$
  SELECT coalesce(array_agg(x ORDER BY first_pos), '{}')
  FROM (
    SELECT btrim(v) AS x, min(ord) AS first_pos
    FROM unnest(coalesce(p_tags, '{}')) WITH ORDINALITY AS u(v, ord)
    WHERE btrim(coalesce(v, '')) <> ''
    GROUP BY btrim(v)
  ) d
$$;

CREATE OR REPLACE FUNCTION disciplan.transactions_sync_tags()
RETURNS trigger LANGUAGE plpgsql SET search_path = disciplan, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF coalesce(cardinality(NEW.tags), 0) = 0 AND coalesce(btrim(NEW.tag), '') <> '' THEN
      NEW.tags := ARRAY[btrim(NEW.tag)];
    END IF;
  ELSIF NEW.tags IS NOT DISTINCT FROM OLD.tags AND NEW.tag IS DISTINCT FROM OLD.tag THEN
    NEW.tags := CASE WHEN coalesce(btrim(NEW.tag), '') = '' THEN coalesce(OLD.tags[2:], '{}')
                     ELSE ARRAY[btrim(NEW.tag)] || coalesce(OLD.tags[2:], '{}') END;
  END IF;
  NEW.tags := normalize_tags(NEW.tags);
  NEW.tag := coalesce(NEW.tags[1], '');
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS transactions_sync_tags ON disciplan.transactions;
CREATE TRIGGER transactions_sync_tags BEFORE INSERT OR UPDATE OF tag, tags ON disciplan.transactions
  FOR EACH ROW EXECUTE FUNCTION disciplan.transactions_sync_tags();

CREATE OR REPLACE FUNCTION disciplan.get_tag_summaries()
 RETURNS TABLE(tag_name text, total_accrual numeric, txn_count bigint, category_totals jsonb)
 LANGUAGE sql
 SECURITY DEFINER
AS $function$
  -- Count ALL tagged transactions per tag (including income/investment/adjustment)
  WITH src AS (
    -- One row per (transaction, tag): a transaction counts fully in every tag it carries.
    SELECT u.tag, t.owner, t.household_id, t.category_id, t.daily_cost,
           t.service_start, t.service_end, t.amount_usd
    FROM disciplan.transactions t
    CROSS JOIN LATERAL unnest(t.tags) AS u(tag)
  ),
  all_counts AS (
    SELECT tag, COUNT(*) AS cnt
    FROM src
    WHERE tag IS NOT NULL AND tag <> ''
    GROUP BY tag
  ),
  -- Compute per-transaction accrual (expense categories only)
  accruals AS (
    SELECT
      t.tag,
      t.category_id,
      CASE
        -- Case 1: all data present — use overlap (or 0 if outside window)
        WHEN t.daily_cost IS NOT NULL
          AND tg.start_date IS NOT NULL
          AND tg.end_date   IS NOT NULL
          AND t.service_start IS NOT NULL
          AND t.service_end   IS NOT NULL
        THEN CASE
          WHEN GREATEST(t.service_start, tg.start_date) <= LEAST(t.service_end, tg.end_date)
          THEN t.daily_cost * (
            (LEAST(t.service_end, tg.end_date) - GREATEST(t.service_start, tg.start_date)) + 1
          )
          ELSE 0
        END
        -- Case 2: missing data — fallback to amount_usd
        WHEN t.amount_usd > 0 THEN t.amount_usd
        ELSE 0
      END AS accrual
    FROM src t
    JOIN disciplan.tags tg ON t.tag = tg.name
    WHERE t.tag IS NOT NULL AND t.tag <> ''
      AND t.category_id NOT IN ('income', 'investment', 'adjustment')
  ),
  -- Aggregate per tag + category
  cat_agg AS (
    SELECT tag, category_id, SUM(accrual) AS cat_total
    FROM accruals
    GROUP BY tag, category_id
  ),
  -- Roll up to per-tag totals with JSONB category map
  tag_agg AS (
    SELECT
      tag,
      SUM(cat_total) AS total_accrual,
      jsonb_object_agg(category_id, ROUND(cat_total::NUMERIC, 4)) AS category_totals
    FROM cat_agg
    GROUP BY tag
  )
  SELECT
    ac.tag                                               AS tag_name,
    COALESCE(ROUND(ta.total_accrual::NUMERIC, 4), 0)    AS total_accrual,
    ac.cnt                                               AS txn_count,
    COALESCE(ta.category_totals, '{}'::jsonb)            AS category_totals
  FROM all_counts ac
  LEFT JOIN tag_agg ta ON ac.tag = ta.tag
$function$;

CREATE OR REPLACE FUNCTION disciplan.get_tag_summaries_scoped(p_owner text DEFAULT NULL::text, p_household_id bigint DEFAULT NULL::bigint)
 RETURNS TABLE(tag_name text, total_accrual numeric, txn_count bigint, category_totals jsonb)
 LANGUAGE sql
 STABLE
AS $function$
  WITH src AS (
    -- One row per (transaction, tag): a transaction counts fully in every tag it carries.
    SELECT u.tag, t.owner, t.household_id, t.category_id, t.daily_cost,
           t.service_start, t.service_end, t.amount_usd
    FROM disciplan.transactions t
    CROSS JOIN LATERAL unnest(t.tags) AS u(tag)
  ),
  all_counts AS (
    SELECT tag, COUNT(*) AS cnt
    FROM src
    WHERE tag IS NOT NULL AND tag <> ''
      AND (p_owner        IS NULL OR owner        = p_owner)
      AND (p_household_id IS NULL OR household_id = p_household_id)
    GROUP BY tag
  ),
  accruals AS (
    SELECT
      t.tag,
      t.category_id,
      CASE
        WHEN t.daily_cost IS NOT NULL
          AND tg.start_date IS NOT NULL AND tg.end_date IS NOT NULL
          AND t.service_start IS NOT NULL AND t.service_end IS NOT NULL
        THEN CASE
          WHEN GREATEST(t.service_start, tg.start_date) <= LEAST(t.service_end, tg.end_date)
          THEN t.daily_cost * ((LEAST(t.service_end, tg.end_date) - GREATEST(t.service_start, tg.start_date)) + 1)
          ELSE 0
        END
        WHEN t.amount_usd > 0 THEN t.amount_usd
        ELSE 0
      END AS accrual
    FROM src t
    JOIN disciplan.tags tg ON t.tag = tg.name
    WHERE t.tag IS NOT NULL AND t.tag <> ''
      AND t.category_id NOT IN ('income', 'investment', 'adjustment')
      AND (p_owner        IS NULL OR t.owner        = p_owner)
      AND (p_household_id IS NULL OR t.household_id = p_household_id)
  ),
  cat_agg AS (
    SELECT tag, category_id, SUM(accrual) AS cat_total
    FROM accruals
    GROUP BY tag, category_id
  ),
  tag_agg AS (
    SELECT tag,
           SUM(cat_total) AS total_accrual,
           jsonb_object_agg(category_id, ROUND(cat_total::NUMERIC, 4)) AS category_totals
    FROM cat_agg
    GROUP BY tag
  )
  SELECT ac.tag                                            AS tag_name,
         COALESCE(ROUND(ta.total_accrual::NUMERIC, 4), 0)  AS total_accrual,
         ac.cnt                                            AS txn_count,
         COALESCE(ta.category_totals, '{}'::jsonb)         AS category_totals
  FROM all_counts ac
  LEFT JOIN tag_agg ta ON ac.tag = ta.tag;
$function$;

CREATE OR REPLACE FUNCTION disciplan.get_tag_summaries_by_owner(p_household_id bigint DEFAULT NULL::bigint)
 RETURNS TABLE(tag_name text, owner text, total_accrual numeric, txn_count bigint, category_totals jsonb)
 LANGUAGE sql
 STABLE
AS $function$
  WITH src AS (
    -- One row per (transaction, tag): a transaction counts fully in every tag it carries.
    SELECT u.tag, t.owner, t.household_id, t.category_id, t.daily_cost,
           t.service_start, t.service_end, t.amount_usd
    FROM disciplan.transactions t
    CROSS JOIN LATERAL unnest(t.tags) AS u(tag)
  ),
  all_counts AS (
    SELECT tag, owner, COUNT(*) AS cnt
    FROM src
    WHERE tag IS NOT NULL AND tag <> ''
      AND (p_household_id IS NULL OR household_id = p_household_id)
    GROUP BY tag, owner
  ),
  accruals AS (
    SELECT
      t.tag,
      t.owner,
      t.category_id,
      CASE
        WHEN t.daily_cost IS NOT NULL
          AND tg.start_date IS NOT NULL AND tg.end_date IS NOT NULL
          AND t.service_start IS NOT NULL AND t.service_end IS NOT NULL
        THEN CASE
          WHEN GREATEST(t.service_start, tg.start_date) <= LEAST(t.service_end, tg.end_date)
          THEN t.daily_cost * ((LEAST(t.service_end, tg.end_date) - GREATEST(t.service_start, tg.start_date)) + 1)
          ELSE 0
        END
        WHEN t.amount_usd > 0 THEN t.amount_usd
        ELSE 0
      END AS accrual
    FROM src t
    JOIN disciplan.tags tg ON t.tag = tg.name
    WHERE t.tag IS NOT NULL AND t.tag <> ''
      AND t.category_id NOT IN ('income', 'investment', 'adjustment')
      AND (p_household_id IS NULL OR t.household_id = p_household_id)
  ),
  cat_agg AS (
    SELECT tag, owner, category_id, SUM(accrual) AS cat_total
    FROM accruals
    GROUP BY tag, owner, category_id
  ),
  tag_agg AS (
    SELECT tag, owner,
           SUM(cat_total) AS total_accrual,
           jsonb_object_agg(category_id, ROUND(cat_total::NUMERIC, 4)) AS category_totals
    FROM cat_agg
    GROUP BY tag, owner
  )
  SELECT ac.tag                                            AS tag_name,
         ac.owner                                          AS owner,
         COALESCE(ROUND(ta.total_accrual::NUMERIC, 4), 0)  AS total_accrual,
         ac.cnt                                            AS txn_count,
         COALESCE(ta.category_totals, '{}'::jsonb)         AS category_totals
  FROM all_counts ac
  LEFT JOIN tag_agg ta ON ac.tag = ta.tag AND ac.owner = ta.owner;
$function$;

REVOKE ALL ON FUNCTION disciplan.normalize_tags(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION disciplan.normalize_tags(text[]) TO authenticated, service_role;
REVOKE ALL ON FUNCTION disciplan.transactions_sync_tags() FROM PUBLIC, anon, authenticated;
