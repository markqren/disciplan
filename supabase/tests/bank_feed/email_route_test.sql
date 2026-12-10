-- FEA-129E tests: bank feed by email. Run with
--   python3 scripts/run-bank-feed-tests.py --email
-- which sends BEGIN + the migration + this file in one call. It ends in
-- RAISE EXCEPTION, so nothing is committed: success is 'BANK_FEED_EMAIL_TESTS_PASSED'.

CREATE FUNCTION pg_temp.check(ok boolean, msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF ok IS NOT TRUE THEN RAISE EXCEPTION 'TEST FAILED: %', msg; END IF;
END $$;

CREATE FUNCTION pg_temp.payload(token text, accounts jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('token', token, 'accounts', accounts)
$$;

DO $test$
DECLARE
  today  date := disciplan.bank_feed_today();
  d1     text := (disciplan.bank_feed_today() - 3)::text;
  chk    jsonb;
  other  jsonb;
  nope   jsonb;
  cash   jsonb;
  res    jsonb;
  m      disciplan.bank_account_map%ROWTYPE;
  n_runs bigint;
BEGIN
  INSERT INTO disciplan.households (id, name) VALUES (999002, 'bank feed email test');
  INSERT INTO disciplan.accounts (id, label, account_type, owner, household_id) VALUES
    ('tst_em_chk', 'Test Email Checking', 'checking', 'test_email', 999002),
    ('tst_em_cash', 'Test Email Cash', 'other', 'test_email', 999002),
    ('tst_em_other', 'Test Other Card', 'credit', 'test_other', 999002);
  INSERT INTO disciplan.bank_feed_senders (email, owner, household_id, token_sha256)
  VALUES ('tester@example.com', 'test_email', 999002, encode(sha256(convert_to('right-token', 'UTF8')), 'hex'));
  res := disciplan.map_bank_account('tst_em_acct_other', 'Chase', 'Other', NULL, '9999', 'credit', 'credit card',
                                    'Test Other Card', 'chase', 'test_other');
  PERFORM pg_temp.check((res->>'ok')::boolean, 'fixture map: ' || res::text);

  -- Profile guesses.
  PERFORM pg_temp.check(disciplan.bank_feed_guess_profile('Wells Fargo', 'depository', 'checking') = 'wells_fargo', 'guess wells');
  PERFORM pg_temp.check(disciplan.bank_feed_guess_profile('Chase', 'depository', 'savings') = 'chase_checking', 'guess chase deposit');
  PERFORM pg_temp.check(disciplan.bank_feed_guess_profile('Chase', 'credit', 'credit card') = 'chase', 'guess chase card');
  PERFORM pg_temp.check(disciplan.bank_feed_guess_profile('American Express', 'credit', 'credit card') = 'amex', 'guess amex');
  PERFORM pg_temp.check(disciplan.bank_feed_guess_profile('Ally Bank', 'depository', 'checking') IS NULL, 'guess unknown');

  chk := jsonb_build_object('account_id', 'tst_em_acct_chk', 'institution', 'Wells Fargo', 'name', 'Everyday Checking',
    'mask', '1234', 'type', 'depository', 'subtype', 'checking', 'payment_type', 'Test Email Checking',
    'balances', jsonb_build_object('current', 950, 'available', 950),
    'transactions', jsonb_build_array(
      jsonb_build_object('transaction_id', 'tst_em_t1', 'date', d1, 'amount', 50, 'name', 'TRADER JOE S', 'pending', false),
      jsonb_build_object('transaction_id', 'tst_em_t2', 'date', d1, 'amount', 12, 'name', 'PENDING THING', 'pending', true)));
  other := jsonb_build_object('account_id', 'tst_em_acct_other', 'institution', 'Chase', 'mask', '9999',
    'type', 'credit', 'subtype', 'credit card', 'payment_type', 'Test Email Checking',
    'transactions', jsonb_build_array(jsonb_build_object('transaction_id', 'tst_em_t3', 'date', d1, 'amount', 9, 'name', 'X')));
  nope := jsonb_build_object('account_id', 'tst_em_acct_nope', 'institution', 'Wells Fargo', 'mask', '5555',
    'type', 'depository', 'subtype', 'savings', 'payment_type', 'No Such Account', 'transactions', '[]'::jsonb);
  cash := jsonb_build_object('account_id', 'tst_em_acct_cash', 'institution', 'Wells Fargo', 'mask', '6666',
    'type', 'depository', 'subtype', 'checking', 'payment_type', 'Test Email Cash', 'transactions', '[]'::jsonb);

  -- Unknown sender and wrong token write nothing but the inbox row.
  SELECT count(*) INTO n_runs FROM disciplan.bank_sync_runs;
  res := disciplan.bank_feed_email_receive('stranger@example.com', 'tst-msg-1', 'Disciplan bank feed',
                                           pg_temp.payload('right-token', jsonb_build_array(chk)));
  PERFORM pg_temp.check(res->>'status' = 'rejected' AND NOT (res->>'known_sender')::boolean, 'unknown sender: ' || res::text);
  res := disciplan.bank_feed_email_receive('Tester@Example.com', 'tst-msg-2', 'Disciplan bank feed',
                                           pg_temp.payload('wrong-token', jsonb_build_array(chk)));
  PERFORM pg_temp.check(res->>'status' = 'rejected' AND (res->>'known_sender')::boolean, 'wrong token: ' || res::text);
  res := disciplan.bank_feed_email_receive('tester@example.com', 'tst-msg-2b', 'Disciplan bank feed',
                                           jsonb_build_object('accounts', jsonb_build_array(chk)));
  PERFORM pg_temp.check(res->>'status' = 'rejected', 'missing token: ' || res::text);
  PERFORM pg_temp.check((SELECT count(*) FROM disciplan.bank_sync_runs) = n_runs, 'rejected emails ran nothing');
  PERFORM pg_temp.check(NOT EXISTS (SELECT 1 FROM disciplan.bank_account_map WHERE external_account_id = 'tst_em_acct_chk'),
    'rejected emails linked nothing');
  PERFORM pg_temp.check((SELECT count(*) FROM disciplan.bank_feed_inbox WHERE message_id LIKE 'tst-msg-%' AND status = 'rejected') = 3,
    'rejections logged');

  -- Invalid payload: the new account link rolls back with it.
  res := disciplan.bank_feed_email_receive('tester@example.com', 'tst-msg-3', 'Disciplan bank feed',
    pg_temp.payload('right-token', jsonb_build_array(chk || jsonb_build_object('transactions',
      jsonb_build_array(jsonb_build_object('transaction_id', 'tst_em_bad', 'date', 'yesterday', 'amount', 1))))));
  PERFORM pg_temp.check(res->>'status' = 'invalid' AND jsonb_array_length(res->'errors') = 1, 'invalid payload: ' || res::text);
  PERFORM pg_temp.check(NOT EXISTS (SELECT 1 FROM disciplan.bank_account_map WHERE external_account_id = 'tst_em_acct_chk'),
    'invalid payload linked nothing');

  -- Valid email: one new account linked, three refused.
  res := disciplan.bank_feed_email_receive('tester@example.com', 'tst-msg-4', 'Disciplan bank feed',
                                           pg_temp.payload('right-token', jsonb_build_array(chk, other, nope, cash)));
  PERFORM pg_temp.check(res->>'status' = 'staged' AND (res->>'ok')::boolean AND res->>'owner' = 'test_email', 'staged: ' || res::text);
  PERFORM pg_temp.check(jsonb_array_length(res->'linked_accounts') = 1
    AND res#>>'{linked_accounts,0,profile}' = 'wells_fargo'
    AND (res#>>'{linked_accounts,0,feed_start_date}')::date = today - 30, 'linked: ' || (res->'linked_accounts')::text);
  PERFORM pg_temp.check(jsonb_array_length(res->'refused_accounts') = 3, 'refused: ' || (res->'refused_accounts')::text);
  PERFORM pg_temp.check(EXISTS (SELECT 1 FROM jsonb_array_elements(res->'refused_accounts') x
    WHERE x->>'account_id' = 'tst_em_acct_other' AND x->>'reason' LIKE '%someone else%'), 'other owner refused');
  PERFORM pg_temp.check(EXISTS (SELECT 1 FROM jsonb_array_elements(res->'refused_accounts') x
    WHERE x->>'account_id' = 'tst_em_acct_cash' AND x->'account_labels' = '["Test Email Checking"]'::jsonb),
    'non-bank label refused with bank labels');
  PERFORM pg_temp.check(jsonb_array_length(res->'accounts') = 1 AND (res#>>'{accounts,0,new}')::int = 1
    AND (res#>>'{skipped,pending}')::int = 1, 'ingest counts: ' || res::text);
  PERFORM pg_temp.check((res#>>'{accounts,0,balance,gap}')::numeric = 1000, 'balance gap (950 bank vs -50 unimported): ' || (res#>'{accounts,0,balance}')::text);

  SELECT * INTO m FROM disciplan.bank_account_map WHERE external_account_id = 'tst_em_acct_chk';
  PERFORM pg_temp.check(m.owner = 'test_email' AND m.household_id = 999002 AND m.payment_type = 'Test Email Checking'
    AND m.balance_kind = 'asset' AND m.source = 'plaid', 'map row: ' || to_jsonb(m)::text);
  SELECT * INTO m FROM disciplan.bank_account_map WHERE external_account_id = 'tst_em_acct_other';
  PERFORM pg_temp.check(m.owner = 'test_other' AND m.payment_type = 'Test Other Card', 'other owner map untouched');
  PERFORM pg_temp.check(NOT EXISTS (SELECT 1 FROM disciplan.bank_feed_txns WHERE external_txn_id = 'tst_em_t3'),
    'other owner txns not staged');
  PERFORM pg_temp.check((SELECT owner = 'test_email' AND source = 'plaid_email' AND status = 'waiting' AND amount = 50
    FROM disciplan.bank_feed_txns WHERE external_txn_id = 'tst_em_t1'), 'staged row');
  PERFORM pg_temp.check((SELECT actor = 'test_email' AND source = 'plaid_email' FROM disciplan.bank_sync_runs
    WHERE id = (res->>'run_id')::bigint), 'run actor/source');
  PERFORM pg_temp.check((SELECT status = 'staged' AND NOT payload ? 'token' AND run_id = (res->>'run_id')::bigint
    FROM disciplan.bank_feed_inbox WHERE message_id = 'tst-msg-4'), 'inbox row without token');

  -- Next-sync state: fetch_from and waiting counts, never the seen ids.
  PERFORM pg_temp.check(jsonb_array_length(res#>'{next_sync,accounts}') = 1
    AND res#>>'{next_sync,accounts,0,fetch_from}' IS NOT NULL
    AND (res#>>'{next_sync,accounts,0,waiting_import}')::int = 1
    AND NOT (res#>'{next_sync,accounts,0}') ? 'seen'
    AND NOT (res#>'{next_sync,accounts,0}') ? 'external_account_id', 'next_sync: ' || (res->'next_sync')::text);

  -- Postmark retry of the same email: same answer, no second run.
  SELECT count(*) INTO n_runs FROM disciplan.bank_sync_runs;
  res := disciplan.bank_feed_email_receive('tester@example.com', 'tst-msg-4', 'Disciplan bank feed',
                                           pg_temp.payload('right-token', jsonb_build_array(chk)));
  PERFORM pg_temp.check((res->>'duplicate')::boolean AND res->>'status' = 'staged', 'duplicate message: ' || res::text);
  PERFORM pg_temp.check((SELECT count(*) FROM disciplan.bank_sync_runs) = n_runs, 'duplicate ran nothing');

  -- Overlapping resend in a new email: nothing new.
  res := disciplan.bank_feed_email_receive('tester@example.com', 'tst-msg-5', 'Disciplan bank feed',
                                           pg_temp.payload('right-token', jsonb_build_array(chk - 'payment_type')));
  PERFORM pg_temp.check((res#>>'{accounts,0,new}')::int = 0 AND (res#>>'{accounts,0,unchanged}')::int = 1
    AND jsonb_array_length(res->'linked_accounts') = 0, 'resend: ' || res::text);

  -- Only the service role can reach any of this.
  PERFORM pg_temp.check(NOT has_function_privilege('authenticated', 'disciplan.bank_feed_email_receive(text, text, text, jsonb)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'disciplan.bank_feed_email_receive(text, text, text, jsonb)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'disciplan.ingest_bank_feed_as(text, jsonb)', 'EXECUTE')
    AND has_function_privilege('service_role', 'disciplan.bank_feed_email_receive(text, text, text, jsonb)', 'EXECUTE'),
    'function privileges');
  PERFORM pg_temp.check(NOT has_table_privilege('authenticated', 'disciplan.bank_feed_senders', 'SELECT')
    AND NOT has_table_privilege('anon', 'disciplan.bank_feed_senders', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'disciplan.bank_feed_inbox', 'SELECT'), 'table privileges');
  PERFORM pg_temp.check(EXISTS (SELECT 1 FROM disciplan.bank_feed_senders
    WHERE email = 'shilpakancharla18@gmail.com' AND owner = 'shilpa' AND is_active), 'Shilpa sender row');

  RAISE EXCEPTION 'BANK_FEED_EMAIL_TESTS_PASSED';
END $test$;
