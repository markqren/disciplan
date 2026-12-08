-- FEA-129D tests for bank_feed_diagnostics. Run with
-- `python3 scripts/run-bank-feed-tests.py --diag`, which sends BEGIN + the
-- diagnostics migration + this file in one Management API call. Ends in RAISE
-- EXCEPTION, so nothing is committed: success is 'BANK_FEED_DIAG_TESTS_PASSED'.
--
-- Fixture card (liability), feed start Nov 1. Real charges at the bank:
-- 30.00 (Nov 5), 12.00 (Nov 10), 45.67 (Nov 12), 5.55 (Nov 15), 8.00 (Nov 20)
-- plus 99.00 before the feed window (pre-feed history) → bank_equiv = -200.22.

CREATE FUNCTION pg_temp.check(ok boolean, msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF ok IS NOT TRUE THEN RAISE EXCEPTION 'TEST FAILED: %', msg; END IF;
END $$;

CREATE FUNCTION pg_temp.txn(d date, descr text, amt numeric) RETURNS bigint LANGUAGE sql AS $$
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id,
    original_amount, amount_usd, daily_cost, payment_type, owner, household_id)
  VALUES (d, d, d, descr, 'other', amt, amt, amt, 'Test Diag Card', 'test_diag', 999002)
  RETURNING id
$$;

DO $test$
DECLARE
  v_map  bigint;
  v_run  bigint;
  l_a bigint; l_b bigint; l_c bigint; l_dup bigint; l_e bigint;
  f3 bigint;
  res  jsonb;
  lo   jsonb;
BEGIN
  INSERT INTO disciplan.households (id, name) VALUES (999002, 'bank feed diag test');
  INSERT INTO disciplan.accounts (id, label, account_type, owner, household_id)
  VALUES ('tst_diag_card', 'Test Diag Card', 'credit', 'test_diag', 999002);
  INSERT INTO disciplan.bank_account_map (source, external_account_id, institution, name, mask, plaid_type, plaid_subtype,
    payment_type, owner, household_id, profile, balance_kind, feed_start_date)
  VALUES ('plaid_claude', 'tst_diag_acct', 'Chase', 'Diag Card', '4242', 'credit', 'credit card',
    'Test Diag Card', 'test_diag', 999002, 'chase', 'liability', '2026-11-01')
  RETURNING id INTO v_map;
  INSERT INTO disciplan.bank_sync_runs (source) VALUES ('plaid_claude') RETURNING id INTO v_run;

  l_a := pg_temp.txn('2026-11-05', 'Restaurant - Marugame', 30.00);
  l_b := pg_temp.txn('2026-11-10', 'Uber', 12.00);
  l_e := pg_temp.txn('2026-11-16', 'Walgreens', 5.55);
  PERFORM pg_temp.txn('2026-10-20', 'Before the feed window', 99.00);

  INSERT INTO disciplan.bank_feed_txns (external_txn_id, account_map_id, payment_type, owner, household_id,
    date, amount, name, content_hash, status, txn_id, cover_reason, dismissed_at) VALUES
    ('tst_d1', v_map, 'Test Diag Card', 'test_diag', 999002, '2026-11-05', 30.00, 'MARUGAME', 'h1', 'covered', l_a, 'backfill_match', NULL),
    ('tst_d2', v_map, 'Test Diag Card', 'test_diag', 999002, '2026-11-10', 12.00, 'UBER', 'h2', 'imported', l_b, NULL, NULL),
    ('tst_d3', v_map, 'Test Diag Card', 'test_diag', 999002, '2026-11-12', 45.67, 'COSTCO GAS', 'h3', 'dismissed', NULL, NULL, now()),
    ('tst_d4', v_map, 'Test Diag Card', 'test_diag', 999002, '2026-11-20', 8.00, 'PHILZ', 'h4', 'waiting', NULL, NULL, NULL),
    ('tst_d5', v_map, 'Test Diag Card', 'test_diag', 999002, '2026-11-15', 5.55, 'WALGREENS', 'h5', 'covered', NULL, 'review_skip:Duplicate', NULL);
  SELECT id INTO f3 FROM disciplan.bank_feed_txns WHERE external_txn_id = 'tst_d3';

  -- ── No balance check yet ─────────────────────────────────────────────────
  res := disciplan.bank_feed_diagnostics(v_map);
  PERFORM pg_temp.check(res->>'trend' = 'no_check' AND res#>>'{current,status}' = 'no_balance', 'no check: ' || res::text);
  PERFORM pg_temp.check(res->'suggestions' @> '[{"action":"sync"}]', 'no check suggests sync');

  -- ── A: gap equals the dismissed row ──────────────────────────────────────
  -- ledger -146.55, waiting -8.00 → gap = -200.22 - (-154.55) = -45.67
  INSERT INTO disciplan.bank_balance_checks (run_id, account_map_id, payment_type, owner, household_id, as_of,
    bank_current, bank_equiv, ledger_balance, unimported_impact, gap, status, created_at)
  VALUES (v_run, v_map, 'Test Diag Card', 'test_diag', 999002, '2026-11-26T10:00:00-08:00',
    200.22, -200.22, -146.55, -8.00, -45.67, 'mismatch', '2026-11-26T18:00:00Z');
  res := disciplan.bank_feed_diagnostics(v_map);
  PERFORM pg_temp.check((res#>>'{current,gap}')::numeric = -45.67, 'A gap: ' || (res->'current')::text);
  PERFORM pg_temp.check((res#>>'{current,ledger_balance}')::numeric = -146.55 AND (res#>>'{current,unimported_impact}')::numeric = -8.00, 'A ledger/unimported');
  PERFORM pg_temp.check(res->>'trend' = 'first', 'A trend first: ' || (res->>'trend'));
  PERFORM pg_temp.check(jsonb_array_length(res->'waiting') = 1, 'A one waiting row');
  PERFORM pg_temp.check((res#>'{dismissed,0}')->>'equals_gap' = 'true', 'A dismissed row highlighted: ' || (res->'dismissed')::text);
  PERFORM pg_temp.check(res->'matches' @> jsonb_build_array(jsonb_build_object('size', 1, 'items',
    jsonb_build_array(jsonb_build_object('kind', 'dismissed', 'id', f3)))), 'A single match is the dismissed row: ' || (res->'matches')::text);
  PERFORM pg_temp.check(res->'suggestions' @> jsonb_build_array(jsonb_build_object('action', 'restore', 'feed_id', f3)), 'A suggests restore');
  PERFORM pg_temp.check(res->'suggestions' @> '[{"action":"adjustment","target":-192.22,"delta":45.67}]', 'A adjustment target: ' || (res->'suggestions')::text);
  PERFORM pg_temp.check(jsonb_array_length(res->'ledger_only') = 0, 'A no ledger-only rows (claimed by txn_id or by the review_skip row): ' || (res->'ledger_only')::text);

  -- ── B: dismissed row imported, plus a duplicate manual entry ─────────────
  -- ledger -(99+30+12+5.55+45.67+30) = -222.22, waiting -8 → gap = +30.00
  l_c := pg_temp.txn('2026-11-12', 'Costco Gas', 45.67);
  UPDATE disciplan.bank_feed_txns SET status = 'imported', txn_id = l_c, dismissed_at = NULL WHERE id = f3;
  l_dup := pg_temp.txn('2026-11-06', 'Restaurant - Marugame (manual)', 30.00);
  INSERT INTO disciplan.bank_balance_checks (run_id, account_map_id, payment_type, owner, household_id, as_of,
    bank_current, bank_equiv, ledger_balance, unimported_impact, gap, status, created_at)
  VALUES (v_run, v_map, 'Test Diag Card', 'test_diag', 999002, '2026-11-27T10:00:00-08:00',
    200.22, -200.22, -222.22, -8.00, 30.00, 'mismatch', '2026-11-27T18:00:00Z');
  res := disciplan.bank_feed_diagnostics(v_map);
  PERFORM pg_temp.check((res#>>'{current,gap}')::numeric = 30.00, 'B gap: ' || (res->'current')::text);
  PERFORM pg_temp.check(res->>'trend' = 'changed', 'B trend changed: ' || (res->>'trend'));
  lo := res->'ledger_only';
  PERFORM pg_temp.check(jsonb_array_length(lo) = 1 AND (lo#>>'{0,id}')::bigint = l_dup AND lo#>>'{0,equals_gap}' = 'true',
    'B duplicate manual entry is the only ledger-only row: ' || lo::text);
  PERFORM pg_temp.check(res->'suggestions' @> jsonb_build_array(jsonb_build_object('action', 'open_txn', 'txn_id', l_dup)), 'B suggests opening the duplicate');
  PERFORM pg_temp.check(NOT (res::text LIKE '%Before the feed window%'), 'B pre-window ledger row ignored');

  -- ── C: same gap on the next run → stable ─────────────────────────────────
  INSERT INTO disciplan.bank_balance_checks (run_id, account_map_id, payment_type, owner, household_id, as_of,
    bank_current, bank_equiv, ledger_balance, unimported_impact, gap, status, created_at)
  VALUES (v_run, v_map, 'Test Diag Card', 'test_diag', 999002, '2026-11-28T10:00:00-08:00',
    200.22, -200.22, -222.22, -8.00, 30.00, 'mismatch', '2026-11-28T18:00:00Z');
  res := disciplan.bank_feed_diagnostics(v_map);
  PERFORM pg_temp.check(res->>'trend' = 'stable' AND jsonb_array_length(res->'history') = 3, 'C trend stable: ' || (res->>'trend'));

  -- ── D: two-row combination ───────────────────────────────────────────────
  -- Dismiss the 8.00 waiting row: gap = -200.22 - (-222.22) = 22.00 = 30.00 (dup) - 8.00 (dismissed).
  UPDATE disciplan.bank_feed_txns SET status = 'dismissed', dismissed_at = now() WHERE external_txn_id = 'tst_d4';
  res := disciplan.bank_feed_diagnostics(v_map);
  PERFORM pg_temp.check((res#>>'{current,gap}')::numeric = 22.00, 'D gap: ' || (res->'current')::text);
  PERFORM pg_temp.check(res->'matches' @> '[{"size":2}]', 'D pair found: ' || (res->'matches')::text);

  -- ── Errors and privileges ────────────────────────────────────────────────
  res := disciplan.bank_feed_diagnostics(-1);
  PERFORM pg_temp.check(res->>'ok' = 'false', 'unknown account');
  PERFORM pg_temp.check(has_function_privilege('authenticated', 'disciplan.bank_feed_diagnostics(bigint)', 'EXECUTE'), 'authenticated can execute');
  PERFORM pg_temp.check(NOT has_function_privilege('anon', 'disciplan.bank_feed_diagnostics(bigint)', 'EXECUTE'), 'anon cannot execute');
  PERFORM pg_temp.check((SELECT NOT prosecdef FROM pg_proc WHERE oid = 'disciplan.bank_feed_diagnostics(bigint)'::regprocedure), 'security invoker');

  RAISE EXCEPTION 'BANK_FEED_DIAG_TESTS_PASSED';
END $test$;
