-- Import subscription choice tests. Runs after 20261213200000 inside one
-- transaction and always ends in RAISE EXCEPTION, so nothing persists.
-- Passing run raises 'IMPORT_SUB_TESTS_PASSED {...}'.

SELECT set_config('request.jwt.claims',
  json_build_object('sub', (SELECT auth_uid FROM disciplan.profiles WHERE owner = 'mark'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_prime bigint; v_desc text; v_amt numeric; v_id bigint; v_sub bigint; v_flag boolean; v_n int;
  summary jsonb := '{}'::jsonb;
BEGIN
  IF (SELECT column_default FROM information_schema.columns
       WHERE table_schema = 'disciplan' AND table_name = 'transactions' AND column_name = 'is_subscription') IS NOT NULL THEN
    RAISE EXCEPTION 'is_subscription still has a default';
  END IF;

  SELECT s.id INTO v_prime FROM disciplan.subscriptions s WHERE s.owner = 'mark' AND s.name = 'Amazon Prime' AND s.status = 'active';
  IF v_prime IS NULL THEN RAISE EXCEPTION 'no active Amazon Prime subscription for mark'; END IF;
  SELECT t.description, t.amount_usd INTO v_desc, v_amt FROM disciplan.transactions t
   WHERE t.subscription_id = v_prime ORDER BY t.date DESC, t.id DESC LIMIT 1;

  -- Preview: a Prime renewal matches, a coffee shop does not, nor does Prime at triple the price or a refund.
  SELECT count(*) INTO v_n FROM disciplan.subscription_match_preview('mark', jsonb_build_array(
    jsonb_build_object('i', 0, 'description', v_desc, 'amount', v_amt),
    jsonb_build_object('i', 1, 'description', 'Blue Bottle Coffee', 'amount', 6.5),
    jsonb_build_object('i', 2, 'description', v_desc, 'amount', v_amt * 3),
    jsonb_build_object('i', 3, 'description', v_desc, 'amount', -v_amt)));
  IF v_n <> 1 THEN RAISE EXCEPTION 'preview matched % rows, expected 1', v_n; END IF;
  IF (SELECT p.subscription_id FROM disciplan.subscription_match_preview('mark',
        jsonb_build_array(jsonb_build_object('i', 0, 'description', v_desc, 'amount', v_amt))) p) <> v_prime THEN
    RAISE EXCEPTION 'preview did not pick Amazon Prime';
  END IF;
  -- Shilpa's subscriptions never match Mark's rows.
  IF EXISTS (SELECT 1 FROM disciplan.subscription_match_preview('shilpa',
        jsonb_build_array(jsonb_build_object('i', 0, 'description', v_desc, 'amount', v_amt)))) THEN
    RAISE EXCEPTION 'preview matched Mark''s Prime for Shilpa';
  END IF;

  -- No choice (column omitted): auto-links as before.
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id, amount_usd,
      daily_cost, service_days, payment_type, credit, owner, household_id, original_amount, currency)
  VALUES (current_date, current_date, current_date, v_desc, 'utilities', v_amt, v_amt, 1, 'Chase Sapphire', '', 'mark', 1, v_amt, 'USD')
  RETURNING subscription_id, is_subscription INTO v_sub, v_flag;
  IF v_sub IS DISTINCT FROM v_prime OR NOT v_flag THEN RAISE EXCEPTION 'default insert did not auto-link (% %)', v_sub, v_flag; END IF;

  -- Explicit NULL behaves like omitted.
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id, amount_usd,
      daily_cost, service_days, payment_type, credit, owner, household_id, original_amount, currency, is_subscription, subscription_id)
  VALUES (current_date, current_date, current_date, v_desc, 'utilities', v_amt, v_amt, 1, 'Chase Sapphire', '', 'mark', 1, v_amt, 'USD', NULL, NULL)
  RETURNING subscription_id INTO v_sub;
  IF v_sub IS DISTINCT FROM v_prime THEN RAISE EXCEPTION 'explicit NULL did not auto-link'; END IF;

  -- Explicit false: reviewer said not a subscription.
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id, amount_usd,
      daily_cost, service_days, payment_type, credit, owner, household_id, original_amount, currency, is_subscription, subscription_id)
  VALUES (current_date, current_date, current_date, v_desc, 'utilities', v_amt, v_amt, 1, 'Chase Sapphire', '', 'mark', 1, v_amt, 'USD', false, NULL)
  RETURNING subscription_id, is_subscription INTO v_sub, v_flag;
  IF v_sub IS NOT NULL OR v_flag THEN RAISE EXCEPTION 'opt-out still linked (% %)', v_sub, v_flag; END IF;

  -- Explicit subscription_id from the preview.
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id, amount_usd,
      daily_cost, service_days, payment_type, credit, owner, household_id, original_amount, currency, is_subscription, subscription_id)
  VALUES (current_date, current_date, current_date, 'AMZN Digital renewal', 'utilities', v_amt, v_amt, 1, 'Chase Sapphire', '', 'mark', 1, v_amt, 'USD', true, v_prime)
  RETURNING subscription_id, is_subscription INTO v_sub, v_flag;
  IF v_sub IS DISTINCT FROM v_prime OR NOT v_flag THEN RAISE EXCEPTION 'explicit subscription_id not kept'; END IF;

  -- Explicit true with no match creates a subscription.
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id, amount_usd,
      daily_cost, service_days, payment_type, credit, owner, household_id, original_amount, currency, is_subscription, subscription_id)
  VALUES (current_date, current_date, current_date, 'Zorblax Cloud Pro', 'tech', 12, 12, 1, 'Chase Sapphire', '', 'mark', 1, 12, 'USD', true, NULL)
  RETURNING id, subscription_id INTO v_id, v_sub;
  IF v_sub IS NULL OR NOT EXISTS (SELECT 1 FROM disciplan.subscriptions WHERE id = v_sub AND source = 'manual' AND owner = 'mark') THEN
    RAISE EXCEPTION 'tick on an unknown merchant did not create a subscription';
  END IF;
  summary := summary || jsonb_build_object('created', (SELECT name FROM disciplan.subscriptions WHERE id = v_sub));

  -- Unticking later in the ledger still unlinks.
  UPDATE disciplan.transactions SET is_subscription = false WHERE id = v_id RETURNING subscription_id INTO v_sub;
  IF v_sub IS NOT NULL THEN RAISE EXCEPTION 'untick did not unlink'; END IF;

  -- Rows that never link are stored as false, not NULL.
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id, amount_usd,
      daily_cost, service_days, payment_type, credit, owner, household_id, original_amount, currency)
  VALUES (current_date, current_date, current_date, 'Blue Bottle Coffee', 'restaurant', 6.5, 6.5, 1, 'Chase Sapphire', '', 'mark', 1, 6.5, 'USD'),
         (current_date, current_date, current_date, v_desc || ' refund', 'utilities', -v_amt, -v_amt, 1, 'Chase Sapphire', '', 'mark', 1, -v_amt, 'USD');
  SELECT count(*) INTO v_n FROM disciplan.transactions WHERE is_subscription IS NULL;
  IF v_n > 0 THEN RAISE EXCEPTION '% rows stored with NULL is_subscription', v_n; END IF;

  summary := summary || jsonb_build_object('prime', v_prime, 'prime_amount', v_amt);
  RAISE EXCEPTION 'IMPORT_SUB_TESTS_PASSED %', summary;
END $$;
