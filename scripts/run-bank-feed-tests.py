#!/usr/bin/env python3
"""Run the FEA-129A bank feed tests against live Supabase without persisting anything.

Sends BEGIN + the migration + fixtures + supabase/tests/bank_feed/bank_feed_test.sql
in one Management API call. The test ends in RAISE EXCEPTION, so the transaction
always aborts: the run passes when that error is 'BANK_FEED_TESTS_PASSED'.
Then confirms the tables still don't exist (nothing persisted).

  python3 scripts/run-bank-feed-tests.py           # fixture tests
  python3 scripts/run-bank-feed-tests.py --live    # migration alone + bank_feed_state('mark') on live data
  python3 scripts/run-bank-feed-tests.py --apply   # real apply + schema_migrations row (only on Mark's "apply it")
  python3 scripts/run-bank-feed-tests.py --diag        # FEA-129D diagnostics tests (rollback only)
  python3 scripts/run-bank-feed-tests.py --apply-diag  # real apply of the diagnostics migration (only on "apply it")
  python3 scripts/run-bank-feed-tests.py --email       # FEA-129E bank feed by email tests (rollback only)
  python3 scripts/run-bank-feed-tests.py --apply-email # real apply of the email route migration (only on "apply it")
"""
import hashlib
import json
import pathlib
import subprocess
import sys
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
MIGRATION = ROOT / "supabase/migrations/20261207163000_bank_feed.sql"
FIXTURES = ROOT / "supabase/tests/bank_feed/fixtures.json"
TESTS = ROOT / "supabase/tests/bank_feed/bank_feed_test.sql"
DIAG_MIGRATION = ROOT / "supabase/migrations/20261207214500_bank_feed_diagnostics.sql"
DIAG_TESTS = ROOT / "supabase/tests/bank_feed/diagnostics_test.sql"
EMAIL_MIGRATION = ROOT / "supabase/migrations/20261210110000_bank_feed_email_route.sql"
EMAIL_TESTS = ROOT / "supabase/tests/bank_feed/email_route_test.sql"
SHILPA_TOKEN = pathlib.Path.home() / ".disciplan/shilpa-bank-feed-token"
API = "https://api.supabase.com/v1/projects/mjuannepfodstbsxweuc/database/query"


def pat():
    return subprocess.run(
        "security find-generic-password -s 'Supabase CLI' -w | sed 's/^go-keyring-base64://' | base64 -d",
        shell=True, capture_output=True, text=True, check=True).stdout.strip()


def query(sql):
    req = urllib.request.Request(API, data=json.dumps({"query": sql}).encode(),
                                 headers={"Authorization": f"Bearer {pat()}", "Content-Type": "application/json"})
    try:
        return 200, json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e:
        body = e.read().decode()
        try:
            return e.code, json.loads(body)
        except ValueError:
            return e.code, {"message": body}


def apply():
    body = MIGRATION.read_text()
    version, name = MIGRATION.stem.split("_", 1)
    assert "$mig$" not in body
    status, res = query(
        "BEGIN;\n" + body + "\n"
        "INSERT INTO supabase_migrations.schema_migrations (version, name, statements) "
        f"VALUES ('{version}', '{name}', ARRAY[$mig${body}$mig$]) ON CONFLICT (version) DO NOTHING;\n"
        "COMMIT;")
    print("apply:", status, json.dumps(res)[:600])
    _, check = query(f"""select json_build_object(
      'tables', (select json_agg(t) from unnest(array['bank_account_map','bank_feed_txns','bank_balance_checks','bank_sync_runs']) t
                 where to_regclass('disciplan.' || t) is not null),
      'policies', (select json_agg(policyname order by policyname) from pg_policies where schemaname = 'disciplan' and tablename like 'bank_%'),
      'authenticated_can_ingest', has_function_privilege('authenticated', 'disciplan.ingest_bank_feed(jsonb, boolean)', 'EXECUTE'),
      'migration_row', (select version || ' ' || name from supabase_migrations.schema_migrations where version = '{version}'),
      'state', disciplan.bank_feed_state('mark'))""")
    print(json.dumps(check, indent=1)[:3000])
    sys.exit(0 if status == 201 or status == 200 else 1)


def diag():
    sql = "BEGIN;\n" + DIAG_MIGRATION.read_text() + "\n" + DIAG_TESTS.read_text()
    status, body = query(sql)
    msg = body.get("message", "") if isinstance(body, dict) else json.dumps(body)
    passed = "BANK_FEED_DIAG_TESTS_PASSED" in msg
    print(("PASS: " if passed else "FAIL: ") + msg.split("ERROR:", 1)[-1].strip()[:4000])
    _, check = query("select to_regprocedure('disciplan.bank_feed_diagnostics(bigint)') is null as not_persisted")
    persisted = not (isinstance(check, list) and check and check[0].get("not_persisted"))
    print("nothing persisted" if not persisted else "note: bank_feed_diagnostics exists on live (already applied)")
    sys.exit(0 if passed else 1)


def apply_diag():
    body = DIAG_MIGRATION.read_text()
    version, name = DIAG_MIGRATION.stem.split("_", 1)
    assert "$mig$" not in body
    status, res = query(
        "BEGIN;\n" + body + "\n"
        "INSERT INTO supabase_migrations.schema_migrations (version, name, statements) "
        f"VALUES ('{version}', '{name}', ARRAY[$mig${body}$mig$]) ON CONFLICT (version) DO NOTHING;\n"
        "COMMIT;")
    print("apply:", status, json.dumps(res)[:600])
    _, check = query(f"""select json_build_object(
      'function', to_regprocedure('disciplan.bank_feed_diagnostics(bigint)') is not null,
      'authenticated_can_execute', has_function_privilege('authenticated', 'disciplan.bank_feed_diagnostics(bigint)', 'EXECUTE'),
      'anon_can_execute', has_function_privilege('anon', 'disciplan.bank_feed_diagnostics(bigint)', 'EXECUTE'),
      'migration_row', (select version || ' ' || name from supabase_migrations.schema_migrations where version = '{version}'),
      'diagnostics', (select json_agg(disciplan.bank_feed_diagnostics(id)->'current') from disciplan.bank_account_map))""")
    print(json.dumps(check, indent=1)[:3000])
    sys.exit(0 if status in (200, 201) else 1)


def check_shilpa_token():
    if not SHILPA_TOKEN.exists():
        print(f"note: {SHILPA_TOKEN} not on this machine; token hash not checked")
        return True
    digest = hashlib.sha256(SHILPA_TOKEN.read_text().strip().encode()).hexdigest()
    ok = digest in EMAIL_MIGRATION.read_text()
    print("Shilpa token matches the migration hash" if ok else "FAIL: Shilpa token does not match the migration hash")
    return ok


def email():
    token_ok = check_shilpa_token()
    status, body = query("BEGIN;\n" + EMAIL_MIGRATION.read_text() + "\n" + EMAIL_TESTS.read_text())
    msg = body.get("message", "") if isinstance(body, dict) else json.dumps(body)
    passed = "BANK_FEED_EMAIL_TESTS_PASSED" in msg
    print(("PASS: " if passed else "FAIL: ") + msg.split("ERROR:", 1)[-1].strip()[:4000])
    _, check = query("select to_regclass('disciplan.bank_feed_senders') is null as not_persisted")
    persisted = not (isinstance(check, list) and check and check[0].get("not_persisted"))
    print("nothing persisted" if not persisted else "note: bank_feed_senders exists on live (already applied)")
    sys.exit(0 if passed and token_ok else 1)


def apply_email():
    body = EMAIL_MIGRATION.read_text()
    version, name = EMAIL_MIGRATION.stem.split("_", 1)
    assert "$mig$" not in body
    status, res = query(
        "BEGIN;\n" + body + "\n"
        "INSERT INTO supabase_migrations.schema_migrations (version, name, statements) "
        f"VALUES ('{version}', '{name}', ARRAY[$mig${body}$mig$]) ON CONFLICT (version) DO NOTHING;\n"
        "COMMIT;")
    print("apply:", status, json.dumps(res)[:600])
    _, check = query(f"""select json_build_object(
      'tables', (select json_agg(t) from unnest(array['bank_feed_senders','bank_feed_inbox']) t
                 where to_regclass('disciplan.' || t) is not null),
      'senders', (select json_agg(email || ' -> ' || owner) from disciplan.bank_feed_senders),
      'authenticated_can_execute', has_function_privilege('authenticated', 'disciplan.bank_feed_email_receive(text, text, text, jsonb)', 'EXECUTE'),
      'migration_row', (select version || ' ' || name from supabase_migrations.schema_migrations where version = '{version}'))""")
    print(json.dumps(check, indent=1)[:3000])
    sys.exit(0 if status in (200, 201) else 1)


def main():
    if "--apply-email" in sys.argv:
        return apply_email()
    if "--email" in sys.argv:
        return email()
    if "--apply-diag" in sys.argv:
        return apply_diag()
    if "--diag" in sys.argv:
        return diag()
    if "--apply" in sys.argv:
        return apply()
    live = "--live" in sys.argv
    sql = "BEGIN;\n" + MIGRATION.read_text() + "\n"
    if live:
        sql += """DO $$ BEGIN
  RAISE EXCEPTION 'BANK_FEED_LIVE_STATE %', disciplan.bank_feed_state('mark');
END $$;
"""
        marker = "BANK_FEED_LIVE_STATE"
    else:
        fixtures = json.dumps(json.load(FIXTURES.open()))
        assert "$fx$" not in fixtures
        sql += f"SELECT set_config('bf.fixtures', $fx${fixtures}$fx$, true);\n" + TESTS.read_text()
        marker = "BANK_FEED_TESTS_PASSED"

    status, body = query(sql)
    msg = body.get("message", "") if isinstance(body, dict) else json.dumps(body)
    passed = marker in msg
    print(("PASS: " if passed else "FAIL: ") + msg.split("ERROR:", 1)[-1].strip()[:4000])

    _, check = query("select to_regclass('disciplan.bank_feed_txns') is null as not_persisted")
    persisted = not (isinstance(check, list) and check and check[0].get("not_persisted"))
    print("nothing persisted" if not persisted else "WARNING: bank_feed_txns exists on live")
    sys.exit(0 if passed and not persisted else 1)


if __name__ == "__main__":
    main()
