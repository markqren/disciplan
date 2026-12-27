#!/usr/bin/env python3
"""Bank feed relink / Schwab / fraud: test and apply via the Management API.

  python3 scripts/run-bank-feed-relink-tests.py          # both migrations + tests in one transaction that always aborts
  python3 scripts/run-bank-feed-relink-tests.py --apply  # real apply + schema_migrations rows (only on Mark's "apply it")
"""
import importlib.util
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("subs", ROOT / "scripts/run-subscription-tests.py")
subs = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(subs)
query = subs.query

MIGRATIONS = [ROOT / "supabase/migrations/20261219160000_bank_feed_relink.sql",
              ROOT / "supabase/migrations/20261219160500_bank_feed_schwab_fraud.sql"]
TESTS = ROOT / "supabase/tests/bank_feed/relink_schwab_fraud_test.sql"
CHECK = """select json_build_object(
  'replaces_column', exists (select 1 from information_schema.columns where table_schema = 'disciplan'
                             and table_name = 'bank_account_map' and column_name = 'replaces_account_map_id'),
  'map_fn_13_args', to_regprocedure('disciplan.map_bank_account(text,text,text,text,text,text,text,text,text,text,date,text,bigint)') is not null,
  'map_fn_12_args_gone', to_regprocedure('disciplan.map_bank_account(text,text,text,text,text,text,text,text,text,text,date,text)') is null,
  'precover_fn', to_regprocedure('disciplan.bank_feed_precover(bigint)') is not null,
  'dismiss_fraud_fn', to_regprocedure('disciplan.bank_feed_dismiss_fraud(bigint)') is not null,
  'migration_rows', (select json_agg(version || ' ' || name order by version) from supabase_migrations.schema_migrations
                     where version in ('20261219160000', '20261219160500')))"""


def test():
    status, body = query("BEGIN;\n" + "\n".join(m.read_text() for m in MIGRATIONS) + "\n" + TESTS.read_text())
    msg = body.get("message", "") if isinstance(body, dict) else json.dumps(body)
    ok = "BANK_FEED_RELINK_TESTS_PASSED" in msg
    print("PASS" if ok else "FAIL", msg[:3000])
    _, left = query(CHECK)
    print("live state:", json.dumps(left))
    sys.exit(0 if ok else 1)


def apply():
    sql = "BEGIN;\n"
    for m in MIGRATIONS:
        body = m.read_text()
        version, name = m.stem.split("_", 1)
        assert "$mig$" not in body
        sql += (body + "\n"
                "INSERT INTO supabase_migrations.schema_migrations (version, name, statements) "
                f"VALUES ('{version}', '{name}', ARRAY[$mig${body}$mig$]) ON CONFLICT (version) DO NOTHING;\n")
    status, res = query(sql + "COMMIT;")
    print("apply:", status, json.dumps(res)[:600])
    _, check = query(CHECK)
    print(json.dumps(check, indent=1))
    sys.exit(0 if status in (200, 201) else 1)


if __name__ == "__main__":
    {"--apply": apply}.get(sys.argv[1] if len(sys.argv) > 1 else "", test)()
