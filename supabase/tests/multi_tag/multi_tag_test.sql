-- Runs after 20261209103000_multi_tag_transactions.sql inside one transaction that
-- the runner rolls back (scripts/run-multi-tag-tests.py). _before / _before_o
-- hold the tag summaries captured before the migration.
DO $t$
DECLARE
  n_tag int; n_tags int; n_bad int; diff int;
  cols text; src_id bigint; a bigint; b bigint;
  r record; japan_before numeric; japan_after numeric; multi numeric; expect numeric;
BEGIN
  -- Backfill: every tagged row has tags = {tag}; untagged rows have {}.
  SELECT count(*) FILTER (WHERE tag <> ''), count(*) FILTER (WHERE cardinality(tags) > 0),
         count(*) FILTER (WHERE coalesce(tags[1], '') <> tag OR cardinality(tags) > 1)
    INTO n_tag, n_tags, n_bad FROM disciplan.transactions;
  IF n_tag <> n_tags OR n_bad <> 0 THEN RAISE EXCEPTION 'BACKFILL tag=% tags=% bad=%', n_tag, n_tags, n_bad; END IF;

  -- Single-tag summaries are unchanged by the rewrite.
  SELECT count(*) INTO diff FROM (
    (SELECT * FROM _before EXCEPT SELECT * FROM disciplan.get_tag_summaries_scoped(NULL, NULL))
    UNION ALL
    (SELECT * FROM disciplan.get_tag_summaries_scoped(NULL, NULL) EXCEPT SELECT * FROM _before)) d;
  IF diff <> 0 THEN RAISE EXCEPTION 'SCOPED_CHANGED %', diff; END IF;
  SELECT count(*) INTO diff FROM (
    (SELECT * FROM _before_o EXCEPT SELECT * FROM disciplan.get_tag_summaries_by_owner(NULL))
    UNION ALL
    (SELECT * FROM disciplan.get_tag_summaries_by_owner(NULL) EXCEPT SELECT * FROM _before_o)) d;
  IF diff <> 0 THEN RAISE EXCEPTION 'BY_OWNER_CHANGED %', diff; END IF;
  SELECT count(*) INTO diff FROM (
    (SELECT * FROM _before EXCEPT SELECT * FROM disciplan.get_tag_summaries())
    UNION ALL
    (SELECT * FROM disciplan.get_tag_summaries() EXCEPT SELECT * FROM _before)) d;
  IF diff <> 0 THEN RAISE EXCEPTION 'UNSCOPED_CHANGED %', diff; END IF;
  SELECT total_accrual INTO japan_before FROM _before WHERE tag_name = 'japan';
  RAISE NOTICE 'japan accrual %', japan_before;

  -- Trigger: copies of an existing row, written the new way and the legacy way.
  SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO cols
  FROM pg_attribute WHERE attrelid = 'disciplan.transactions'::regclass AND attnum > 0
    AND NOT attisdropped AND attname NOT IN ('id', 'tag', 'tags');
  SELECT id INTO src_id FROM disciplan.transactions WHERE tag = 'japan' AND daily_cost > 0 ORDER BY id LIMIT 1;

  EXECUTE format('INSERT INTO disciplan.transactions (%1$s, tag, tags) SELECT %1$s, %2$L, %3$L FROM disciplan.transactions WHERE id = %4$s RETURNING id',
    cols, '', ARRAY['  A ', 'B', 'A', ''], src_id) INTO a;
  SELECT * INTO r FROM disciplan.transactions WHERE id = a;
  IF r.tags <> ARRAY['A', 'B'] OR r.tag <> 'A' THEN RAISE EXCEPTION 'INSERT_TAGS % %', r.tags, r.tag; END IF;

  EXECUTE format('INSERT INTO disciplan.transactions (%1$s, tag) SELECT %1$s, %2$L FROM disciplan.transactions WHERE id = %3$s RETURNING id',
    cols, 'Z', src_id) INTO b;
  SELECT * INTO r FROM disciplan.transactions WHERE id = b;
  IF r.tags <> ARRAY['Z'] OR r.tag <> 'Z' THEN RAISE EXCEPTION 'INSERT_LEGACY % %', r.tags, r.tag; END IF;

  UPDATE disciplan.transactions SET tag = 'C', description = description WHERE id = a;
  SELECT * INTO r FROM disciplan.transactions WHERE id = a;
  IF r.tags <> ARRAY['C', 'B'] OR r.tag <> 'C' THEN RAISE EXCEPTION 'LEGACY_SET % %', r.tags, r.tag; END IF;

  UPDATE disciplan.transactions SET tag = 'C' WHERE id = a;
  SELECT * INTO r FROM disciplan.transactions WHERE id = a;
  IF r.tags <> ARRAY['C', 'B'] THEN RAISE EXCEPTION 'LEGACY_SAME %', r.tags; END IF;

  UPDATE disciplan.transactions SET tag = '' WHERE id = a;
  SELECT * INTO r FROM disciplan.transactions WHERE id = a;
  IF r.tags <> ARRAY['B'] OR r.tag <> 'B' THEN RAISE EXCEPTION 'LEGACY_CLEAR % %', r.tags, r.tag; END IF;

  UPDATE disciplan.transactions SET tags = ARRAY['X', 'japan'], tag = 'ignored' WHERE id = a;
  SELECT * INTO r FROM disciplan.transactions WHERE id = a;
  IF r.tags <> ARRAY['X', 'japan'] OR r.tag <> 'X' THEN RAISE EXCEPTION 'TAGS_WINS % %', r.tags, r.tag; END IF;

  UPDATE disciplan.transactions SET tags = '{}' WHERE id = a;
  SELECT * INTO r FROM disciplan.transactions WHERE id = a;
  IF r.tags <> '{}'::text[] OR r.tag <> '' THEN RAISE EXCEPTION 'TAGS_CLEAR % %', r.tags, r.tag; END IF;
  DELETE FROM disciplan.transactions WHERE id IN (a, b);

  -- A transaction carrying two tags counts fully in each, with each tag's window.
  INSERT INTO disciplan.tags (name, start_date, end_date)
  SELECT 'test_multi_tag', service_start, service_start + 1 FROM disciplan.transactions WHERE id = src_id;
  SELECT daily_cost * (LEAST(service_end, service_start + 1) - service_start + 1) INTO expect
  FROM disciplan.transactions WHERE id = src_id;
  UPDATE disciplan.transactions SET tags = ARRAY['japan', 'test_multi_tag'] WHERE id = src_id;

  SELECT total_accrual INTO japan_after FROM disciplan.get_tag_summaries_scoped(NULL, NULL) WHERE tag_name = 'japan';
  SELECT total_accrual INTO multi FROM disciplan.get_tag_summaries_scoped(NULL, NULL) WHERE tag_name = 'test_multi_tag';
  IF japan_after <> japan_before THEN RAISE EXCEPTION 'JAPAN_MOVED % -> %', japan_before, japan_after; END IF;
  IF multi IS NULL OR multi <= 0 OR abs(multi - round(expect, 4)) > 0.0001 THEN RAISE EXCEPTION 'MULTI % expected %', multi, expect; END IF;
  IF (SELECT txn_count FROM disciplan.get_tag_summaries_scoped(NULL, NULL) WHERE tag_name = 'test_multi_tag') <> 1 THEN
    RAISE EXCEPTION 'MULTI_COUNT';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM disciplan.transactions WHERE tags @> ARRAY['test_multi_tag'] AND id = src_id) THEN
    RAISE EXCEPTION 'CONTAINS_FILTER';
  END IF;

  RAISE EXCEPTION 'MULTI_TAG_TESTS_PASSED japan=% multi=%', japan_before, multi;
END $t$;
