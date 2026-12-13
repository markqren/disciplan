-- FEA-130 subscriptions tests. Runs after the migration inside one transaction
-- and always ends in RAISE EXCEPTION, so nothing persists. Passing run raises
-- 'SUBSCRIPTION_TESTS_PASSED {...summary...}'.

SELECT set_config('request.jwt.claims',
  json_build_object('sub', (SELECT auth_uid FROM disciplan.profiles WHERE owner = 'mark'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  r_mark jsonb; r_shilpa jsonb; r_again jsonb;
  v_prime bigint; v_id bigint; v_sub bigint; v_review bigint; v_review2 bigint; v_tracked bigint;
  v_n int; v_m int; v_txt text;
  summary jsonb := '{}'::jsonb;
BEGIN
  -- Retroactive scan for both owners (Mark is admin, so he may scan Shilpa).
  r_mark := disciplan.subscription_scan('mark');
  r_shilpa := disciplan.subscription_scan('shilpa');
  summary := summary || jsonb_build_object('mark', r_mark, 'shilpa', r_shilpa);
  IF (r_mark->>'added')::int < 30 OR (r_mark->>'review')::int < 10 OR (r_mark->>'linked')::int < 200 THEN
    RAISE EXCEPTION 'mark scan too small: %', r_mark;
  END IF;
  IF (r_shilpa->>'added')::int < 8 THEN RAISE EXCEPTION 'shilpa scan too small: %', r_shilpa; END IF;

  -- A second scan is a no-op.
  r_again := disciplan.subscription_scan('mark');
  IF (r_again->>'added')::int <> 0 OR (r_again->>'review')::int <> 0 THEN
    RAISE EXCEPTION 'rescan not idempotent: %', r_again;
  END IF;

  -- is_subscription mirrors subscription_id.
  SELECT count(*) INTO v_n FROM disciplan.transactions
   WHERE (subscription_id IS NOT NULL) <> coalesce(is_subscription, false);
  IF v_n <> 0 THEN RAISE EXCEPTION '% rows with is_subscription out of sync', v_n; END IF;

  -- Rejected categories never get linked.
  SELECT count(*) INTO v_n FROM disciplan.transactions
   WHERE subscription_id IS NOT NULL AND category_id IN ('income','investment','rent','financial');
  IF v_n <> 0 THEN RAISE EXCEPTION '% income/rent/financial rows linked', v_n; END IF;

  -- Amazon Prime is tracked with its monthly charges.
  SELECT s.id INTO v_prime FROM disciplan.subscriptions s
   WHERE s.owner = 'mark' AND 'amazon prime' = ANY (s.match_keys) AND s.status = 'active';
  IF v_prime IS NULL THEN RAISE EXCEPTION 'Amazon Prime not tracked'; END IF;
  SELECT count(*) INTO v_n FROM disciplan.transactions WHERE subscription_id = v_prime;
  summary := summary || jsonb_build_object('prime_charges', v_n);

  -- Trigger: a new Prime charge links; a $3.99 Prime Video rental doesn't.
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id, amount_usd,
      daily_cost, service_days, payment_type, credit, owner, household_id, original_amount, currency)
  VALUES (current_date, date_trunc('month', current_date)::date, (date_trunc('month', current_date) + interval '1 month - 1 day')::date,
      'Amazon Prime - Test 2026', 'utilities', 16.28, 16.28/31, 31, 'Chase Sapphire', '', 'mark', 1, 16.28, 'USD')
  RETURNING id, subscription_id INTO v_id, v_sub;
  IF v_sub IS DISTINCT FROM v_prime THEN RAISE EXCEPTION 'new Prime charge linked to % not %', v_sub, v_prime; END IF;
  IF NOT (SELECT is_subscription FROM disciplan.transactions WHERE id = v_id) THEN RAISE EXCEPTION 'is_subscription not set on insert link'; END IF;

  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id, amount_usd,
      daily_cost, service_days, payment_type, credit, owner, household_id, original_amount, currency)
  VALUES (current_date, current_date, current_date, 'Amazon Prime Video Rental', 'entertainment', 3.99, 3.99, 1, 'Chase Sapphire', '', 'mark', 1, 3.99, 'USD')
  RETURNING subscription_id INTO v_sub;
  IF v_sub IS NOT NULL THEN RAISE EXCEPTION 'rental linked to subscription %', v_sub; END IF;

  -- Checkbox on a brand-new merchant creates a manual subscription; unticking unlinks.
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id, amount_usd,
      daily_cost, service_days, payment_type, credit, owner, household_id, original_amount, currency, is_subscription)
  VALUES (current_date, current_date, current_date + 364, 'Flighty Pro (2026-2027)', 'utilities', 59.99, 59.99/365, 365, 'Chase Sapphire', '', 'mark', 1, 59.99, 'USD', true)
  RETURNING id, subscription_id INTO v_id, v_sub;
  IF v_sub IS NULL THEN RAISE EXCEPTION 'checkbox did not create a subscription'; END IF;
  SELECT name INTO v_txt FROM disciplan.subscriptions WHERE id = v_sub;
  IF v_txt <> 'Flighty Pro' THEN RAISE EXCEPTION 'manual subscription named %', v_txt; END IF;
  UPDATE disciplan.transactions SET is_subscription = false WHERE id = v_id;
  IF (SELECT subscription_id FROM disciplan.transactions WHERE id = v_id) IS NOT NULL THEN RAISE EXCEPTION 'untick did not unlink'; END IF;
  UPDATE disciplan.transactions SET is_subscription = true WHERE id = v_id;
  IF (SELECT subscription_id FROM disciplan.transactions WHERE id = v_id) IS DISTINCT FROM v_sub THEN RAISE EXCEPTION 're-tick did not relink to %', v_sub; END IF;

  -- Review queue: approve links candidates; reject unlinks + stays rejected on rescan.
  SELECT id INTO v_review FROM disciplan.subscriptions WHERE owner = 'mark' AND status = 'review' ORDER BY id LIMIT 1;
  SELECT id INTO v_review2 FROM disciplan.subscriptions WHERE owner = 'mark' AND status = 'review' AND id <> v_review ORDER BY id LIMIT 1;
  PERFORM disciplan.subscription_action(v_review, 'approve');
  SELECT count(*) INTO v_n FROM disciplan.transactions WHERE subscription_id = v_review;
  IF v_n = 0 OR (SELECT status FROM disciplan.subscriptions WHERE id = v_review) NOT IN ('active','cancelled') THEN
    RAISE EXCEPTION 'approve failed (% charges)', v_n;
  END IF;
  PERFORM disciplan.subscription_action(v_review, 'reject');
  SELECT count(*) INTO v_n FROM disciplan.transactions WHERE subscription_id = v_review;
  IF v_n <> 0 THEN RAISE EXCEPTION 'reject left % charges linked', v_n; END IF;
  r_again := disciplan.subscription_scan('mark');
  IF (r_again->>'added')::int <> 0 OR (r_again->>'review')::int <> 0 THEN RAISE EXCEPTION 'rejected came back: %', r_again; END IF;

  -- Merge a review item into a tracked subscription.
  SELECT id INTO v_tracked FROM disciplan.subscriptions WHERE owner = 'mark' AND status = 'active' AND id <> v_prime ORDER BY id LIMIT 1;
  SELECT count(*) INTO v_m FROM disciplan.transactions WHERE subscription_id = v_tracked;
  PERFORM disciplan.subscription_action(v_review2, 'merge', v_tracked);
  IF EXISTS (SELECT 1 FROM disciplan.subscriptions WHERE id = v_review2) THEN RAISE EXCEPTION 'merged row still exists'; END IF;
  SELECT count(*) INTO v_n FROM disciplan.transactions WHERE subscription_id = v_tracked;
  IF v_n <= v_m THEN RAISE EXCEPTION 'merge moved no charges (% -> %)', v_m, v_n; END IF;

  -- Reads.
  SELECT count(*) INTO v_n FROM disciplan.get_subscriptions('mark', 1);
  SELECT count(*) INTO v_m FROM disciplan.get_subscriptions(NULL, 1);
  IF v_n = 0 OR v_m <= v_n THEN RAISE EXCEPTION 'get_subscriptions mark=% household=%', v_n, v_m; END IF;
  IF EXISTS (SELECT 1 FROM disciplan.get_subscriptions('mark', 1) g WHERE g.status = 'active' AND g.next_renewal IS NULL AND g.cadence IS NOT NULL) THEN
    RAISE EXCEPTION 'active subscription without next renewal';
  END IF;
  SELECT count(DISTINCT month) INTO v_n FROM disciplan.get_subscription_monthly('mark', 1);
  IF v_n <> 12 THEN RAISE EXCEPTION 'monthly series has % months', v_n; END IF;
  summary := summary || jsonb_build_object(
    'mark_active_monthly', (SELECT round(sum(monthly_amount), 2) FROM disciplan.get_subscriptions('mark', 1) WHERE status = 'active'),
    'shilpa_active_monthly', (SELECT round(sum(monthly_amount), 2) FROM disciplan.get_subscriptions('shilpa', 1) WHERE status = 'active'),
    'mark_accrual_last_full_month', (SELECT sum(amount) FROM disciplan.get_subscription_monthly('mark', 1)
                                      WHERE month = date_trunc('month', current_date - interval '1 month')::date));

  PERFORM set_config('subs_test.summary', summary::text, true);
END $$;

-- Shilpa (member): can scan her own books, not Mark's, and can't edit his rows.
SELECT set_config('request.jwt.claims',
  json_build_object('sub', (SELECT auth_uid FROM disciplan.profiles WHERE owner = 'shilpa'), 'role', 'authenticated')::text, true);

DO $$
DECLARE v_n int; v_id bigint; r jsonb;
BEGIN
  r := disciplan.subscription_scan('shilpa');
  BEGIN
    PERFORM disciplan.subscription_scan('mark');
    RAISE EXCEPTION 'shilpa scanned mark';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  SELECT id INTO v_id FROM disciplan.subscriptions WHERE owner = 'mark' AND status = 'active' LIMIT 1;
  UPDATE disciplan.subscriptions SET name = 'hacked' WHERE id = v_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 0 THEN RAISE EXCEPTION 'shilpa updated mark subscription'; END IF;
  BEGIN
    PERFORM disciplan.subscription_action(v_id, 'reject');
    RAISE EXCEPTION 'shilpa rejected mark subscription';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  SELECT count(*) INTO v_n FROM disciplan.get_subscriptions('shilpa', 1);
  IF v_n = 0 THEN RAISE EXCEPTION 'shilpa sees no subscriptions'; END IF;
  RAISE EXCEPTION 'SUBSCRIPTION_TESTS_PASSED %', current_setting('subs_test.summary', true);
END $$;
