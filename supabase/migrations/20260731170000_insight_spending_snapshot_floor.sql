-- Newsletter reliability: always-eligible "spending_snapshot" floor archetype.
--
-- Root cause of the recurring parse_fallback newsletters (2026-07 cluster: 7 of
-- the last 16 days, all late-month): every archetype is data-gated AND
-- rate-limited (cooldown + monthly_max), so the eligible candidate pool could
-- empty out entirely — especially late in the month once the always-on
-- archetypes hit cooldown/monthly_max and budget_pace (days 8-24) drops out.
-- selectCandidate() then returned null and the pipeline shipped the canned
-- deterministic email WITHOUT ever calling the writer (0 tokens, 0 tool calls,
-- no selection_log row).
--
-- spending_snapshot is eligible whenever there is ANY current-month spend, has
-- NO cooldown and NO monthly_max, and sits at the bottom of the priority ranking
-- (low priority_weight; sent_count seeded to 5 to zero out the novelty bonus so
-- it never out-scores a genuine archetype). Net effect: the candidate pool is
-- never empty, so the newsletter always sends a real, LLM-written, chart-backed
-- month-to-date pulse instead of the canned fallback. See buildSpendSnapshot in
-- supabase/functions/daily-insight/archetypes.ts.

INSERT INTO disciplan.insight_strategy
  (insight_type, enabled, cooldown_days, monthly_target, monthly_max,
   priority_weight, min_quality_score, requires, sent_count, theme, accrual_basis, notes)
VALUES
  ('spending_snapshot', true, 0, NULL, NULL,
   0.30, 0.0, '{}'::jsonb, 5, NULL, 'accrual',
   'Always-eligible floor / safety-net archetype. Guarantees a non-empty candidate pool so the newsletter never ships the canned parse_fallback for a coverage gap. Low priority_weight + sent_count seeded to 5 (novelty neutralised) keep it a true last-resort.')
ON CONFLICT (insight_type) DO UPDATE
  SET enabled           = EXCLUDED.enabled,
      cooldown_days     = EXCLUDED.cooldown_days,
      monthly_max       = EXCLUDED.monthly_max,
      priority_weight   = EXCLUDED.priority_weight,
      min_quality_score = EXCLUDED.min_quality_score,
      updated_at        = now();
