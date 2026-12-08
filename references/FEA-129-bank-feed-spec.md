# FEA-129 — Bank Feed import (Plaid via Claude → Disciplan statement import)

**Status:** Planned · **Owner:** Mark · **Written:** Dec 4, 2026, against `main` @ `d8a5f52` (v3.1.5) and the live schema (read-only). Revised the same evening with Mark's decisions (§13).
**Relates to:** FEA-09 (Plaid Integration) becomes Phase 4: Plaid inside the app, for true automation.
**Put this file at:** `references/FEA-129-bank-feed-spec.md`.

---

## 1. Goal

Mark says "sync Disciplan" in a Claude chat. Claude reads **posted** transactions and balances for Mark's Chase accounts from the Plaid connector, adds context from his **Trips** and **Shopping** apps as per-row hints, and writes the new rows to a Supabase staging table through one idempotent Postgres function. In Disciplan, the existing **statement import** (Entry tab ▸ Import) gets a second input next to "CSV or PDF": **Bank feed**. It loads the staged rows as JSON and runs them through the exact same pipeline and review table a CSV upload uses. Mark approves there.

Disciplan also compares each account's bank balance with the ledger and shows what's unexplained (missing or duplicate transactions).

**Shilpa (email route, deferred to FEA-129E, §6.5):** her Claude syncs her own Plaid link and emails the new transactions to Disciplan's import inbox. Disciplan stages them automatically and they go through the same Bank feed flow. Designed after Mark's route ships.

Scope decisions (Mark, Dec 4):
- **Mark: Supabase staging route (this spec). Shilpa: email route, later** (Dec 7). No Supabase access for Shilpa's Claude.
- **Posted transactions only.** Pending charges are not sent; bank balances normally exclude them.
- **No approval step on the Claude side.** Staging is safe because nothing reaches the ledger until Mark saves in Disciplan. Claude must not resend transactions that are already staged.
- **Same import UI as today.** No new review screen.
- **No reminders.** Mark triggers syncs manually.

Claude never writes to `disciplan.transactions`.

---

## 2. What the code does today (verified)

| Area | Where | What matters |
|---|---|---|
| Statement import | `js/entry.js` ~L290–365 | File → `parseCSV` / WF PDF → `detectBankProfile` → `transformCSVRow` per row → `aiCategorize` → `applyAIResults` → `findDuplicates` → `findHouseholdZelleMatches` → `findTransferPairs` → `findCCImportMatches` → `renderReviewTable` → Save → `commitImport`. **All import heuristics live here, in the browser.** |
| Bank profiles | `js/constants.js` `BANK_PROFILES` | `chase` (cards: `Amount` negated, `Type==="Payment"` ⇒ CC payment, `Type==="Return"`), `chase_checking` (`classifyRow`: card bill pays skipped, payroll skipped, ATM/Venmo/Splitwise/Zelle/Rakuten/Wise as transfers, inflows as income; reads `Type` like `ATM`, `LOAN_PMT`, `QUICKPAY_*`). |
| Row transform | `js/import-engine.js` `transformCSVRow` | Output `amount_usd`: **positive = money out**, the same sign as Plaid's `amount`. Sets `_isCCPayment/_ccPaymentPair`, `_isTransfer/_transferTo`, rent, payroll skip. |
| Dedup | `findDuplicates` | Exact `date` + amount within $0.02 + same `payment_type`. |
| AI | `js/ai-categorize.js` `aiCategorize` | Browser → `ai-categorize` edge proxy (`callClaude`, forwards `system`). Merchant patterns, sample descriptions, subscriptions, `ai_rules`. One user message, **no prompt caching**, 40 rows/batch × 4 parallel. |
| AI application | `applyAIResults` | Sets category/description, then **resets service periods from category defaults**. Anything set earlier is overwritten. |
| Commit | `js/import-review.js` `commitImport` (L842) | Batch `import-<ISO16>`; writes `bank_description`, `bank_category`, `ai_original`; CC-payment Side B; transfer counter-legs; links; rent splits; reimbursements; Astound link; cashback; monthly checklist tick. Owner stamped by `sb()` via `writeOwner()` only if `owner` is undefined. Returns `{imported: valid,…}` without inserted ids. |
| External-feed template | `splitwise_expenses` | Stable external id, `content_hash`, status, `raw`, `dismissed_at`. Model for the staging table. |
| Balances | `get_ledger_balances_scoped` | `−SUM(amount_usd)` per `payment_type` (account label). Cards negative. The live `account_balances` view (same math, unscoped) has no repo migration. |
| Accounts | `disciplan.accounts` | Mark's Chase labels: Chase Chequing, Chase Sapphire, Chase United, Chase Freedom (unused, last row Jan 2023), plus Chase Savings, Chase Aeroplan. |
| Audit | `audit_log` trigger | Ledger edits are logged automatically. |
| Tags | `disciplan.tags` | Trip tags exist (`cdmx26` Nov 25–30, `patagonia` Dec 10–25) plus long-running ones (`pets`, `bf2025`, `bub-wedding`). `ensureTagExists` opens the "New Tag Detected" modal. |
| Migrations | Management API apply; CLI blocked by Santa | **Drift:** 4 live `schema_migrations` versions with no repo file: `20260731170000`, `20261014105200`, `20261106172000`, `20261106174900`. No Supabase branches, no local stack. |
| Roadmap | `roadmap/*.md` + `build-roadmap.sh` | Highest IDs: FEA-128, INF-07, BUG-34. FEA-09 "Plaid Integration" in Future. |

Design consequences:
1. Stage into a new `bank_feed_txns` table, not `pending_imports` (the email inbox has none of the statement heuristics).
2. The app turns staged rows into the same candidate objects a CSV produces, by building a synthetic CSV row per transaction and calling `transformCSVRow` unchanged. From there it is the existing flow.
3. AI runs in the browser when the feed is loaded, as it does for CSVs.
4. Test inside `BEGIN … ROLLBACK` through the Management API (DDL is transactional); apply for real only when Mark says so in the Cursor session.

---

## 3. Flow

```
Claude chat (Mark, live)
  bank_feed_state()  ──► which Plaid ids are already staged, where to fetch from, tags, rules
  Plaid connector    ──► balances + POSTED transactions since fetch_from
  Trips (trips) + Shopping (shop) ──► per-row hints
  only unseen or changed rows ──► select disciplan.ingest_bank_feed($feed$…$feed$::jsonb, false)

Postgres: bank_account_map · bank_feed_txns · bank_balance_checks · bank_sync_runs
  upsert by Plaid id · auto-cover rows already in the ledger · balance check

Disciplan ▸ Entry ▸ Import
  input: [CSV or PDF]  or  [Bank feed (N new)]  + Payment Account
  Bank feed → staged rows (JSON) → synthetic statement rows → transformCSVRow
  → same AI / dedup / transfer / CC-payment steps → same review table → Save
  → commitImport → staged rows marked imported / covered / dismissed
```

---

## 4. Schema (migration `YYYYMMDDHHMMSS_bank_feed.sql`)

All in `disciplan.`, explicit GRANTs, RLS per the repo template: authenticated SELECT `USING (true)`; UPDATE on `bank_feed_txns` with `can_write(owner, household_id)`; no INSERT/DELETE for authenticated (inserts happen only in the RPC).

### 4.1 `bank_account_map`
`id` identity PK · `source` text default 'plaid' · `external_account_id` text · `institution` · `name` · `official_name` · `mask` · `plaid_type` · `plaid_subtype` · `payment_type` (must exist in `accounts.label` for the owner) · `owner` · `household_id` · `profile` (`chase` | `chase_checking`, key into `BANK_PROFILES`) · `balance_kind` (`asset` | `liability`, from `accounts.account_type`) · `feed_start_date` date · `is_active` · timestamps. Unique `(source, external_account_id)`.

### 4.2 `bank_feed_txns`
| column | notes |
|---|---|
| id | identity PK |
| source | `plaid_claude` now, `plaid_direct` in Phase 4 |
| external_txn_id | Plaid `transaction_id`; unique with `source` |
| account_map_id, payment_type, owner, household_id | from the map |
| date | Plaid `date` (posting date) |
| authorized_date | ≈ Chase card CSV "Transaction Date" |
| amount numeric(12,2) | **Plaid sign = Disciplan `amount_usd` sign** (positive = money out) |
| iso_currency, name, merchant_name, pfc_primary, pfc_detailed, payment_channel, location jsonb | as sent; `name` has digits masked by the connector |
| content_hash | md5(date, authorized_date, amount, name, merchant_name) |
| raw jsonb | last version seen |
| status | `waiting` (staged, not yet imported) · `imported` · `covered` (already in the ledger) · `dismissed` |
| review_flag | null · `possible_duplicate` · `waiting_card_import` |
| review_detail jsonb | candidate ids, old/new values |
| txn_id bigint | ledger row it became (`imported`) or matched (`covered`) |
| cover_reason | `ledger_match` · `backfill_match` · `payslip_batch` · `card_import_pair` · `review_skip:<reason>` |
| hints jsonb | from Claude (§7) |
| ai_result jsonb | cached `{cat, conf, desc, hint_hash, at}` so reloading doesn't re-bill |
| final_category_id, final_description, final_tag, was_edited | set at Save, for hint/AI accuracy stats |
| first_seen_run, last_seen_run, first_seen_at, last_seen_at, resolved_at, dismissed_at | |

Indexes: `(owner, status)`, `(account_map_id, date)`, partial on `txn_id`. **Nothing is ever deleted.**

### 4.3 `bank_balance_checks`
Per account per run: `run_id, account_map_id, payment_type, owner, household_id, as_of, bank_current, bank_available, bank_limit, bank_equiv, ledger_balance, unimported_impact, gap, status ('ok'|'mismatch'|'no_balance')`.

### 4.4 `bank_sync_runs`
`id, source, actor, started_at, finished_at, window_start, window_end, accounts jsonb, context jsonb (trip list), summary jsonb, payload_hash`.

---

## 5. Functions

`SET search_path = disciplan, public`. `ingest_bank_feed`, `bank_feed_state`, `map_bank_account`: EXECUTE revoked from public/anon/authenticated, granted to service_role (the Supabase MCP runs as the project owner). `bank_feed_diagnostics`: granted to authenticated, SECURITY INVOKER.

### 5.1 `ingest_bank_feed(p_payload jsonb, p_dry_run boolean default false) returns jsonb`

`p_dry_run` exists for testing: same code path, writes done in a `BEGIN … EXCEPTION` block, a sentinel exception rolls them back, and the summary is returned. The Claude skill uses real runs.

Payload: Plaid field names (`account_id`, `balances`, `transactions[].transaction_id`, `personal_finance_category`, `pending`, optional `hints`); the full shape is in the header of `supabase/migrations/20261207163000_bank_feed.sql`.

Per account in `p_payload.accounts`:
1. **Map** by `(source, external_account_id)`. Unmapped → `unmapped_accounts` (with a remap suggestion if institution + mask + subtype match an existing map). Skip.
2. **Window:** ignore rows dated before `feed_start_date`. Ignore any row with `pending: true` (count it in `skipped.pending`).
3. **Upsert** by `(source, external_txn_id)` (the skill normally sends only unseen ids, but repeats must be harmless):
   - new → insert `status='waiting'` with hints;
   - already staged, status `waiting` → update fields/hash/hints in place (clear `ai_result` if hints changed);
   - already staged, any other status → touch `last_seen_*` only. Never reopen an imported, covered or dismissed row.
4. **No absence detection.** The payload deliberately omits already-staged rows, so a missing row means nothing. Reversals show up as their own credit transactions.
5. **Auto-cover** (new `waiting` rows only):
   - **ledger match:** a `transactions` row with the same `payment_type` and owner, `|amount_usd − amount| < 0.02`, date within ±3 days of `date` or `authorized_date`, not already claimed by another imported/covered feed row. Exactly one → `covered`, `cover_reason='ledger_match'` (`backfill_match` on the account's first run), `txn_id` = match. Several candidates or competing feed rows → stays `waiting`, `review_flag='possible_duplicate'`, candidates in `review_detail`.
   - **payslip:** checking inflow whose amount equals −SUM of a `payslip-%` batch on that account within ±5 days → `covered/payslip_batch`.
   - **card payment:** checking outflow that pays a card and matches an existing "`<card>` Bill Payment" row → `covered/card_import_pair`; none yet → stays `waiting`, `review_flag='waiting_card_import'` (today's convention: the card side owns CC payments). Re-checked every run.
6. **Balance check** (§8.1) → `bank_balance_checks`.
7. **Run log** → `bank_sync_runs`, with `p_payload.context`.

Validation errors → `{ok:false, errors:[…]}`, nothing written.

Returns:
```json
{"ok": true, "dry_run": false, "run_id": 12,
 "accounts": [{"payment_type": "Chase Sapphire", "mask": "1234",
   "new": 6, "updated": 0, "unchanged": 0, "auto_covered": 2, "possible_duplicates": 0,
   "flags": {"waiting_card_import": 0},
   "hints_received": 3,
   "balance": {"bank_equiv": -1834.20, "ledger": -1612.07, "unimported_impact": -222.13, "gap": 0.00, "status": "ok"}}],
 "unmapped_accounts": [], "skipped": {"before_feed_start": 0, "pending": 0},
 "alerts": ["Chase Chequing: gap $-412.18, unchanged since Dec 3"]}
```

### 5.2 `bank_feed_state(p_actor text default 'mark') returns jsonb`
What the skill reads before calling Plaid, so it only sends what's new:
```json
{"accounts": [{"account_map_id": 1, "external_account_id": "…", "mask": "1234",
   "payment_type": "Chase Sapphire", "profile": "chase", "feed_start_date": "2026-11-06",
   "fetch_from": "2026-11-28", "last_run_at": "…", "waiting_import": 7, "last_gap": 0.00,
   "seen": ["<external_txn_id>", "…"]}],
 "tags": [{"name": "patagonia", "start_date": "2026-12-10", "end_date": "2026-12-25", "tag_type": "trip"}],
 "rules": ["…active ai_rules.rule_text…"],
 "categories": ["entertainment","accommodation","games","food","groceries","restaurant","home","rent","furniture","health","personal","clothes","tech","transportation","utilities","financial","other","income"]}
```
- `fetch_from` = last real run date − 7 days (posted dates can land a few days late), never before `feed_start_date`; first run = `feed_start_date`.
- `seen` = ids of every staged row for that account dated on/after `fetch_from`, any status. The skill drops Plaid rows whose id is in `seen`, so already-staged transactions are never resent. (Posted rows rarely change; if one does, Mark sees it in the ledger, and Phase 4's cursor-based sync will catch modifications properly.)

### 5.3 `map_bank_account(...) returns jsonb`
`(p_external_account_id, p_institution, p_name, p_official_name, p_mask, p_plaid_type, p_plaid_subtype, p_payment_type, p_profile, p_owner default 'mark', p_feed_start_date default null, p_source default 'plaid')`. Validates the label exists for the owner, derives `balance_kind`. Default `feed_start_date` = **greatest(latest ledger date on that label − 14 days, today − 30 days)**, so a dormant card (Chase Freedom, last row 2023) doesn't trigger a years-long backfill. Upsert on `(source, external_account_id)`.

### 5.4 `bank_feed_diagnostics(p_account_map_id bigint) returns jsonb` (Phase 3)
See §8.2.

---

## 6. App: Bank feed as an input to the existing Import

### 6.1 UI (same flow, one new input)
- In the existing Import card on the Entry tab, next to **CSV or PDF**, add a **Bank feed** source button showing the count of waiting rows ("Bank feed · 12 new"). Choosing it loads the staged rows instead of a file. Everything after that (status line, review table, edit modal, Save Approved) is the current UI.
- The feed may contain several accounts. The current flow imports one Payment Account per file, so the Bank feed input lists accounts with waiting rows and loads one account per run (default: the one with the most waiting rows), setting the Payment Account selector to it. The review table and Save are unchanged.
- A small badge on the Entry tab (same mechanism as `state.pendingEmails`) shows the waiting count.
- New module `js/bank-feed.js` (add to `index.html` and `sw.js`).

### 6.2 Adapter (JSON → statement rows)
For the chosen account, load `bank_feed_txns` with `status='waiting'`, build one synthetic row per transaction in the shape `BANK_PROFILES[profile]` expects, and call **`transformCSVRow(row, profile, payment_type, bulkTag, i)` unchanged**:
- **`chase` (cards):** `Transaction Date` = `authorized_date ?? date` (MM/DD/YYYY), `Description` = `name`, `Amount` = `−amount`, `Category` from `pfc_primary` (FOOD_AND_DRINK→"Food & Drink", GENERAL_MERCHANDISE→"Shopping", TRAVEL→"Travel", ENTERTAINMENT→"Entertainment", gas detail→"Gas", groceries detail→"Groceries", RENT_AND_UTILITIES→"Bills & Utilities", MEDICAL/PERSONAL_CARE→"Health & Wellness", HOME_IMPROVEMENT→"Home"), `Type` = `"Payment"` for card payments (`pfc_primary='LOAN_PAYMENTS'`, a credit-card-payment detail, or `name` like PAYMENT THANK YOU / AUTOMATIC PAYMENT), `"Return"` for other credits, else `"Sale"`.
- **`chase_checking`:** `Posting Date` = `date`, `Description` = `name`, `Amount` = `−amount`, `Type` synthesized so `classifyRow` takes the same branches as for CSVs (`ATM` for ATM withdrawals, `LOAN_PMT` for card payments, `QUICKPAY_DEBIT/CREDIT` for Zelle, otherwise `ACH_DEBIT`/`DEBIT_CARD`/`ACH_CREDIT` by direction and channel).
- Attach `_feedId`, `_hints`, and the monthly-checklist fields the CSV path sets.
- Keep a dev check (`scripts/verify-bank-feed-adapter.js`, node) that maps fixture rows for: card purchase, card return, card payment, checking debit, ATM, Zelle, payroll, Venmo, card payment from checking.

### 6.3 Pipeline (identical to CSV, plus three hooks)
1. `aiCategorize` with hints (§7.3) for rows lacking a cached `ai_result` or with a changed hint hash; cached rows reuse `ai_result`. Save new results back to the staged row.
2. `applyAIResults`.
3. **Hint overrides after `applyAIResults`** (§7.2).
4. `findDuplicates`, `findHouseholdZelleMatches`, `findTransferPairs`, `findCCImportMatches` — unchanged.
5. **CC-payment funding prefill:** a card `_isCCPayment` row whose amount matches a staged or ledger checking row (±3 days) gets `_ccPaymentPair.payment_type` = Chase Chequing, so Mark doesn't have to pick it.
6. `renderReviewTable` — unchanged.

### 6.4 Save
- `commitImport` gains optional `opts.batchPrefix` (`bankfeed` → `bankfeed-<ISO16>`) and returns the inserted rows. Existing callers unchanged.
- After Save, update staged rows: approved → `imported` + `txn_id` + `final_*` + `was_edited`; skipped by the pipeline (Duplicate, payroll via payslip, CC payment via card import, transfer already paired) → `covered`, `cover_reason='review_skip:<_skipReason>'`; rows Mark skipped → `dismissed`. **None of these come back** on the next load, which is what stops repeats on the app side.
- Rows left untouched (Mark closed the review without saving) stay `waiting` and reappear next time, with their cached AI results.
- Rows the RPC auto-covered never appear in the review. A collapsed "Matched to existing Disciplan rows (n)" line under the status line lets Mark open them and send any back to review.

### 6.5 Safety net, balance line, and Shilpa's route (later)

**Duplicate safety net.** Add one JS step after `findDuplicates`: `findFeedLedgerMatches(candidates, payment_type)` marks a row as Duplicate (skipped, can be un-skipped, like today) when an existing ledger row has the same `payment_type`, amount within $0.02, date within ±3 days of `date` or `authorized_date`, and isn't already matched by another candidate. This is a second check behind the RPC's auto-cover and catches rows entered between the sync and the import (CSV dates are transaction dates, Plaid's are posting dates).

**Balance line.** Above the review table: "Bank $X · Disciplan $Y now · $Z after this import · gap $G", where X is the latest `bank_balance_checks.bank_equiv` for the account, Y comes from `get_ledger_balances_scoped` for that label, and Z adds the approved rows' impact (`−amount`). Shown before Save and refreshed after. Not stored.

**Shilpa (FEA-129E, designed after this ships).** Her Claude syncs her own Plaid link and emails new transactions in a fixed structured format to Disciplan's existing import inbox. The inbox recognizes the format, verifies the sender (address plus a shared token), and stages the rows in `bank_feed_txns` under `owner='shilpa'` with `bank_account_map` rows for her accounts, instead of the `pending_imports` email path (which skips the statement heuristics). From there it is the same Bank feed flow. Needs a `wells_fargo` adapter in §6.2. The earlier paste-box design is dropped.

---

## 7. Context hints (Trips, Shopping)

### 7.1 Shape (per transaction `hints`; all optional)
```json
{"source": "shopping | trips | journal | mark", "confidence": "high | medium | low",
 "note": "ASUS ZenScreen portable monitor — Shopping, ordered Dec 2",
 "description": "Amazon - ASUS ZenScreen Portable Monitor", "category_id": "tech",
 "tag": "patagonia", "tag_meta": {"start": "2026-12-10", "end": "2026-12-25", "tag_type": "trip"},
 "service_period": {"start": "2026-11-25", "end": "2026-11-30", "why": "Airbnb stay dates"},
 "link": {"txn_id": 16223, "kind": "refund_of | same_purchase", "why": "Return of the order"},
 "split_suggestion": {"person": "Shilpa", "share": 0.5, "why": "Shared trip lodging"},
 "refs": [{"app": "shopping", "id": "asus-zenscreen-ab12"}]}
```
Run-level `context` (stored on the run): `{"trips": [{"name", "start", "end", "tag", "places"}]}`.

### 7.2 How the app applies them (after `applyAIResults`)
| Field | Rule |
|---|---|
| `tag` | Set if the tag exists; with `tag_meta`, prefill the New Tag modal's dates/type. |
| `service_period` | Set start/end, recompute `service_days`, `daily_cost`. (An August Airbnb charge lands on the November trip.) |
| `link.txn_id` | Set `_linkToTransactionId`/`_linkToGroupId`; the existing commit links it. |
| `description`, `category_id` | `high` → override the AI result. `medium`/`low` → prompt context only. |
| `split_suggestion` | Display only: a button opening the existing Reimburse form prefilled. |

Hinted rows show a small ✦ Trips / ✦ Shopping marker in the review table with the `note` on hover/tap. That is the only visible change to the review table.

### 7.3 `aiCategorize` change
- Optional `hintsByIndex`; hinted items carry `"hint": {source, confidence, note, description, category_id, tag}`.
- New prompt section: *"CONTEXT HINTS FROM CLAUDE: some transactions carry a hint from the user's own shopping and trip records. Trust a hint for what the purchase was and how to describe it. USER-DEFINED RULES still win. Do not invent details beyond the hint."*
- Move the static prefix into `system` with `cache_control: {type:"ephemeral"}` (CLAUDE.md requires prompt caching; the proxy forwards `system`). Send the first batch alone so the cache is written, then the rest in parallel.

---

## 8. Reconciliation

### 8.1 Balance check (RPC, per account, per run)
- `ledger_balance = −SUM(amount_usd)` for the map's `payment_type` and owner.
- `bank_equiv`: asset → `current` (fallback `available`); liability → `−current`. Plaid `current` excludes pending for these accounts, which is why pending rows aren't needed.
- `unimported_impact = −SUM(amount)` over this account's staged rows with `status='waiting'` (includes `waiting_card_import`).
- `gap = bank_equiv − (ledger_balance + unimported_impact)`; `ok` if |gap| < 0.01, else `mismatch`.

Scoping chat: Chase United and Chase Sapphire reconcile exactly with this math. **Chase Chequing doesn't.** First real test of the diagnostics; never auto-fixed.

### 8.2 `bank_feed_diagnostics(account_map_id)` (Phase 3)
1. Current gap and its history across runs (stable ⇒ pre-feed history; changed ⇒ something new).
2. Staged rows still waiting (incl. `waiting_card_import`).
3. `dismissed` and `covered` rows; highlight any single row whose amount equals the gap.
4. Ledger-only rows on that account inside the feed window that no staged row claims (manual entries, possible duplicates).
5. One- or two-row combinations from 2–4 that sum to the gap within $0.01.
6. Suggested manual actions: open the row, restore a dismissed row, or post an adjustment via the existing `showBalanceAdjustment`.

### 8.3 UI
- In the Import card, under the Bank feed input: "4 accounts · 3 match · Chase Chequing off by $412.18 ›".
- Balance Sheet: status dot by each mapped account ("Bank $X · Disciplan $Y · checked 2h ago"); tap → diagnostics sheet (`openSheet`).

---

## 9. Phases and roadmap entries

| ID | Phase | Scope |
|---|---|---|
| INF-08 | P0 | Backfill the 4 missing migration files; commit this spec; roadmap rows. |
| FEA-129A | P1 | Migration: 4 tables + `ingest_bank_feed`, `bank_feed_state`, `map_bank_account`; rollback-only fixture tests; apply when Mark says. |
| FEA-129B | P2 | Bank feed input in the Import card, adapter, ledger-match safety net, balance line, hints + prompt caching, Save write-back. |
| FEA-129D | P3 | Diagnostics RPC, Import-card status line, Balance Sheet dots + sheet. |
| FEA-129E | after P2 | Shilpa's email route (§6.5): her Claude emails structured rows to the import inbox, staged under her owner, same Bank feed flow. |
| FEA-129C | later, optional | Phone layout for the import review table (benefits CSV too). |
| FEA-09 | P4, optional | Plaid inside the app (link flow, tokens server-side, cron edge function → same RPC with `source='plaid_direct'`). Removes the manual "sync" step for both of you. |

`roadmap/ACTIVE.md` ▸ Next Up:
```
| INF-08 | **Migration history backfill** | Infra | High | 4 live `schema_migrations` versions have no repo file (20260731170000, 20261014105200, 20261106172000, 20261106174900). Recreate them from `statements` so local and remote match before FEA-129A. |
| FEA-129A | **Bank feed: staging schema + ingest RPC** | Feature | **High** | Posted Plaid transactions and balances sent by Claude are staged via `disciplan.ingest_bank_feed(payload)` into `bank_feed_txns` (stable Plaid id, content hash, auto-cover of rows already in the ledger) plus `bank_account_map`, `bank_balance_checks`, `bank_sync_runs`. Idempotent. Spec: `references/FEA-129-bank-feed-spec.md`. |
| FEA-129B | **Bank feed input in statement import** | Feature | **High** | "Bank feed" source (staged rows) next to CSV/PDF in Entry ▸ Import. Staged rows become synthetic statement rows through `transformCSVRow`, then the existing AI, dedup, transfer, Zelle and CC-payment steps, review table and `commitImport`. Claude's Trips/Shopping hints set tags, service periods, links, descriptions. Saved/skipped rows never reappear. **Depends on:** FEA-129A. |
| FEA-129D | **Bank reconciliation + missing-transaction diagnostics** | Feature | Medium | Per-account bank vs ledger status (Import card line, Balance Sheet dots) and a diagnostics sheet: gap history, waiting/dismissed/covered rows, ledger-only rows, subset-sum hint. Manual fixes only. **Depends on:** FEA-129A. |
```
Future: add `| FEA-129C | **Mobile import review** | Feature | Low | Phone card layout for the shared import review table (Bank feed + CSV). |` and replace FEA-09's text with: *"Phase 4 of FEA-129: Plaid linked inside Disciplan, tokens server-side, cron edge function calling `ingest_bank_feed` with `source='plaid_direct'`. Removes the manual Claude sync for Mark and Shilpa."*

---

## 10. Test plan (fixtures, inside BEGIN … ROLLBACK)

`supabase/tests/bank_feed/` — synthetic Plaid-shaped JSON (fake ids, fake owner `test_owner`, test household and `accounts` rows created inside the transaction) and `bank_feed_test.sql` with assertions:
1. Map a fake card + checking; real run stages rows; identical payload again → `new=0`.
2. Dry-run flag leaves row counts unchanged.
3. `pending: true` rows are skipped and counted.
4. Rows before `feed_start_date` ignored.
5. Ledger row same amount 2 days off → `covered/backfill_match`; two equal ledger rows → `possible_duplicate`.
6. Checking card payment without a card-side pair → `waiting_card_import`; after inserting the pair → `covered/card_import_pair`.
7. Payslip batch sum matches a payroll deposit → `covered/payslip_batch`.
8. Resending an imported/dismissed row changes nothing; resending a `waiting` row with new hints updates them.
9. Unmapped account → reported, nothing staged.
10. Balance math for asset and liability: `ok` and `mismatch`.
11. `bank_feed_state` returns `seen` ids and `fetch_from`; changing hints on a `waiting` row clears `ai_result`.
12. `map_bank_account` default feed start for a dormant label is today − 30.

App-side (node checks in `scripts/verify-bank-feed-adapter.js`): `findFeedLedgerMatches` flags a ledger row 2 days off and leaves a same-amount row 5 days off alone; balance line math for a card and a checking account.

---

## 11. Phase 4 outline (not planned in detail)

An aggregator developer account with production access for personal use (Plaid, or lighter personal-use services such as SimpleFIN Bridge or Teller; compare current pricing and terms first), a link page in Disciplan, access tokens kept server-side (service-role-only table, like `splitwise_accounts`), and a `bank-feed-sync` edge function on `pg_cron` that pulls posted transactions since a cursor and calls `ingest_bank_feed` with `source='plaid_direct'` per owner. Hints would then come only when Claude adds them in a chat. Shilpa's accounts (already in `bank_account_map` via FEA-129E) would switch from her emailed syncs to the cron.

---

## 12. Out of scope for v1

Pending transactions · Supabase access for Shilpa's Claude · reminders/nudges · auto-accept rules · a new review UI.

## 13. Decisions (resolved Dec 4)

1. Staging table + the existing statement import flow (JSON in, same review UI). ✅
2. Fourth Chase card = Chase Freedom, unused. Map it; feed start = today − 30. ✅
3. Claude stages without asking; Mark approves in Disciplan. Claude never resends rows already staged. ✅
4. Mark via Supabase staging; Shilpa via an emailed sync that Disciplan stages automatically (FEA-129E, Dec 7, replaces the Dec 5 paste route). Designed after Mark's route. ✅
5. No reminders; manual trigger. ✅
6. Posted transactions only. ✅
7. Testing inside BEGIN/ROLLBACK on live; real apply only on Mark's word in Cursor. (default)
