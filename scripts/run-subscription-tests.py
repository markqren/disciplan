#!/usr/bin/env python3
"""FEA-130 subscriptions: test, preview, apply and retroactive scan via the Management API.

  python3 scripts/run-subscription-tests.py            # migration + tests in one transaction that always aborts
  python3 scripts/run-subscription-tests.py --preview  # migration + scan for both owners, print results, roll back
  python3 scripts/run-subscription-tests.py --apply    # real apply + schema_migrations row (only on Mark's "apply it")
  python3 scripts/run-subscription-tests.py --scan     # real retroactive scan for both owners (only on Mark's "apply it")
"""
import json
import pathlib
import subprocess
import sys
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
MIGRATION = ROOT / "supabase/migrations/20261212100000_subscriptions.sql"
TESTS = ROOT / "supabase/tests/subscriptions/subscriptions_test.sql"
API = "https://api.supabase.com/v1/projects/mjuannepfodstbsxweuc/database/query"
AS_MARK = ("SELECT set_config('request.jwt.claims', json_build_object('sub', "
           "(SELECT auth_uid FROM disciplan.profiles WHERE owner = 'mark'), 'role', 'authenticated')::text, true);\n"
           "SET LOCAL ROLE authenticated;\n")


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


def test():
    status, body = query("BEGIN;\n" + MIGRATION.read_text() + "\n" + TESTS.read_text())
    msg = body.get("message", "") if isinstance(body, dict) else json.dumps(body)
    ok = "SUBSCRIPTION_TESTS_PASSED" in msg
    print("PASS" if ok else "FAIL", msg[:3000])
    _, left = query("select to_regclass('disciplan.subscriptions') is null as clean")
    print("nothing persisted:", left)
    sys.exit(0 if ok else 1)


SUMMARY = """
SELECT set_config('subs.scan', json_build_object('mark', disciplan.subscription_scan('mark'),
                                                 'shilpa', disciplan.subscription_scan('shilpa'))::text, true);
SELECT json_build_object(
  'scan', current_setting('subs.scan')::json,
  'subs', (SELECT json_agg(json_build_object('owner', owner, 'name', name, 'kind', kind, 'status', status, 'cadence', cadence,
             'renewal', renewal_amount, 'monthly', monthly_amount, 'n', charge_count, 'last', last_charge, 'next', next_renewal, 'lapsed', lapsed))
           FROM disciplan.get_subscriptions(NULL, 1)),
  'monthly', (SELECT json_agg(json_build_object('month', month, 'kind', kind, 'amount', amount)) FROM disciplan.get_subscription_monthly(NULL, 1))
) AS result;
"""


def preview():
    status, body = query("BEGIN;\n" + MIGRATION.read_text() + "\n" + AS_MARK + SUMMARY)
    try:
        res = body[0]["result"]
    except (KeyError, IndexError, TypeError):
        print(status, json.dumps(body)[:2000]); sys.exit(1)
    if isinstance(res, str):
        res = json.loads(res)
    print(json.dumps(res["scan"]))
    for s in res["subs"]:
        print(f"{s['owner']:6} {s['status']:9} {s['kind']:12} {(s['cadence'] or '-'):10} ${s['renewal'] or 0:>8} /mo ${s['monthly'] or 0:>7} "
              f"n={s['n']:<3} last={s['last']} next={s['next']} {'LAPSED ' if s['lapsed'] else ''}{s['name']}")
    for m in res["monthly"] or []:
        print(m)
    _, left = query("select to_regclass('disciplan.subscriptions') is null as clean")
    print("nothing persisted:", left)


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
      'table', to_regclass('disciplan.subscriptions') is not null,
      'column', exists(select 1 from information_schema.columns where table_schema='disciplan' and table_name='transactions' and column_name='subscription_id'),
      'policies', (select json_agg(policyname order by policyname) from pg_policies where schemaname='disciplan' and tablename='subscriptions'),
      'trigger', exists(select 1 from pg_trigger where tgname='transactions_link_subscription'),
      'authenticated_can_scan', has_function_privilege('authenticated', 'disciplan.subscription_scan(text)', 'EXECUTE'),
      'old_detector_gone', to_regprocedure('disciplan.detect_subscriptions()') is null,
      'migration_row', (select version || ' ' || name from supabase_migrations.schema_migrations where version = '{version}'))""")
    print(json.dumps(check, indent=1))
    sys.exit(0 if status in (200, 201) else 1)


def scan():
    status, body = query("BEGIN;\n" + AS_MARK +
                         "SELECT json_build_object('mark', disciplan.subscription_scan('mark'), "
                         "'shilpa', disciplan.subscription_scan('shilpa')) AS result;\nCOMMIT;")
    print("scan:", status, json.dumps(body)[:1000])
    sys.exit(0 if status in (200, 201) else 1)


if __name__ == "__main__":
    arg = sys.argv[1] if len(sys.argv) > 1 else ""
    {"--preview": preview, "--apply": apply, "--scan": scan}.get(arg, test)()
