-- FEA-129A tests (spec §10). Run with scripts/run-bank-feed-tests.py, which sends
-- BEGIN + the migration + fixtures + this file in one Management API call.
-- Everything ends in RAISE EXCEPTION, so nothing is ever committed:
-- success is the error 'BANK_FEED_TESTS_PASSED ...', anything else is a failure.
-- Fixtures: current_setting('bf.fixtures')::jsonb (supabase/tests/bank_feed/fixtures.json).

CREATE FUNCTION pg_temp.check(ok boolean, msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF ok IS NOT TRUE THEN RAISE EXCEPTION 'TEST FAILED: %', msg; END IF;
END $$;

CREATE FUNCTION pg_temp.feed(ext text) RETURNS disciplan.bank_feed_txns LANGUAGE sql AS $$
  SELECT * FROM disciplan.bank_feed_txns WHERE external_txn_id = ext
$$;

CREATE FUNCTION pg_temp.acct(res jsonb, label text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT x FROM jsonb_array_elements(res->'accounts') x WHERE x->>'payment_type' = label
$$;

DO $test$
DECLARE
  fx      jsonb := current_setting('bf.fixtures')::jsonb;
  run1    jsonb := fx->'run1';
  res     jsonb;
  card    jsonb;
  chk     jsonb;
  n_rows  bigint;
  n_runs  bigint;
  l1 bigint; l2 bigint; l3 bigint; l_slip bigint; l6 bigint;
  st      jsonb;
  mark_uid uuid;
  n_upd   int;
  today   date := disciplan.bank_feed_today();
  recent  jsonb;
BEGIN
  -- ── Fixture household, accounts, ledger ──────────────────────────────────
  INSERT INTO disciplan.households (id, name) VALUES (999001, 'bank feed test');
  INSERT INTO disciplan.accounts (id, label, account_type, owner, household_id) VALUES
    ('tst_card', 'Test Feed Card', 'credit', 'test_owner', 999001),
    ('tst_chk', 'Test Feed Checking', 'checking', 'test_owner', 999001),
    ('tst_dormant', 'Test Feed Dormant', 'credit', 'test_owner', 999001);

  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id,
    original_amount, amount_usd, daily_cost, payment_type, owner, household_id)
  VALUES ('2026-11-10', '2026-11-10', '2026-11-10', 'Blue Bottle', 'restaurant', 4.50, 4.50, 4.50, 'Test Feed Card', 'test_owner', 999001)
  RETURNING id INTO l1;
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id,
    original_amount, amount_usd, daily_cost, payment_type, owner, household_id)
  VALUES ('2026-11-15', '2026-11-15', '2026-11-15', 'Chipotle', 'restaurant', 20, 20, 20, 'Test Feed Card', 'test_owner', 999001)
  RETURNING id INTO l2;
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id,
    original_amount, amount_usd, daily_cost, payment_type, owner, household_id)
  VALUES ('2026-11-15', '2026-11-15', '2026-11-15', 'Chipotle again', 'restaurant', 20, 20, 20, 'Test Feed Card', 'test_owner', 999001)
  RETURNING id INTO l3;
  -- One paycheck from the payslip import: net -3000 on checking.
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id,
    original_amount, amount_usd, daily_cost, payment_type, owner, household_id, import_batch)
  VALUES ('2026-11-20', '2026-11-01', '2026-11-15', 'Pinterest Income', 'income', -4000, -4000, -266.67, 'Test Feed Checking', 'test_owner', 999001, 'payslip-test-1')
  RETURNING id INTO l_slip;
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id,
    original_amount, amount_usd, daily_cost, payment_type, owner, household_id, import_batch)
  VALUES ('2026-11-20', '2026-11-01', '2026-11-15', 'Income Taxes and Social Security', 'income', 1000, 1000, 66.67, 'Test Feed Checking', 'test_owner', 999001, 'payslip-test-1');
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id,
    original_amount, amount_usd, daily_cost, payment_type, owner, household_id)
  VALUES ('2023-01-23', '2023-01-23', '2023-01-23', 'Old charge', 'other', 10, 10, 10, 'Test Feed Dormant', 'test_owner', 999001);

  -- ── map_bank_account ─────────────────────────────────────────────────────
  res := disciplan.map_bank_account('tst_acct_card', 'Chase', 'Test Card', 'Test Card Visa', '1111', 'credit', 'credit card',
                                    'Test Feed Card', 'chase', 'test_owner', '2026-11-01');
  PERFORM pg_temp.check((res->>'ok')::boolean AND res#>>'{account,balance_kind}' = 'liability', 'map card: ' || res::text);
  res := disciplan.map_bank_account('tst_acct_chk', 'Chase', 'Test Checking', 'Total Checking', '2222', 'depository', 'checking',
                                    'Test Feed Checking', 'chase_checking', 'test_owner', '2026-11-01');
  PERFORM pg_temp.check((res->>'ok')::boolean AND res#>>'{account,balance_kind}' = 'asset', 'map checking: ' || res::text);
  res := disciplan.map_bank_account('tst_acct_x', 'Chase', 'X', NULL, '3333', 'credit', 'credit card',
                                    'No Such Label', 'chase', 'test_owner');
  PERFORM pg_temp.check(NOT (res->>'ok')::boolean, 'map rejects an unknown label');

  -- 12. Dormant label (last ledger row 2023) starts today - 30.
  res := disciplan.map_bank_account('tst_acct_dormant', 'Chase', 'Dormant', NULL, '4444', 'credit', 'credit card',
                                    'Test Feed Dormant', 'chase', 'test_owner');
  PERFORM pg_temp.check((res#>>'{account,feed_start_date}')::date = today - 30,
    '12. dormant feed_start_date = today-30, got ' || coalesce(res#>>'{account,feed_start_date}', 'null'));

  -- Validation: bad payload writes nothing.
  SELECT count(*) INTO n_rows FROM disciplan.bank_feed_txns;
  SELECT count(*) INTO n_runs FROM disciplan.bank_sync_runs;
  res := disciplan.ingest_bank_feed(fx->'bad_payload');
  PERFORM pg_temp.check(NOT (res->>'ok')::boolean AND jsonb_array_length(res->'errors') = 4,
    'validation errors: ' || res::text);
  PERFORM pg_temp.check((SELECT count(*) FROM disciplan.bank_feed_txns) = n_rows
                    AND (SELECT count(*) FROM disciplan.bank_sync_runs) = n_runs, 'validation wrote nothing');

  -- ── 1, 3, 4, 5, 6, 7, 9, 10: first real run ─────────────────────────────
  res := disciplan.ingest_bank_feed(run1);
  PERFORM pg_temp.check((res->>'ok')::boolean AND NOT (res->>'dry_run')::boolean, 'run1 ok: ' || res::text);
  card := pg_temp.acct(res, 'Test Feed Card');
  chk  := pg_temp.acct(res, 'Test Feed Checking');

  PERFORM pg_temp.check((card->>'new')::int = 4, '1. card new=4 (pending + pre-start skipped), got ' || card::text);
  PERFORM pg_temp.check((chk->>'new')::int = 3, '1. checking new=3, got ' || chk::text);
  PERFORM pg_temp.check((res#>>'{skipped,pending}')::int = 1, '3. one pending row skipped');
  PERFORM pg_temp.check((res#>>'{skipped,before_feed_start}')::int = 1, '4. one row before feed_start_date ignored');
  PERFORM pg_temp.check(pg_temp.feed('tst_c4') IS NULL AND pg_temp.feed('tst_c5') IS NULL, '3/4. skipped rows not staged');
  PERFORM pg_temp.check((card->>'hints_received')::int = 1, 'hints counted');

  -- 5. Backfill match 1-2 days off; two equal ledger rows -> possible duplicate.
  PERFORM pg_temp.check((pg_temp.feed('tst_c1')).status = 'covered'
                    AND (pg_temp.feed('tst_c1')).cover_reason = 'backfill_match'
                    AND (pg_temp.feed('tst_c1')).txn_id = l1, '5. c1 covered/backfill_match -> L1');
  PERFORM pg_temp.check((pg_temp.feed('tst_c2')).status = 'waiting'
                    AND (pg_temp.feed('tst_c2')).review_flag = 'possible_duplicate'
                    AND (pg_temp.feed('tst_c2')).review_detail->'candidates' = jsonb_build_array(l2, l3),
                    '5. c2 possible_duplicate with both ledger rows');
  PERFORM pg_temp.check((card->>'auto_covered')::int = 1 AND (card->>'possible_duplicates')::int = 1, '5. card counts');

  -- 7. Payroll deposit = payslip batch net.
  PERFORM pg_temp.check((pg_temp.feed('tst_k1')).status = 'covered'
                    AND (pg_temp.feed('tst_k1')).cover_reason = 'payslip_batch'
                    AND (pg_temp.feed('tst_k1')).txn_id = l_slip, '7. k1 covered/payslip_batch');

  -- 6. Card payment from checking with no card-side row yet.
  PERFORM pg_temp.check((pg_temp.feed('tst_k2')).status = 'waiting'
                    AND (pg_temp.feed('tst_k2')).review_flag = 'waiting_card_import', '6. k2 waiting_card_import');
  PERFORM pg_temp.check((chk#>>'{flags,waiting_card_import}')::int = 1, '6. checking flag count');
  PERFORM pg_temp.check((pg_temp.feed('tst_k3')).status = 'waiting' AND (pg_temp.feed('tst_k3')).review_flag IS NULL, 'k3 plain waiting');

  -- 9. Unmapped account reported, nothing staged.
  PERFORM pg_temp.check(jsonb_array_length(res->'unmapped_accounts') = 1
                    AND res#>>'{unmapped_accounts,0,account_id}' = 'tst_acct_unknown', '9. unmapped reported');
  PERFORM pg_temp.check(pg_temp.feed('tst_u1') IS NULL, '9. unmapped rows not staged');

  -- 10. Balance math: card (liability) reconciles, checking (asset) is off by -70.
  PERFORM pg_temp.check(card#>>'{balance,status}' = 'ok' AND (card#>>'{balance,gap}')::numeric = 0
                    AND (card#>>'{balance,bank_equiv}')::numeric = -114.50
                    AND (card#>>'{balance,ledger}')::numeric = -44.50
                    AND (card#>>'{balance,unimported_impact}')::numeric = -70, '10. card balance: ' || (card->'balance')::text);
  PERFORM pg_temp.check(chk#>>'{balance,status}' = 'mismatch' AND (chk#>>'{balance,gap}')::numeric = -70
                    AND (chk#>>'{balance,ledger}')::numeric = 3000, '10. checking balance: ' || (chk->'balance')::text);
  PERFORM pg_temp.check(res->'alerts' = '["Test Feed Checking: gap $-70.00"]'::jsonb, 'alert text: ' || (res->'alerts')::text);
  PERFORM pg_temp.check((SELECT count(*) FROM disciplan.bank_balance_checks WHERE run_id = (res->>'run_id')::bigint) = 2, '10. two checks stored');
  PERFORM pg_temp.check((SELECT context FROM disciplan.bank_sync_runs WHERE id = (res->>'run_id')::bigint) = run1->'context', 'run context stored');

  -- 1. Identical payload again -> nothing new; alert notes the unchanged gap.
  res := disciplan.ingest_bank_feed(run1);
  card := pg_temp.acct(res, 'Test Feed Card');
  chk  := pg_temp.acct(res, 'Test Feed Checking');
  PERFORM pg_temp.check((card->>'new')::int = 0 AND (chk->>'new')::int = 0
                    AND (card->>'unchanged')::int = 4 AND (chk->>'unchanged')::int = 3, '1. resend: new=0, got ' || res::text);
  PERFORM pg_temp.check((res->>'alerts') LIKE '%unchanged since%', 'resend alert mentions unchanged gap: ' || (res->'alerts')::text);

  -- 2. Dry run reports the new row but leaves counts unchanged.
  SELECT count(*) INTO n_rows FROM disciplan.bank_feed_txns;
  SELECT count(*) INTO n_runs FROM disciplan.bank_sync_runs;
  res := disciplan.ingest_bank_feed(jsonb_build_object('accounts', jsonb_build_array(
           (run1#>'{accounts,0}') || jsonb_build_object('transactions', jsonb_build_array(fx->'dry_extra')))), true);
  PERFORM pg_temp.check((res->>'dry_run')::boolean AND (pg_temp.acct(res, 'Test Feed Card')->>'new')::int = 1, '2. dry run reports new=1: ' || res::text);
  PERFORM pg_temp.check((SELECT count(*) FROM disciplan.bank_feed_txns) = n_rows
                    AND (SELECT count(*) FROM disciplan.bank_sync_runs) = n_runs
                    AND pg_temp.feed('tst_c7') IS NULL, '2. dry run persisted nothing');

  -- 6. The card-side import adds "<card> Bill Payment" on checking; next run covers k2.
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id,
    original_amount, amount_usd, daily_cost, payment_type, owner, household_id)
  VALUES ('2026-11-22', '2026-11-22', '2026-11-22', 'Test Feed Card Bill Payment', 'financial', 500, 500, 500, 'Test Feed Checking', 'test_owner', 999001);
  res := disciplan.ingest_bank_feed(jsonb_build_object('accounts', jsonb_build_array(
           (run1#>'{accounts,1}') || '{"transactions": []}'::jsonb)));
  PERFORM pg_temp.check((pg_temp.feed('tst_k2')).status = 'covered'
                    AND (pg_temp.feed('tst_k2')).cover_reason = 'card_import_pair', '6. k2 covered/card_import_pair on rerun');

  -- 5. Not the first run any more: a later match is ledger_match.
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id,
    original_amount, amount_usd, daily_cost, payment_type, owner, household_id)
  VALUES ('2026-11-24', '2026-11-24', '2026-11-24', 'Philz', 'restaurant', 7.25, 7.25, 7.25, 'Test Feed Card', 'test_owner', 999001)
  RETURNING id INTO l6;
  res := disciplan.ingest_bank_feed(jsonb_build_object('accounts', jsonb_build_array(
           (run1#>'{accounts,0}') || jsonb_build_object('transactions', jsonb_build_array(fx->'run2_card')))));
  PERFORM pg_temp.check((pg_temp.feed('tst_c8')).status = 'covered'
                    AND (pg_temp.feed('tst_c8')).cover_reason = 'ledger_match'
                    AND (pg_temp.feed('tst_c8')).txn_id = l6, '5. c8 covered/ledger_match');

  -- 8. Imported / dismissed rows never reopen; a waiting row takes new hints (11: and drops its cached AI result).
  UPDATE disciplan.bank_feed_txns SET status = 'imported', resolved_at = now() WHERE external_txn_id = 'tst_c3';
  UPDATE disciplan.bank_feed_txns SET status = 'dismissed', dismissed_at = now() WHERE external_txn_id = 'tst_c6';
  UPDATE disciplan.bank_feed_txns SET ai_result = '{"cat": "restaurant"}' WHERE external_txn_id = 'tst_c2';
  res := disciplan.ingest_bank_feed(jsonb_build_object('accounts', jsonb_build_array(
           (run1#>'{accounts,0}') || jsonb_build_object('transactions', jsonb_build_array(
             jsonb_set(run1#>'{accounts,0,transactions,2}', '{name}', '"SAFEWAY RENAMED"'),
             run1#>'{accounts,0,transactions,5}',
             (run1#>'{accounts,0,transactions,1}') || '{"hints": {"source": "mark", "confidence": "high", "note": "Team lunch"}}'::jsonb)))));
  PERFORM pg_temp.check((pg_temp.feed('tst_c3')).status = 'imported' AND (pg_temp.feed('tst_c3')).name = 'SAFEWAY #0000', '8. imported row untouched');
  PERFORM pg_temp.check((pg_temp.feed('tst_c6')).status = 'dismissed', '8. dismissed row stays dismissed');
  PERFORM pg_temp.check((pg_temp.feed('tst_c2')).hints->>'note' = 'Team lunch' AND (pg_temp.feed('tst_c2')).ai_result IS NULL,
    '8/11. waiting row takes new hints and clears ai_result');
  PERFORM pg_temp.check((pg_temp.acct(res, 'Test Feed Card')->>'updated')::int = 1
                    AND (pg_temp.acct(res, 'Test Feed Card')->>'unchanged')::int = 2, '8. counts: ' || res::text);

  -- 11. bank_feed_state: fetch_from = last run - 7 days, seen = staged ids on/after it.
  recent := jsonb_build_object('transaction_id', 'tst_recent', 'date', (today - 1)::text, 'amount', 3.00, 'name', 'RECENT', 'pending', false);
  PERFORM disciplan.ingest_bank_feed(jsonb_build_object('accounts', jsonb_build_array(
           (run1#>'{accounts,0}') || jsonb_build_object('transactions', jsonb_build_array(recent)))));
  st := disciplan.bank_feed_state('test_owner');
  card := (SELECT x FROM jsonb_array_elements(st->'accounts') x WHERE x->>'payment_type' = 'Test Feed Card');
  PERFORM pg_temp.check(jsonb_array_length(st->'accounts') = 3, '11. three mapped accounts: ' || (st->'accounts')::text);
  PERFORM pg_temp.check((card->>'fetch_from')::date = greatest('2026-11-01'::date, today - 7), '11. fetch_from = today-7: ' || card::text);
  PERFORM pg_temp.check(card->'seen' = '["tst_recent"]'::jsonb, '11. seen holds only rows on/after fetch_from: ' || (card->'seen')::text);
  PERFORM pg_temp.check((card->>'waiting_import')::int = 2, '11. waiting_import (c2 + recent): ' || card::text);
  PERFORM pg_temp.check(st->'categories' ? 'groceries' AND jsonb_typeof(st->'tags') = 'array' AND jsonb_typeof(st->'rules') = 'array', '11. state lists');

  -- Live data is untouched by fixtures: Mark has no mapped accounts.
  PERFORM pg_temp.check(jsonb_array_length(disciplan.bank_feed_state('mark')->'accounts') = 0, 'mark has no mapped accounts yet');

  -- Privileges: authenticated cannot run the ingest RPC.
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM disciplan.ingest_bank_feed(run1);
    RAISE EXCEPTION 'TEST FAILED: authenticated executed ingest_bank_feed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    SET LOCAL ROLE authenticated;
    INSERT INTO disciplan.bank_feed_txns (external_txn_id, account_map_id, payment_type, owner, household_id, date, amount, content_hash)
    VALUES ('tst_x', 1, 'x', 'x', 1, '2026-11-01', 1, 'x');
    RAISE EXCEPTION 'TEST FAILED: authenticated inserted into bank_feed_txns';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- RLS: authenticated reads feed rows, updates only rows it can write.
  SELECT auth_uid INTO mark_uid FROM disciplan.profiles WHERE owner = 'mark';
  UPDATE disciplan.bank_feed_txns SET owner = 'mark', household_id = 1 WHERE external_txn_id = 'tst_k3';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', mark_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', mark_uid::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n_rows FROM disciplan.bank_feed_txns WHERE external_txn_id LIKE 'tst_%';
  UPDATE disciplan.bank_feed_txns SET status = 'dismissed' WHERE external_txn_id = 'tst_k3';
  GET DIAGNOSTICS n_upd = ROW_COUNT;
  UPDATE disciplan.bank_feed_txns SET status = 'dismissed' WHERE external_txn_id = 'tst_c2';
  GET DIAGNOSTICS n_runs = ROW_COUNT;
  RESET ROLE;
  PERFORM pg_temp.check(n_rows = 9, 'RLS: authenticated can read feed rows, got ' || n_rows);
  PERFORM pg_temp.check(n_upd = 1, 'RLS: Mark can update a row in his household');
  PERFORM pg_temp.check(n_runs = 0, 'RLS: Mark cannot update a row in another household');

  RAISE EXCEPTION 'BANK_FEED_TESTS_PASSED (all spec §10 cases)';
END $test$;
