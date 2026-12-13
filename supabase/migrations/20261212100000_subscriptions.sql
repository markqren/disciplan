-- Subscriptions & recurring bills (FEA-130)
--
-- A subscription is a tracked recurring charge (Spotify, gym, phone bill). Each
-- transaction that is a charge of one carries subscription_id; is_subscription
-- stays in sync with it so older code paths (edit modal / entry checkbox, email
-- AI flag) keep working: ticking the box links the charge to the matching
-- subscription or creates one.
--
-- Detection (subscription_detect) groups an owner's charges by merchant key and
-- scores cadence + amount stability. subscription_scan turns high-confidence
-- groups into tracked subscriptions (linking their charges) and queues the rest
-- with status 'review' for a person to approve or reject.

-- ── Helpers ───────────────────────────────────────────────────────────────
-- Merchant key: lowercase, drop parentheticals, month names, years/digits,
-- processor prefixes and generic words ("subscription", "premium", "bill"),
-- keep the first two words. "Spotify Premium" / "Spotify (Nov 2026)" → "spotify".
CREATE OR REPLACE FUNCTION disciplan.subscription_key(p_desc text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(nullif(array_to_string((array_remove(regexp_split_to_array(btrim(
    regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
      lower(coalesce(p_desc,'')),
      '\([^)]*\)?', ' ', 'g'),
      '^\s*(sq \*|tst\* ?|clip mx\*|tcb\*|sp \*?|paypal \*|pp\*|apl\* ?|google \*)', '', 'g'),
      '\m(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)\M', ' ', 'g'),
      '\m(subscriptions?|sub|premium|membership|member|monthly|annual|yearly|bill|billing|charge|payment|renewal|plan|autopay|auto|recurring|fee|inc|llc|the|com|www|x\d*)\M', ' ', 'g'),
      '[^a-z&+ ]+', ' ', 'g'),
      '(^|\s)[&+](\s|$)', ' ', 'g')
  ), '\s+'), ''))[1:2], ' '), ''), lower(btrim(coalesce(p_desc,''))))
$$;

-- Display name: the description without its service-period suffix.
-- "Trainability Gym - Dec 2026" → "Trainability Gym"; "HBO Max (2026-2027)" → "HBO Max".
CREATE OR REPLACE FUNCTION disciplan.subscription_name(p_desc text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(nullif(btrim(regexp_replace(
    regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(p_desc,''),
      '\s*\([^)]*\)?\s*$', ''),
      '\s+(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)\.?([-– ]+\w+)?\s+(19|20)\d\d\s*$', '', 'i'),
      '\s*[-–]\s*(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)\M.*$', '', 'i'),
      '\s*[-–]?\s*(19|20)\d\d(\s*[-–/]\s*((19|20)?\d\d))?\s*$', ''),
    '\s*[-–:]+\s*$', '')
  ), ''), btrim(coalesce(p_desc,'')))
$$;

-- Fixed-price recurring bills (insurance, phone, internet, gym, cleaning) vs
-- subscriptions. Variable utilities (PG&E, water) are never tracked.
CREATE OR REPLACE FUNCTION disciplan.subscription_kind(p_desc text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN coalesce(p_desc,'') ~* '(insurance|\mlemonade\M|geico|progressive|allstate|state farm|at&t|\matt\M|verizon|t-mobile|tmobile|mint mobile|xfinity|comcast|astound|internet|\mmobile\M|\mphone\M|cleaning|cleaner|\mgym\M|fitness|yoga|therapy|lyra|pilates|pottery studio)'
          AND coalesce(p_desc,'') !~* '(inflight|in-flight|wifi|airline|baggage|upgrade|rental)'
    THEN 'bill' ELSE 'subscription' END
$$;

CREATE OR REPLACE FUNCTION disciplan.subscription_cadence(p_gap double precision)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_gap BETWEEN 6 AND 8     THEN 'weekly'
    WHEN p_gap BETWEEN 25 AND 35   THEN 'monthly'
    WHEN p_gap BETWEEN 55 AND 66   THEN 'bimonthly'
    WHEN p_gap BETWEEN 84 AND 98   THEN 'quarterly'
    WHEN p_gap BETWEEN 170 AND 195 THEN 'semiannual'
    WHEN p_gap BETWEEN 340 AND 390 THEN 'annual' END
$$;

CREATE OR REPLACE FUNCTION disciplan.subscription_interval(p_cadence text)
RETURNS interval LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_cadence
    WHEN 'weekly' THEN interval '7 days'    WHEN 'monthly' THEN interval '1 month'
    WHEN 'bimonthly' THEN interval '2 months' WHEN 'quarterly' THEN interval '3 months'
    WHEN 'semiannual' THEN interval '6 months' WHEN 'annual' THEN interval '1 year' END
$$;

-- Days after the last charge before an active subscription looks lapsed.
CREATE OR REPLACE FUNCTION disciplan.subscription_grace_days(p_cadence text)
RETURNS int LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_cadence
    WHEN 'weekly' THEN 14 WHEN 'monthly' THEN 45 WHEN 'bimonthly' THEN 90
    WHEN 'quarterly' THEN 130 WHEN 'semiannual' THEN 240 WHEN 'annual' THEN 420 ELSE 60 END
$$;

CREATE OR REPLACE FUNCTION disciplan.subscription_monthly_factor(p_cadence text)
RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_cadence
    WHEN 'weekly' THEN 52.0/12 WHEN 'monthly' THEN 1 WHEN 'bimonthly' THEN 0.5
    WHEN 'quarterly' THEN 1.0/3 WHEN 'semiannual' THEN 1.0/6 WHEN 'annual' THEN 1.0/12 ELSE 1 END
$$;

-- ── Table ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS disciplan.subscriptions (
  id            BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  owner         TEXT NOT NULL,
  household_id  BIGINT NOT NULL DEFAULT 1,
  name          TEXT NOT NULL,
  kind          TEXT NOT NULL DEFAULT 'subscription' CHECK (kind IN ('subscription','bill')),
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled','review','rejected')),
  cadence       TEXT CHECK (cadence IN ('weekly','monthly','bimonthly','quarterly','semiannual','annual')),
  match_keys    TEXT[] NOT NULL DEFAULT '{}',
  candidate_ids BIGINT[] NOT NULL DEFAULT '{}',
  category_id   TEXT,
  payment_type  TEXT,
  source        TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('auto','manual')),
  notes         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS subscriptions_owner_idx ON disciplan.subscriptions (owner, status);

GRANT SELECT, INSERT, UPDATE, DELETE ON disciplan.subscriptions TO authenticated;
GRANT ALL ON disciplan.subscriptions TO service_role;

ALTER TABLE disciplan.subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS subscriptions_select ON disciplan.subscriptions;
DROP POLICY IF EXISTS subscriptions_insert ON disciplan.subscriptions;
DROP POLICY IF EXISTS subscriptions_update ON disciplan.subscriptions;
DROP POLICY IF EXISTS subscriptions_delete ON disciplan.subscriptions;
CREATE POLICY subscriptions_select ON disciplan.subscriptions FOR SELECT TO authenticated USING (true);
CREATE POLICY subscriptions_insert ON disciplan.subscriptions FOR INSERT TO authenticated WITH CHECK (disciplan.can_write(owner, household_id));
CREATE POLICY subscriptions_update ON disciplan.subscriptions FOR UPDATE TO authenticated USING (disciplan.can_write(owner, household_id)) WITH CHECK (disciplan.can_write(owner, household_id));
CREATE POLICY subscriptions_delete ON disciplan.subscriptions FOR DELETE TO authenticated USING (disciplan.can_write(owner, household_id));

ALTER TABLE disciplan.transactions
  ADD COLUMN IF NOT EXISTS subscription_id BIGINT REFERENCES disciplan.subscriptions(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS transactions_subscription_idx ON disciplan.transactions (subscription_id) WHERE subscription_id IS NOT NULL;

-- ── Link trigger ──────────────────────────────────────────────────────────
-- New charges link to a tracked subscription with the same merchant key when
-- the amount is within -30%/+35% of its latest charge (so a $0.99 Apple plan
-- never swallows an $18 one). Ticking is_subscription links regardless of
-- amount, creating a subscription if none matches; unticking unlinks.
CREATE OR REPLACE FUNCTION disciplan.transactions_link_subscription()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_key text;
  v_id bigint;
  v_flag boolean := coalesce(NEW.is_subscription, false);
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.subscription_id IS DISTINCT FROM OLD.subscription_id THEN
      NEW.is_subscription := NEW.subscription_id IS NOT NULL;
      IF NEW.subscription_id IS NOT NULL THEN
        v_key := disciplan.subscription_key(NEW.description);
        UPDATE disciplan.subscriptions s
           SET match_keys = array_append(s.match_keys, v_key), updated_at = now()
         WHERE s.id = NEW.subscription_id AND NOT (v_key = ANY (s.match_keys));
      END IF;
      RETURN NEW;
    END IF;
    IF v_flag IS NOT DISTINCT FROM coalesce(OLD.is_subscription, false) THEN RETURN NEW; END IF;
    IF NOT v_flag THEN NEW.subscription_id := NULL; RETURN NEW; END IF;
  ELSE
    IF NEW.subscription_id IS NOT NULL THEN NEW.is_subscription := true; RETURN NEW; END IF;
    IF NOT v_flag AND (coalesce(NEW.amount_usd, 0) <= 0 OR coalesce(NEW.credit, '') <> '') THEN RETURN NEW; END IF;
  END IF;

  v_key := disciplan.subscription_key(NEW.description);
  SELECT s.id INTO v_id
    FROM disciplan.subscriptions s
    LEFT JOIN LATERAL (
      SELECT t.amount_usd FROM disciplan.transactions t
       WHERE t.subscription_id = s.id ORDER BY t.date DESC, t.id DESC LIMIT 1
    ) last ON true
   WHERE s.owner = NEW.owner
     AND s.status IN ('active','cancelled')
     AND v_key = ANY (s.match_keys)
     AND (v_flag OR last.amount_usd IS NULL
          OR NEW.amount_usd BETWEEN last.amount_usd * 0.7 AND last.amount_usd * 1.35)
   ORDER BY abs(NEW.amount_usd - coalesce(last.amount_usd, NEW.amount_usd)), (s.status = 'active') DESC, s.id
   LIMIT 1;

  IF v_id IS NULL AND v_flag THEN
    INSERT INTO disciplan.subscriptions (owner, household_id, name, kind, status, match_keys, category_id, payment_type, source)
    VALUES (NEW.owner, coalesce(NEW.household_id, 1), disciplan.subscription_name(NEW.description),
            disciplan.subscription_kind(NEW.description), 'active', ARRAY[v_key], NEW.category_id, NEW.payment_type, 'manual')
    RETURNING id INTO v_id;
  END IF;

  IF v_id IS NOT NULL THEN
    NEW.subscription_id := v_id;
    NEW.is_subscription := true;
    -- A fresh charge on a cancelled subscription means it was renewed.
    UPDATE disciplan.subscriptions SET status = 'active', updated_at = now()
     WHERE id = v_id AND status = 'cancelled' AND NEW.date >= current_date - 60;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS transactions_link_subscription ON disciplan.transactions;
CREATE TRIGGER transactions_link_subscription
  BEFORE INSERT OR UPDATE OF subscription_id, is_subscription ON disciplan.transactions
  FOR EACH ROW EXECUTE FUNCTION disciplan.transactions_link_subscription();

-- ── Detection ─────────────────────────────────────────────────────────────
-- Candidate recurring charges for one owner. Groups by merchant key (level A);
-- when that doesn't qualify, by merchant key + whole-dollar amount (level B) so
-- several plans on one merchant (Apple) split cleanly. Cadence comes from the
-- gap between charges, or from the service period when charges were entered on
-- irregular dates. tier 'auto' = confident, 'review' = ask a person.
CREATE OR REPLACE FUNCTION disciplan.subscription_detect(p_owner text)
RETURNS TABLE (
  match_key text, amount_bucket int, name text, kind text, tier text, status text, charge_count int,
  cadence text, renewal_amount numeric, prev_amount numeric, last_date date, next_renewal date,
  category_id text, payment_type text, sample_description text, signals text, txn_ids bigint[]
) LANGUAGE sql STABLE AS $$
WITH f AS (
  SELECT t.id, t.date, t.amount_usd::numeric amt, t.category_id, t.payment_type, t.description, t.service_days,
         disciplan.subscription_key(t.description) k,
         t.description ~* '(subscription|premium|membership|\mmonthly\M|annual plan|renewal|\mpro\M|substack|patreon)' kw,
         disciplan.subscription_kind(t.description) = 'bill' billish
    FROM disciplan.transactions t
   WHERE t.owner = p_owner AND t.amount_usd > 0 AND coalesce(t.credit,'') = ''
     AND t.category_id NOT IN ('income','investment','adjustment','rent','financial')
     AND t.description !~* '(\mpg&?e\M|electric|\mwater\M|sewer|garbage|recology|edison|\mrent\M)'
),
grp AS (
  SELECT 'A' lvl, -1 bucket, f.* FROM f
  UNION ALL
  SELECT 'B', round(f.amt)::int, f.* FROM f
),
d AS (
  SELECT lvl, k, bucket, date, sum(amt) amt,
         row_number() OVER (PARTITION BY lvl, k, bucket ORDER BY date DESC) rn
    FROM grp GROUP BY lvl, k, bucket, date
),
g AS (SELECT d.*, d.date - lead(d.date) OVER (PARTITION BY d.lvl, d.k, d.bucket ORDER BY d.date DESC) gap FROM d),
agg AS (
  SELECT lvl, k, bucket, count(*)::int n,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY gap) FILTER (WHERE rn <= 12 AND gap IS NOT NULL) med_gap,
         array_agg(gap) FILTER (WHERE rn <= 12 AND gap IS NOT NULL) gaps,
         coalesce(stddev_samp(amt) FILTER (WHERE rn <= 4) / nullif(avg(amt) FILTER (WHERE rn <= 4), 0), 0) cv,
         max(amt) FILTER (WHERE rn = 1) renewal, max(amt) FILTER (WHERE rn = 2) prev_amount, max(date) last_date
    FROM g GROUP BY lvl, k, bucket
),
meta AS (
  SELECT lvl, k, bucket,
         mode() WITHIN GROUP (ORDER BY grp.category_id) category_id,
         (array_agg(grp.payment_type ORDER BY grp.date DESC))[1] payment_type,
         (array_agg(grp.description ORDER BY grp.date DESC))[1] sample,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY grp.service_days) med_sd,
         bool_or(grp.kw) kw, bool_or(grp.billish) billish,
         array_agg(grp.id ORDER BY grp.date) ids
    FROM grp GROUP BY lvl, k, bucket
),
s AS (
  SELECT a.*, m.category_id, m.payment_type, m.sample, m.kw, m.billish, m.ids,
         coalesce(disciplan.subscription_cadence(a.med_gap), disciplan.subscription_cadence(m.med_sd)) cad,
         disciplan.subscription_cadence(a.med_gap) IS NULL AND disciplan.subscription_cadence(m.med_sd) IS NOT NULL by_service,
         coalesce((SELECT count(*) FILTER (WHERE x BETWEEN a.med_gap * 0.75 AND a.med_gap * 1.35)::numeric / nullif(count(*), 0)
                     FROM unnest(a.gaps) x), 0) reg,
         a.k ~ '(^| )(netflix|spotify|hulu|disney|prime|icloud|youtube|youtubetv|adobe|claude|anthropic|openai|chatgpt|netlify|github|dropbox|notion|audible|kindle|peacock|hbo|paramount|crunchyroll|duolingo|leetcode|coursera|masterclass|patreon|substack|furbo|saily|gmail|google one|uber one|dashpass|tomkins|nordvpn|nyt|strava|headspace|calm|splitwise|psn|playstation|xbox|nintendo|seats aero|betterme|rocket money|lovable|supersummary|cursor|vercel|supabase)( |$)' known,
         a.k ~ '^(united|delta|alaska|jetblue|southwest|american|air|viator|airbnb|uber|lyft|amazon|walmart|target|costco|ikea|rei|paypal|venmo|zelle)( |$)'
           AND a.k !~ '(prime|uber one|united financial)' generic,
         m.category_id IN ('groceries','restaurant','food','clothes','furniture','accommodation','home','personal','transportation') discretionary
    FROM agg a JOIN meta m USING (lvl, k, bucket)
),
t AS (
  SELECT s.*,
    CASE
      WHEN generic AND NOT known AND NOT kw THEN NULL
      WHEN discretionary AND NOT (known OR kw OR billish) THEN NULL
      WHEN cad IS NOT NULL AND n >= 3 AND (reg >= 0.6 OR by_service) AND cv <= 0.2
           AND (known OR kw OR billish OR category_id IN ('utilities','tech')) THEN 'auto'
      WHEN (known OR kw) AND cad IS NOT NULL AND n >= 2 AND cv <= 0.5 THEN 'auto'
      WHEN cad IS NOT NULL AND n >= 3 AND (reg >= 0.5 OR by_service) AND cv <= 0.35 THEN 'review'
      WHEN (known OR kw OR billish) AND n >= 2 AND cv <= 0.5 THEN 'review'
      WHEN known AND n >= 2 THEN 'review'
    END tier
  FROM s
),
pick AS (
  SELECT t.* FROM t WHERE lvl = 'A' AND tier = 'auto'
  UNION ALL
  SELECT t.* FROM t WHERE lvl = 'B' AND tier IS NOT NULL AND cad IS NOT NULL AND (n >= 3 OR known OR kw)
     AND NOT EXISTS (SELECT 1 FROM t a WHERE a.lvl = 'A' AND a.k = t.k AND a.tier = 'auto')
  UNION ALL
  SELECT t.* FROM t WHERE lvl = 'A' AND tier = 'review'
     AND NOT EXISTS (SELECT 1 FROM t b WHERE b.lvl = 'B' AND b.k = t.k AND b.tier IS NOT NULL AND b.cad IS NOT NULL
                       AND (b.n >= 3 OR b.known OR b.kw))
)
SELECT k, nullif(bucket, -1), disciplan.subscription_name(sample),
       CASE WHEN billish THEN 'bill' ELSE 'subscription' END, tier,
       CASE WHEN last_date + disciplan.subscription_grace_days(cad) >= current_date THEN 'active' ELSE 'cancelled' END,
       n, cad, renewal, prev_amount, last_date,
       (last_date + coalesce(disciplan.subscription_interval(cad), make_interval(days => coalesce(med_gap, 30)::int)))::date,
       category_id, payment_type, sample,
       concat_ws(',', CASE WHEN known THEN 'known' END, CASE WHEN kw THEN 'keyword' END,
                      CASE WHEN billish THEN 'bill' END, CASE WHEN by_service THEN 'service_period' END),
       ids
  FROM pick
$$;

-- Turn detection into tracked subscriptions. Confident groups become active
-- (or cancelled, if their charges stopped) with charges linked; the rest are
-- queued as 'review'. Groups whose charges already belong to a subscription
-- extend it instead; groups already queued or rejected are left alone.
CREATE OR REPLACE FUNCTION disciplan.subscription_scan(p_owner text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_hh bigint;
  c record;
  v_id bigint;
  v_existing bigint;
  v_n int;
  v_added int := 0; v_review int := 0; v_linked int := 0;
BEGIN
  SELECT household_id INTO v_hh FROM disciplan.profiles WHERE owner = p_owner LIMIT 1;
  IF v_hh IS NULL THEN RAISE EXCEPTION 'Unknown owner %', p_owner; END IF;
  IF NOT disciplan.can_write(p_owner, v_hh) THEN
    RAISE EXCEPTION 'Not allowed to scan subscriptions for %', p_owner USING ERRCODE = '42501';
  END IF;

  FOR c IN SELECT * FROM disciplan.subscription_detect(p_owner) d ORDER BY (d.tier = 'auto') DESC, d.last_date DESC LOOP
    IF EXISTS (SELECT 1 FROM disciplan.subscriptions s
                WHERE s.owner = p_owner AND s.status IN ('review','rejected') AND s.candidate_ids && c.txn_ids) THEN
      CONTINUE;
    END IF;

    SELECT t.subscription_id INTO v_existing
      FROM disciplan.transactions t
      JOIN disciplan.subscriptions s ON s.id = t.subscription_id AND s.status IN ('active','cancelled')
     WHERE t.id = ANY (c.txn_ids)
     GROUP BY t.subscription_id ORDER BY count(*) DESC LIMIT 1;

    IF v_existing IS NOT NULL THEN
      IF c.tier = 'auto' THEN
        UPDATE disciplan.transactions SET subscription_id = v_existing
         WHERE id = ANY (c.txn_ids) AND subscription_id IS NULL;
        GET DIAGNOSTICS v_n = ROW_COUNT; v_linked := v_linked + v_n;
      END IF;
      CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM disciplan.transactions t WHERE t.id = ANY (c.txn_ids) AND t.subscription_id IS NOT NULL) THEN
      CONTINUE;
    END IF;

    -- Old price points of a merchant that has stopped are one history, not
    -- separate plans: fold them into the cancelled subscription already made.
    IF c.tier = 'auto' AND c.status = 'cancelled' THEN
      SELECT s.id INTO v_existing FROM disciplan.subscriptions s
       WHERE s.owner = p_owner AND s.status = 'cancelled' AND c.match_key = ANY (s.match_keys)
       ORDER BY s.id LIMIT 1;
      IF v_existing IS NOT NULL THEN
        UPDATE disciplan.subscriptions SET candidate_ids = candidate_ids || c.txn_ids, updated_at = now() WHERE id = v_existing;
        UPDATE disciplan.transactions SET subscription_id = v_existing WHERE id = ANY (c.txn_ids) AND subscription_id IS NULL;
        GET DIAGNOSTICS v_n = ROW_COUNT; v_linked := v_linked + v_n;
        CONTINUE;
      END IF;
    END IF;

    INSERT INTO disciplan.subscriptions (owner, household_id, name, kind, status, cadence, match_keys,
                                         category_id, payment_type, source, candidate_ids)
    VALUES (p_owner, v_hh, c.name, c.kind, CASE WHEN c.tier = 'auto' THEN c.status ELSE 'review' END,
            c.cadence, ARRAY[c.match_key], c.category_id, c.payment_type, 'auto', c.txn_ids)
    RETURNING id INTO v_id;

    IF c.tier = 'auto' THEN
      UPDATE disciplan.transactions SET subscription_id = v_id WHERE id = ANY (c.txn_ids) AND subscription_id IS NULL;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      v_linked := v_linked + v_n; v_added := v_added + 1;
    ELSE
      v_review := v_review + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('owner', p_owner, 'added', v_added, 'review', v_review, 'linked', v_linked);
END $$;

-- approve | reject | cancel | reactivate | merge (into p_target).
CREATE OR REPLACE FUNCTION disciplan.subscription_action(p_id bigint, p_action text, p_target bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  s disciplan.subscriptions%ROWTYPE;
  v_last date;
  v_cad text;
  v_n int := 0;
BEGIN
  SELECT * INTO s FROM disciplan.subscriptions WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Subscription % not found', p_id; END IF;
  IF NOT disciplan.can_write(s.owner, s.household_id) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'approve' THEN
    UPDATE disciplan.transactions SET subscription_id = p_id
     WHERE id = ANY (s.candidate_ids) AND subscription_id IS NULL;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    SELECT max(date) INTO v_last FROM disciplan.transactions WHERE subscription_id = p_id;
    v_cad := s.cadence;
    UPDATE disciplan.subscriptions
       SET status = CASE WHEN v_last IS NULL OR v_last + disciplan.subscription_grace_days(v_cad) >= current_date
                         THEN 'active' ELSE 'cancelled' END,
           updated_at = now()
     WHERE id = p_id;
  ELSIF p_action = 'reject' THEN
    UPDATE disciplan.transactions SET subscription_id = NULL WHERE subscription_id = p_id;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    UPDATE disciplan.subscriptions SET status = 'rejected', updated_at = now() WHERE id = p_id;
  ELSIF p_action = 'cancel' THEN
    UPDATE disciplan.subscriptions SET status = 'cancelled', updated_at = now() WHERE id = p_id;
  ELSIF p_action = 'reactivate' THEN
    UPDATE disciplan.subscriptions SET status = 'active', updated_at = now() WHERE id = p_id;
  ELSIF p_action = 'merge' THEN
    IF p_target IS NULL OR p_target = p_id OR NOT EXISTS (
         SELECT 1 FROM disciplan.subscriptions WHERE id = p_target AND owner = s.owner AND status <> 'rejected') THEN
      RAISE EXCEPTION 'Pick another subscription of the same person to merge into';
    END IF;
    UPDATE disciplan.transactions SET subscription_id = p_target
     WHERE subscription_id = p_id OR (s.status = 'review' AND id = ANY (s.candidate_ids) AND subscription_id IS NULL);
    GET DIAGNOSTICS v_n = ROW_COUNT;
    UPDATE disciplan.subscriptions t
       SET match_keys = ARRAY(SELECT DISTINCT unnest(t.match_keys || s.match_keys)),
           candidate_ids = ARRAY(SELECT DISTINCT unnest(t.candidate_ids || s.candidate_ids)),
           updated_at = now()
     WHERE t.id = p_target;
    DELETE FROM disciplan.subscriptions WHERE id = p_id;
  ELSE
    RAISE EXCEPTION 'Unknown action %', p_action;
  END IF;
  RETURN jsonb_build_object('id', p_id, 'action', p_action, 'charges', v_n);
END $$;

-- ── Reads ─────────────────────────────────────────────────────────────────
-- Every non-rejected subscription in scope with stats from its charges (linked
-- charges; candidate charges for ones still in review). p_owner NULL = whole
-- household (Combined view).
CREATE OR REPLACE FUNCTION disciplan.get_subscriptions(p_owner text DEFAULT NULL, p_household_id bigint DEFAULT NULL)
RETURNS TABLE (
  id bigint, owner text, name text, kind text, status text, source text, cadence text,
  renewal_amount numeric, prev_amount numeric, monthly_amount numeric, charge_count int, total_spent numeric,
  first_charge date, last_charge date, next_renewal date, lapsed boolean,
  category_id text, payment_type text, sample_description text, notes text
) LANGUAGE sql STABLE AS $$
WITH subs AS (
  SELECT s.* FROM disciplan.subscriptions s
   WHERE s.status <> 'rejected'
     AND (p_owner IS NULL OR s.owner = p_owner)
     AND (p_household_id IS NULL OR s.household_id = p_household_id)
),
ch AS (
  SELECT s.id sid, t.id tid, t.date, t.amount_usd, t.description, t.service_days, t.payment_type
    FROM subs s JOIN disciplan.transactions t ON t.subscription_id = s.id
   WHERE s.status <> 'review'
  UNION ALL
  SELECT s.id, t.id, t.date, t.amount_usd, t.description, t.service_days, t.payment_type
    FROM subs s CROSS JOIN LATERAL unnest(s.candidate_ids) cid
    JOIN disciplan.transactions t ON t.id = cid
   WHERE s.status = 'review'
),
r AS (SELECT ch.*, row_number() OVER (PARTITION BY sid ORDER BY date DESC, tid DESC) rn FROM ch),
dd AS (
  SELECT sid, date, date - lag(date) OVER (PARTITION BY sid ORDER BY date) gap
    FROM (SELECT DISTINCT sid, date FROM ch) x
),
gaps AS (SELECT sid, percentile_cont(0.5) WITHIN GROUP (ORDER BY gap) med_gap FROM dd WHERE gap IS NOT NULL GROUP BY sid),
agg AS (
  SELECT sid, count(*)::int n, sum(amount_usd) total, min(date) first_d, max(date) last_d,
         max(amount_usd) FILTER (WHERE rn = 1) renewal,
         max(amount_usd) FILTER (WHERE rn = 2) prev,
         max(description) FILTER (WHERE rn = 1) sample,
         max(payment_type) FILTER (WHERE rn = 1) pt,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY service_days) med_sd
    FROM r GROUP BY sid
),
x AS (
  SELECT s.*, a.n, a.total, a.first_d, a.last_d, a.renewal, a.prev, a.sample, a.pt,
         coalesce(s.cadence, disciplan.subscription_cadence(g.med_gap), disciplan.subscription_cadence(a.med_sd)) cad
    FROM subs s LEFT JOIN agg a ON a.sid = s.id LEFT JOIN gaps g ON g.sid = s.id
)
SELECT x.id, x.owner, x.name, x.kind, x.status, x.source, x.cad,
       round(x.renewal, 2), round(x.prev, 2),
       round(x.renewal * disciplan.subscription_monthly_factor(x.cad), 2),
       coalesce(x.n, 0), round(coalesce(x.total, 0), 2), x.first_d, x.last_d,
       CASE WHEN x.status IN ('active','review') AND x.last_d IS NOT NULL AND x.cad IS NOT NULL
            THEN (x.last_d + disciplan.subscription_interval(x.cad))::date END,
       x.status = 'active' AND x.last_d IS NOT NULL AND current_date > x.last_d + disciplan.subscription_grace_days(x.cad),
       x.category_id, coalesce(x.pt, x.payment_type), x.sample, x.notes
  FROM x
 ORDER BY (x.status = 'review') DESC, (x.status = 'active') DESC, x.renewal * disciplan.subscription_monthly_factor(x.cad) DESC NULLS LAST
$$;

-- Accrual spend per month on tracked subscriptions/bills: daily_cost × days of
-- each charge's service period that fall in the month (same math as the IS).
CREATE OR REPLACE FUNCTION disciplan.get_subscription_monthly(
  p_owner text DEFAULT NULL, p_household_id bigint DEFAULT NULL, p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS TABLE (month date, kind text, amount numeric) LANGUAGE sql STABLE AS $$
WITH m AS (
  SELECT ms::date ms, (ms + interval '1 month - 1 day')::date me
    FROM generate_series(date_trunc('month', coalesce(p_from, (current_date - interval '11 months')::date)),
                         date_trunc('month', coalesce(p_to, current_date)), interval '1 month') ms
),
t AS (
  SELECT t.service_start, t.service_end, t.daily_cost, s.kind
    FROM disciplan.transactions t
    JOIN disciplan.subscriptions s ON s.id = t.subscription_id
   WHERE s.status IN ('active','cancelled')
     AND (p_owner IS NULL OR t.owner = p_owner)
     AND (p_household_id IS NULL OR t.household_id = p_household_id)
)
SELECT m.ms, t.kind,
       round(sum(t.daily_cost * (least(t.service_end, m.me) - greatest(t.service_start, m.ms) + 1))::numeric, 2)
  FROM m JOIN t ON t.service_start <= m.me AND t.service_end >= m.ms
 GROUP BY m.ms, t.kind
 ORDER BY m.ms, t.kind
$$;

GRANT EXECUTE ON FUNCTION disciplan.subscription_key(text), disciplan.subscription_name(text), disciplan.subscription_kind(text),
  disciplan.subscription_cadence(double precision), disciplan.subscription_interval(text),
  disciplan.subscription_grace_days(text), disciplan.subscription_monthly_factor(text),
  disciplan.subscription_detect(text), disciplan.subscription_scan(text),
  disciplan.subscription_action(bigint, text, bigint),
  disciplan.get_subscriptions(text, bigint), disciplan.get_subscription_monthly(text, bigint, date, date)
  TO authenticated, service_role;

-- The old detectors are replaced by get_subscriptions (the app maps it to the
-- shape the import AI expects in fetchSubscriptions).
DROP FUNCTION IF EXISTS disciplan.detect_subscriptions();
DROP FUNCTION IF EXISTS disciplan.detect_subscriptions_scoped(text, bigint);
