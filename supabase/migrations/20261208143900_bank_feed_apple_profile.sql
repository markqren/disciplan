-- FEA-129: Apple Card bank feed. Adds the 'apple' statement profile to the
-- profiles Claude may map an account to (map_bank_account) and the list it is
-- shown (bank_feed_state). Bodies are otherwise unchanged from 20261207163000.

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
        'waiting_import', (SELECT count(*) FROM bank_feed_txns f WHERE f.account_map_id = a.id AND f.status = 'waiting'),
        'last_gap', (SELECT c.gap FROM bank_balance_checks c WHERE c.account_map_id = a.id ORDER BY c.created_at DESC, c.id DESC LIMIT 1),
        'seen', coalesce((SELECT jsonb_agg(f.external_txn_id ORDER BY f.date, f.id) FROM bank_feed_txns f
                          WHERE f.account_map_id = a.id AND f.date >= a.fetch_from), '[]'))
        ORDER BY a.payment_type)
      FROM acct a), '[]'),
    'account_labels', coalesce((
      SELECT jsonb_agg(jsonb_build_object('label', x.label, 'account_type', x.account_type) ORDER BY x.label)
      FROM accounts x WHERE x.owner = p_actor AND x.is_active), '[]'),
    'profiles', '["chase", "chase_checking", "amex", "bilt", "apple", "wells_fargo"]'::jsonb,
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
  p_source text DEFAULT 'plaid'
) RETURNS jsonb LANGUAGE plpgsql SET search_path = disciplan, public AS $$
DECLARE
  v_acct  accounts%ROWTYPE;
  v_kind  text;
  v_start date;
  v_row   bank_account_map%ROWTYPE;
BEGIN
  IF coalesce(p_external_account_id, '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'external_account_id is required');
  END IF;
  SELECT * INTO v_acct FROM accounts WHERE label = p_payment_type AND owner = p_owner LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false,
      'error', format('No account labeled %L for %s', p_payment_type, p_owner),
      'account_labels', (SELECT coalesce(jsonb_agg(label ORDER BY label), '[]') FROM accounts WHERE owner = p_owner AND is_active));
  END IF;
  IF p_profile NOT IN ('chase', 'chase_checking', 'amex', 'bilt', 'apple', 'wells_fargo') THEN
    RETURN jsonb_build_object('ok', false,
      'error', format('Unknown profile %L', p_profile),
      'profiles', '["chase", "chase_checking", "amex", "bilt", "apple", "wells_fargo"]'::jsonb);
  END IF;
  v_kind := CASE WHEN v_acct.account_type IN ('credit', 'liability') THEN 'liability' ELSE 'asset' END;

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

REVOKE ALL ON FUNCTION disciplan.bank_feed_state(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION disciplan.map_bank_account(text, text, text, text, text, text, text, text, text, text, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION disciplan.bank_feed_state(text) TO service_role;
GRANT EXECUTE ON FUNCTION disciplan.map_bank_account(text, text, text, text, text, text, text, text, text, text, date, text) TO service_role;
