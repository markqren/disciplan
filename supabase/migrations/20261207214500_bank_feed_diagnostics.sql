-- FEA-129D: bank_feed_diagnostics(account_map_id) — why a mapped account's
-- Disciplan balance doesn't match the bank (spec §8.2). Read-only, SECURITY
-- INVOKER: the caller's RLS decides which feed and ledger rows it sees.
--
-- gap = bank_equiv (latest balance check) − (ledger now + waiting staged rows)
-- A row "explains" the gap when fixing it would close it:
--   dismissed / covered staged row (bank has it, ledger doesn't): explains = −amount
--   ledger-only row (ledger has it, no staged row claims it):     explains = +amount_usd
-- Returns {ok, account, current, history, trend, waiting, dismissed, covered,
-- ledger_only, matches, suggestions}. Nothing is ever fixed here.

CREATE OR REPLACE FUNCTION disciplan.bank_feed_diagnostics(p_account_map_id bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = disciplan, public AS $$
DECLARE
  m          bank_account_map%ROWTYPE;
  v_chk      bank_balance_checks%ROWTYPE;
  v_ledger   numeric;
  v_unimp    numeric;
  v_gap      numeric;
  v_trend    text;
  v_n_checks int;
  v_prev_gap numeric;
  v_history  jsonb;
  v_waiting  jsonb;
  v_dismiss  jsonb;
  v_covered  jsonb;
  v_lonly    jsonb;
  v_matches  jsonb := '[]';
  v_sugg     jsonb := '[]';
BEGIN
  SELECT * INTO m FROM bank_account_map WHERE id = p_account_map_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unknown account_map_id ' || p_account_map_id);
  END IF;

  SELECT * INTO v_chk FROM bank_balance_checks
  WHERE account_map_id = m.id ORDER BY created_at DESC, id DESC LIMIT 1;

  SELECT -coalesce(sum(amount_usd), 0) INTO v_ledger FROM transactions
  WHERE payment_type = m.payment_type AND owner = m.owner AND household_id = m.household_id;

  SELECT -coalesce(sum(amount), 0) INTO v_unimp FROM bank_feed_txns
  WHERE account_map_id = m.id AND status = 'waiting';

  IF v_chk.id IS NOT NULL AND v_chk.bank_equiv IS NOT NULL THEN
    v_gap := round(v_chk.bank_equiv - (v_ledger + v_unimp), 2);
  END IF;

  -- 1. Gap history: stable ⇒ pre-feed history; changed ⇒ something new.
  SELECT count(*) INTO v_n_checks FROM bank_balance_checks WHERE account_map_id = m.id AND gap IS NOT NULL;
  SELECT gap INTO v_prev_gap FROM bank_balance_checks
  WHERE account_map_id = m.id AND gap IS NOT NULL AND id <> coalesce(v_chk.id, -1)
  ORDER BY created_at DESC, id DESC LIMIT 1;
  v_trend := CASE
    WHEN v_chk.id IS NULL THEN 'no_check'
    WHEN v_n_checks < 2 THEN 'first'
    WHEN abs(coalesce(v_chk.gap, 0) - coalesce(v_prev_gap, 0)) < 0.01 THEN 'stable'
    ELSE 'changed' END;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'created_at', created_at, 'as_of', as_of, 'bank_equiv', bank_equiv,
           'ledger_balance', ledger_balance, 'unimported_impact', unimported_impact,
           'gap', gap, 'status', status) ORDER BY created_at, id), '[]')
  INTO v_history
  FROM (SELECT * FROM bank_balance_checks WHERE account_map_id = m.id
        ORDER BY created_at DESC, id DESC LIMIT 30) h;

  -- 2. Staged rows still waiting (already counted in the gap math).
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'date', date, 'amount', amount, 'name', name, 'review_flag', review_flag)
           ORDER BY date, id), '[]')
  INTO v_waiting FROM bank_feed_txns WHERE account_map_id = m.id AND status = 'waiting';

  -- 3. Dismissed and covered rows; a single row equal to the gap is highlighted.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'date', date, 'amount', amount, 'name', name, 'dismissed_at', dismissed_at,
           'explains', -amount, 'equals_gap', v_gap IS NOT NULL AND abs(-amount - v_gap) < 0.01)
           ORDER BY date DESC, id DESC), '[]')
  INTO v_dismiss
  FROM (SELECT * FROM bank_feed_txns WHERE account_map_id = m.id AND status = 'dismissed'
        ORDER BY date DESC, id DESC LIMIT 100) d;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'date', date, 'amount', amount, 'name', name, 'cover_reason', cover_reason,
           'txn_id', txn_id, 'explains', -amount,
           'equals_gap', v_gap IS NOT NULL AND abs(-amount - v_gap) < 0.01)
           ORDER BY date DESC, id DESC), '[]')
  INTO v_covered
  FROM (SELECT * FROM bank_feed_txns WHERE account_map_id = m.id AND status = 'covered'
        ORDER BY date DESC, id DESC LIMIT 100) c;

  -- 4. Ledger-only rows inside the feed window: no staged row claims them by
  -- txn_id, and no imported/covered staged row without a txn_id has the same
  -- amount within 3 days (pipeline skips record no txn_id).
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'date', date, 'description', description, 'amount_usd', amount_usd,
           'category_id', category_id, 'import_batch', import_batch,
           'after_sync', v_chk.as_of IS NOT NULL AND date > (v_chk.as_of AT TIME ZONE 'America/Los_Angeles')::date,
           'explains', amount_usd,
           'equals_gap', v_gap IS NOT NULL AND abs(amount_usd - v_gap) < 0.01)
           ORDER BY date DESC, id DESC), '[]')
  INTO v_lonly FROM (
  SELECT t.id, t.date, t.description, t.amount_usd, t.category_id, t.import_batch
  FROM transactions t
  WHERE t.payment_type = m.payment_type AND t.owner = m.owner AND t.household_id = m.household_id
    AND t.date >= m.feed_start_date
    AND abs(t.amount_usd) >= 0.01
    AND NOT EXISTS (SELECT 1 FROM bank_feed_txns f
                    WHERE f.txn_id = t.id AND f.status IN ('imported', 'covered'))
    AND NOT EXISTS (SELECT 1 FROM bank_feed_txns f
                    WHERE f.account_map_id = m.id AND f.txn_id IS NULL
                      AND f.status IN ('imported', 'covered')
                      AND abs(f.amount - t.amount_usd) < 0.02
                      AND (abs(f.date - t.date) <= 3
                           OR (f.authorized_date IS NOT NULL AND abs(f.authorized_date - t.date) <= 3)))
  ORDER BY t.date DESC, t.id DESC
  LIMIT 200) lo;

  -- 5. One- or two-row combinations from 2–4 that sum to the gap within $0.01.
  IF v_gap IS NOT NULL AND abs(v_gap) >= 0.01 THEN
    WITH cand AS (
      SELECT row_number() OVER () AS ord, * FROM (
        SELECT 'dismissed'::text AS kind, id, -amount AS v, name AS label, date
        FROM bank_feed_txns WHERE account_map_id = m.id AND status = 'dismissed'
        UNION ALL
        SELECT 'covered', id, -amount, name, date
        FROM bank_feed_txns WHERE account_map_id = m.id AND status = 'covered'
        UNION ALL
        SELECT 'ledger_only', (x->>'id')::bigint, (x->>'amount_usd')::numeric, x->>'description', (x->>'date')::date
        FROM jsonb_array_elements(v_lonly) x
      ) u LIMIT 300
    ), combos AS (
      SELECT 1 AS size, jsonb_build_array(jsonb_build_object('kind', a.kind, 'id', a.id, 'label', a.label, 'date', a.date, 'explains', a.v)) AS items, a.v AS total
      FROM cand a WHERE abs(a.v - v_gap) < 0.01
      UNION ALL
      SELECT 2, jsonb_build_array(
               jsonb_build_object('kind', a.kind, 'id', a.id, 'label', a.label, 'date', a.date, 'explains', a.v),
               jsonb_build_object('kind', b.kind, 'id', b.id, 'label', b.label, 'date', b.date, 'explains', b.v)),
             a.v + b.v
      FROM cand a JOIN cand b ON a.ord < b.ord
      WHERE abs(a.v + b.v - v_gap) < 0.01
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('size', size, 'items', items, 'total', total) ORDER BY size), '[]')
    INTO v_matches FROM (SELECT * FROM combos ORDER BY size LIMIT 10) x;
  END IF;

  -- 6. Suggested manual actions.
  SELECT coalesce(jsonb_agg(s), '[]') INTO v_sugg FROM (
    SELECT DISTINCT ON (it->>'kind', it->>'id') CASE it->>'kind'
             WHEN 'dismissed' THEN jsonb_build_object('action', 'restore', 'feed_id', (it->>'id')::bigint, 'label', it->>'label')
             WHEN 'covered'   THEN jsonb_build_object('action', 'review_again', 'feed_id', (it->>'id')::bigint, 'label', it->>'label')
             ELSE jsonb_build_object('action', 'open_txn', 'txn_id', (it->>'id')::bigint, 'label', it->>'label') END AS s
    FROM jsonb_array_elements(v_matches) mt, jsonb_array_elements(mt->'items') it
    WHERE (mt->>'size')::int = 1
  ) q;
  IF v_chk.id IS NULL THEN
    v_sugg := v_sugg || jsonb_build_array(jsonb_build_object('action', 'sync', 'note', 'No balance check yet: ask Claude to sync Disciplan.'));
  ELSIF v_gap IS NOT NULL AND abs(v_gap) >= 0.01 THEN
    v_sugg := v_sugg || jsonb_build_array(jsonb_build_object('action', 'adjustment', 'payment_type', m.payment_type,
                'target', round(v_ledger + v_gap, 2), 'delta', round(-v_gap, 2)));
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'account', jsonb_build_object('id', m.id, 'payment_type', m.payment_type, 'name', m.name, 'mask', m.mask,
                                  'profile', m.profile, 'balance_kind', m.balance_kind, 'owner', m.owner,
                                  'feed_start_date', m.feed_start_date),
    'current', jsonb_build_object('as_of', v_chk.as_of, 'checked_at', v_chk.created_at,
                                  'bank_equiv', v_chk.bank_equiv, 'ledger_balance', v_ledger,
                                  'unimported_impact', v_unimp, 'gap', v_gap,
                                  'checked_gap', v_chk.gap, 'status', CASE
                                    WHEN v_gap IS NULL THEN 'no_balance'
                                    WHEN abs(v_gap) < 0.01 THEN 'ok' ELSE 'mismatch' END),
    'history', v_history,
    'trend', v_trend,
    'waiting', v_waiting,
    'dismissed', v_dismiss,
    'covered', v_covered,
    'ledger_only', v_lonly,
    'matches', v_matches,
    'suggestions', v_sugg);
END $$;

REVOKE ALL ON FUNCTION disciplan.bank_feed_diagnostics(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION disciplan.bank_feed_diagnostics(bigint) TO authenticated, service_role;
