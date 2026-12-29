-- Replay the import agent (FEA-135) over past forwarded emails and compare its
-- proposals with what was actually saved. Nothing in pending_imports or
-- transactions changes: runs are mode 'replay' and only fill import_agent_runs.
-- Run each step as the database owner (Supabase SQL editor or the Management API).

-- 1. Queue every committed email import under a batch label.
INSERT INTO disciplan.import_agent_runs (mode, ref_id, batch)
SELECT 'replay', id, 'replay-2' FROM disciplan.pending_imports WHERE status = 'committed' ORDER BY id;

-- 2. Start workers. Each call works one queued run; repeat until the queue is empty.
SELECT net.http_post(
  url := 'https://mjuannepfodstbsxweuc.supabase.co/functions/v1/import-agent',
  body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 150000)
FROM generate_series(1, 8);

SELECT status, count(*) FROM disciplan.import_agent_runs WHERE batch = 'replay-2' GROUP BY 1;

-- 3. Results: the agent next to the old pipeline, on the same emails.
SELECT p.source,
  count(*)                                                              AS emails,
  count(*) FILTER (WHERE (r.score->>'category')::boolean)               AS agent_category_right,
  count(*) FILTER (WHERE (r.score->'baseline'->>'category')::boolean)   AS old_category_right,
  count(*) FILTER (WHERE r.score->>'description' IN ('exact','close'))  AS agent_description_right,
  count(*) FILTER (WHERE r.score->'baseline'->>'description' IN ('exact','close')) AS old_description_right,
  count(*) FILTER (WHERE r.score->>'link' = 'correct')                  AS agent_link_right,
  count(*) FILTER (WHERE r.score->>'link' = 'wrong')                    AS agent_link_wrong,
  count(*) FILTER (WHERE r.score->>'link' = 'missed')                   AS agent_link_missed,
  count(*) FILTER (WHERE (r.score->>'tags')::boolean)                   AS agent_tags_right,
  count(*) FILTER (WHERE r.score->>'tags' IS NOT NULL)                  AS tags_scored,
  round(avg(jsonb_array_length(r.lookups)), 2)                          AS avg_lookups,
  round(sum(r.cost_usd), 2)                                             AS est_cost_usd
FROM disciplan.import_agent_runs r JOIN disciplan.pending_imports p ON p.id = r.ref_id
WHERE r.batch = 'replay-2' AND r.status = 'done'
GROUP BY ROLLUP (p.source) ORDER BY 2 DESC;

-- Is its confidence worth trusting? Share of rows fully right, by confidence.
SELECT r.proposal->>'confidence' AS confidence, count(*) AS emails,
  count(*) FILTER (WHERE (r.score->>'category')::boolean AND r.score->>'description' IN ('exact','close')
    AND coalesce(r.score->>'link', 'correct') IN ('correct','correct_none')) AS all_right
FROM disciplan.import_agent_runs r WHERE r.batch = 'replay-2' AND r.status = 'done' GROUP BY 1;
