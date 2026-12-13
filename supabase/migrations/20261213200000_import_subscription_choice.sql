-- Import review shows which rows will link to a subscription and lets the
-- reviewer override it. is_subscription becomes three-state on insert:
--   NULL  = decide for me (auto-link by merchant + price, as before)
--   true  = this is a subscription (link, or create one)
--   false = not a subscription (never auto-link)
-- The trigger always stores true/false, so existing readers never see NULL.

ALTER TABLE disciplan.transactions ALTER COLUMN is_subscription SET DEFAULT NULL;

-- The one matching rule, shared by the insert trigger and the import preview.
-- p_force skips the price band (the reviewer said it is a subscription).
CREATE OR REPLACE FUNCTION disciplan.subscription_match(p_owner text, p_description text, p_amount numeric, p_force boolean)
RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT s.id
    FROM disciplan.subscriptions s
    LEFT JOIN LATERAL (
      SELECT t.amount_usd FROM disciplan.transactions t
       WHERE t.subscription_id = s.id ORDER BY t.date DESC, t.id DESC LIMIT 1
    ) last ON true
   WHERE s.owner = p_owner
     AND s.status IN ('active','cancelled')
     AND disciplan.subscription_key(p_description) = ANY (s.match_keys)
     AND (p_force OR last.amount_usd IS NULL
          OR p_amount BETWEEN last.amount_usd * 0.7 AND last.amount_usd * 1.35)
   ORDER BY abs(p_amount - coalesce(last.amount_usd, p_amount)), (s.status = 'active') DESC, s.id
   LIMIT 1
$$;

CREATE OR REPLACE FUNCTION disciplan.transactions_link_subscription()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_key text;
  v_id bigint;
  v_flag boolean := coalesce(NEW.is_subscription, false);
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.subscription_id IS DISTINCT FROM OLD.subscription_id THEN
      NEW.is_subscription := NEW.subscription_id IS NOT NULL;
      IF NEW.subscription_id IS NOT NULL THEN
        v_key := disciplan.subscription_key(NEW.description);
        UPDATE disciplan.subscriptions s
           SET match_keys = array_append(s.match_keys, v_key), updated_at = now()
         WHERE s.id = NEW.subscription_id AND NOT (v_key = ANY (s.match_keys));
      END IF;
      RETURN NEW;
    END IF;
    NEW.is_subscription := v_flag;
    IF v_flag IS NOT DISTINCT FROM coalesce(OLD.is_subscription, false) THEN RETURN NEW; END IF;
    IF NOT v_flag THEN NEW.subscription_id := NULL; RETURN NEW; END IF;
  ELSE
    IF NEW.subscription_id IS NOT NULL THEN NEW.is_subscription := true; RETURN NEW; END IF;
    IF NEW.is_subscription IS NOT NULL AND NOT NEW.is_subscription THEN RETURN NEW; END IF;
    IF NOT v_flag AND (coalesce(NEW.amount_usd, 0) <= 0 OR coalesce(NEW.credit, '') <> '') THEN
      NEW.is_subscription := false; RETURN NEW;
    END IF;
  END IF;

  v_id := disciplan.subscription_match(NEW.owner, NEW.description, NEW.amount_usd, v_flag);

  IF v_id IS NULL AND v_flag THEN
    INSERT INTO disciplan.subscriptions (owner, household_id, name, kind, status, match_keys, category_id, payment_type, source)
    VALUES (NEW.owner, coalesce(NEW.household_id, 1), disciplan.subscription_name(NEW.description),
            disciplan.subscription_kind(NEW.description), 'active',
            ARRAY[disciplan.subscription_key(NEW.description)], NEW.category_id, NEW.payment_type, 'manual')
    RETURNING id INTO v_id;
  END IF;

  IF v_id IS NOT NULL THEN
    NEW.subscription_id := v_id;
    NEW.is_subscription := true;
    -- A fresh charge on a cancelled subscription means it was renewed.
    UPDATE disciplan.subscriptions SET status = 'active', updated_at = now()
     WHERE id = v_id AND status = 'cancelled' AND NEW.date >= current_date - 60;
  ELSE
    NEW.is_subscription := false;
  END IF;
  RETURN NEW;
END $$;

-- Which staged import rows would auto-link, and to what. p_items is
-- [{"i": 0, "description": "...", "amount": 15.99}, ...].
CREATE OR REPLACE FUNCTION disciplan.subscription_match_preview(p_owner text, p_items jsonb)
RETURNS TABLE (i int, subscription_id bigint, name text, status text)
LANGUAGE sql STABLE AS $$
  SELECT x.i, s.id, s.name, s.status
    FROM jsonb_to_recordset(coalesce(p_items, '[]'::jsonb)) AS x(i int, description text, amount numeric)
    JOIN LATERAL (SELECT disciplan.subscription_match(p_owner, x.description, x.amount, false) id) m ON m.id IS NOT NULL
    JOIN disciplan.subscriptions s ON s.id = m.id
   WHERE x.amount > 0
$$;

GRANT EXECUTE ON FUNCTION disciplan.subscription_match(text, text, numeric, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION disciplan.subscription_match_preview(text, jsonb) TO authenticated, service_role;
