-- Bank feed: follow an account across a Plaid relink.
--
-- Plaid gives every account (and every transaction) a new id when a bank is
-- relinked or a card is replaced. Until now map_bank_account only upserted on
-- (source, external_account_id), so the relinked account got a second active
-- mapping and its transactions were staged a second time under their new ids.
--
--   * bank_account_map.replaces_account_map_id links a mapping to the one it replaced.
--   * map_bank_account spots a relink (same owner + institution + mask + plaid_type,
--     or the explicit p_replaces_account_map_id for a replaced card whose mask
--     changed), retires the old mapping and carries its settings over.
--   * bank_feed_precover runs before bank_feed_autocover on every new row. For a
--     relinked account it covers transactions the old mapping (or the ledger)
--     already has as cover_reason = 'relink_repeat' instead of leaving them waiting.
--   * ingest results count these per account as relink_repeats.
--
-- Nothing here touches existing rows: the Chase Sapphire pair already on live
-- (old ••7483, new ••8072) is linked by calling map_bank_account with
-- p_replaces_account_map_id once this is applied.

ALTER TABLE disciplan.bank_account_map
  ADD COLUMN IF NOT EXISTS replaces_account_map_id BIGINT REFERENCES disciplan.bank_account_map(id);

-- ─── Helpers ───────────────────────────────────────────────────────────────

-- The statement profiles an account may be mapped to. One list for
-- map_bank_account and bank_feed_state (it was hard-coded in both).
CREATE OR REPLACE FUNCTION disciplan.bank_feed_profiles()
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT '["chase", "chase_checking", "amex", "bilt", "apple", "wells_fargo"]'::jsonb
$$;

-- Loose "same merchant" test for two bank strings: letters only, and the shorter
-- one (its first 10 letters) appears in the longer one. Store numbers, dates and
-- punctuation don't count. Blank or very short names never match.
CREATE OR REPLACE FUNCTION disciplan.bank_feed_names_similar(p_a text, p_b text)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  WITH k AS (
    SELECT regexp_replace(upper(coalesce(p_a, '')), '[^A-Z]', '', 'g') AS a,
           regexp_replace(upper(coalesce(p_b, '')), '[^A-Z]', '', 'g') AS b
  )
  SELECT length(a) >= 3 AND length(b) >= 3
     AND CASE WHEN length(a) <= length(b) THEN strpos(b, left(a, 10)) > 0
              ELSE strpos(a, left(b, 10)) > 0 END
  FROM k
$$;

-- ─── bank_feed_precover ────────────────────────────────────────────────────
-- Runs on a waiting row before bank_feed_autocover. Returns the outcome when it
-- settles the row itself, or NULL to let autocover decide.
--
-- Relink repeat: on a mapping that replaced another one, a transaction dated on
-- or before the old mapping's last sync is a repeat when the same payment_type
-- already has it (same amount, date within 2 days, similar name), either as a
-- staged row from before the relink or as a ledger row. Each earlier row absorbs
-- one repeat, so two identical purchases stay two.
CREATE OR REPLACE FUNCTION disciplan.bank_feed_precover(p_feed_id bigint)
RETURNS text LANGUAGE plpgsql SET search_path = disciplan, public AS $$
DECLARE
  r         bank_feed_txns%ROWTYPE;
  m         bank_account_map%ROWTYPE;
  v_old     bank_account_map%ROWTYPE;
  v_feed    bigint;
  v_feed_tx bigint;
  v_txn     bigint;
BEGIN
  SELECT * INTO r FROM bank_feed_txns WHERE id = p_feed_id FOR UPDATE;
  IF NOT FOUND OR r.status <> 'waiting' THEN RETURN NULL; END IF;
  SELECT * INTO m FROM bank_account_map WHERE id = r.account_map_id;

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

  RETURN NULL;
END $$;

-- ─── map_bank_account ──────────────────────────────────────────────────────
-- New 13th parameter, so the 12-argument version is dropped (a second overload
-- would make the existing 12-argument calls ambiguous).

DROP FUNCTION IF EXISTS disciplan.map_bank_account(text, text, text, text, text, text, text, text, text, text, date, text);

CREATE OR REPLACE FUNCTION disciplan.map_bank_account(
  p_external_account_id text,
  p_institution text,
  p_name text,
  p_official_name text,
  p_mask text,
  p_plaid_type text,
  p_plaid_subtype text,
  p_payment_type text,
  p_profile text,
  p_owner text DEFAULT 'mark',
  p_feed_start_date date DEFAULT NULL,
  p_source text DEFAULT 'plaid',
  p_replaces_account_map_id bigint DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SET search_path = disciplan, public AS $$
DECLARE
  v_acct   accounts%ROWTYPE;
  v_kind   text;
  v_start  date;
  v_row    bank_account_map%ROWTYPE;
  v_old    bank_account_map%ROWTYPE;
  v_exists boolean;
  v_n      int;
  w        bank_feed_txns%ROWTYPE;
  v_dup    bigint;
  v_moved  int := 0;
  v_repeat int := 0;
BEGIN
  IF coalesce(p_external_account_id, '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'external_account_id is required');
  END IF;

  SELECT * INTO v_row FROM bank_account_map
  WHERE source = p_source AND external_account_id = p_external_account_id;
  v_exists := FOUND;

  -- Which mapping, if any, does this one replace?
  IF p_replaces_account_map_id IS NOT NULL THEN
    SELECT * INTO v_old FROM bank_account_map WHERE id = p_replaces_account_map_id;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false,
        'error', format('No bank account mapping with id %s', p_replaces_account_map_id));
    END IF;
    IF v_old.owner <> p_owner THEN
      RETURN jsonb_build_object('ok', false,
        'error', format('Mapping %s belongs to %s, not %s', v_old.id, v_old.owner, p_owner));
    END IF;
    IF v_exists AND v_old.id = v_row.id THEN
      RETURN jsonb_build_object('ok', false, 'error', 'A mapping cannot replace itself');
    END IF;
  ELSIF NOT v_exists THEN
    SELECT count(*) INTO v_n FROM bank_account_map x
    WHERE x.is_active AND x.source = p_source AND x.owner = p_owner
      AND coalesce(p_mask, '') <> '' AND x.mask = p_mask
      AND coalesce(p_institution, '') <> '' AND lower(x.institution) = lower(p_institution)
      AND x.plaid_type IS NOT DISTINCT FROM p_plaid_type;
    IF v_n > 1 THEN
      RETURN jsonb_build_object('ok', false,
        'error', 'More than one active mapping has this institution, mask and type; pass p_replaces_account_map_id',
        'candidates', (SELECT jsonb_agg(jsonb_build_object('account_map_id', x.id, 'payment_type', x.payment_type,
                                                           'name', x.name, 'mask', x.mask) ORDER BY x.id)
                       FROM bank_account_map x
                       WHERE x.is_active AND x.source = p_source AND x.owner = p_owner AND x.mask = p_mask
                         AND lower(x.institution) = lower(p_institution)
                         AND x.plaid_type IS NOT DISTINCT FROM p_plaid_type));
    ELSIF v_n = 1 THEN
      SELECT * INTO v_old FROM bank_account_map x
      WHERE x.is_active AND x.source = p_source AND x.owner = p_owner AND x.mask = p_mask
        AND lower(x.institution) = lower(p_institution)
        AND x.plaid_type IS NOT DISTINCT FROM p_plaid_type;
    END IF;
  END IF;

  -- ── Relink: retire the old mapping, carry its settings to the new one ──
  IF v_old.id IS NOT NULL THEN
    -- Feed start = the day of the old mapping's last sync (not its original
    -- start): everything before that was already fed in under the old ids.
    v_start := coalesce(p_feed_start_date,
                        CASE WHEN v_exists THEN v_row.feed_start_date END,
                        (v_old.last_ingest_at AT TIME ZONE 'America/Los_Angeles')::date,
                        v_old.feed_start_date);

    UPDATE bank_account_map SET is_active = false, updated_at = now() WHERE id = v_old.id;

    IF v_exists THEN
      UPDATE bank_account_map SET
        institution = coalesce(p_institution, institution), name = coalesce(p_name, name),
        official_name = coalesce(p_official_name, official_name), mask = coalesce(p_mask, mask),
        plaid_type = coalesce(p_plaid_type, plaid_type), plaid_subtype = coalesce(p_plaid_subtype, plaid_subtype),
        payment_type = v_old.payment_type, profile = v_old.profile, balance_kind = v_old.balance_kind,
        household_id = v_old.household_id, feed_start_date = v_start,
        replaces_account_map_id = v_old.id, is_active = true, updated_at = now()
      WHERE id = v_row.id
      RETURNING * INTO v_row;
    ELSE
      INSERT INTO bank_account_map (source, external_account_id, institution, name, official_name, mask,
        plaid_type, plaid_subtype, payment_type, owner, household_id, profile, balance_kind,
        feed_start_date, replaces_account_map_id)
      VALUES (p_source, p_external_account_id, p_institution, p_name, p_official_name, p_mask,
        p_plaid_type, p_plaid_subtype, v_old.payment_type, v_old.owner, v_old.household_id,
        v_old.profile, v_old.balance_kind, v_start, v_old.id)
      RETURNING * INTO v_row;
    END IF;

    -- Rows still waiting on the old mapping would be stranded (the app lists
    -- active mappings only), so they move to the new one. If the new mapping
    -- already staged the same transaction under its new id, the old copy is
    -- covered as a repeat instead of showing twice.
    FOR w IN SELECT * FROM bank_feed_txns
             WHERE account_map_id = v_old.id AND status = 'waiting' ORDER BY date, id FOR UPDATE LOOP
      SELECT n.id INTO v_dup
      FROM bank_feed_txns n
      WHERE n.account_map_id = v_row.id AND n.amount = w.amount AND abs(n.date - w.date) <= 2
        AND NOT coalesce(n.review_detail, '{}') ? 'relinked_from_account_map_id'
        AND (bank_feed_names_similar(n.name, w.name)
             OR bank_feed_names_similar(n.merchant_name, w.merchant_name))
        AND NOT EXISTS (
          SELECT 1 FROM bank_feed_txns c
          WHERE c.account_map_id = v_old.id AND c.cover_reason = 'relink_repeat'
            AND (c.review_detail->>'repeat_of_feed_id')::bigint = n.id)
      ORDER BY abs(n.date - w.date), n.id
      LIMIT 1;
      IF v_dup IS NOT NULL THEN
        UPDATE bank_feed_txns SET
          status = 'covered', cover_reason = 'relink_repeat',
          txn_id = (SELECT n.txn_id FROM bank_feed_txns n WHERE n.id = v_dup),
          review_flag = NULL, review_detail = jsonb_build_object('repeat_of_feed_id', v_dup),
          resolved_at = now(), updated_at = now()
        WHERE id = w.id;
        v_repeat := v_repeat + 1;
      ELSE
        UPDATE bank_feed_txns SET
          account_map_id = v_row.id,
          review_detail = coalesce(review_detail, '{}') || jsonb_build_object('relinked_from_account_map_id', v_old.id),
          updated_at = now()
        WHERE id = w.id;
        v_moved := v_moved + 1;
      END IF;
    END LOOP;

    RETURN jsonb_build_object('ok', true, 'account', to_jsonb(v_row), 'relinked_from', v_old.id,
                              'waiting_moved', v_moved, 'waiting_repeats', v_repeat);
  END IF;

  -- ── New account, or an update to an existing mapping (as before) ──
  SELECT * INTO v_acct FROM accounts WHERE label = p_payment_type AND owner = p_owner LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false,
      'error', format('No account labeled %L for %s', p_payment_type, p_owner),
      'account_labels', (SELECT coalesce(jsonb_agg(label ORDER BY label), '[]') FROM accounts WHERE owner = p_owner AND is_active));
  END IF;
  IF NOT bank_feed_profiles() ? p_profile THEN
    RETURN jsonb_build_object('ok', false,
      'error', format('Unknown profile %L', p_profile),
      'profiles', bank_feed_profiles());
  END IF;
  -- A checking or savings account is an asset whatever its Disciplan account type.
  v_kind := CASE WHEN p_plaid_type = 'depository' OR p_plaid_subtype IN ('checking', 'savings') THEN 'asset'
                 WHEN v_acct.account_type IN ('credit', 'liability') THEN 'liability'
                 ELSE 'asset' END;

  -- Start near the newest ledger row so the first sync overlaps the ledger a little,
  -- but never more than 30 days back (a dormant card must not trigger a backfill).
  v_start := coalesce(p_feed_start_date, greatest(
    (SELECT max(date) FROM transactions WHERE payment_type = p_payment_type AND owner = p_owner) - 14,
    bank_feed_today() - 30));

  INSERT INTO bank_account_map (source, external_account_id, institution, name, official_name, mask,
    plaid_type, plaid_subtype, payment_type, owner, household_id, profile, balance_kind, feed_start_date)
  VALUES (p_source, p_external_account_id, p_institution, p_name, p_official_name, p_mask,
    p_plaid_type, p_plaid_subtype, p_payment_type, p_owner, coalesce(v_acct.household_id, 1),
    p_profile, v_kind, v_start)
  ON CONFLICT (source, external_account_id) DO UPDATE SET
    institution = EXCLUDED.institution, name = EXCLUDED.name, official_name = EXCLUDED.official_name,
    mask = EXCLUDED.mask, plaid_type = EXCLUDED.plaid_type, plaid_subtype = EXCLUDED.plaid_subtype,
    payment_type = EXCLUDED.payment_type, owner = EXCLUDED.owner, household_id = EXCLUDED.household_id,
    profile = EXCLUDED.profile, balance_kind = EXCLUDED.balance_kind,
    feed_start_date = coalesce(p_feed_start_date, bank_account_map.feed_start_date),
    is_active = true, updated_at = now()
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('ok', true, 'account', to_jsonb(v_row));
END $$;

-- ─── bank_feed_state ───────────────────────────────────────────────────────
-- Active mappings only (a retired mapping must not be synced again). Each
-- account now says which mapping it replaced; the profile list comes from
-- bank_feed_profiles(). Otherwise unchanged from 20261208143900.

CREATE OR REPLACE FUNCTION disciplan.bank_feed_state(p_actor text DEFAULT 'mark')
RETURNS jsonb LANGUAGE sql STABLE SET search_path = disciplan, public AS $$
  WITH acct AS (
    SELECT m.*,
      CASE WHEN m.last_ingest_at IS NULL THEN m.feed_start_date
           ELSE greatest(m.feed_start_date,
                         (m.last_ingest_at AT TIME ZONE 'America/Los_Angeles')::date - 7) END AS fetch_from
    FROM bank_account_map m
    WHERE m.owner = p_actor AND m.is_active
  )
  SELECT jsonb_build_object(
    'today', bank_feed_today(),
    'accounts', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'account_map_id', a.id, 'external_account_id', a.external_account_id,
        'institution', a.institution, 'name', a.name, 'mask', a.mask,
        'payment_type', a.payment_type, 'profile', a.profile, 'balance_kind', a.balance_kind,
        'feed_start_date', a.feed_start_date, 'fetch_from', a.fetch_from,
        'last_run_at', a.last_ingest_at,
        'replaces_account_map_id', a.replaces_account_map_id,
        'waiting_import', (SELECT count(*) FROM bank_feed_txns f WHERE f.account_map_id = a.id AND f.status = 'waiting'),
        'last_gap', (SELECT c.gap FROM bank_balance_checks c WHERE c.account_map_id = a.id ORDER BY c.created_at DESC, c.id DESC LIMIT 1),
        'seen', coalesce((SELECT jsonb_agg(f.external_txn_id ORDER BY f.date, f.id) FROM bank_feed_txns f
                          WHERE f.account_map_id = a.id AND f.date >= a.fetch_from), '[]'))
        ORDER BY a.payment_type)
      FROM acct a), '[]'),
    'account_labels', coalesce((
      SELECT jsonb_agg(jsonb_build_object('label', x.label, 'account_type', x.account_type) ORDER BY x.label)
      FROM accounts x WHERE x.owner = p_actor AND x.is_active), '[]'),
    'profiles', bank_feed_profiles(),
    'tags', coalesce((
      SELECT jsonb_agg(jsonb_build_object('name', g.name, 'start_date', g.start_date,
                                          'end_date', g.end_date, 'tag_type', g.tag_type)
                       ORDER BY g.start_date DESC NULLS LAST)
      FROM tags g
      WHERE (g.owner = p_actor OR g.owner IS NULL)
        AND (g.end_date IS NULL OR g.end_date >= bank_feed_today() - 90)), '[]'),
    'rules', coalesce((
      SELECT jsonb_agg(r.rule_text ORDER BY r.id) FROM ai_rules r
      WHERE r.is_active AND (r.owner = p_actor OR r.owner IS NULL)), '[]'),
    'categories', coalesce((SELECT jsonb_agg(c.id ORDER BY c.display_order, c.id) FROM categories c), '[]'))
$$;

-- ─── bank_feed_apply ───────────────────────────────────────────────────────
-- Same body as 20261213230000 with three changes: bank_feed_precover runs before
-- bank_feed_autocover, rows a pre-cover rule marked review_detail.recheck are
-- looked at again on every sync, and each account's result counts
-- relink_repeats (plus ignored_transfers and fraud_reversals, which stay 0
-- until the rules that produce them exist).

CREATE OR REPLACE FUNCTION disciplan.bank_feed_apply(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'disciplan', 'public'
AS $function$
DECLARE
  v_source     text := coalesce(nullif(p_payload->>'source', ''), 'plaid_claude');
  v_map_source text := coalesce(nullif(p_payload->>'map_source', ''), 'plaid');
  v_run_id     bigint;
  a            jsonb;
  t            jsonb;
  m            bank_account_map%ROWTYPE;
  v_ext_acct   text;
  v_first_run  boolean;
  v_date       date;
  v_auth       date;
  v_amount     numeric(12,2);
  v_hash       text;
  v_hints      jsonb;
  v_keep_hints jsonb;
  v_new        jsonb;
  v_rm         jsonb;
  v_rm_id      text;
  v_row        bank_feed_txns%ROWTYPE;
  v_id         bigint;
  v_new_ids    bigint[];
  v_outcome    text;
  v_accounts   jsonb := '[]';
  v_unmapped   jsonb := '[]';
  v_alerts     jsonb := '[]';
  v_skip_pend  int := 0;
  v_skip_early int := 0;
  n_new int; n_upd int; n_same int; n_cover int; n_dup int; n_card int; n_hints int;
  n_corr int; n_rm int; n_rm_unknown int;
  n_relink int; n_xfer int; n_fraud int;
  v_cur numeric; v_avail numeric; v_limit numeric; v_equiv numeric;
  v_ledger numeric; v_unimp numeric; v_gap numeric; v_bstatus text;
  v_check_id bigint; v_last_diff timestamptz; v_since timestamptz;
  v_min_date date; v_max_date date;
BEGIN
  SELECT min(bank_feed_try_date(x->>'date')), max(bank_feed_try_date(x->>'date'))
    INTO v_min_date, v_max_date
  FROM jsonb_array_elements(p_payload->'accounts') acc,
       jsonb_array_elements(coalesce(acc->'transactions', '[]')) x;

  INSERT INTO bank_sync_runs (source, actor, window_start, window_end, accounts, context, payload_hash)
  VALUES (v_source, coalesce(p_payload->>'actor', 'mark'),
          coalesce(bank_feed_try_date(p_payload#>>'{window,start}'), v_min_date),
          coalesce(bank_feed_try_date(p_payload#>>'{window,end}'), v_max_date),
          (SELECT jsonb_agg(acc - 'transactions') FROM jsonb_array_elements(p_payload->'accounts') acc),
          p_payload->'context', md5(p_payload::text))
  RETURNING id INTO v_run_id;

  FOR a IN SELECT * FROM jsonb_array_elements(p_payload->'accounts') LOOP
    v_ext_acct := coalesce(a->>'account_id', a->>'external_account_id');
    SELECT * INTO m FROM bank_account_map
    WHERE source = v_map_source AND external_account_id = v_ext_acct AND is_active;
    IF NOT FOUND THEN
      v_unmapped := v_unmapped || jsonb_build_object(
        'account_id', v_ext_acct, 'institution', a->>'institution', 'name', a->>'name',
        'mask', a->>'mask', 'type', a->>'type', 'subtype', a->>'subtype',
        'transactions', jsonb_array_length(coalesce(a->'transactions', '[]')),
        'remap_suggestion', (
          SELECT jsonb_build_object('account_map_id', x.id, 'payment_type', x.payment_type,
                                    'old_external_account_id', x.external_account_id)
          FROM bank_account_map x
          WHERE x.mask IS NOT DISTINCT FROM a->>'mask'
            AND lower(coalesce(x.institution, '')) = lower(coalesce(a->>'institution', ''))
            AND x.plaid_subtype IS NOT DISTINCT FROM a->>'subtype'
          ORDER BY x.is_active DESC, x.id LIMIT 1));
      CONTINUE;
    END IF;

    v_first_run := NOT EXISTS (SELECT 1 FROM bank_feed_txns WHERE account_map_id = m.id);
    n_new := 0; n_upd := 0; n_same := 0; n_cover := 0; n_dup := 0; n_card := 0; n_hints := 0;
    n_corr := 0; n_rm := 0; n_rm_unknown := 0;
    n_relink := 0; n_xfer := 0; n_fraud := 0;
    v_new_ids := '{}';

    FOR t IN SELECT * FROM jsonb_array_elements(coalesce(a->'transactions', '[]')) LOOP
      IF coalesce((t->>'pending')::boolean, false) THEN v_skip_pend := v_skip_pend + 1; CONTINUE; END IF;
      v_date := bank_feed_try_date(t->>'date');
      IF v_date < m.feed_start_date THEN v_skip_early := v_skip_early + 1; CONTINUE; END IF;
      v_auth   := bank_feed_try_date(t->>'authorized_date');
      v_amount := bank_feed_try_numeric(t->'amount');
      v_hints  := CASE WHEN jsonb_typeof(t->'hints') = 'object' AND t->'hints' <> '{}' THEN t->'hints' END;
      IF v_hints IS NOT NULL THEN n_hints := n_hints + 1; END IF;
      v_hash := md5(concat_ws('|', v_date, v_auth, v_amount, t->>'name', t->>'merchant_name'));

      INSERT INTO bank_feed_txns (
        source, external_txn_id, account_map_id, payment_type, owner, household_id,
        date, authorized_date, amount, iso_currency, name, merchant_name,
        pfc_primary, pfc_detailed, payment_channel, location, content_hash, raw, hints,
        first_seen_run, last_seen_run)
      VALUES (
        v_source, t->>'transaction_id', m.id, m.payment_type, m.owner, m.household_id,
        v_date, v_auth, v_amount, coalesce(t->>'iso_currency_code', t->>'iso_currency'),
        t->>'name', t->>'merchant_name',
        coalesce(t#>>'{personal_finance_category,primary}', t->>'pfc_primary'),
        coalesce(t#>>'{personal_finance_category,detailed}', t->>'pfc_detailed'),
        t->>'payment_channel', t->'location', v_hash, t - 'hints', v_hints, v_run_id, v_run_id)
      ON CONFLICT (source, external_txn_id) DO NOTHING
      RETURNING id INTO v_id;

      IF v_id IS NOT NULL THEN
        n_new := n_new + 1;
        v_new_ids := v_new_ids || v_id;
        CONTINUE;
      END IF;

      SELECT * INTO v_row FROM bank_feed_txns
      WHERE source = v_source AND external_txn_id = t->>'transaction_id' FOR UPDATE;
      v_keep_hints := CASE WHEN t ? 'hints' THEN v_hints ELSE v_row.hints END;

      IF v_row.status = 'waiting'
         AND (v_row.content_hash <> v_hash OR v_row.hints IS DISTINCT FROM v_keep_hints) THEN
        UPDATE bank_feed_txns SET
          date = v_date, authorized_date = v_auth, amount = v_amount,
          iso_currency = coalesce(t->>'iso_currency_code', t->>'iso_currency'),
          name = t->>'name', merchant_name = t->>'merchant_name',
          pfc_primary = coalesce(t#>>'{personal_finance_category,primary}', t->>'pfc_primary'),
          pfc_detailed = coalesce(t#>>'{personal_finance_category,detailed}', t->>'pfc_detailed'),
          payment_channel = t->>'payment_channel', location = t->'location',
          content_hash = v_hash, raw = t - 'hints', hints = v_keep_hints,
          ai_result = CASE WHEN v_row.hints IS DISTINCT FROM v_keep_hints THEN NULL ELSE ai_result END,
          last_seen_run = v_run_id, last_seen_at = now(), updated_at = now()
        WHERE id = v_row.id;
        n_upd := n_upd + 1;
      ELSIF v_row.status IN ('imported','covered')
         AND (v_row.date IS DISTINCT FROM v_date OR v_row.authorized_date IS DISTINCT FROM v_auth
              OR v_row.amount IS DISTINCT FROM v_amount) THEN
        v_new := jsonb_build_object('date', v_date, 'authorized_date', v_auth, 'amount', v_amount,
                                    'name', t->>'name', 'merchant_name', t->>'merchant_name',
                                    'hash', v_hash, 'raw', t - 'hints');
        IF bank_feed_open_correction(v_row, 'changed', v_new, v_run_id) THEN n_corr := n_corr + 1; END IF;
        UPDATE bank_feed_txns SET last_seen_run = v_run_id, last_seen_at = now() WHERE id = v_row.id;
      ELSE
        -- Back to what the ledger was built from: a pending "changed" correction is moot.
        IF v_row.status IN ('imported','covered') THEN
          UPDATE bank_feed_corrections SET status = 'superseded', resolved_at = now(), updated_at = now(), last_run = v_run_id
           WHERE feed_txn_id = v_row.id AND status = 'open' AND kind = 'changed';
        END IF;
        UPDATE bank_feed_txns SET last_seen_run = v_run_id, last_seen_at = now() WHERE id = v_row.id;
        n_same := n_same + 1;
      END IF;
    END LOOP;

    -- Retractions: "removed": ["txn_id", ...] or [{"transaction_id": "..."}].
    FOR v_rm IN SELECT * FROM jsonb_array_elements(coalesce(a->'removed', '[]')) LOOP
      v_rm_id := CASE WHEN jsonb_typeof(v_rm) = 'string' THEN v_rm #>> '{}' ELSE v_rm->>'transaction_id' END;
      SELECT * INTO v_row FROM bank_feed_txns
       WHERE source = v_source AND external_txn_id = v_rm_id AND account_map_id = m.id FOR UPDATE;
      IF NOT FOUND THEN
        n_rm_unknown := n_rm_unknown + 1;
      ELSIF v_row.status = 'waiting' THEN
        UPDATE bank_feed_txns SET status = 'dismissed', dismissed_at = now(), review_flag = NULL,
               review_detail = coalesce(review_detail, '{}') || jsonb_build_object('removed_by_sender_run', v_run_id),
               last_seen_run = v_run_id, last_seen_at = now(), updated_at = now()
         WHERE id = v_row.id;
        n_rm := n_rm + 1;
      ELSIF v_row.status IN ('imported','covered') THEN
        IF bank_feed_open_correction(v_row, 'removed', NULL, v_run_id) THEN n_corr := n_corr + 1; END IF;
      END IF;
    END LOOP;

    -- New rows, oldest first, plus card payments still waiting for their card-side
    -- import and rows a pre-cover rule asked to see again (review_detail.recheck).
    -- bank_feed_precover settles a row on its own (relink repeat, ...) or returns
    -- NULL to hand it to the usual autocover.
    FOR v_id IN
      SELECT id FROM bank_feed_txns
      WHERE id = ANY(v_new_ids)
         OR (account_map_id = m.id AND status = 'waiting'
             AND (review_flag = 'waiting_card_import' OR coalesce(review_detail, '{}') ? 'recheck'))
      ORDER BY date, id
    LOOP
      v_outcome := bank_feed_precover(v_id);
      IF v_outcome IS NULL THEN v_outcome := bank_feed_autocover(v_id, v_first_run); END IF;
      IF v_outcome = 'covered' THEN n_cover := n_cover + 1;
      ELSIF v_outcome = 'relink_repeat' THEN n_relink := n_relink + 1;
      ELSIF v_outcome = 'ignored_transfer' THEN n_xfer := n_xfer + 1;
      ELSIF v_outcome = 'fraud_reversal' THEN n_fraud := n_fraud + 1;
      END IF;
    END LOOP;
    SELECT count(*) FILTER (WHERE review_flag = 'possible_duplicate'),
           count(*) FILTER (WHERE review_flag = 'waiting_card_import')
      INTO n_dup, n_card
    FROM bank_feed_txns WHERE account_map_id = m.id AND status = 'waiting';

    -- Balance check (§8.1). Plaid `current` excludes pending for these accounts.
    v_cur   := bank_feed_try_numeric(a#>'{balances,current}');
    v_avail := bank_feed_try_numeric(a#>'{balances,available}');
    v_limit := bank_feed_try_numeric(a#>'{balances,limit}');
    SELECT -coalesce(sum(amount_usd), 0) INTO v_ledger
      FROM transactions WHERE payment_type = m.payment_type AND owner = m.owner;
    SELECT -coalesce(sum(amount), 0) INTO v_unimp
      FROM bank_feed_txns WHERE account_map_id = m.id AND status = 'waiting';
    IF m.balance_kind = 'asset' THEN v_equiv := coalesce(v_cur, v_avail);
    ELSE v_equiv := -v_cur; END IF;
    IF v_equiv IS NULL THEN
      v_gap := NULL; v_bstatus := 'no_balance';
    ELSE
      v_gap := v_equiv - (v_ledger + v_unimp);
      v_bstatus := CASE WHEN abs(v_gap) < 0.01 THEN 'ok' ELSE 'mismatch' END;
    END IF;
    INSERT INTO bank_balance_checks (run_id, account_map_id, payment_type, owner, household_id, as_of,
      bank_current, bank_available, bank_limit, bank_equiv, ledger_balance, unimported_impact, gap, status)
    VALUES (v_run_id, m.id, m.payment_type, m.owner, m.household_id,
      coalesce(bank_feed_try_ts(a#>>'{balances,as_of}'), now()),
      v_cur, v_avail, v_limit, v_equiv, v_ledger, v_unimp, v_gap, v_bstatus)
    RETURNING id INTO v_check_id;

    IF v_bstatus = 'mismatch' THEN
      SELECT max(created_at) INTO v_last_diff FROM bank_balance_checks
       WHERE account_map_id = m.id AND id <> v_check_id
         AND (gap IS NULL OR abs(gap - v_gap) >= 0.01);
      SELECT min(created_at) INTO v_since FROM bank_balance_checks
       WHERE account_map_id = m.id AND id <> v_check_id
         AND created_at > coalesce(v_last_diff, '-infinity'::timestamptz);
      v_alerts := v_alerts || to_jsonb(format('%s: gap $%s%s', m.payment_type, to_char(v_gap, 'FM999999990.00'),
        CASE WHEN v_since IS NOT NULL
             THEN ', unchanged since ' || to_char(v_since AT TIME ZONE 'America/Los_Angeles', 'Mon FMDD') ELSE '' END));
    END IF;

    UPDATE bank_account_map SET last_ingest_at = now(), updated_at = now() WHERE id = m.id;

    v_accounts := v_accounts || jsonb_build_object(
      'account_map_id', m.id, 'payment_type', m.payment_type, 'mask', m.mask,
      'new', n_new, 'updated', n_upd, 'unchanged', n_same,
      'auto_covered', n_cover, 'possible_duplicates', n_dup,
      'relink_repeats', n_relink, 'ignored_transfers', n_xfer, 'fraud_reversals', n_fraud,
      'corrections', n_corr, 'removed', n_rm, 'removed_not_found', n_rm_unknown,
      'open_corrections', (SELECT count(*) FROM bank_feed_corrections WHERE account_map_id = m.id AND status = 'open'),
      'flags', jsonb_build_object('waiting_card_import', n_card),
      'waiting_import', (SELECT count(*) FROM bank_feed_txns WHERE account_map_id = m.id AND status = 'waiting'),
      'hints_received', n_hints,
      'balance', jsonb_build_object('bank_equiv', v_equiv, 'ledger', v_ledger,
        'unimported_impact', v_unimp, 'gap', v_gap, 'status', v_bstatus));
  END LOOP;

  UPDATE bank_sync_runs SET finished_at = clock_timestamp(),
    summary = jsonb_build_object('accounts', v_accounts, 'unmapped_accounts', v_unmapped,
      'skipped', jsonb_build_object('before_feed_start', v_skip_early, 'pending', v_skip_pend),
      'alerts', v_alerts)
  WHERE id = v_run_id;

  RETURN jsonb_build_object('ok', true, 'run_id', v_run_id, 'accounts', v_accounts,
    'unmapped_accounts', v_unmapped,
    'skipped', jsonb_build_object('before_feed_start', v_skip_early, 'pending', v_skip_pend),
    'alerts', v_alerts);
END $function$;

-- ─── Function privileges ───────────────────────────────────────────────────
-- Same as the rest of the bank feed: Claude calls these as the project owner.

REVOKE ALL ON FUNCTION disciplan.map_bank_account(text, text, text, text, text, text, text, text, text, text, date, text, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION disciplan.bank_feed_precover(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION disciplan.bank_feed_profiles() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION disciplan.bank_feed_names_similar(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION disciplan.map_bank_account(text, text, text, text, text, text, text, text, text, text, date, text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION disciplan.bank_feed_precover(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION disciplan.bank_feed_profiles() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION disciplan.bank_feed_names_similar(text, text) TO authenticated, service_role;
