# CLAUDE.md — The Disciplan

## Project Overview

Accrual-based personal finance tracker. Single-page web app tracking 12,000+ transactions from June 2017 to present.

- **Live site**: https://disciplan.netlify.app
- **Repo**: https://github.com/markqren/disciplan
- **Backend**: Supabase (project: `mjuannepfodstbsxweuc`)
- **Stack**: `index.html` (shell/CSS/routing/auth ~250 lines) + `js/*.js` modules (vanilla JS, no build step) → Supabase REST API
- **Deploy**: Manual only — `npx netlify-cli deploy --prod` (auto-deploy disabled via `netlify.toml`)

## Architecture

### Architecture

Single-page app: `index.html` (shell/CSS/routing/auth ~250 lines) + `js/*.js` modules + Supabase backend. No build step. Plain `<script>` tags. All functions are globals.

### File Map

```
File                  Lines  ~Tokens  Notes
----                  -----  -------  -----
js/ledger.js           1195   ~4,800  ⚠ LARGE — Ledger tab, edit modal (with reimburse + cashback), batch modals
js/import-review.js     968   ~3,900  ⚠ LARGE — CSV/email/payslip review tables, edit modals, commit functions
js/portfolio.js         921   ~3,700  ⚠ LARGE — Portfolio tab (accounts, symbols, lots drill-down)
js/income-stmt.js       550   ~2,200  ⚠ LARGE — Income Statement tab, IS drilldown modal
index.html              366   ~1,500  HTML shell, CSS, TABS/routing/auth/init
js/entry.js             344   ~1,400  Entry tab (new transaction form, import section shells)
js/payslip-parser.js    279   ~1,100  Pinterest payslip PDF parsing via pdf.js
js/linking.js           262   ~1,000  Transaction linking, reimbursement auto-scan, Rakuten cashback linking
js/reimburse-form.js    385   ~1,500  Shared Reimburse/Splitwise form (ledger + CSV import)
js/tags.js              248   ~1,000  Tags tab, tag detail modal
js/cashback.js          231     ~925  Cashback & Rewards tab
js/helpers.js           190     ~760  Formatters (fmtF, fmtD, etc.), date utils, parseCSV, h() DOM helper
js/ai-categorize.js     188     ~750  Claude API categorization, merchant patterns
js/balance-sheet.js     177     ~710  Balance Sheet tab, snapshot form
js/import-engine.js     122     ~490  CSV row transform, duplicate detection, AI result application
js/cross-year.js        116     ~465  Cross-year IS summary (All years view)
js/config.js             63     ~250  Supabase client, auth, sb(), sbRPC(), cache helpers
js/constants.js          56     ~225  Categories, colors, payment types, bank profiles, budget targets
js/export.js             55     ~220  Export tab (TSV, JSON backup)
js/state.js              54     ~215  Shared state object, ensureTagExists()
```

> ⚠ Files marked LARGE (>500 lines): confirm before reading if task may not require the full file.

### File Structure
```
disciplan/
├── index.html           # HTML shell, CSS, TABS/routing/auth/init (~250 lines)
├── js/                  # 18 JS modules (see File Map above)
├── sw.js                # Service Worker (caches all modules)
├── CLAUDE.md            # This file
├── ROADMAP.md           # Generated artifact — DO NOT edit directly (blocked by .claudeignore)
├── roadmap/             # Source of truth — edit these, then run build-roadmap.sh
│   ├── ACTIVE.md        # Next Up + Future (primary context for feature work)
│   ├── RELEASES.md      # v0.5–v2.1 release history (add notes here)
│   └── COMPLETED.md     # 133 completed items (grep FEA-NNN here)
├── scripts/
│   └── build-roadmap.sh # Regenerates ROADMAP.md from splits
├── tasks/
│   ├── todo.md          # Current session task tracking
│   └── lessons.md       # Accumulated learnings
└── README.md
```

### Supabase API Pattern
All data access uses the Supabase REST API with the public anon key. Pagination is required — Supabase defaults to 1000 rows max per request.

```javascript
const SB_URL = 'https://mjuannepfodstbsxweuc.supabase.co/rest/v1';
const SB_KEY = '...'; // anon key in index.html

// Paginated fetch pattern (MUST use for any table that could exceed 1000 rows)
async function sb(endpoint) {
  // Implementation paginates with Range headers
}
```

### The Accrual Engine (Core Concept)
Every transaction has a service period (`service_start` to `service_end`). The daily cost is:
```
daily_cost = amount_usd / (service_end - service_start + 1)
```
Income statements sum `daily_cost` for each day in a month, NOT raw `amount_usd`.
Tag views sum `daily_cost × overlap_days_with_tag_window`.

This is the secret sauce — don't break it.

### Category Hierarchy
```
Parent          → Children
Food            → Groceries, Restaurant
Home            → Rent, Furniture
Personal        → Clothes, Tech
```
Parent totals INCLUDE children. Total Expenses sums parents only (no double-counting).

### Category Color Map
See `js/constants.js:CC`. (entertainment, food, home, personal, transportation, utilities, financial, income, investment, and their subcategories.)

### Currency
All amounts stored and displayed in USD. Legacy CAD transactions converted at 0.73 rate during import.

## Database Schema (Key Tables)

All Disciplan tables live in the **`disciplan`** Postgres schema (Nocturnal lives in `nocturnal.`; `public` is empty). PostgREST routes by `Accept-Profile` / `Content-Profile` headers — see `DB_SCHEMA` in `js/config.js`. Edge Functions read `DB_SCHEMA` from env.

- **transactions**: Core ledger. Fields: `date`, `service_start`, `service_end`, `description`, `category_id`, `amount_usd`, `daily_cost`, `service_days`, `payment_type`, `credit`, `tag`
- **categories**: Hierarchy with `parent_id`. Includes `is_expense` flag.
- **tags**: Trip/event metadata with `start_date`, `end_date`, `tag_type`
- **accounts**: Balance sheet accounts (checking, savings, credit, investment)
- **balance_snapshots**: Point-in-time account balances (`account_id`, `snapshot_date`, `balance_usd`)
- **portfolio_snapshots**: Investment allocation breakdown by account

## App Tabs
1. **Income Statement** — Monthly breakdown by category with cross-year "All" view
2. **Balance Sheet** — Net worth from latest snapshots, with snapshot reminder banner
3. **Tags** — Trip/event expense tracking with accrual-based totals
4. **Ledger** — Paginated transaction list with filters (search, category, payment type, date range)
5. **Entry** — Add new transactions
6. **Export** — TSV/JSON download (all, new-only since import)

## UI conventions (mobile + desktop)

- Shared layout lives in [`css/app.css`](css/app.css) and [`js/ui.js`](js/ui.js). Use **`formGrid` / `uiField`**, **`openSheet`**, **`respList`**, and **`segmented`** for new UI — no new inline multi-column `gridTemplateColumns` in feature modules.
- Breakpoint **`700px`**: `isMobile()` / `@media (max-width:700px)`. Verify at **402px and 440px** widths before shipping UI (`?debug=layout` outlines overflow offenders).
- **`today()`** in `helpers.js` is local calendar date — use it for “today” defaults, not `toISOString().slice(0,10)`.

## Conventions

- All functions are plain globals (no module system, no `window.app` prefix)
- Constants: `UPPER_CASE` (`PARENT_CATS`, `CC`, `PTS`, etc.)
- State: `state.tab`, `state.year`, `state.page`, `state.lf` (ledger filters)
- Never use `!` in JS strings (breaks execution)
- Deploy: `npx netlify-cli deploy --prod`
- Supabase default 1000-row limit — always paginate with offset loop

## Known Patterns & Gotchas

- **Pagination required**: Supabase 1000-row default limit caused silent data truncation. Always use paginated fetch for transactions.
- **Subcategory rollup**: When computing parent category totals, sum children into parent. Don't count both.
- **Cross-year view**: The "All" year tab aggregates by year. Must exclude `investment` and `financial` from expense totals to match single-year views.
- **Tag accruals**: Tags use `daily_cost × overlap_days` not raw `amount_usd`. Overlap = intersection of [service_start, service_end] with [tag_start, tag_end].
- **Service days**: `service_days = service_end - service_start + 1` (inclusive).
- **Internet credits attach to Astound**: As of Nov 2026 the home internet bill is Astound, not AT&T. Payslip Connectivity Reimbursement Fund credits link to the Astound utilities charge for that month (`commitPayslipImport` and the import-side link in `js/import-review.js`). AT&T rows are the mobile bill and must not receive those credits.
- **Household Zelles are one movement in two ledgers**: `findHouseholdZelleMatches` (`js/import-engine.js`) matches an imported Zelle naming another household member to their opposite-signed Zelle (same amount, ±4 days) and joins its group. If that group already has the importer's Splitwise share (approved, or pending in `pending_shared_txns`), only the cash leg posts and a pending share is approved at commit. Otherwise it is a transfer against Splitwise. Members can read but not write each other's rows, so links join the other member's existing group.
- **Group/parent labels with dates use the service period, not the posted date**: When the AI (or `generateGroupLabel`) names a linked parent and appends a date, that date is `service_start`–`service_end` (e.g. Pronto pay period Jun 16-30), never the bank posting date. Posted Oct 28 for a June paycheck must not become "Oct 16-31". See `applyServicePeriodLabel` / `fmtServiceSpan` in `js/helpers.js`.
- **Transactions carry many tags**: `transactions.tags` (`text[]`) is the source of truth; the trigger `transactions_sync_tags` keeps the legacy `tag` column equal to `tags[1]` (or `''`). App writes send `tags` (use `parseTags`), reads use `txnTags(t)`, and filters use `tagsFilterQS(name)` (`tags=cs.{"name"}`), never `tag=eq.`. Tag inputs take comma-separated names, and import candidates keep `c.tag` as that string until commit. A row counts at full accrual in every tag it carries (`get_tag_summaries*` unnest `tags`).
- **Bank feed by email (Shilpa, FEA-129E)**: Her Claude has no Supabase access, so it emails the `ingest_bank_feed` payload plus a token (subject "Disciplan bank feed") to the Postmark inbound address. `inbound-email` hands it to `bank_feed_email_receive`, which checks sender + token hash (`bank_feed_senders`), dedupes by Message-ID (`bank_feed_inbox`), links new accounts by her `payment_type` label (her checking/savings/credit only, never an account mapped to someone else), stages rows as `source='plaid_email'`, and the function emails back the summary plus next `fetch_from`. The plaintext token and her setup message are only in `~/.disciplan/` on Mark's laptop (`shilpa-message.md`). `inbound-email` is now two files: the Management API deploy (`/v1/projects/<ref>/functions/deploy?slug=inbound-email`, `verify_jwt:false`) must upload both `index.ts` and `bank-feed-email.ts`.
- **Later bank-feed emails correct earlier ones (FEA-132)**: emails apply in arrival order, latest wins. A resent `transaction_id` replaces a waiting row (no `hints` key keeps the old hints, `{}` clears). A changed date/amount on an imported/covered row, or an id in `accounts[].removed`, opens a `bank_feed_corrections` row; the ledger never changes on its own. The owner applies, deletes or ignores it via `bank_feed_correction_resolve` (Entry → Import → Bank feed → "corrections from the bank"). An ignored correction stays closed for the same content.
- **Google sign-in links by email (FEA-133)**: "Continue with Google" relies on Supabase's automatic identity linking, so it lands on the existing `auth.users` row only when the Google email matches the Disciplan email (true for Mark and Shilpa) and `profiles.auth_uid` keeps working. A member whose Gmail differs would need `linkIdentity` (not built). Auth redirects (Google, reset links) come back in the URL hash, which the hash router also uses: `AUTH_REDIRECT` in `js/config.js` reads it before supabase-js consumes it, and `checkAuthAndInit` clears it. Auth email (reset links) goes through Postmark SMTP (server `disciplan`, sender mark@disciplan.dev; values in `~/.disciplan/postmark.json`, Google OAuth client in `~/.disciplan/google-oauth.json`). The Google app is in Testing mode, so a new member must be added as a Google test user. **Keep `disable_signup: true`**: `transactions` and `accounts` still carry a legacy `Allow all` policy, so any authenticated user can read and write every row. Closed signups are what stop a random Google account from becoming one (linking to an existing user still works). New members are created with the admin API. **Keep `disable_signup: true`**: `transactions` and `accounts` still carry a legacy `Allow all` policy, so any authenticated user can read and write every row. Closed signups are what stop a random Google account from becoming one (linking to an existing user still works). New members are created with the admin API. Reading Gmail (`gmail.readonly`) is a restricted scope (Google verification + paid security assessment, or Testing mode with 7-day tokens), so it is a separate project from sign-in.
- **Number formatting**: Tables show full digits (right-justified, mono font). Charts use K/M abbreviations.
- **Subcategories**: Collapsed by default with toggle arrows.
- **Anthropic API efficiency (design it in from the start)**: Any multi-turn / tool-use LLM feature MUST use **prompt caching** (`cache_control: {type:"ephemeral"}` on the static prompt prefix) — cached input is billed at 0.1×, and without it every tool-use turn re-bills the entire context (this is what made the newsletter expensive; prompt caching should have been in the original design). Also: fold data needs into 0–2 tool calls, never re-query facts already in the payload, do simple arithmetic in-prompt, and size `max_tokens` to avoid truncation-retries. When adding an LLM feature, budget tokens/cost up front and surface it in `insight_log` (see `tool_calls`, `cache_read_tokens`, `cache_write_tokens`).
- **Never linearly project one-time / lump-sum costs (Mark's repeated feedback)**: `daily_cost` in the income-statement map (`expenses[mk]`) is the **FULL-month accrual** — it already spreads rent/subscriptions across the whole month and includes future service days. NEVER divide a full-month accrual by fraction-elapsed to "project" it (that triples an early-posting rent to ~$6k). The correct pace projection uses **accrued-through-today** (`daily_cost × overlap(service, [month_start, today])`, see `overlapDays`) extrapolated linearly: for fixed costs this reconstructs the true monthly total; for variable costs it's an honest run-rate. `budget_pace` uses `features.accruedMtdByCategory` for exactly this reason.
- **Unicode in comment separators**: The `index.html` section headers use `●` (U+25CF, multi-byte UTF-8) in comment lines like `// ●●●●...`. The Edit tool's string matching can fail on these characters. **Workaround**: Use Python file manipulation or `sed` with line numbers to insert/edit near these separator lines. Never try to match separator lines directly with the Edit tool. Use `grep -n` to find exact line numbers first, then insert relative to ASCII-only anchor lines (e.g., `// INCOME STATEMENT`).
- **Schema namespace**: All tables live in `disciplan.` (not `public`). New migrations MUST qualify table names with `disciplan.` AND include explicit GRANT blocks (see template below) — Supabase removed auto-grants for new tables on existing projects starting Oct 30, 2026. The `ALTER DEFAULT PRIVILEGES` set in `20260513000003_disciplan_schema.sql` covers most cases, but per-migration grants are the reliable belt-and-suspenders.
- **Migration workflow (prevents history drift — non-negotiable)**: The remote migration history repeatedly desynced because migrations were applied out-of-band. **On this laptop, never use the Supabase CLI** (see Santa bullet below). (1) **CREATE** migrations by hand as `supabase/migrations/YYYYMMDDHHMMSS_<name>.sql` with a unique 14-digit version. NEVER hand-name an 8-digit `YYYYMMDD` version or reuse a number (both break local↔remote matching). (2) **APPLY** via the Management API in the same transaction as the `schema_migrations` insert (steps below). Do NOT apply schema via the Supabase dashboard SQL editor without recording history. (3) Before a DB release, query `supabase_migrations.schema_migrations` and confirm every local file has a matching remote row. Full root-cause writeup + recovery runbook: `tasks/migration-history-reconcile.md`.
- **The Supabase CLI is blocked by Santa on Mark's Pinterest laptop**: any `npx supabase ...` invocation dies instantly with **exit code 137** (SIGKILL) and no output — Santa (Pinterest's binary allowlisting, `#santa`) refuses the unsigned `supabase` binary. Don't retry it, don't try to reinstall it, and don't misread 137 as a network/auth problem. Apply migrations through the **Management API** instead, which still keeps history aligned because you record the version yourself in the same transaction:
  1. Token: `security find-generic-password -s "Supabase CLI" -w | sed 's/^go-keyring-base64://' | base64 -d` (the CLI left a PAT in the keychain). Never echo it.
  2. `POST https://api.supabase.com/v1/projects/mjuannepfodstbsxweuc/database/query` with `{"query": "..."}` runs arbitrary SQL as owner.
  3. Send `BEGIN;` + the migration file + an `INSERT INTO supabase_migrations.schema_migrations (version, name, statements) VALUES (...) ON CONFLICT (version) DO NOTHING;` + `COMMIT;`. Recording the row is what `db push` does, so a future `db push` stays a clean no-op — this is NOT the untracked dashboard-SQL-editor mistake.
  4. Version numbers still must be unique 14-digit `YYYYMMDDHHMMSS` (name the file by hand since `migration new` can't run).
  5. Verify with a follow-up query (`to_regclass`, row counts, `pg_policies`), and test guarded RPCs by wrapping `SET LOCAL ROLE authenticated` in a `BEGIN; ... ROLLBACK;` so the check leaves no data behind. The public **anon** key cannot read `disciplan.*` at all (`42501 permission denied for schema disciplan`) — that's expected for every table, not a grant bug; the app talks to PostgREST with an authenticated JWT.

### New-table migration template

```sql
CREATE TABLE IF NOT EXISTS disciplan.your_table (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  -- ...
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Explicit grants (defense vs Supabase Oct 30, 2026 auto-grant removal)
GRANT SELECT, INSERT, UPDATE, DELETE ON disciplan.your_table TO authenticated;
GRANT ALL                            ON disciplan.your_table TO service_role;

ALTER TABLE disciplan.your_table ENABLE ROW LEVEL SECURITY;

CREATE POLICY "your_table_all" ON disciplan.your_table
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
```

## Payment Types
See `js/constants.js:PTS` (39 total).

---

# Workflow Rules

## 1. Plan Mode Default
- Enter plan mode for ANY non-trivial task (3+ steps or architectural decisions)
- If something goes sideways, STOP and re-plan immediately — don't keep pushing
- Use plan mode for verification steps, not just building
- Write detailed specs upfront to reduce ambiguity

## 2. Subagent Strategy
- Use subagents liberally to keep main context window clean
- Offload research, exploration, and parallel analysis to subagents
- For complex problems, throw more compute at it via subagents
- One task per subagent for focused execution

## 3. Self-Improvement Loop
- After ANY correction from Mark: update memory (`/memory/`) with the pattern
- Write rules for yourself that prevent the same mistake
- Ruthlessly iterate on these lessons until mistake rate drops

## 4. Verification Before Done
- Never mark a task complete without proving it works
- For UI changes: describe what changed and how to verify on disciplan.netlify.app
- For data changes: run a validation query against known values
- Ask yourself: "Would a staff engineer approve this?"

## 5. Demand Elegance (Balanced)
- For non-trivial changes: pause and ask "is there a more elegant way?"
- If a fix feels hacky: "Knowing everything I know now, implement the elegant solution"
- Skip this for simple, obvious fixes — don't over-engineer
- This is a single-file app. Keep it that way unless there's a strong reason not to.

## 6. Autonomous Bug Fixing
- When given a bug report: just fix it. Don't ask for hand-holding.
- Point at logs, errors, failing tests — then resolve them
- Zero context switching required from Mark
- Go fix failing CI tests without being told how

## 7. Disciplan-Specific Rules
- **Always pull latest `index.html` from git before editing** — the file changes frequently
- **Validate accrual math** against known values (e.g., Japan tag = ~$6,979)
- **Test mobile** — the app must work on phone. Use `hide-m` class for optional columns.
- **Update roadmap splits when completing items**: (1) add release note to `roadmap/RELEASES.md` under current version, (2) move item from `roadmap/ACTIVE.md` to `roadmap/COMPLETED.md`, (3) run `bash scripts/build-roadmap.sh` to regenerate `ROADMAP.md`. Never edit `ROADMAP.md` directly.
- **Versioned release checklist** — when releasing as `vX.Y.Z` (tag/push/deploy), update the visible UI version label in `index.html` (header badge) to exactly `vX.Y.Z` in the same change set before deploy.
- **Token estimate in release notes** — every release note bullet must end with `(~X,XXX tokens)` estimating the implementation cost. Estimate: files read × lines × ~4 tokens/line + overhead. Round to nearest 500.
- **Deployment** — ⚠️ NEVER run `npx netlify-cli deploy --prod` unless Mark has explicitly said "deploy" or "ship it" or "deploy as vX.Y.Z" in the current conversation. Netlify free tier has a hard token budget — unauthorized deploys waste it. The correct workflow is: make changes → commit → push → STOP and wait. Do not deploy speculatively, do not deploy "to be helpful", do not deploy as part of completing a task unless explicitly instructed.

## Task Management

1. **Plan First**: Use plan mode or outline steps before implementing
2. **Verify Plans**: Check in with Mark before starting implementation
3. **Track Progress**: Mark items complete as you go
4. **Explain Changes**: High-level summary at each step
5. **Capture Lessons**: When Mark asks you to remember something, write it to `CLAUDE.md` (committed to the repo) so all agents see it — not just session memory files.

## Core Principles

- **Simplicity First**: Make every change as simple as possible. Impact minimal code.
- **No Laziness**: Find root causes. No temporary fixes. Senior developer standards.
- **Minimal Impact**: Changes should only touch what's necessary. Avoid introducing bugs.
- **Data Accuracy**: Financial data must be correct. When in doubt, validate against the spreadsheet CSVs.
