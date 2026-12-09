#!/usr/bin/env python3
"""Multi-tag migration: rollback-only test, or apply with its schema_migrations row.

  python3 scripts/run-multi-tag-tests.py          # test (nothing persists)
  python3 scripts/run-multi-tag-tests.py --apply  # apply for real, then verify
"""
import json, os, subprocess, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERSION, NAME = "20261209103000", "multi_tag_transactions"
MIGRATION = os.path.join(ROOT, "supabase/migrations", f"{VERSION}_{NAME}.sql")
TESTS = os.path.join(ROOT, "supabase/tests/multi_tag/multi_tag_test.sql")
SENTINEL = "MULTI_TAG_TESTS_PASSED"


def run(sql):
    pat = subprocess.run(
        "security find-generic-password -s 'Supabase CLI' -w | sed 's/^go-keyring-base64://' | base64 -d",
        shell=True, capture_output=True, text=True).stdout.strip()
    req = urllib.request.Request(
        "https://api.supabase.com/v1/projects/mjuannepfodstbsxweuc/database/query",
        data=json.dumps({"query": sql}).encode(),
        headers={"Authorization": f"Bearer {pat}", "Content-Type": "application/json"})
    try:
        return True, json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e:
        return False, e.read().decode()


def test():
    sql = ("BEGIN;\n"
           "CREATE TEMP TABLE _before AS SELECT * FROM disciplan.get_tag_summaries_scoped(NULL, NULL);\n"
           "CREATE TEMP TABLE _before_o AS SELECT * FROM disciplan.get_tag_summaries_by_owner(NULL);\n"
           + open(MIGRATION).read() + "\n" + open(TESTS).read())
    ok, out = run(sql)
    msg = out if isinstance(out, str) else json.dumps(out)
    passed = SENTINEL in msg
    print(("PASS: " if passed else "FAIL: ") + msg[:600])
    ok2, col = run("select count(*) n from information_schema.columns where table_schema='disciplan' and table_name='transactions' and column_name='tags'")
    print("tags column on live:", col)
    return passed


def apply():
    sql = open(MIGRATION).read()
    q = ("BEGIN;\n" + sql + "\nINSERT INTO supabase_migrations.schema_migrations (version, name, statements) VALUES "
         f"('{VERSION}', '{NAME}', ARRAY[$m${sql}$m$]) ON CONFLICT (version) DO NOTHING;\nCOMMIT;")
    ok, out = run(q)
    print("apply:", ok, str(out)[:400])
    ok, out = run(f"""select (select count(*) from supabase_migrations.schema_migrations where version='{VERSION}') recorded,
      (select count(*) from disciplan.transactions where cardinality(tags) > 0) tagged_rows,
      (select count(*) from disciplan.transactions where coalesce(tags[1], '') <> tag) mirror_mismatch,
      (select total_accrual from disciplan.get_tag_summaries_scoped(NULL, NULL) where tag_name = 'japan') japan""")
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    if "--apply" in sys.argv:
        apply()
    else:
        sys.exit(0 if test() else 1)
