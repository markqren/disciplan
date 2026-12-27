-- Bank feed relink / Schwab / fraud tests. Runs after migrations 20261219160000
-- and 20261219160500 inside one transaction and always ends in RAISE EXCEPTION,
-- so nothing persists. A passing run raises 'BANK_FEED_RELINK_TESTS_PASSED {...}'.
-- Everything it needs (accounts, mappings, ledger rows) is created here under
-- "ZZ Test" names, so it does not depend on live data.

-- ─── Fixtures ──────────────────────────────────────────────────────────────
INSERT INTO disciplan.accounts (id, label, account_type, owner, household_id) VALUES
  ('zz_test_card',   'ZZ Test Card',   'credit',     'mark', 1),
  ('zz_test_card_2', 'ZZ Test Card 2', 'credit',     'mark', 1),
  ('zz_test_schwab', 'ZZ Test Schwab', 'investment', 'mark', 1);

CREATE FUNCTION pg_temp.ledger(p_date date, p_amount numeric, p_desc text, p_bank text, p_cat text, p_pt text)
RETURNS bigint LANGUAGE sql AS $$
  INSERT INTO disciplan.transactions (date, service_start, service_end, description, category_id,
    original_amount, amount_usd, daily_cost, service_days, payment_type, bank_description, owner, household_id)
  VALUES (p_date, p_date, p_date, p_desc, p_cat, p_amount, p_amount, p_amount, 1, p_pt, p_bank, 'mark', 1)
  RETURNING id
$$;

CREATE FUNCTION pg_temp.txn(p_id text, p_date date, p_amount numeric, p_name text)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('transaction_id', p_id, 'date', p_date, 'amount', p_amount, 'name', p_name)
$$;

CREATE FUNCTION pg_temp.feed(p_account text, VARIADIC p_txns jsonb[])
RETURNS jsonb LANGUAGE sql AS $$
  SELECT disciplan.ingest_bank_feed(jsonb_build_object('accounts', jsonb_build_array(
    jsonb_build_object('account_id', p_account, 'transactions', to_jsonb(p_txns)))))
$$;

CREATE FUNCTION pg_temp.row_of(p_ext text)
RETURNS disciplan.bank_feed_txns LANGUAGE sql AS $$
  SELECT * FROM disciplan.bank_feed_txns WHERE external_txn_id = p_ext
$$;

-- ─── 1. Relink found by institution + mask + type ──────────────────────────
DO $$
DECLARE
  d date := disciplan.bank_feed_today();
  res jsonb; acct jsonb; a_id bigint; b_id bigint; l1 bigint; st jsonb;
BEGIN
  res := disciplan.map_bank_account('zz-acct-A', 'ZZ Test Bank', 'CREDIT CARD', NULL, '9001', 'credit', 'credit card',
                                    'ZZ Test Card', 'chase', 'mark', d - 30);
  IF NOT (res->>'ok')::boolean OR res ? 'relinked_from' THEN RAISE EXCEPTION 'map A: %', res; END IF;
  a_id := (res#>>'{account,id}')::bigint;

  l1 := pg_temp.ledger(d, 25.00, 'Blue Bottle', 'BLUE BOTTLE COFFEE', 'restaurant', 'ZZ Test Card');
  res := pg_temp.feed('zz-acct-A',
    pg_temp.txn('zz-a-1', d,     25.00, 'BLUE BOTTLE COFFEE'),   -- already in the ledger
    pg_temp.txn('zz-a-2', d,     40.00, 'TRADER JOES #123'),     -- waiting
    pg_temp.txn('zz-a-3', d - 3,  9.99, 'OLD WAITING ROW'));     -- waiting, older
  acct := res->'accounts'->0;
  IF (acct->>'new')::int <> 3 OR (acct->>'auto_covered')::int <> 1 OR (acct->>'relink_repeats')::int <> 0 THEN
    RAISE EXCEPTION 'ingest A: %', res;
  END IF;

  -- Plaid relink: same bank, mask and type, new account id. The payment_type and
  -- profile passed in are ignored in favour of the old mapping's.
  res := disciplan.map_bank_account('zz-acct-B', 'zz test bank', 'CREDIT CARD', NULL, '9001', 'credit', 'creditcard',
                                    'ZZ Test Card 2', 'amex', 'mark');
  IF NOT (res->>'ok')::boolean OR (res->>'relinked_from')::bigint IS DISTINCT FROM a_id THEN
    RAISE EXCEPTION 'relink not detected: %', res;
  END IF;
  b_id := (res#>>'{account,id}')::bigint;
  IF res#>>'{account,payment_type}' <> 'ZZ Test Card' OR res#>>'{account,profile}' <> 'chase'
     OR res#>>'{account,balance_kind}' <> 'liability'
     OR (res#>>'{account,replaces_account_map_id}')::bigint <> a_id THEN
    RAISE EXCEPTION 'new mapping did not inherit: %', res;
  END IF;
  -- Feed start = the day of the old mapping's last sync, not its original start.
  IF (res#>>'{account,feed_start_date}')::date <> d THEN
    RAISE EXCEPTION 'feed start % (expected %)', res#>>'{account,feed_start_date}', d;
  END IF;
  IF (SELECT is_active FROM disciplan.bank_account_map WHERE id = a_id) THEN RAISE EXCEPTION 'old mapping still active'; END IF;
  IF NOT (SELECT is_active FROM disciplan.bank_account_map WHERE id = b_id) THEN RAISE EXCEPTION 'new mapping not active'; END IF;
  -- Rows still waiting follow the account.
  IF (res->>'waiting_moved')::int <> 2
     OR (pg_temp.row_of('zz-a-2')).account_map_id <> b_id OR (pg_temp.row_of('zz-a-3')).account_map_id <> b_id THEN
    RAISE EXCEPTION 'waiting rows not moved: %', res;
  END IF;

  -- bank_feed_state lists the new mapping only.
  st := disciplan.bank_feed_state('mark');
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(st->'accounts') x WHERE (x->>'account_map_id')::bigint = a_id)
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(st->'accounts') x
                    WHERE (x->>'account_map_id')::bigint = b_id AND (x->>'replaces_account_map_id')::bigint = a_id) THEN
    RAISE EXCEPTION 'bank_feed_state accounts wrong: %', st->'accounts';
  END IF;

  -- The same transactions come back under new ids, plus one new one.
  res := pg_temp.feed('zz-acct-B',
    pg_temp.txn('zz-b-1', d,     25.00, 'BLUE BOTTLE COFFEE'),
    pg_temp.txn('zz-b-2', d,     40.00, 'TRADER JOES #123'),
    pg_temp.txn('zz-b-3', d - 3,  9.99, 'OLD WAITING ROW'),      -- before the feed start: skipped
    pg_temp.txn('zz-b-4', d,      7.77, 'A NEW PLACE'));
  acct := res->'accounts'->0;
  IF (acct->>'relink_repeats')::int <> 2 OR (acct->>'waiting_import')::int <> 3
     OR (res#>>'{skipped,before_feed_start}')::int <> 1 THEN
    RAISE EXCEPTION 'ingest B: %', res;
  END IF;
  IF (pg_temp.row_of('zz-b-1')).status <> 'covered' OR (pg_temp.row_of('zz-b-1')).cover_reason <> 'relink_repeat'
     OR (pg_temp.row_of('zz-b-1')).txn_id IS DISTINCT FROM l1 THEN
    RAISE EXCEPTION 'repeat of a ledger row: %', row_to_json(pg_temp.row_of('zz-b-1'));
  END IF;
  IF (pg_temp.row_of('zz-b-2')).cover_reason IS DISTINCT FROM 'relink_repeat'
     OR ((pg_temp.row_of('zz-b-2')).review_detail->>'repeat_of_feed_id')::bigint <> (pg_temp.row_of('zz-a-2')).id THEN
    RAISE EXCEPTION 'repeat of a waiting row: %', row_to_json(pg_temp.row_of('zz-b-2'));
  END IF;
  IF (pg_temp.row_of('zz-a-2')).status <> 'waiting' OR (pg_temp.row_of('zz-b-4')).status <> 'waiting' THEN
    RAISE EXCEPTION 'original / new row should still be waiting';
  END IF;

  -- Sending it again changes nothing.
  res := pg_temp.feed('zz-acct-B',
    pg_temp.txn('zz-b-1', d, 25.00, 'BLUE BOTTLE COFFEE'), pg_temp.txn('zz-b-2', d, 40.00, 'TRADER JOES #123'),
    pg_temp.txn('zz-b-4', d,  7.77, 'A NEW PLACE'));
  acct := res->'accounts'->0;
  IF (acct->>'new')::int <> 0 OR (acct->>'relink_repeats')::int <> 0 OR (acct->>'waiting_import')::int <> 3 THEN
    RAISE EXCEPTION 'second ingest B: %', res;
  END IF;
END $$;

-- ─── 2. Replaced card (mask changed): p_replaces_account_map_id ────────────
DO $$
DECLARE
  d date := disciplan.bank_feed_today();
  res jsonb; acct jsonb; c_id bigint; d_id bigint; l_philz bigint; l_ramen bigint;
BEGIN
  res := disciplan.map_bank_account('zz-acct-C', 'ZZ Test Bank', 'CREDIT CARD', NULL, '7483', 'credit', 'credit card',
                                    'ZZ Test Card 2', 'chase', 'mark', d - 30);
  c_id := (res#>>'{account,id}')::bigint;
  res := pg_temp.feed('zz-acct-C',
    pg_temp.txn('zz-c-1', d - 10,  4.50, 'PHILZ COFFEE'),       -- gets imported below
    pg_temp.txn('zz-c-2', d - 10,  4.50, 'PHILZ COFFEE'),       -- second coffee the same day, waiting
    pg_temp.txn('zz-c-3', d - 6,  99.00, 'SKETCHY MERCHANT'));  -- dismissed below
  IF (res->'accounts'->0->>'waiting_import')::int <> 3 THEN RAISE EXCEPTION 'ingest C: %', res; END IF;
  l_philz := pg_temp.ledger(d - 10, 4.50, 'Philz', 'PHILZ COFFEE', 'restaurant', 'ZZ Test Card 2');
  UPDATE disciplan.bank_feed_txns SET status = 'imported', txn_id = l_philz, resolved_at = now() WHERE external_txn_id = 'zz-c-1';
  UPDATE disciplan.bank_feed_txns SET status = 'dismissed', dismissed_at = now() WHERE external_txn_id = 'zz-c-3';
  -- Entered by hand, never seen by the feed.
  l_ramen := pg_temp.ledger(d - 4, 33.00, 'Ramen', 'RAMEN SHOP SF', 'restaurant', 'ZZ Test Card 2');

  -- New card number: no automatic match, so without the override it is a new account.
  res := disciplan.map_bank_account('zz-acct-D', 'ZZ Test Bank', 'CREDIT CARD', NULL, '8072', 'credit', 'credit card',
                                    'ZZ Test Card 2', 'chase', 'mark', d - 30, 'plaid', c_id + 1000000);
  IF (res->>'ok')::boolean THEN RAISE EXCEPTION 'unknown replaces id accepted: %', res; END IF;

  res := disciplan.map_bank_account('zz-acct-D', 'ZZ Test Bank', 'CREDIT CARD', NULL, '8072', 'credit', 'credit card',
                                    NULL, NULL, 'mark', d - 30, 'plaid', c_id);
  IF NOT (res->>'ok')::boolean OR (res->>'relinked_from')::bigint <> c_id
     OR res#>>'{account,payment_type}' <> 'ZZ Test Card 2' OR res#>>'{account,profile}' <> 'chase'
     OR (res#>>'{account,feed_start_date}')::date <> d - 30 OR (res->>'waiting_moved')::int <> 1 THEN
    RAISE EXCEPTION 'replaced card: %', res;
  END IF;
  d_id := (res#>>'{account,id}')::bigint;
  IF (SELECT is_active FROM disciplan.bank_account_map WHERE id = c_id) THEN RAISE EXCEPTION 'old card still active'; END IF;

  res := pg_temp.feed('zz-acct-D',
    pg_temp.txn('zz-d-1', d - 10,  4.50, 'PHILZ COFFEE'),
    pg_temp.txn('zz-d-2', d - 10,  4.50, 'PHILZ COFFEE'),
    pg_temp.txn('zz-d-3', d - 6,  99.00, 'SKETCHY MERCHANT'),
    pg_temp.txn('zz-d-4', d - 4,  33.00, 'RAMEN SHOP SF'),
    pg_temp.txn('zz-d-5', d - 9,   4.50, 'PHILZ COFFEE'),       -- a third coffee the old card never had
    pg_temp.txn('zz-d-6', d - 1,  60.00, 'NEW DINNER'));
  acct := res->'accounts'->0;
  IF (acct->>'relink_repeats')::int <> 4 OR (acct->>'waiting_import')::int <> 3 THEN
    RAISE EXCEPTION 'ingest D: %', res;
  END IF;
  IF (pg_temp.row_of('zz-d-3')).cover_reason IS DISTINCT FROM 'relink_repeat' THEN RAISE EXCEPTION 'dismissed row was restaged'; END IF;
  IF ((pg_temp.row_of('zz-d-4')).review_detail->>'repeat_of_txn_id')::bigint IS DISTINCT FROM l_ramen THEN
    RAISE EXCEPTION 'ledger-only row not recognised: %', row_to_json(pg_temp.row_of('zz-d-4'));
  END IF;
  IF (pg_temp.row_of('zz-d-5')).status <> 'waiting' OR (pg_temp.row_of('zz-d-6')).status <> 'waiting'
     OR (pg_temp.row_of('zz-c-2')).status <> 'waiting' OR (pg_temp.row_of('zz-c-2')).account_map_id <> d_id THEN
    RAISE EXCEPTION 'rows that should be waiting on the new card are not';
  END IF;

  -- Override on a mapping that already exists (the state live is in today): the
  -- old mapping's waiting copy of a row the new mapping already staged is covered.
  res := disciplan.map_bank_account('zz-acct-E', 'ZZ Test Bank', 'CREDIT CARD', NULL, '1111', 'credit', 'credit card',
                                    'ZZ Test Card', 'chase', 'mark', d - 30);
  PERFORM pg_temp.feed('zz-acct-E', pg_temp.txn('zz-e-1', d - 2, 18.00, 'DUPLICATED LUNCH'), pg_temp.txn('zz-e-2', d - 2, 5.00, 'ONLY ON OLD'));
  res := disciplan.map_bank_account('zz-acct-F', 'ZZ Test Bank', 'CREDIT CARD', NULL, '2222', 'credit', 'credit card',
                                    'ZZ Test Card', 'chase', 'mark', d - 30);
  IF res ? 'relinked_from' THEN RAISE EXCEPTION 'different mask was auto-relinked: %', res; END IF;
  PERFORM pg_temp.feed('zz-acct-F', pg_temp.txn('zz-f-1', d - 2, 18.00, 'DUPLICATED LUNCH'));
  res := disciplan.map_bank_account('zz-acct-F', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'mark', NULL, 'plaid',
                                    (SELECT id FROM disciplan.bank_account_map WHERE external_account_id = 'zz-acct-E'));
  IF NOT (res->>'ok')::boolean OR (res->>'waiting_moved')::int <> 1 OR (res->>'waiting_repeats')::int <> 1
     OR res#>>'{account,mask}' <> '2222' OR (res#>>'{account,feed_start_date}')::date <> d - 30 THEN
    RAISE EXCEPTION 'override on an existing mapping: %', res;
  END IF;
  IF (pg_temp.row_of('zz-e-1')).cover_reason IS DISTINCT FROM 'relink_repeat' OR (pg_temp.row_of('zz-f-1')).status <> 'waiting'
     OR (pg_temp.row_of('zz-e-2')).status <> 'waiting' THEN
    RAISE EXCEPTION 'existing duplicates not folded';
  END IF;
END $$;

-- ─── 3. Schwab Investor Checking ───────────────────────────────────────────
DO $$
DECLARE
  d date := disciplan.bank_feed_today();
  pm date := (date_trunc('month', disciplan.bank_feed_today()) - interval '1 month')::date;  -- last month, day 1
  pe date := (date_trunc('month', disciplan.bank_feed_today()) - interval '1 day')::date;    -- last month, last day
  res jsonb; acct jsonb; w1 bigint; w6 bigint; r disciplan.bank_feed_txns;
BEGIN
  res := disciplan.map_bank_account('zz-acct-S', 'Charles Schwab', 'Investor Checking', NULL, '5555', 'depository', 'checking',
                                    'ZZ Test Schwab', 'nope', 'mark', pm);
  IF (res->>'ok')::boolean OR NOT res->'profiles' ? 'schwab' THEN RAISE EXCEPTION 'profile list: %', res; END IF;
  res := disciplan.map_bank_account('zz-acct-S', 'Charles Schwab', 'Investor Checking', NULL, '5555', 'depository', 'checking',
                                    'ZZ Test Schwab', 'schwab', 'mark', pm);
  IF NOT (res->>'ok')::boolean OR res#>>'{account,balance_kind}' <> 'asset' OR res#>>'{account,profile}' <> 'schwab' THEN
    RAISE EXCEPTION 'map Schwab: %', res;
  END IF;
  IF disciplan.bank_feed_guess_profile('Charles Schwab', 'depository', 'checking') IS DISTINCT FROM 'schwab' THEN
    RAISE EXCEPTION 'guess_profile';
  END IF;

  -- One withdrawal is already in the ledger. The tax row shares the payment_type
  -- and is far larger: it must never be picked as "the largest withdrawal".
  w1 := pg_temp.ledger(pm + 5, 120.00, 'ATM - Test City (Restaurant)', 'BANCO TEST CENTRO', 'restaurant', 'ZZ Test Schwab');
  UPDATE disciplan.transactions SET transaction_group_id = w1 WHERE id = w1;
  PERFORM pg_temp.ledger(pm + 6, 23000.00, 'Income Taxes and Social Security', NULL, 'income', 'ZZ Test Schwab');

  res := pg_temp.feed('zz-acct-S',
    pg_temp.txn('zz-s-5', pm + 3, -500.00, 'Funds Transfer from Brokerage -1234'),
    pg_temp.txn('zz-s-1', pm + 5,  120.00, 'BANCO TEST CENTRO'),
    pg_temp.txn('zz-s-2', pm + 12,  80.00, 'ATM WITHDRAWAL OTRA CIUDAD'),
    pg_temp.txn('zz-s-3', pe,       -6.39, 'ATM Fee Rebate'),
    pg_temp.txn('zz-s-4', pe,       -0.04, 'Interest Paid'));
  acct := res->'accounts'->0;
  IF (acct->>'ignored_transfers')::int <> 1 OR (acct->>'auto_covered')::int <> 1 OR (acct->>'waiting_import')::int <> 3 THEN
    RAISE EXCEPTION 'ingest Schwab: %', res;
  END IF;
  IF (pg_temp.row_of('zz-s-5')).cover_reason IS DISTINCT FROM 'schwab_internal_transfer' THEN RAISE EXCEPTION 'transfer not ignored'; END IF;

  -- The rebate is its own waiting row, hinted financial and linked to the withdrawal.
  r := pg_temp.row_of('zz-s-3');
  IF r.status <> 'waiting' OR r.amount <> -6.39 OR r.hints->>'category_id' <> 'financial' OR r.hints->>'confidence' <> 'high'
     OR (r.hints#>>'{link,txn_id}')::bigint IS DISTINCT FROM w1 THEN
    RAISE EXCEPTION 'rebate: %', row_to_json(r);
  END IF;
  r := pg_temp.row_of('zz-s-4');
  IF r.status <> 'waiting' OR r.hints->>'category_id' <> 'income' THEN RAISE EXCEPTION 'interest: %', row_to_json(r); END IF;

  -- A larger withdrawal arrives, still waiting: the rebate waits for it rather than linking to the smaller one.
  res := pg_temp.feed('zz-acct-S', pg_temp.txn('zz-s-6', pm + 15, 300.00, 'ATM WITHDRAWAL GRANDE'));
  r := pg_temp.row_of('zz-s-3');
  IF r.hints ? 'link' OR (r.review_detail->>'rebate_for_feed_id')::bigint IS DISTINCT FROM (pg_temp.row_of('zz-s-6')).id THEN
    RAISE EXCEPTION 'rebate should wait for the larger withdrawal: %', row_to_json(r);
  END IF;

  -- Once that withdrawal is imported, the next sync links the rebate to it. Claude's own note survives.
  w6 := pg_temp.ledger(pm + 15, 300.00, 'ATM - Otra Ciudad (Cash)', 'ATM WITHDRAWAL GRANDE', 'restaurant', 'ZZ Test Schwab');
  UPDATE disciplan.bank_feed_txns SET status = 'imported', txn_id = w6, resolved_at = now() WHERE external_txn_id = 'zz-s-6';
  res := disciplan.ingest_bank_feed(jsonb_build_object('accounts', jsonb_build_array(jsonb_build_object(
    'account_id', 'zz-acct-S', 'transactions', jsonb_build_array(
      pg_temp.txn('zz-s-3', pe, -6.39, 'ATM Fee Rebate') || jsonb_build_object('hints', jsonb_build_object('note', 'Argentina trip', 'tag', 'zz-trip')))))));
  r := pg_temp.row_of('zz-s-3');
  IF (r.hints#>>'{link,txn_id}')::bigint IS DISTINCT FROM w6 OR r.hints->>'note' <> 'Argentina trip' OR r.hints->>'tag' <> 'zz-trip'
     OR r.hints->>'category_id' <> 'financial' OR r.status <> 'waiting' THEN
    RAISE EXCEPTION 'rebate after import: %', row_to_json(r);
  END IF;
END $$;

-- ─── 4. Fraud ──────────────────────────────────────────────────────────────
DO $$
DECLARE d date := disciplan.bank_feed_today(); res jsonb;
BEGIN
  res := pg_temp.feed('zz-acct-D',
    pg_temp.txn('zz-fr-1', d - 2, 250.00, 'FRAUD MERCH 1'),
    pg_temp.txn('zz-fr-3', d - 1, -75.00, 'REVERSAL CREDIT'),
    pg_temp.txn('zz-fr-4', d - 2,  75.00, 'FRAUD MERCH 2'));
  PERFORM set_config('bfr.f1', (pg_temp.row_of('zz-fr-1')).id::text, true);
  PERFORM set_config('bfr.f3', (pg_temp.row_of('zz-fr-3')).id::text, true);
  PERFORM set_config('bfr.f4', (pg_temp.row_of('zz-fr-4')).id::text, true);
END $$;

-- Shilpa may not dismiss Mark's rows.
SELECT set_config('request.jwt.claims',
  json_build_object('sub', (SELECT auth_uid FROM disciplan.profiles WHERE owner = 'shilpa'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE ok boolean := false;
BEGIN
  BEGIN
    PERFORM disciplan.bank_feed_dismiss_fraud(current_setting('bfr.f1')::bigint);
  EXCEPTION WHEN raise_exception THEN ok := SQLERRM LIKE 'not allowed%';
  END;
  IF NOT ok THEN RAISE EXCEPTION 'Shilpa dismissed Mark''s row'; END IF;
END $$;
RESET ROLE;

-- Mark, as the app.
SELECT set_config('request.jwt.claims',
  json_build_object('sub', (SELECT auth_uid FROM disciplan.profiles WHERE owner = 'mark'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  f1 bigint := current_setting('bfr.f1')::bigint; f3 bigint := current_setting('bfr.f3')::bigint;
  f4 bigint := current_setting('bfr.f4')::bigint; res jsonb; r disciplan.bank_feed_txns;
BEGIN
  res := disciplan.bank_feed_dismiss_fraud(f1);
  SELECT * INTO r FROM disciplan.bank_feed_txns WHERE id = f1;
  IF res->>'status' <> 'dismissed' OR r.status <> 'dismissed' OR r.cover_reason <> 'fraud' OR r.dismissed_at IS NULL THEN
    RAISE EXCEPTION 'dismiss as fraud: % %', res, row_to_json(r);
  END IF;
  res := disciplan.bank_feed_dismiss_fraud(f1);
  IF (res->>'ok')::boolean THEN RAISE EXCEPTION 'dismissed twice: %', res; END IF;

  -- The reversal is already waiting: both are covered straight away.
  res := disciplan.bank_feed_dismiss_fraud(f4);
  IF res->>'status' <> 'covered' OR (res->>'reversal_feed_id')::bigint <> f3 THEN RAISE EXCEPTION 'pair with waiting reversal: %', res; END IF;
  IF (SELECT count(*) FROM disciplan.bank_feed_txns WHERE id IN (f3, f4) AND status = 'covered') <> 2
     OR (SELECT cover_reason FROM disciplan.bank_feed_txns WHERE id = f3) <> 'fraud_reversal'
     OR (SELECT cover_reason FROM disciplan.bank_feed_txns WHERE id = f4) <> 'fraud' THEN
    RAISE EXCEPTION 'fraud pair not covered';
  END IF;
END $$;
RESET ROLE;

-- The reversal of the first charge posts later: the next sync covers both.
DO $$
DECLARE
  d date := disciplan.bank_feed_today(); res jsonb; acct jsonb; f1 bigint := current_setting('bfr.f1')::bigint;
BEGIN
  res := pg_temp.feed('zz-acct-D',
    pg_temp.txn('zz-fr-2', d, -250.00, 'CREDIT ADJUSTMENT'),
    pg_temp.txn('zz-fr-5', d,  -12.00, 'ORDINARY REFUND'));
  acct := res->'accounts'->0;
  IF (acct->>'fraud_reversals')::int <> 1 THEN RAISE EXCEPTION 'reversal ingest: %', res; END IF;
  IF (SELECT status FROM disciplan.bank_feed_txns WHERE id = f1) <> 'covered'
     OR (SELECT cover_reason FROM disciplan.bank_feed_txns WHERE id = f1) <> 'fraud'
     OR (pg_temp.row_of('zz-fr-2')).cover_reason IS DISTINCT FROM 'fraud_reversal'
     OR ((pg_temp.row_of('zz-fr-2')).review_detail->>'fraud_feed_id')::bigint <> f1
     OR (pg_temp.row_of('zz-fr-5')).status <> 'waiting' THEN
    RAISE EXCEPTION 'reversal not paired';
  END IF;

  RAISE EXCEPTION 'BANK_FEED_RELINK_TESTS_PASSED %', jsonb_build_object(
    'relink', 'ok', 'replaced_card', 'ok', 'schwab', 'ok', 'fraud', 'ok');
END $$;
