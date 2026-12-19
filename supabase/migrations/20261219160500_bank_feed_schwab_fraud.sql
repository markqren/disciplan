-- Bank feed: Schwab Investor Checking profile, and dismissing a staged row as fraud.
-- Builds on 20261219160000 (bank_feed_precover, bank_feed_profiles).
--
-- Schwab ('schwab' profile). The checking account is a debit/ATM account: mostly
-- foreign ATM withdrawals, a month-end "ATM Fee Rebate" and a few cents of
-- "Interest Paid".
--   * "ATM Fee Rebate" stays its own staged row. It is hinted as category
--     financial and linked to that month's largest ATM withdrawal on the same
--     payment_type (hints.link.txn_id, which the import turns into
--     related_transaction_id / transaction_group_id). Rebates are never netted.
--   * "Interest Paid" is hinted as income.
--   * Transfers between Schwab accounts ("Funds Transfer from Brokerage -xxxx")
--     are covered as cover_reason = 'schwab_internal_transfer': recorded, never
--     imported. Brokerage and checking share the "Charles Schwab" payment_type
--     today, so the move is a wash in the ledger.
--   Later, not here: split "Charles Schwab" into "Schwab Checking" and
--   "Schwab Investment".
--
-- Fraud. bank_feed_dismiss_fraud(feed_id) dismisses a waiting row with
-- cover_reason = 'fraud': nothing is imported, and the dismissed row accounts for
-- the balance gap until the bank reverses the charge. When the reversal posts
-- (or is already waiting), both rows are covered and the gap closes.

-- ─── Profiles ──────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION disciplan.bank_feed_profiles()
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT '["chase", "chase_checking", "amex", "bilt", "apple", "wells_fargo", "schwab"]'::jsonb
$$;

-- Unchanged from 20261210110000 apart from the Schwab line.
CREATE OR REPLACE FUNCTION disciplan.bank_feed_guess_profile(p_institution text, p_type text, p_subtype text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_institution ILIKE '%wells%' THEN 'wells_fargo'
    WHEN p_institution ILIKE '%chase%' THEN
      CASE WHEN p_type = 'depository' OR p_subtype IN ('checking', 'savings') THEN 'chase_checking' ELSE 'chase' END
    WHEN p_institution ILIKE '%american express%' OR p_institution ILIKE '%amex%' THEN 'amex'
    WHEN p_institution ILIKE '%bilt%' THEN 'bilt'
    WHEN p_institution ILIKE '%apple%' THEN 'apple'
    WHEN p_institution ILIKE '%schwab%' AND (p_type = 'depository' OR p_subtype IN ('checking', 'savings')) THEN 'schwab'
  END
$$;

-- ─── Schwab rules ──────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION disciplan.bank_feed_is_schwab_transfer(p_name text)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(p_name, '') ~* 'funds\s+transfer\s+(from|to)\s+brokerage'
$$;

-- The ledger row an ATM fee rebate belongs to: the largest cash withdrawal on
-- the same payment_type in the rebate's month. A withdrawal split across several
-- ledger rows counts by its group total and is represented by the group's head
-- row. Returns {"txn_id": n} when it is in the ledger, {"feed_id": n} when the
-- largest one is still waiting for import, or NULL when the month has none.
CREATE OR REPLACE FUNCTION disciplan.bank_feed_schwab_rebate_target(p_feed_id bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = disciplan, public AS $$
DECLARE
  r        bank_feed_txns%ROWTYPE;
  v_from   date;
  v_to     date;
  v_try    int;
  v_txn    bigint;
  v_total  numeric;
  v_feed   bigint;
  v_famt   numeric;
BEGIN
  SELECT * INTO r FROM bank_feed_txns WHERE id = p_feed_id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  -- The rebate's own month; a rebate posted in the first days of a month with no
  -- withdrawals yet belongs to the month before.
  FOR v_try IN 0..1 LOOP
    EXIT WHEN v_try = 1 AND extract(day FROM r.date) > 5;
    v_from := (date_trunc('month', r.date) - make_interval(months => v_try))::date;
    v_to   := (v_from + interval '1 month' - interval '1 day')::date;

    SELECT x.id, x.grp_total INTO v_txn, v_total
    FROM (
      SELECT t.id, t.amount_usd,
             sum(t.amount_usd) OVER (PARTITION BY coalesce(t.transaction_group_id, t.id)) AS grp_total,
             (t.id = t.transaction_group_id) AS is_head
      FROM transactions t
      WHERE t.payment_type = r.payment_type AND t.owner = r.owner
        AND t.amount_usd > 0
        AND t.date BETWEEN v_from AND v_to
        AND t.category_id NOT IN ('income', 'investment', 'financial', 'adjustment')
        AND coalesce(t.import_batch, '') NOT LIKE 'payslip-%'
        AND (t.description ~* '\m(atm|cash)\M'
             OR t.bank_description ~* '\m(atm|withdrawal)\M'
             OR EXISTS (SELECT 1 FROM bank_feed_txns f
                        WHERE f.txn_id = t.id AND f.payment_type = r.payment_type
                          AND f.owner = r.owner AND f.amount > 0))
    ) x
    ORDER BY x.grp_total DESC, x.is_head DESC NULLS LAST, x.amount_usd DESC, x.id
    LIMIT 1;

    SELECT f.id, f.amount INTO v_feed, v_famt
    FROM bank_feed_txns f
    WHERE f.account_map_id = r.account_map_id AND f.status = 'waiting' AND f.amount > 0
      AND f.date BETWEEN v_from AND v_to
      AND NOT bank_feed_is_schwab_transfer(f.name)
    ORDER BY f.amount DESC, f.id
    LIMIT 1;

    IF v_feed IS NOT NULL AND v_famt > coalesce(v_total, 0) THEN
      RETURN jsonb_build_object('feed_id', v_feed);
    ELSIF v_txn IS NOT NULL THEN
      RETURN jsonb_build_object('txn_id', v_txn);
    END IF;
  END LOOP;
  RETURN NULL;
END $$;

-- ─── Fraud ─────────────────────────────────────────────────────────────────

-- The fraud charge and its reversal cancel out: cover both.
CREATE OR REPLACE FUNCTION disciplan.bank_feed_pair_fraud(p_fraud_id bigint, p_reversal_id bigint)
RETURNS void LANGUAGE sql SET search_path = disciplan, public AS $$
  UPDATE bank_feed_txns SET
    status = 'covered', cover_reason = 'fraud', review_flag = NULL,
    review_detail = coalesce(review_detail, '{}') || jsonb_build_object('reversal_feed_id', p_reversal_id),
    resolved_at = now(), updated_at = now()
  WHERE id = p_fraud_id;
  UPDATE bank_feed_txns SET
    status = 'covered', cover_reason = 'fraud_reversal', review_flag = NULL,
    review_detail = jsonb_build_object('fraud_feed_id', p_fraud_id),
    resolved_at = now(), updated_at = now()
  WHERE id = p_reversal_id;
$$;

-- Review option: this staged charge is fraud, don't import it.
CREATE OR REPLACE FUNCTION disciplan.bank_feed_dismiss_fraud(p_feed_id bigint)
RETURNS jsonb LANGUAGE plpgsql SET search_path = disciplan, public AS $$
DECLARE
  r     bank_feed_txns%ROWTYPE;
  v_rev bigint;
BEGIN
  SELECT * INTO r FROM bank_feed_txns WHERE id = p_feed_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'bank feed row % not found', p_feed_id; END IF;
  IF NOT can_write(r.owner, r.household_id) THEN
    RAISE EXCEPTION 'not allowed to dismiss % rows', r.owner;
  END IF;
  SELECT * INTO r FROM bank_feed_txns WHERE id = p_feed_id FOR UPDATE;
  IF r.status <> 'waiting' THEN
    RETURN jsonb_build_object('ok', false, 'status', r.status,
      'message', 'Only a row still waiting for import can be dismissed as fraud.');
  END IF;

  UPDATE bank_feed_txns SET
    status = 'dismissed', cover_reason = 'fraud', dismissed_at = now(),
    review_flag = NULL, updated_at = now()
  WHERE id = r.id;

  -- The reversal may already be waiting.
  SELECT o.id INTO v_rev
  FROM bank_feed_txns o
  WHERE o.owner = r.owner AND o.payment_type = r.payment_type AND o.status = 'waiting'
    AND o.id <> r.id AND o.amount = -r.amount AND r.amount <> 0
    AND o.date BETWEEN r.date - 2 AND r.date + 120
  ORDER BY o.date, o.id
  LIMIT 1 FOR UPDATE;
  IF v_rev IS NOT NULL THEN
    PERFORM bank_feed_pair_fraud(r.id, v_rev);
    RETURN jsonb_build_object('ok', true, 'status', 'covered', 'reversal_feed_id', v_rev);
  END IF;
  RETURN jsonb_build_object('ok', true, 'status', 'dismissed');
END $$;

-- ─── bank_feed_precover ────────────────────────────────────────────────────
-- The relink block is unchanged from 20261219160000. Added after it: the fraud
-- reversal and the Schwab rules.

CREATE OR REPLACE FUNCTION disciplan.bank_feed_precover(p_feed_id bigint)
RETURNS text LANGUAGE plpgsql SET search_path = disciplan, public AS $$
DECLARE
  r         bank_feed_txns%ROWTYPE;
  m         bank_account_map%ROWTYPE;
  v_old     bank_account_map%ROWTYPE;
  v_feed    bigint;
  v_feed_tx bigint;
  v_txn     bigint;
  v_fraud   bigint;
  v_target  jsonb;
  v_rule    text;
  v_hints   jsonb;
  v_detail  jsonb;
  v_note    text;
BEGIN
  SELECT * INTO r FROM bank_feed_txns WHERE id = p_feed_id FOR UPDATE;
  IF NOT FOUND OR r.status <> 'waiting' THEN RETURN NULL; END IF;
  SELECT * INTO m FROM bank_account_map WHERE id = r.account_map_id;

  -- 1. Relink repeat.
  IF m.replaces_account_map_id IS NOT NULL THEN
    SELECT * INTO v_old FROM bank_account_map WHERE id = m.replaces_account_map_id;
    IF v_old.last_ingest_at IS NOT NULL
       AND r.date <= (v_old.last_ingest_at AT TIME ZONE 'America/Los_Angeles')::date THEN
      -- Staged before the relink (rows still waiting were moved onto this mapping).
      SELECT o.id, o.txn_id INTO v_feed, v_feed_tx
      FROM bank_feed_txns o
      WHERE o.owner = r.owner AND o.payment_type = r.payment_type AND o.id <> r.id
        AND (o.account_map_id <> r.account_map_id
             OR coalesce(o.review_detail, '{}') ? 'relinked_from_account_map_id')
        AND o.cover_reason IS DISTINCT FROM 'relink_repeat'
        AND o.amount = r.amount
        AND abs(o.date - r.date) <= 2
        AND (bank_feed_names_similar(o.name, r.name)
             OR bank_feed_names_similar(o.merchant_name, r.merchant_name))
        AND NOT EXISTS (
          SELECT 1 FROM bank_feed_txns c
          WHERE c.account_map_id = r.account_map_id AND c.cover_reason = 'relink_repeat'
            AND (c.review_detail->>'repeat_of_feed_id')::bigint = o.id)
      ORDER BY abs(o.date - r.date), o.id
      LIMIT 1;

      IF v_feed IS NULL THEN
        SELECT t.id INTO v_txn
        FROM transactions t
        WHERE t.payment_type = r.payment_type AND t.owner = r.owner
          AND abs(t.amount_usd - r.amount) < 0.005
          AND (abs(t.date - r.date) <= 2
               OR (r.authorized_date IS NOT NULL AND abs(t.date - r.authorized_date) <= 2))
          AND (bank_feed_names_similar(r.name, t.bank_description)
               OR bank_feed_names_similar(r.merchant_name, t.bank_description)
               OR bank_feed_names_similar(r.name, t.description)
               OR bank_feed_names_similar(r.merchant_name, t.description))
          AND NOT EXISTS (
            SELECT 1 FROM bank_feed_txns c
            WHERE c.txn_id = t.id AND c.account_map_id = r.account_map_id
              AND c.status IN ('imported', 'covered') AND c.id <> r.id)
        ORDER BY abs(t.date - r.date), t.id
        LIMIT 1;
      END IF;

      IF v_feed IS NOT NULL OR v_txn IS NOT NULL THEN
        UPDATE bank_feed_txns SET
          status = 'covered', cover_reason = 'relink_repeat',
          txn_id = coalesce(v_feed_tx, v_txn),
          review_flag = NULL,
          review_detail = CASE WHEN v_feed IS NOT NULL
                               THEN jsonb_build_object('repeat_of_feed_id', v_feed)
                               ELSE jsonb_build_object('repeat_of_txn_id', v_txn) END,
          resolved_at = now(), updated_at = now()
        WHERE id = r.id;
        RETURN 'relink_repeat';
      END IF;
    END IF;
  END IF;

  -- 2. Reversal of a charge dismissed as fraud: same payment_type (so it still
  -- pairs when the card was replaced in between), opposite amount, posted from
  -- two days before to 120 days after the charge.
  IF r.amount < 0 THEN
    SELECT o.id INTO v_fraud
    FROM bank_feed_txns o
    WHERE o.owner = r.owner AND o.payment_type = r.payment_type
      AND o.status = 'dismissed' AND o.cover_reason = 'fraud'
      AND o.amount = -r.amount
      AND r.date BETWEEN o.date - 2 AND o.date + 120
    ORDER BY abs(o.date - r.date), o.id
    LIMIT 1 FOR UPDATE;
    IF v_fraud IS NOT NULL THEN
      PERFORM bank_feed_pair_fraud(v_fraud, r.id);
      RETURN 'fraud_reversal';
    END IF;
  END IF;

  -- 3. Schwab Investor Checking.
  IF m.profile = 'schwab' THEN
    IF bank_feed_is_schwab_transfer(r.name) THEN
      UPDATE bank_feed_txns SET
        status = 'covered', cover_reason = 'schwab_internal_transfer',
        review_flag = NULL, review_detail = NULL, resolved_at = now(), updated_at = now()
      WHERE id = r.id;
      RETURN 'ignored_transfer';
    END IF;

    v_rule := CASE WHEN r.amount < 0 AND r.name ~* 'atm\s+(fee\s+)?rebate' THEN 'schwab_atm_fee_rebate'
                   WHEN r.amount < 0 AND r.name ~* 'interest\s+paid' THEN 'schwab_interest' END;
    IF v_rule IS NOT NULL THEN
      -- The rule decides category (and link); a description or note Claude sent is kept.
      -- (A note starting "Rebate for" is this rule's own from an earlier sync.)
      v_hints := coalesce(r.hints, '{}');
      v_note  := CASE WHEN r.hints->>'note' NOT LIKE 'Rebate for %' THEN r.hints->>'note' END;
      v_detail := (coalesce(r.review_detail, '{}') - 'rebate_for_txn_id' - 'rebate_for_feed_id')
                  || jsonb_build_object('recheck', true, 'rule', v_rule);
      IF v_rule = 'schwab_interest' THEN
        v_hints := jsonb_build_object('source', 'disciplan_rules', 'description', 'Schwab Interest Paid',
                                      'note', 'Schwab checking interest') || v_hints
                   || jsonb_build_object('confidence', 'high', 'category_id', 'income');
      ELSE
        v_target := bank_feed_schwab_rebate_target(r.id);
        v_hints := jsonb_build_object('source', 'disciplan_rules', 'description', 'Schwab ATM Fee Rebate') || v_hints
                   || jsonb_build_object('confidence', 'high', 'category_id', 'financial');
        IF v_target ? 'txn_id' THEN
          v_hints := v_hints || jsonb_build_object(
            'link', jsonb_build_object('txn_id', (v_target->>'txn_id')::bigint),
            'note', coalesce(v_note, 'Rebate for this month''s ATM withdrawals, linked to the largest one'));
          v_detail := v_detail || jsonb_build_object('rebate_for_txn_id', (v_target->>'txn_id')::bigint);
        ELSIF v_target ? 'feed_id' THEN
          v_hints := (v_hints - 'link') || jsonb_build_object(
            'note', coalesce(v_note, 'Rebate for this month''s ATM withdrawals. Import the largest withdrawal first so it can be linked'));
          v_detail := v_detail || jsonb_build_object('rebate_for_feed_id', (v_target->>'feed_id')::bigint);
        END IF;
      END IF;
      UPDATE bank_feed_txns SET hints = v_hints, review_detail = v_detail, updated_at = now()
      WHERE id = r.id AND (hints IS DISTINCT FROM v_hints OR review_detail IS DISTINCT FROM v_detail);
    END IF;
  END IF;

  RETURN NULL;
END $$;

-- ─── Function privileges ───────────────────────────────────────────────────
-- The app calls bank_feed_dismiss_fraud (and through it bank_feed_pair_fraud) as
-- the signed-in member; row-level security on bank_feed_txns still applies. The
-- rest runs inside ingest_bank_feed as the project owner.

REVOKE ALL ON FUNCTION disciplan.bank_feed_is_schwab_transfer(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION disciplan.bank_feed_schwab_rebate_target(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION disciplan.bank_feed_pair_fraud(bigint, bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION disciplan.bank_feed_dismiss_fraud(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION disciplan.bank_feed_is_schwab_transfer(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION disciplan.bank_feed_schwab_rebate_target(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION disciplan.bank_feed_pair_fraud(bigint, bigint) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION disciplan.bank_feed_dismiss_fraud(bigint) TO authenticated, service_role;
