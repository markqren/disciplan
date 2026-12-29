-- Import agent, live (FEA-135): run the agent on every new forwarded email.
--
-- inbound-email inserts a waiting row into pending_imports once and never updates
-- it afterwards. A trigger on that insert queues a 'live' run in import_agent_runs
-- and calls the import-agent Edge Function (pg_net, sent after the insert commits).
-- The function rewrites the waiting row with its proposal, reasons and question,
-- only while the row is still 'pending'. Nothing reaches transactions without review.
--
-- Safety:
--   * A failure here never blocks the email import: the trigger swallows its errors.
--   * At most 40 live runs in any 24 hours (about $1.20). Past that, emails arrive
--     as before, without the agent.
--   * A sweep every 10 minutes retries runs whose call was lost and closes runs
--     stuck for 15 minutes.
-- To switch the agent off:
--   ALTER TABLE disciplan.pending_imports DISABLE TRIGGER import_agent_enqueue;

CREATE OR REPLACE FUNCTION disciplan.import_agent_poke(p_run_id BIGINT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = disciplan, pg_temp AS $$
BEGIN
  PERFORM net.http_post(
    url := 'https://mjuannepfodstbsxweuc.supabase.co/functions/v1/import-agent',
    body := jsonb_build_object('run_id', p_run_id),
    headers := '{"Content-Type":"application/json"}'::jsonb,
    timeout_milliseconds := 150000);
END $$;

CREATE OR REPLACE FUNCTION disciplan.import_agent_enqueue()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = disciplan, pg_temp AS $$
DECLARE
  v_run BIGINT;
  v_recent INT;
BEGIN
  SELECT count(*) INTO v_recent FROM disciplan.import_agent_runs
   WHERE mode = 'live' AND created_at > now() - interval '24 hours';
  IF v_recent >= 40 THEN
    RAISE WARNING 'import agent: daily cap reached, pending import % left as parsed', NEW.id;
    RETURN NEW;
  END IF;

  INSERT INTO disciplan.import_agent_runs (mode, ref_id, owner, household_id)
  VALUES ('live', NEW.id, NEW.owner, COALESCE(NEW.household_id, 1))
  RETURNING id INTO v_run;

  BEGIN
    PERFORM disciplan.import_agent_poke(v_run);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'import agent: call for run % failed (%), the sweep will retry', v_run, SQLERRM;
  END;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'import agent: could not queue pending import % (%)', NEW.id, SQLERRM;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS import_agent_enqueue ON disciplan.pending_imports;
CREATE TRIGGER import_agent_enqueue
  AFTER INSERT ON disciplan.pending_imports
  FOR EACH ROW WHEN (NEW.status = 'pending')
  EXECUTE FUNCTION disciplan.import_agent_enqueue();

-- Retry lost calls, close stuck runs. Returns how many runs it called again.
CREATE OR REPLACE FUNCTION disciplan.import_agent_sweep()
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = disciplan, pg_temp AS $$
DECLARE
  r RECORD;
  n INT := 0;
BEGIN
  UPDATE disciplan.import_agent_runs
     SET status = 'error', error = 'Timed out: no result after 15 minutes.', finished_at = now()
   WHERE status = 'running' AND started_at < now() - interval '15 minutes';

  FOR r IN
    SELECT id FROM disciplan.import_agent_runs
     WHERE mode = 'live' AND status = 'queued'
       AND created_at < now() - interval '2 minutes'
       AND created_at > now() - interval '24 hours'
     ORDER BY id LIMIT 5
  LOOP
    PERFORM disciplan.import_agent_poke(r.id);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION disciplan.import_agent_poke(BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION disciplan.import_agent_sweep()      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION disciplan.import_agent_enqueue()    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION disciplan.import_agent_poke(BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION disciplan.import_agent_sweep()      TO service_role;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'import-agent-sweep';
SELECT cron.schedule('import-agent-sweep', '*/10 * * * *', 'SELECT disciplan.import_agent_sweep()');
