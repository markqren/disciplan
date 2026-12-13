-- Bank feed corrections tests. Runs after the migration inside one transaction
-- and always ends in RAISE EXCEPTION, so nothing persists.
-- Passing run raises 'CORRECTIONS_TESTS_PASSED {...}'.

-- 1. Ingest as the email route does (owner role), for Shilpa's card.
DO $$
DECLARE
  v_ext text; r1 disciplan.bank_feed_txns; r2 disciplan.bank_feed_txns; r3 disciplan.bank_feed_txns;
  w1 disciplan.bank_feed_txns; res jsonb; acct jsonb; c disciplan.bank_feed_corrections; v_n int;
BEGIN
  SELECT external_account_id INTO v_ext FROM disciplan.bank_account_map WHERE id = 28;
  -- Three covered rows whose ledger row carries the bank amount and one of the bank dates.
  SELECT b.* INTO r1 FROM disciplan.bank_feed_txns b JOIN disciplan.transactions t ON t.id = b.txn_id
   WHERE b.account_map_id = 28 AND b.status IN ('covered','imported') AND abs(abs(t.amount_usd) - abs(b.amount)) < 0.005
     AND t.date IN (b.date, b.authorized_date) AND b.amount > 0
   ORDER BY b.id LIMIT 1;
  SELECT b.* INTO r2 FROM disciplan.bank_feed_txns b
   WHERE b.account_map_id = 28 AND b.status IN ('covered','imported') AND b.txn_id IS NOT NULL AND b.id <> r1.id
   ORDER BY b.id LIMIT 1;
  SELECT b.* INTO r3 FROM disciplan.bank_feed_txns b
   WHERE b.account_map_id = 28 AND b.status IN ('covered','imported') AND b.txn_id IS NOT NULL AND b.id NOT IN (r1.id, r2.id)
   ORDER BY b.id LIMIT 1;
  SELECT b.* INTO w1 FROM disciplan.bank_feed_txns b WHERE b.account_map_id = 28 AND b.status = 'waiting' ORDER BY b.id LIMIT 1;
  IF r1.id IS NULL OR r2.id IS NULL OR r3.id IS NULL OR w1.id IS NULL THEN
    RAISE EXCEPTION 'test rows missing: % % % %', r1.id, r2.id, r3.id, w1.id;
  END IF;

  -- Changed amount on a ledger row + retract a waiting row.
  res := disciplan.ingest_bank_feed_as('shilpa', jsonb_build_object('accounts', jsonb_build_array(jsonb_build_object(
    'account_id', v_ext,
    'transactions', jsonb_build_array(jsonb_set(r1.raw, '{amount}', to_jsonb(r1.amount + 1))),
    'removed', jsonb_build_array(w1.external_txn_id)))));
  acct := res->'accounts'->0;
  IF (acct->>'corrections')::int <> 1 OR (acct->>'removed')::int <> 1 THEN RAISE EXCEPTION 'first email: %', acct; END IF;
  IF (SELECT status FROM disciplan.bank_feed_txns WHERE id = w1.id) <> 'dismissed' THEN RAISE EXCEPTION 'waiting row not dismissed'; END IF;
  SELECT * INTO c FROM disciplan.bank_feed_corrections WHERE feed_txn_id = r1.id AND status = 'open';
  IF c.kind <> 'changed' OR (c.old->>'amount')::numeric <> r1.amount OR (c.new->>'amount')::numeric <> r1.amount + 1
     OR c.txn_id IS DISTINCT FROM r1.txn_id THEN RAISE EXCEPTION 'bad correction %', row_to_json(c); END IF;
  IF (SELECT amount FROM disciplan.bank_feed_txns WHERE id = r1.id) <> r1.amount THEN RAISE EXCEPTION 'staged row changed before apply'; END IF;

  -- Same email again: still one open correction.
  res := disciplan.ingest_bank_feed_as('shilpa', jsonb_build_object('accounts', jsonb_build_array(jsonb_build_object(
    'account_id', v_ext, 'transactions', jsonb_build_array(jsonb_set(r1.raw, '{amount}', to_jsonb(r1.amount + 1)))))));
  SELECT count(*) INTO v_n FROM disciplan.bank_feed_corrections WHERE feed_txn_id = r1.id;
  IF v_n <> 1 THEN RAISE EXCEPTION 'resend made % corrections', v_n; END IF;

  -- A later email with a different amount replaces the open correction (latest wins).
  res := disciplan.ingest_bank_feed_as('shilpa', jsonb_build_object('accounts', jsonb_build_array(jsonb_build_object(
    'account_id', v_ext, 'transactions', jsonb_build_array(jsonb_set(r1.raw, '{amount}', to_jsonb(r1.amount + 2)))))));
  IF (SELECT (new->>'amount')::numeric FROM disciplan.bank_feed_corrections WHERE feed_txn_id = r1.id AND status = 'open') <> r1.amount + 2 THEN
    RAISE EXCEPTION 'later email did not win';
  END IF;

  -- The bank goes back to the original: correction superseded.
  res := disciplan.ingest_bank_feed_as('shilpa', jsonb_build_object('accounts', jsonb_build_array(jsonb_build_object(
    'account_id', v_ext, 'transactions', jsonb_build_array(r1.raw)))));
  IF EXISTS (SELECT 1 FROM disciplan.bank_feed_corrections WHERE feed_txn_id = r1.id AND status = 'open') THEN
    RAISE EXCEPTION 'reverted amount left an open correction';
  END IF;

  -- Change it again, and retract r2 and r3 (already in the ledger), plus an unknown id.
  res := disciplan.ingest_bank_feed_as('shilpa', jsonb_build_object('accounts', jsonb_build_array(jsonb_build_object(
    'account_id', v_ext,
    'transactions', jsonb_build_array(jsonb_set(r1.raw, '{amount}', to_jsonb(r1.amount + 1))),
    'removed', jsonb_build_array(r2.external_txn_id, jsonb_build_object('transaction_id', r3.external_txn_id), 'no-such-id')))));
  acct := res->'accounts'->0;
  IF (acct->>'corrections')::int <> 3 OR (acct->>'removed_not_found')::int <> 1 OR (acct->>'open_corrections')::int < 3 THEN
    RAISE EXCEPTION 'second batch: %', acct;
  END IF;

  -- Hints: a new waiting row with hints keeps them when resent without a hints key, clears on {}.
  res := disciplan.ingest_bank_feed_as('shilpa', jsonb_build_object('accounts', jsonb_build_array(jsonb_build_object(
    'account_id', v_ext, 'transactions', jsonb_build_array(jsonb_build_object(
      'transaction_id', 'corr-test-hints', 'date', current_date, 'amount', 12.34, 'name', 'Hint Test Cafe',
      'hints', jsonb_build_object('note', 'lunch with Mark')))))));
  res := disciplan.ingest_bank_feed_as('shilpa', jsonb_build_object('accounts', jsonb_build_array(jsonb_build_object(
    'account_id', v_ext, 'transactions', jsonb_build_array(jsonb_build_object(
      'transaction_id', 'corr-test-hints', 'date', current_date, 'amount', 12.34, 'name', 'Hint Test Cafe'))))));
  IF (SELECT hints->>'note' FROM disciplan.bank_feed_txns WHERE external_txn_id = 'corr-test-hints') IS DISTINCT FROM 'lunch with Mark' THEN
    RAISE EXCEPTION 'resend without hints erased them';
  END IF;
  res := disciplan.ingest_bank_feed_as('shilpa', jsonb_build_object('accounts', jsonb_build_array(jsonb_build_object(
    'account_id', v_ext, 'transactions', jsonb_build_array(jsonb_build_object(
      'transaction_id', 'corr-test-hints', 'date', current_date, 'amount', 12.34, 'name', 'Hint Test Cafe', 'hints', '{}'::jsonb))))));
  IF (SELECT hints FROM disciplan.bank_feed_txns WHERE external_txn_id = 'corr-test-hints') IS NOT NULL THEN
    RAISE EXCEPTION 'explicit empty hints did not clear';
  END IF;

  -- Bad removed shape is rejected.
  res := disciplan.ingest_bank_feed(jsonb_build_object('accounts', jsonb_build_array(jsonb_build_object(
    'account_id', v_ext, 'removed', 'abc'))));
  IF coalesce((res->>'ok')::boolean, true) THEN RAISE EXCEPTION 'removed as a string was accepted'; END IF;

  PERFORM set_config('bfc.r1', r1.id::text, true);
  PERFORM set_config('bfc.r2', r2.id::text, true);
  PERFORM set_config('bfc.r3', r3.id::text, true);
  PERFORM set_config('bfc.r1_txn', r1.txn_id::text, true);
  PERFORM set_config('bfc.r1_amt', r1.amount::text, true);
  PERFORM set_config('bfc.r3_txn', r3.txn_id::text, true);
  PERFORM set_config('bfc.ext', v_ext, true);
END $$;

-- 2. Resolve as Shilpa (the app's role).
SELECT set_config('request.jwt.claims',
  json_build_object('sub', (SELECT auth_uid FROM disciplan.profiles WHERE owner = 'shilpa'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_r1 bigint := current_setting('bfc.r1')::bigint;
  v_r2 bigint := current_setting('bfc.r2')::bigint;
  v_r3 bigint := current_setting('bfc.r3')::bigint;
  v_amt numeric := current_setting('bfc.r1_amt')::numeric;
  c1 bigint; c2 bigint; c3 bigint; res jsonb; t disciplan.transactions; v_n int;
BEGIN
  SELECT count(*) INTO v_n FROM disciplan.bank_feed_corrections WHERE status = 'open' AND owner = 'shilpa';
  IF v_n < 3 THEN RAISE EXCEPTION 'Shilpa sees % open corrections', v_n; END IF;
  SELECT id INTO c1 FROM disciplan.bank_feed_corrections WHERE feed_txn_id = v_r1 AND status = 'open';
  SELECT id INTO c2 FROM disciplan.bank_feed_corrections WHERE feed_txn_id = v_r2 AND status = 'open';
  SELECT id INTO c3 FROM disciplan.bank_feed_corrections WHERE feed_txn_id = v_r3 AND status = 'open';

  -- Wrong action for the kind is refused.
  BEGIN
    PERFORM disciplan.bank_feed_correction_resolve(c1, 'delete');
    RAISE EXCEPTION 'delete accepted on a changed correction';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'delete accepted%' THEN RAISE; END IF;
  END;

  res := disciplan.bank_feed_correction_resolve(c1, 'apply');
  IF NOT (res->>'ok')::boolean THEN RAISE EXCEPTION 'apply failed: %', res; END IF;
  SELECT * INTO t FROM disciplan.transactions WHERE id = current_setting('bfc.r1_txn')::bigint;
  IF abs(t.amount_usd) <> v_amt + 1 OR abs(t.daily_cost * t.service_days - t.amount_usd) > 0.01 THEN
    RAISE EXCEPTION 'ledger not updated: % / % x %', t.amount_usd, t.daily_cost, t.service_days;
  END IF;
  IF (SELECT amount FROM disciplan.bank_feed_txns WHERE id = v_r1) <> v_amt + 1 THEN RAISE EXCEPTION 'staged row not updated'; END IF;
  res := disciplan.bank_feed_correction_resolve(c1, 'apply');
  IF (res->>'ok')::boolean THEN RAISE EXCEPTION 'applied twice'; END IF;

  res := disciplan.bank_feed_correction_resolve(c2, 'ignore');
  IF res->>'status' <> 'ignored' THEN RAISE EXCEPTION 'ignore failed: %', res; END IF;

  res := disciplan.bank_feed_correction_resolve(c3, 'delete');
  IF NOT (res->>'ok')::boolean THEN RAISE EXCEPTION 'delete failed: %', res; END IF;
  IF EXISTS (SELECT 1 FROM disciplan.transactions WHERE id = current_setting('bfc.r3_txn')::bigint) THEN
    RAISE EXCEPTION 'ledger row not deleted';
  END IF;
  IF (SELECT status FROM disciplan.bank_feed_txns WHERE id = v_r3) <> 'dismissed' THEN RAISE EXCEPTION 'removed row not dismissed'; END IF;
END $$;

RESET ROLE;

-- 3. Later emails after resolving: applied version is quiet, ignored removal stays closed.
DO $$
DECLARE
  v_r1 bigint := current_setting('bfc.r1')::bigint;
  v_r2 bigint := current_setting('bfc.r2')::bigint;
  r1 disciplan.bank_feed_txns; r2 disciplan.bank_feed_txns; res jsonb; acct jsonb;
  m_row disciplan.bank_feed_txns; m_ext text; mc bigint;
BEGIN
  SELECT * INTO r1 FROM disciplan.bank_feed_txns WHERE id = v_r1;
  SELECT * INTO r2 FROM disciplan.bank_feed_txns WHERE id = v_r2;
  res := disciplan.ingest_bank_feed_as('shilpa', jsonb_build_object('accounts', jsonb_build_array(jsonb_build_object(
    'account_id', current_setting('bfc.ext'),
    'transactions', jsonb_build_array(r1.raw),
    'removed', jsonb_build_array(r2.external_txn_id)))));
  acct := res->'accounts'->0;
  IF (acct->>'corrections')::int <> 0 OR (acct->>'unchanged')::int <> 1 THEN RAISE EXCEPTION 'after resolve: %', acct; END IF;

  -- A correction on Mark's books: Shilpa may not resolve it.
  SELECT b.* INTO m_row FROM disciplan.bank_feed_txns b
   WHERE b.owner = 'mark' AND b.status = 'imported' AND b.source = 'plaid_claude' ORDER BY b.id LIMIT 1;
  SELECT external_account_id INTO m_ext FROM disciplan.bank_account_map WHERE id = m_row.account_map_id;
  res := disciplan.ingest_bank_feed(jsonb_build_object('source', 'plaid_claude', 'accounts', jsonb_build_array(jsonb_build_object(
    'account_id', m_ext, 'removed', jsonb_build_array(m_row.external_txn_id)))));
  SELECT id INTO mc FROM disciplan.bank_feed_corrections WHERE feed_txn_id = m_row.id AND status = 'open';
  IF mc IS NULL THEN RAISE EXCEPTION 'no correction on Mark''s row: %', res; END IF;
  PERFORM set_config('bfc.mc', mc::text, true);
END $$;

SET LOCAL ROLE authenticated;
DO $$
DECLARE ok boolean := false;
BEGIN
  BEGIN
    PERFORM disciplan.bank_feed_correction_resolve(current_setting('bfc.mc')::bigint, 'delete');
  EXCEPTION WHEN raise_exception THEN ok := SQLERRM LIKE 'not allowed%';
  END;
  IF NOT ok THEN RAISE EXCEPTION 'Shilpa resolved Mark''s correction'; END IF;
  RAISE EXCEPTION 'CORRECTIONS_TESTS_PASSED %', jsonb_build_object('r1', current_setting('bfc.r1'), 'r2', current_setting('bfc.r2'),
    'r3', current_setting('bfc.r3'), 'mark_correction', current_setting('bfc.mc'));
END $$;
