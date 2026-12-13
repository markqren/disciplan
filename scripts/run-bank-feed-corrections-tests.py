#!/usr/bin/env python3
"""Bank feed corrections: test and apply via the Management API.

  python3 scripts/run-bank-feed-corrections-tests.py          # migration + tests in one transaction that always aborts
  python3 scripts/run-bank-feed-corrections-tests.py --apply  # real apply + schema_migrations row (only on Mark's "apply it")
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

MIGRATION = ROOT / "supabase/migrations/20261213230000_bank_feed_corrections.sql"
TESTS = ROOT / "supabase/tests/bank_feed/corrections_test.sql"
CHECK = """select json_build_object(
  'table', to_regclass('disciplan.bank_feed_corrections') is not null,
  'resolve_fn', to_regprocedure('disciplan.bank_feed_correction_resolve(bigint,text)') is not null,
  'migration_row', (select version || ' ' || name from supabase_migrations.schema_migrations where version = '{v}'))"""


def test():
    status, body = query("BEGIN;\n" + MIGRATION.read_text() + "\n" + TESTS.read_text())
    msg = body.get("message", "") if isinstance(body, dict) else json.dumps(body)
    ok = "CORRECTIONS_TESTS_PASSED" in msg
    print("PASS" if ok else "FAIL", msg[:3000])
    _, left = query(CHECK.format(v=MIGRATION.stem.split("_", 1)[0]))
    print("live state:", json.dumps(left))
    sys.exit(0 if ok else 1)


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
    _, check = query(CHECK.format(v=version))
    print(json.dumps(check, indent=1))
    sys.exit(0 if status in (200, 201) else 1)


if __name__ == "__main__":
    {"--apply": apply}.get(sys.argv[1] if len(sys.argv) > 1 else "", test)()
