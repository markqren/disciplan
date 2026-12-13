#!/usr/bin/env python3
"""Import subscription choice: test and apply via the Management API.

  python3 scripts/run-import-sub-tests.py          # migration + tests in one transaction that always aborts
  python3 scripts/run-import-sub-tests.py --apply  # real apply + schema_migrations row (only on Mark's "apply it")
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

MIGRATION = ROOT / "supabase/migrations/20261213200000_import_subscription_choice.sql"
TESTS = ROOT / "supabase/tests/subscriptions/import_choice_test.sql"
CHECK = """select json_build_object(
  'default', (select column_default from information_schema.columns
               where table_schema='disciplan' and table_name='transactions' and column_name='is_subscription'),
  'preview_fn', to_regprocedure('disciplan.subscription_match_preview(text,jsonb)') is not null,
  'authenticated_can_preview', case when to_regprocedure('disciplan.subscription_match_preview(text,jsonb)') is null then false
    else has_function_privilege('authenticated', to_regprocedure('disciplan.subscription_match_preview(text,jsonb)'), 'EXECUTE') end,
  'migration_row', (select version || ' ' || name from supabase_migrations.schema_migrations where version = '{v}'))"""


def test():
    status, body = query("BEGIN;\n" + MIGRATION.read_text() + "\n" + TESTS.read_text())
    msg = body.get("message", "") if isinstance(body, dict) else json.dumps(body)
    ok = "IMPORT_SUB_TESTS_PASSED" in msg
    print("PASS" if ok else "FAIL", msg[:3000])
    _, left = query(CHECK.format(v=MIGRATION.stem.split("_", 1)[0]))
    print("live state (unchanged):", json.dumps(left))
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
