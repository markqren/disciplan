# Disciplan — Roadmap & Feedback Tracker

**Last updated:** Dec 29, 2026 | [disciplan.netlify.app](https://disciplan.netlify.app) | Stack: index.html + js/*.js modules + Chart.js + Supabase

---



## 🚀 Releases

### v3.7 — Dec 28, 2026

#### Unreleased
<sub>Forwarded emails go to the ledger of whoever sent them</sub>

##### Fixes
- **Email imports pick the right ledger (FEA-140)** — Approving forwarded emails with another member's ledger open saved them there. Each email now goes to the ledger of the person who forwarded it, along with its cash back record, and the review list says so when that isn't the ledger on screen. Members see only their own forwarded emails. (~20,000 tokens)

#### v3.7.4
<sub>Splits belong to whoever paid, not whoever is signed in</sub>

##### Fixes
- **Splits made in another member's ledger (FEA-139)** — Importing Shilpa's bank feed from Mark's login treated "Mark" as the payer, so his share was dropped without a word and Splitwise recorded him as having paid. The owner of the charge now decides who paid and who gets the share. Those shares wait in the other person's approvals, which add the expense to Splitwise with the right payer; a split with someone outside the household asks for the payer's own login. (~30,000 tokens)

#### v3.7.3
<sub>Utilities cover what they cover, not always a month</sub>

##### Fixes
- **Utility service periods are inferred (FEA-138)** — In-flight and day Wi-Fi, lockers, postage and locksmiths count on their day. An eSIM covers the trip it is tagged to. Dates or a length in the text ("Aug 5 - 14", "7 days", "annual") are used as written, and other one-off utilities bought on a trip count on their day. Home bills and subscriptions stay monthly, and so does anything with no clue. The AI categorizer can say how many days a charge covers, and the email agent can mark a single-day one. Applies to every import, the edit forms and the Entry tab. (~25,000 tokens)

#### v3.7.2
<sub>Approve shares in one tap, even ones that never reached Splitwise</sub>

##### Features
- **Add a missing share to Splitwise for the person who paid (FEA-137)** — When a share someone sent you isn't on Splitwise, approving it can add the expense from your own connection with them as the payer, in the trip's group. It is marked imported for both of you, so neither sync brings it in again, and a retry finds the first one. New `splitwise-share` function; it reads everything from the saved share. (~30,000 tokens)
- **Approve all shared transactions** — One button with a running count; anything that fails stays in the list with the reason. (~4,000 tokens)

#### v3.7.1
<sub>Splits survive an interrupted import</sub>

##### Fixes
- **An interrupted import no longer loses splits (FEA-136)** — Splits are created one by one after the charges are saved, about 3 seconds each. When the page closed or the phone slept partway, the rest were dropped with no message (Dec 25: 3 of the splits in a 56-row import reached Splitwise). Every split is now written down before the first one runs, and a bar at the top offers to finish whatever is left without repeating what was done. Failed Splitwise pushes are kept for a retry too. (~45,000 tokens)
- **Saved bank rows can't come back as new** — Bank feed rows are marked imported right after the charges are saved, before the splits. The save button counts splits as it goes and the screen stays awake. (~5,000 tokens)

##### Features
- **Split several saved charges at once** — In the ledger's select mode, Split halves every selected charge with the other member and creates the Splitwise expenses. Rows already split are skipped. The action bar wraps on phones. (~8,000 tokens)

#### v3.7.0
<sub>Forwarded emails follow your note</sub>

##### Features
- **Notes that say exactly what you mean (FEA-134)** — Put a transaction number in a forwarding note ("link to transaction 17279", "link: 17279" or "#17279") and the import links to that transaction, whatever else matches. Notes can also be fields in any order, e.g. `Store: AliExpress | Link: 17279 | Amount: 1.24 | Tag: patagonia | Category: other`. A number that isn't in your ledger sets no link and says so. (~45,000 tokens)
- **See why a link was chosen** — Email review says "From your note", "High match" or "Check this link" in front of each link, the edit form gives the reason, and problems with a note show under the row. (~8,000 tokens)

- **Import agent, first part (FEA-135)** — A new `import-agent` function reviews a forwarded email the way a person would: it reads your note, looks through the ledger when it needs to (at most four lookups), and proposes the row with its reasons and, when unsure, one question. Amounts, valid categories, tags and accounts, and transaction ids from your note are still enforced in code, and it never writes to the ledger. Every run is logged with its lookups, tokens and estimated cost in `import_agent_runs`. It can replay past emails against what you really saved. Not yet connected to incoming email. (~60,000 tokens)
- **Import agent tuning (FEA-135)** — After the first replay: it asks a question only when it can't tell what an item is or which way the money went, its confidence is capped by what settled the category (your note, your history, a rule, the linked purchase, the email alone, or a guess), a guess never links, the usual service period for a category and the linked purchase's period for a credit are applied in code, and a credit takes a tag only from your note. Second replay on the same 83 emails: questions 35 → 13, links 54 → 56 of 56, tags 48 → 54 of 56, service periods 31 → 35 of 56, categories unchanged at 55 of 64. (~30,000 tokens)
- **Import agent on incoming email (FEA-135)** — Every new forwarded email is now run through the agent: a database trigger queues the run and calls the function, and the waiting row gets its proposal before you review it. A failure never blocks the import, live runs are capped at 40 a day, and a sweep every 10 minutes retries lost calls. Switch it off with `ALTER TABLE disciplan.pending_imports DISABLE TRIGGER import_agent_enqueue`. (~10,000 tokens)

##### Fixes
- **Naming a card no longer links to its bill payment** — "on Chase Sapphire" in a note sent a $1.24 AliExpress credit to a $449.66 card payment. Account names are now ignored when looking for the merchant, and credits never link to bill payments or transfers. (~8,000 tokens)
- **Import inbox only takes mail from the household** — The inbox address is in a public repo and accepted email from anyone. It now takes mail only from members' sign-in addresses plus extra addresses listed in the `import_senders` preference; anything else is ignored before any AI call. Forging a sender is still possible until Postmark's webhook URL carries the secret and `INBOUND_EMAIL_REQUIRE_SECRET` is set to `true`. Each import records who sent it. (~12,000 tokens)
- **One row per Rakuten order** — Forwarding the same order again updates the row waiting for review, and a "confirmed" email for a credit already in the ledger is skipped. Order numbers with letters are read whole, Rakuten's pre-tax totals match the taxed charge, and the store name no longer includes the rest of the note. (~12,000 tokens)
- **Schwab Investor Checking in the bank feed** — The app knows the Schwab checking layout, so Schwab rows from a bank sync review and save like the other banks. (~6,000 tokens)

### v3.6 — Dec 16, 2026

#### v3.6.0
<sub>Sign in with Google, reset a forgotten password, change your password</sub>

##### Features
- **Google sign-in (FEA-133)** — The login screen has a "Continue with Google" button. It signs you into your existing Disciplan account when your Google email matches it (true for Mark and Shilpa), so your books, household and settings carry over. New accounts still can't sign up, and the Google app is limited to Mark and Shilpa as test users. (~25,000 tokens)
- **Forgot and change password** — "Forgot password?" emails a reset link that opens a set-new-password screen; an expired link says so on the login screen. Settings has a new Account card showing how you sign in, with Change password (also how a Google-only user adds a password). Reset emails go out through Postmark from mark@disciplan.dev. (~10,000 tokens)

##### Fixes
- **Login screen footer** — With nobody signed in, startup crashed before the page finished loading, leaving the footer visible on the login screen and hiding messages like an expired reset link. Startup now waits for the page. The auth site URL also pointed at `localhost:3000`, so any auth email link would have gone nowhere; it now points at disciplan.netlify.app. (~5,000 tokens)

### v3.5 — Dec 13, 2026

#### v3.5.2
<sub>Later bank-feed emails can correct earlier ones</sub>

##### Features
- **Bank feed corrections (FEA-132)** — Shilpa's bank-feed emails are read together in the order they arrive, and the newest copy of a transaction wins. A transaction still waiting for review just takes the newer details. If the bank changes the date or amount of one that's already in the ledger, or a later email lists it as removed, Bank feed shows "N corrections from the bank to review": tap Apply to update the date, amount, service period and daily cost, Delete to remove it from the ledger, or Ignore/Keep to leave it. The ledger never changes on its own. Apply is offered only when the ledger amount still matches what the bank first sent; otherwise you edit it by hand. Reverting a change closes its correction, and an ignored correction stays closed if the bank sends it again. The reply email now counts corrections and removals. (~45,000 tokens)

##### Fixes
- **Resending a transaction keeps its hints** — A resend without `hints` used to clear the category and split hints from the first email; now it keeps them (sending `{}` clears them on purpose). Shilpa's setup message also now says to send every posted transaction, however small, and explains how to correct or remove one. (~5,000 tokens)

#### v3.5.1
<sub>Split many imported charges at once, and see which ones are subscriptions before saving</sub>

##### Features
- **Batch Splitwise splits in import review (FEA-131)** — Tick rows in statement or bank-feed review (or tap Select on a phone) and split them in one sheet: pick the person and a Splitwise friend, or a group split equally among the members you check; choose Equal, 50%, 33%, 25%, 100%, a custom % or a fixed $ per charge; edit any row's share; optionally create the expenses on Splitwise. Each row gets the same split the single-row Reimburse makes, so saving, the Confirm Splitwise step and the results summary are unchanged. Shilpa's mirrored share is her own portion of a group split. A floating bar also clears splits, approves, and turns subscriptions on or off for the selection. (~30,000 tokens)
- **Subscription toggle at import** — Statement, bank-feed and email review show which subscription each charge will link to (e.g. "🔄 Netflix"), using the same rule as automatic linking, with a toggle in the table, on phone cards, in the edit form and in the one-by-one review. Email rows also pick it up from "subscription" or "monthly" in your forwarding note. Turning it on for a new merchant creates a subscription on save; turning it off is now respected (before, a matching charge linked anyway). The Entry tab's unticked box still lets matching charges link themselves. (~12,000 tokens)

#### v3.5.0
<sub>Subscriptions and fixed bills, tracked and reviewed in the Ledger</sub>

##### Features
- **Subscriptions portal (FEA-130)** — The Ledger's 🔄 button opens a portal showing what subscriptions and fixed bills (phone, internet, insurance, gym) cost per month and per year, spread over each charge's service period like the Income Statement, with a 12-month chart split into subscriptions vs bills. Lists renewals due in the next 30 days with the renewal amount and any price change, active and cancelled subscriptions, and a filter for subscription charges in the Ledger. Each subscription opens to its charges and lets you rename it, change type, cadence or status, add notes, add or remove charges, or merge it into another. Works in Mark, Shilpa and Combined views; each person edits only their own. (~60,000 tokens)
- **Retroactive labeling with review** — Each person's history was scanned: 18 active ($673.85 a month), 45 cancelled, and 34 unsure ones waiting under Needs review (Track it or Not recurring). Re-running the scan is safe and never brings back rejected items. (~15,000 tokens)
- **New charges link themselves** — A new charge from a tracked merchant at a similar price links to its subscription, and a cancelled one that charges again becomes active. Ticking Subscription on a transaction links it or creates a subscription, and unticking removes it. The Income Statement card now lists active subscriptions and bills with a link to the portal, and the Plaid import's automatic monthly service period applies only to monthly subscriptions. (~8,000 tokens)

### v3.4 — Dec 9, 2026

#### v3.4.2
<sub>Shilpa's bank feed by email, and a Splitwise balance check</sub>

##### Features
- **Bank feed by email (FEA-129E)** — Shilpa's Claude, which has no Supabase access, emails her Plaid transactions as JSON with a sync token to the Postmark inbound address (subject "Disciplan bank feed"). `inbound-email` hands it to `bank_feed_email_receive`, which checks the sender and the token (only its hash is stored), ignores repeats of the same email, links a new bank account when her Claude names one of her own checking, savings or card accounts (never one linked to someone else), and stages the rows under her name through the same checks as Mark's sync. Disciplan replies in the thread with new and waiting counts, balance gaps, accounts it couldn't sync and why, and where to start the next fetch. Setup message for her Claude, which walks her through connecting Gmail and Plaid: `references/FEA-129E-shilpa-claude-sync.md`. (~35,000 tokens)
- **Wells Fargo in the bank feed** — Wells Fargo checking and savings rows import through the same rules as her Wells Fargo CSV, and card payments Plaid recognizes under other names are skipped like the CSV's. (~4,000 tokens)
- **Trip suggestions for emailed rows** — A purchase dated during one of her own trips (45 days or shorter) gets that trip's tag suggested; during another member's trip it gets a note instead of the tag. (~3,000 tokens)
- **Splitwise balance check** — The Balance Sheet's Splitwise row shows your real Splitwise balance (all friends, from your Splitwise key) next to Disciplan's, with a green or yellow dot. Tapping it shows the difference, who owes what, synced Splitwise expenses not imported yet and what importing them would change, and an optional balance adjustment. (~9,000 tokens)

#### v3.4.1
<sub>Several tags per transaction, and HealthEquity FSA and HSA as real accounts</sub>

##### Features
- **Multiple tags per transaction** — A transaction can carry any number of tags (`transactions.tags`, a text array; the old `tag` column mirrors the first tag through a trigger, so views, the health check and Edge Functions keep working). Every tag input (Entry, ledger edit, import review and the one-at-a-time flow, email, payslip and Splitwise imports, bulk tags) takes comma-separated tags, with autocomplete for the tag being typed. A row counts at its full amount in every tag it carries, each with its own date window. Batch edit adds tags to each row; the ledger tag filter, Tags tab detail and tag delete work on any row carrying the tag; rows show one chip per tag; export, copy, cashback, reimbursement and household-share rows keep all tags. Migration tested rollback-only: tag summaries unchanged, japan $6,163.37. (~30,000 tokens)
- **Bank feed hands off to the next account** — Saving an account's last waiting rows (or marking its skipped rows handled) asks whether to review the next account with new rows, and loads it in one tap. (~3,000 tokens)
- **HealthEquity FSA and HSA accounts** — Payslip FSA deposits now post to a HealthEquity FSA account instead of the Transfer "FSA 2026" sub-ledger, and the HSA's cash side (deposits, employer gifts, claims, transfers to HSA Invest) moved from the Transfer "HSA" sub-ledger to HealthEquity HSA. Both show under Cash & Equivalents ($623.26 and $567.50); HSA Invest is unchanged. (~4,000 tokens)

##### Fixes
- **View in Ledger after an import** — Filters to the imported account as well as its dates. (~1,000 tokens)
- **Balance Sheet bank feed line** — Shows only the bank balance and when it was last checked, on the account's own row (two lines on a phone); the duplicate Disciplan amount is gone. (~1,500 tokens)

#### v3.4.0
<sub>Review imported transactions on your phone, one at a time</sub>

##### Features
- **One-at-a-time import review (FEA-129C)** — On a phone, Review one by one opens a full-screen page per imported transaction (CSV, PDF or Bank feed): status and AI confidence, the amount, duplicate and skip notes, Claude's hints, and the full edit form (description, amount, date, category, service period, account, tag, cashback, transfer account, link, split). Skip and Approve sit at the bottom with previous and next; Approve moves to the next row still to review, and card payments and transfers can't be approved until their account is picked. A done page shows the counts and saves the approved rows through the usual Save Approved steps. The desktop edit modal uses the same form (`buildImportEditForm`), which adds the Paid From account for card payments. (~28,000 tokens)
- **Phone import list** — The review table becomes a card list on phones: tap the circle to approve or skip, tap the card to open that row in the one-at-a-time review. Rows still missing an account are flagged in yellow. (~4,000 tokens)

##### Fixes
- **Edit forms on iPhone** — Date fields no longer spill into the next column (iOS gives date inputs a minimum width), and paired fields use the UI kit grid so nothing overlaps. The ledger edit sheet no longer shows "Edit Transaction", the close button and Save twice, and puts description and amount on their own rows. The accrual preview only appears for multi-day service periods, and the cashback box no longer shows on card payments and transfers. (~6,000 tokens)

### v3.3 — Dec 8, 2026

#### v3.3.1
<sub>Bilt and Apple Card join the bank feed</sub>

##### Features
- **Bilt in the bank feed** — Bilt accounts mapped by Claude were blocked with "bilt not supported yet". Staged Bilt rows now become Bilt statement rows, so purchases go to the AI, "Bilt Housing Payment" becomes the month's rent accrued across the month, and "Payment - Bilt Housing" and autopays become Bilt card payments, the same as the CSV. Checked against the 29 rows already staged. (~6,000 tokens)
- **Apple Card statements and bank feed** — The importer recognizes Apple Card's CSV export (purchases, payments as "Bill Paid: Apple", refunds as credits) and guesses the Apple account. The bank feed has an Apple adapter, and migration `20261208143900` lets Claude map an account to the `apple` profile; it is tested rollback-only and not applied yet. (~7,000 tokens)

##### Fixes
- **Entry import card renamed** — "Import CSV / PDF" is now "Import Transactions", since it also takes the bank feed. (~500 tokens)

#### v3.3.0
<sub>Import straight from the bank feed and see where the bank and Disciplan disagree</sub>

##### Features
- **Bank feed in the statement import (FEA-129B)** — Entry ▸ Import has a Bank feed source next to CSV and PDF, with a badge counting rows waiting. Staged Plaid rows for an account become statement rows and go through the same AI categorization, duplicate, transfer, household Zelle and card-payment matching, review table and Save as a statement. Claude's hints from Trips and Shopping set tags (creating missing ones with dates), service periods, links and descriptions. Saved rows are marked imported with their ledger id and skipped rows are dismissed, so neither comes back; Undo returns them to waiting. The review header shows the bank balance next to what Disciplan will have after the save. AI calls cache the system prompt and reuse cached results per row. (~45,000 tokens)
- **Bank reconciliation and missing-transaction diagnostics (FEA-129D)** — Each bank-fed account on the Balance Sheet gets a status dot and a "Bank $X · Disciplan $Y · checked 2h ago" line, and the Import card says how many accounts match and which is furthest off. Tapping opens a diagnostics sheet: the gap after rows still waiting, whether it changed since the last sync (unchanged gaps usually predate the feed), gap history, and the waiting, dismissed, matched and Disciplan-only rows, with any one row or pair that adds up to the gap highlighted. Fixes stay manual: restore a dismissed row, review a match again, open a ledger row, or open a balance adjustment prefilled with the bank's balance. The detailed sheet needs the `bank_feed_diagnostics` migration (`20261207214500`), tested rollback-only and not applied yet; until then it shows the totals only. (~40,000 tokens)

### v3.2 — Dec 7, 2026

#### v3.2.3
<sub>The bank feed backend is live</sub>

##### Features
- **Bank feed staging (FEA-129A)** — Claude can now stage posted Plaid transactions and balances through `disciplan.ingest_bank_feed`. Rows land in `bank_feed_txns` (one per Plaid id, never deleted, never resent), rows the ledger already has are auto-covered (ledger match, payslip deposit, card payment paired with its card-side row), and each sync stores a bank-vs-ledger balance check. `bank_feed_state` tells Claude where to fetch from and which ids are already staged; `map_bank_account` links a Plaid account to a Disciplan account. Nothing reaches the ledger until a later release adds the Bank feed input to the statement import. Tested with rollback-only fixtures (`scripts/run-bank-feed-tests.py`). (~30,000 tokens)

#### v3.2.2
<sub>Cashback that arrives before its purchase links up later</sub>

##### Fixes
- **Rakuten cashback waits for its purchase** — Rakuten usually emails before the card charge is imported, so the cashback saved unlinked and the one search at Save never ran again. An unlinked Rakuten credit now counts as waiting for its parent: the email review says so, and the link scan (app load, Ledger tab, and after any import that adds a purchase) finds the purchase by store name and asks you to confirm in the Confirm Auto-Links modal. On confirm the cashback joins the purchase's group and takes its category and service period, keeping its own earned date. (~6,500 tokens)

#### v3.2.1
<sub>One forwarded email can become several pending imports</sub>

##### Fixes
- **Multi-store Rakuten emails split into one row per store** — The email AI review used to propose exactly one ledger row, so a Rakuten notice for PetSmart and LEGO came in as a single "Rakuten - Petsmart, Lego" row for the total. The review now decides how many rows an email holds (one per itemized purchase, order or cashback, never the total) and each row gets its own amount, order number and link. Single-transaction emails come through as before. (~9,000 tokens)
- **The AI sees the whole forwarded email** — Forwarded Rakuten text is mostly tracking links, and the review only read the first 3,500 characters, so the second store never reached the model. Links are stripped before the body is trimmed. (~1,500 tokens)

#### v3.2.0
<sub>Imports save again, payslips post on the pay date, and the bank feed is planned</sub>

##### Fixes
- **Statement imports finish saving** — The last release called an undefined `writeOwnerQS`, so Save Approved inserted rows and then stopped before the Astound internet-credit link and the steps after it. `writeOwnerQS` in `js/config.js` builds the owner and household filter for the books being imported into. (~1,000 tokens)
- **Payslip rows use the pay date** — Payslip transactions are dated on the stub's check date (or the period end when none is printed) instead of a hand-entered date, so the checking balance moves on the same day as the bank's. The Entered Date field is gone. Re-imported stubs are caught as duplicates by account, description, pay period and amount (`findPayslipDuplicates`), since older rows carry the import day as their date. (~3,000 tokens)

##### Infra
- **Migration history backfill (INF-08)** — Four migrations that were applied to the live database without a repo file are now committed. The repo and live history list the same 51 versions. (~1,500 tokens)
- **Bank feed spec (FEA-129)** — `references/FEA-129-bank-feed-spec.md` plans Plaid transactions synced by Claude into a staging table and imported through the existing statement review, plus bank-vs-ledger reconciliation. Roadmap rows FEA-129A–E added; Shilpa's emailed-sync route is FEA-129E. (~6,000 tokens)

### v3.1 — Nov 22, 2026

#### v3.1.5
<sub>Email imports keep working when Anthropic retires a model</sub>

##### Fixes
- **Email imports use the newest Claude model** — Anthropic retired `claude-sonnet-4-5-20250929` on Nov 30, so every AI call in `inbound-email` returned 404 and forwarded Venmo emails fell back to the plain parser (wrong description, Other category, no tag). The function now looks up the newest `claude-sonnet-*` (and `claude-haiku-*` for newsletter feedback) from Anthropic's model list and caches it for 6 hours. Secrets `ANTHROPIC_SONNET_MODEL` / `ANTHROPIC_HAIKU_MODEL` pin an exact id, and `claude-sonnet-4-6` / `claude-haiku-4-5` are the fallback if the list can't be reached. (~2,500 tokens)
- **PayPal Rakuten payouts** — A PayPal deposit that names Rakuten, or an inbound PayPal transfer, posts the checking credit and a matching Rakuten debit, so the payout reduces the Rakuten balance. PayPal purchases stay expenses. (~3,000 tokens)

#### v3.1.4
<sub>A financial import row can name the account the money moves to</sub>

##### Fixes
- **Output account on financial import rows** — An ATM withdrawal is a transfer to Cash, and the review row shows the cash leaving the bank ("Out $200.00 → Cash"). Any other row categorized as Financial gets a "to account" dropdown, so a transfer, wire, or withdrawal can name where the money goes. Leaving it blank keeps a one-sided financial entry such as a fee. In the edit modal, a Financial row always shows To Account. (~3,000 tokens)

#### v3.1.3
<sub>Shilpa's ATM withdrawals can go to her own Cash account</sub>

##### Fixes
- **Shilpa has Cash and Venmo accounts** — Her account list had Splitwise but not Cash or Venmo, so a Wells Fargo ATM withdrawal's transfer picker could not offer Cash. She now has her own Cash and Venmo accounts, and the import transfer picker keeps Cash, Venmo, and Splitwise even before those accounts load. An ATM withdrawal in a CSV Claude has to map is a transfer to Cash, and an ATM fee stays an expense. (~2,500 tokens)

#### v3.1.2
<sub>Zelles between household members link themselves on import</sub>

##### Features
- **Household Zelles link on import** — A Zelle that names the other household member matches their opposite Zelle (same amount, within 4 days) and joins its group, so the bank row, the Splitwise reimbursement and the other person's share are one movement. If that share is still waiting in the shared-transactions banner, saving the import approves it. If neither side split it, the row becomes a transfer against Splitwise. A Zelle whose bank row is already in the group is skipped, and Zelles to other people are left alone. Review rows say who they pair with. (~4,500 tokens)

##### Fixes
- **Import links merge whole groups** — A link set in the import edit modal now joins both groups, so a transfer's other half follows the imported row instead of staying in its own group. (~500 tokens)

#### v3.1.1
<sub>Picking Splitwise on an import transfer opens the split form</sub>

##### Features
- **Splitwise as a transfer's To Account opens Reimburse** — In the CSV import edit modal or the review table's transfer picker, choosing Splitwise opens the Reimburse form at 100% with the person filled in from a "Zelle to …" name. Set Split stages a reimbursement instead of the transfer: the same +charge and −Splitwise ledger rows, plus the person and an optional Splitwise expense confirmed at Save Approved. Cancel keeps the plain ledger-only transfer. Incoming money stays a transfer. (~3,000 tokens)

#### v3.1.0
<sub>Claude reads payslips and CSVs the parsers don't recognize; Chase checking import</sub>

##### Features
- **AI fallback for payslip import** — When no payslip parser matches a PDF or XLSX, or a parsed stub fails the net-pay check (gross minus taxes minus deductions equals net pay), Claude reads the stub text and returns the current-period numbers. The existing transaction builder still decides accounts and rows. Claude's stubs pass the same net-pay check, carry an AI-parsed badge in review, and are left out of Approve All when they do not reconcile. A stub from an employer with no `PAYSLIP_PROFILES` entry blocks the import and shows what Claude read. Stubs the parsers handle never call Claude. (~5,000 tokens)
- **AI fallback for CSV import** — When no bank layout matches a CSV's headers, or the headers match but most dates or amounts do not parse, Claude maps the columns: date, description, a signed amount or separate debit/credit columns, the date format, which sign is a charge, and the account. A renamed version of a known export keeps that bank's payment, transfer and payroll rules. Invented column names and non-USD files are rejected, and the status line shows the mapping to check before approving. (~4,500 tokens)
- **Mark's Chase checking CSV import** — Paychecks are skipped because payslips import them, and card bill payments are skipped and flagged when the card-side row is not in the ledger yet. ATM withdrawals post as a transfer to Cash, Venmo and Splitwise rows pair to those accounts, and Zelle, check deposits, PayPal and Wise transfers wait for you to pick the other account. Zelle descriptions keep the person's name and drop the confirmation code. (~6,000 tokens)
- **Transfers and Splitwise in the import edit modal** — The CSV import edit modal has the Entry tab's Balance transfer / withdrawal checkbox with a To Account picker, so an ATM withdrawal can go to any account and a Zelle can be paired. Changing a row to a spending category turns the transfer off and shows Reimburse, so Zelle payments from Chase checking can be split on Splitwise the same way Wells Fargo rows can. Editing one row no longer copies its category onto same-merchant rows that are still transfers. (~4,000 tokens)

##### Fixes
- **Internet credits attach to Astound** — Home internet moved from AT&T to Astound in Nov 2026. The payslip Connectivity Reimbursement Fund now links to that month's Astound bill (matched on the ledger or bank description) instead of the AT&T mobile bill, in both import orders, and spreads over the bill's month. Links stay within the importing person's books. (~2,500 tokens)
- **Shilpa's TAV Employer stubs import again** — Rippling stubs that print `TAV Employer, LP` in mixed case, with single-digit days such as `10/1/2026`, are recognized as Pronto again. (~2,000 tokens)
- **Payslip net-pay check works for Pinterest stubs** — The review header's net-pay check always showed ✓ for Pinterest stubs because it subtracted a GTL value the parser no longer returns. It now checks the stub's own gross pay. (~500 tokens)

### v3.0 — Oct 25, 2026

#### v3.0.6
<sub>Category breakout eases out of the ring</sub>

##### Features
- **Category breakout eases out** — Clicking a group on the year-view donut splits that wedge and slides it outward over about half a second, shifting from the parent color to the subcategory colors while the rest of the ring eases back to make room. Closing it, or choosing another category, eases the piece back in before the next one comes out. (~2,000 tokens)

#### v3.0.5
<sub>Category breakdown fills the card and follows a time range</sub>

##### Features
- **Category breakdown time range** — The Income Statement year view scopes the donut to the full year, year to date, the last 3 months, a quarter, or one month. Hovering a pulled-out subcategory shows its dollar amount and share. The legend lists full dollars with the percentage in smaller type afterward. Clicking the empty ring or outside the card returns to every category, and the donut and expense stack share one row so both fill the module. (~5,000 tokens)

#### v3.0.4
<sub>Email reimbursements link to the named bill</sub>

##### Fixes
- **Reimbursement links follow the merchant** — Pending email imports can be relinked with Refresh links. A reimbursement matches the card charge named in the note or description, including when each person pays a small share of a large bill. A same-dollar charge at another merchant is not treated as the parent, and the card charge wins over a Splitwise copy of the same meal. (~4,500 tokens)

#### v3.0.3
<sub>Import again asks before it discards unsaved review edits</sub>

##### Fixes
- **Second Import no longer wipes an edited review** — CSV, payslip, and onboarding Import clicks check the open review first. If a row was edited, approved, or skipped, a confirm explains that importing again discards those changes. Cancel keeps the review, so Save Approved is still there. An untouched review still imports immediately, and rows already saved do not count. (~6,000 tokens)

#### v3.0.2
<sub>Category donut splits a group into its subcategories</sub>

##### Features
- **Category donut drill-in** — On the Income Statement year view, clicking a group parent (personal, home, food, entertainment) pulls that slice out of the ring and breaks it into its subcategories. Spend still filed on the parent shows as "(other)", so the pieces sum to the original wedge. All categories restores the full ring. (~3,000 tokens)

#### v3.0.1
<sub>Linked group names show again on the phone ledger</sub>

##### Fixes
- **Automatic group names missing on mobile (BUG)** — The phone ledger drew only the raw fallback ("Jiangxi Bistro +2") and applied the automatic label before the cards existed, so a cached name never landed. Cards now read the saved label, and the update runs after the rows are on screen. (~1,500 tokens)

#### v3.0.0
<sub>Mobile-first UI kit, bottom nav, and Income Statement month view</sub>

##### Features
- **Mobile UI kit** — Styles moved to `css/app.css`; shared helpers in `js/ui.js` (`formGrid`, `openSheet`, `respList`, `segmented`). Bottom tab bar + More sheet; collapsing header; pull-to-refresh on Income/Ledger; FAB on key tabs; `today()` uses local date (fixes evening entry date). (~18,000 tokens)
- **Entry + ledger on phone** — Amount-first entry with category chips, collapsed details, sticky submit; ledger card rows + Filters sheet; edit modal as full-height sheet with Save + overflow actions. (~12,000 tokens)
- **Income Statement mobile** — Month/Year toggle; month view with swipe; year table tap fixes (category vs total); 3×4 month grid breakdown; drilldown shows accrual-first on mobile; charts collapsed on year view. (~14,000 tokens)
- **Phone extras** — Ledger swipe-left Edit/Delete (with undo), infinite scroll instead of Prev/Next, inline group expand, Today/Yesterday headers; FAB opens a quick-entry sheet without leaving the tab; month view shows vs last month and vs same month last year per category; long-press a category for its yearly trend; All-years category breakdown on mobile; pull-to-refresh indicator on Income/Ledger; save flash on the undo toast. (~9,000 tokens)

##### Fixes
- **`h()` dropped extra children** — Calls passing several children silently kept only the first (mobile nav labels, linked-group card titles, month header subtitle), and `dataset` was written as a literal attribute. `h()` now accepts multiple children and a `dataset` object. (~1,000 tokens)

### v2.13 — Oct 11, 2026

#### v2.13.5
<sub>Wells Fargo checking PDFs import through the existing review pipeline</sub>

##### Features
- **Wells Fargo statement PDF import (FEA-127)** — Shilpa can drop Everyday Checking PDFs on Entry (and Onboarding) instead of a CSV. The parser reconstructs deposit vs withdrawal from the running daily balance, skips card bill pays (`EPAY` / `Autopay` / `Retry Pymt` / Bilt / AMEX) and flags any that are not yet on a card import, and books `Online Transfer … Way2Save Savings` as a linked checking→savings financial pair. Debit purchases stay as real expenses. Verified against Jul–Sep 2026 statements (totals reconcile). (~8,000 tokens)

#### v2.13.4
<sub>Group titles use the service period; accepted shares join the source charge</sub>

##### Fixes
- **Linked parent labels dated from the service period, not the bank post date (BUG)** — Pronto paychecks posted Oct 28 for June 16–30 were titled "Oct 16-31". AI group labels now see `service_start`/`service_end`, and `applyServicePeriodLabel` rewrites any trailing month-day range to that window (Jun 16-30, Aug 1-15, …). (~3,000 tokens)
- **Accepted household shares join the source charge's group (FEA-29D)** — Approving a pending share from the other person now `linkToGroup`s it onto the original reimbursement's parent, so Combined view shows charge + their credit + your share together. (~1,500 tokens)

#### v2.13.3
<sub>Email imports are reviewed by the model first, including a proposed ledger link</sub>

##### Features
- **LLM-first Postmark import (FEA-39)** — Inbound email no longer depends on a parser matching the exact layout. Claude reads the message and the forwarding note, proposes the transaction, and may attach it to an existing expense (reimbursements included). The link shows up in Email Imports and can be cleared before approve. (~8,000 tokens)

#### v2.13.2
<sub>CSV checking picker no longer reloads; Shilpa Splitwise splits confirm and actually push</sub>

##### Fixes
- **CSV credit-card payment funding picker no longer refreshes the page (BUG)** — Choosing which checking/savings account paid a card bill rebuilt the whole review table while the native `<select>` was still open, which Safari/iOS treats as a navigation and dumps the import. The picker now updates in place; account labels load before the first review render. (~3,000 tokens)
- **Shilpa's Splitwise splits stayed in the ledger only (FEA-29C / FEA-29D)** — Connecting her key loaded household "Mark" as a person, but never auto-matched his Splitwise friend or checked Create on Splitwise, so reimbursements posted locally with `sw_expense_id` null. The form now name-matches the friend, pre-checks the push, and CSV Save Approved shows a Confirm Splitwise dialog plus a post-import Created/Failed result. (~8,000 tokens)

#### v2.13.1
<sub>CSV review rows stay compact; Reimburse stays in the edit modal</sub>

##### Fixes
- **Drop the per-row Reimburse button on CSV import review** — The extra control doubled row height. Reimburse remains on **Edit Transaction**; a staged split still shows a one-line green hint under the description. (~1,000 tokens)

#### v2.13.0
<sub>CSV Reimburse/Splitwise at import, description suggestions, Shilpa's own Splitwise key</sub>

##### Features
- **Reimburse from CSV import review (FEA-29C)** — Reimbursable CSV rows (and the import edit modal) now open the same Splitwise-aware Reimburse form as the ledger. Set Split stages the person, share, and optional Splitwise push on the candidate; Save Approved writes the charge, the reimbursement credit, the household approval, and the Splitwise expense. The form lives in `js/reimburse-form.js` so ledger and import share one UI. Rent still has its own confirm dialog unless that row already has a staged split. (~10,000 tokens)
- **New-transaction description suggestions** — The Entry description field suggests recent unique ledger descriptions (active person view), with category · date · payment on each row. Typing searches the ledger (prefix first); picking a row fills the description and, when it still exists, the category plus service-period defaults. (~4,000 tokens)
- **Shilpa connects her own Splitwise account (FEA-29D)** — `splitwise-sync` uses the shared `SPLITWISE_API_KEY` env secret only for owner `mark`. Anyone else without a `splitwise_accounts` row is disconnected until they paste their own key. Edge function already deployed (v8). (~1,500 tokens)

### v2.12 — Aug 31, 2026

#### v2.12.3
<sub>Budget targets in the database for the app and newsletter agent</sub>

##### Features
- **Budget targets shared backend (FEA-126)** — Income Statement `%` targets (2019–2026 seeded) now live in `disciplan.budget_targets` (household-scoped); Tgt edits upsert to the table instead of `localStorage` (one-time local diffs migrate on load), so future newsletter runs automatically use frontend changes. The newsletter loads the same rows, derives monthly `$` ceilings as `% × trailing-12 income ÷ 12` and rounds them to a sensible `$50` for `budget_pace` / `spending_snapshot` (replacing the stale hardcoded dollar map), injects current targets into every writer prompt, and exposes `insight_ro.budget_targets` to `run_finance_query` so follow-ups like "what are my budget targets?" need no new code change. Migration `20260917120000_budget_targets.sql` applied and recorded in remote history via the Management API (the Supabase CLI is Santa-blocked on this machine — see CLAUDE.md). (~8,000 tokens)

#### v2.12.2
<sub>Elect cashback on CSV, email, and payslip import edits</sub>

##### Features
- **Import edit modals gain the Cashback checkbox (FEA-125)** — The ledger-only election from v2.12.1 now lives on CSV, email, and payslip **Edit Transaction** as well: a credit (negative amount) can be ticked **🏆 Cashback** beside Tag, then **Save & Approve**. Commit writes a `cashback_redemptions` row inferred from the imported transaction (date, description, payment account, `|amount|` as Dollar Value) so it appears on the Cashback tab without a second income line. Review tables show a trophy on elected rows; import undo deletes the linked cashback records. Rakuten `cashback_earned` emails stay checked by default (existing auto-record) and can be unchecked to skip. (~4,500 tokens)

#### v2.12.1
<sub>Electing a credit as cashback is a checkbox, not a button</sub>

##### Fixes
- **Cashback checkbox separates "this IS a cashback" from "create a cashback" (FEA-125)** — v2.12.0 overloaded the **🏆 Cashback** button: on a credit it tagged the existing row, on a purchase it minted a new one. Those are different actions, and the tagging one belonged next to **Subscription** as a property of the row. Credits now carry a **🏆 Cashback** checkbox beside Subscription; ticking it on Save writes a `cashback_redemptions` row inferred entirely from the transaction (date, description, payment account, `|amount|` as Dollar Value), unticking deletes it, and both directions ride the existing edit-undo. The button reverts to its original FEA-14 job — create a **new** cashback credit linked to a purchase — and no longer appears on credits. Points and cents-per-point remain editable from the Cashback tab, which a checkbox can't express. (~5,000 tokens)

#### v2.12.0
<sub>Tag posted ledger credits into the Cashback tab without a duplicate income line</sub>

##### Features
- **Tag a ledger credit as cashback (FEA-125)** — Opening a negative-amount ledger transaction now offers **Cashback** → **Add to Cashback**, which writes a linked `cashback_redemptions` row (card, dollar value, Dollar Value/Points) so the credit appears on the Cashback tab. The ledger row is unchanged — no extra income transaction. Already-tagged rows show an **In Cashback Ledger** banner with Unlink, a trophy on the ledger list, and undo. The existing purchase-side Cashback button still creates a linked income credit plus a cashback record. (~8,000 tokens)

### v2.11 — Jul 24, 2026

#### v2.11.5
<sub>Date helpers are timezone-independent, ending the infinite loop that froze Shilpa's view abroad</sub>

##### Fixes
- **`endOfMonth` off-by-one east of Greenwich hung Shilpa's monthly checklist (BUG)** — Switching to Shilpa's person-view became severely laggy while travelling in a UTC+8 timezone, and only in her view. Root cause: `startOfMonth` / `endOfMonth` / `addDays` built a **local**-midnight `Date` and then formatted it with `toISOString()` (**UTC**). At any positive UTC offset local midnight is still the previous day in UTC, so `endOfMonth('2026-01-31')` returned `2026-01-30`. `expectedPaycheckPeriods` advances its month cursor via `cursor=shiftDate(endOfMonth(cursor),1)`, so the cursor oscillated `01-31 → 01-30 → 01-31` and **never advanced** — an infinite `while` loop that also pushed periods without bound, pegging the main thread. It reproduced only in Shilpa's view because `renderMonthlyChecklist` is gated on `state.view==='shilpa'`, and only abroad because the app had always run at negative UTC offsets, where the old code happened to be correct. All three helpers now use the same pure-UTC string arithmetic as their neighbours (`shiftDate`, `daysInclusive`, `overlapDays`). Verified with `scripts/verify-date-helpers.js` across UTC−7 → UTC+14: the new helpers are **byte-identical to the old ones at UTC−7/UTC+0** (232/232 dates, so no historical accrual behaviour changes) while fixing 232/232 wrong results at every positive offset, and the paycheck loop terminates in 8 iterations everywhere. (~13,000 tokens)

#### v2.11.4
<sub>Service worker stops throwing on every page load and can finally detect deploys</sub>

##### Fixes
- **Service worker no longer double-reads cached responses (BUG)** — Every page load threw `TypeError: Failed to execute 'clone' on 'Response': Response body is already used` **25 times** (once for `index.html` plus each of the 24 JS modules), surfacing as app lag and intermittent breakage. Root cause: the same-origin stale-while-revalidate handler returned the cached `Response` to the page and *then* called `cached.clone().text()` to compare bodies for the update banner — but a body can only be read once, so the comparison always threw. Two consequences: 25 uncaught rejections per load, and the "New version available" banner **never fired**, so a browser could keep running stale modules indefinitely after a deploy. Fix: freshness is now determined from response **headers** (`ETag`, falling back to `Last-Modified` / `Content-Length`) instead of bodies, so nothing is read twice and roughly **1.4 MB of JavaScript text decoding per page load** disappears. Netlify serves a content-hash `etag` on every asset, so deploy detection is now actually reliable. (~15,000 tokens)

#### v2.11.3
<sub>Newsletter reliability: eliminate coverage-gap fallbacks with an always-eligible floor archetype</sub>

##### Fixes
- **Newsletter no longer ships the canned `parse_fallback` on coverage-gap days (BUG)** — Recent newsletters kept sending the deterministic fallback (7 of the last 16 days, clustered late-month) with **0 tokens / 0 tool calls / no `insight_selection_log` row**. Root cause was *not* a parse failure or API error: every archetype is data-gated **and** rate-limited (cooldown + `monthly_max`), so the eligible candidate pool could empty entirely (especially after the always-on archetypes hit cooldown/caps and `budget_pace` drops out past day 24). `selectCandidate` then returned `null` and the pipeline shipped the canned email **without ever calling the writer**. Fix: (1) new always-eligible **`spending_snapshot`** floor archetype — eligible whenever there is any current-month spend, no cooldown, no `monthly_max`, lowest `priority_weight` with novelty neutralised, so it only wins as a last resort but guarantees a real, LLM-written, chart-backed month-to-date pulse; (2) a **cooldown/monthly_max escape hatch** in `selectCandidate` (relax only the soft gates over data-eligible candidates before ever returning `null`); (3) **always write `insight_selection_log`** — even on the no-chosen path — so "why did it fall back?" is answerable from SQL without a replay; (4) config stopgap loosening `category_yoy` cooldown 5→4 and `large_transactions` monthly_max 4→5. Verified via a 2026-07-31 dry-run: pipeline now selects a real archetype (pool includes the eligible floor). (~12,000 tokens)

#### v2.11.2
<sub>Recent-tag suggestions and type-ahead completion across transaction entry flows</sub>

##### Features
- **Tag autocomplete everywhere tags are editable** — Empty tag fields now show the six most recent tags, while typed text ranks prefix matches before other substring matches. The shared mobile-friendly picker supports touch, mouse, and Arrow/Enter keyboard selection across new transactions, CSV and onboarding bulk tags, import review rows and modals, Splitwise imports, ledger edits, batch edits, and linked-group overrides. Newly created tags invalidate the in-session catalog so they appear immediately. (~8,000 tokens)

#### v2.11.1
<sub>Shilpa monthly finance checklist with service-period-aware paycheck gaps</sub>

##### Features
- **Shilpa monthly finance checklist (FEA-124)** — Shilpa's person-view now carries a cross-device monthly checklist on every tab for paychecks, account balances, credit-card imports, and debit/checking imports. The paycheck task derives expected semi-monthly Pronto service periods (1–15 and 16–month-end), shows each matured missing period as a nested subtask, and stays incomplete until every expected salary period exists; a period only becomes due seven days after its service end, so Jul 16–31 does not appear before Aug 7. Successful classified CSV commits auto-complete their matching item, while the balance item opens a resumable account-by-account flow where each active account can be updated or skipped: updates upsert the day's net-worth snapshot and create an idempotent `adjustment` transaction only when the live ledger differs. Progress is stored per owner/month in the existing `preferences` table, so each new month starts clean without a migration. The fixed module collapses when complete and moves above bottom action overlays on mobile. (~15,000 tokens)

#### v2.11.0
<sub>Owner-scoped card-payment funding and accurate household Splitwise shares</sub>

##### Fixes
- **Credit-card imports require the actual funding account** — Detected card payments no longer synthesize their cash-side leg on Mark's Chase Chequing account. Each payment requires an owner-scoped checking/savings selection before save, and duplicate detection now checks that selected account within the active owner's ledger. (~4,500 tokens)
- **Multi-person Splitwise mirrors use the household member's share** — Group reimbursements still credit the payer for the aggregate amount owed by all participants, while the cross-household proposal now mirrors only the selected member's Splitwise row. The reimbursement preview surfaces that amount and blocks creation when the member cannot be matched, preventing aggregate trip reimbursements from being charged entirely to Shilpa. (~6,500 tokens)

### v2.10 — Jul 5, 2026

#### v2.10.12
<sub>Newsletter structural fixes: budget_pace trip tags + no home projection; streak parent rollup; flashback reimbursements; SQL audit log</sub>

##### Fixes
- **`budget_pace` encodes Jul 17 feedback (FEA-121)** — Facts now include exact **`trip_tags`** from the same service-period-overlap accrual path as `trip_accrued_mtd` (so July shows `rainier`, never log-date Portugal ’26). **`home` is `context_only`**: no `projected_month_end` / over-pace flag. SQL tools are **off** for precomputed archetypes unless a follow-up needs a query. `insight_log` gains **`tool_query_summaries`** (compact SQL audit) and **`parse_failure_snippet`** on parse-fallback days. (~8,000 tokens)
- **`streak_or_gap` parent-level gaps fixed (FEA-122)** — Removed the `service_days ≤ 7` filter that dropped long-accrual clothing purchases (e.g. FIFA shirt, 365-day service → false 59-day personal gap). Gaps now use distinct **logged dates** across all child categories; facts include **`last_spend_events`**. (~3,500 tokens)
- **`on_this_day_flashback` reimbursement context (FEA-123)** — Top contributors carry **`linked_reimbursement`** (token match against owner `Reimbursed%` credits) and **`net_group_amount_usd`** when `transaction_group_id` is set. (~3,000 tokens)

#### v2.10.11
<sub>Newsletter cost guardrails: tighter SQL tool budget, smaller tool results, compact chart JSON</sub>

##### Fixes
- **Newsletter SQL loops capped back down after a cached send still cost ~$0.11 (FEA-120)** — The 2026-07-11 `large_transactions` newsletter was useful (7/10) and did use Anthropic prompt caching (`cache_write_tokens=3,922`, `cache_read_tokens=19,610`), but still cost **$0.109** because it exhausted the SQL tool budget (`tool_calls=8`) while answering the prior forecast follow-up, adding non-cached tool-use/result context and 3,164 output tokens. The hard loop is now **4 SQL calls / 6 turns** (was 8/10), tool result payloads truncate at **2k chars** (was 6k), and the prompt no longer says the model has "ample budget." It now treats SQL as scarce: follow-ups first, main insight usually 0-1 calls, aggregate/top-N only, and archetypes with precomputed facts (`large_transactions`, `tag_recap`, `service_expiry`, `budget_pace`) should usually use zero custom queries. Chart instructions now require compact Chart.js JSON (max 12 points by default, omit decorative plugins/options) to reduce expensive output tokens. (~3,000 tokens)

#### v2.10.10
<sub>Newsletter `budget_pace` nets trip spend out of its projection deterministically (no more trip-inflated month-end estimates)</sub>

##### Fixes
- **`budget_pace` no longer linearly projects lumpy trip spend (FEA-119)** — Even after v2.10.8 stopped tripling fixed costs, a trip month still inflated projections: a week of vacation restaurants/flights extrapolated at the daily run-rate implied a full month of trip-level spend. `fetchAccruedMtdByCategory` now splits the **trip-tagged** slice per category (spend on a transaction whose `tag` is a bounded trip tag), and `budget_pace` projects only the **baseline** (`accrued − trip`) linearly, adding the trip portion back **flat**. Facts expose `baseline_accrued_mtd` / `trip_accrued_mtd`, and the guidance now tells the writer trips are pre-separated — so it names them ("restaurant baseline projects to $120; +$210 was the rainier trip, not projected") **without** spending a `run_finance_query` call. Trip detection is bounded to 2–60 days so mislabeled multi-year `tag_type='trip'` tags (e.g. `pets` 1107d, `bf2025` 738d) aren't treated as trips and their recurring spend is still projected. Validated on live day-10 data: rainier's $839 transport / $211 restaurant are netted to flat; rent still projects $1,127→~$3,495 (its true monthly total). (~5,500 tokens)
<sub>Newsletter: `financial` transfers no longer counted as spending in forecasts/pace; `monthly_burn_forecast` disabled (repeatedly rated 1-2)</sub>

##### Fixes
- **Forecasts stop counting credit-card payments / loans as "spending" (FEA-118)** — The 2026-07-10 `monthly_burn_forecast` was rated 1/5 ("total nonsense... what is in the variable forecast?") because `fetchMonthlyBurnInputs` only excluded `income/investment/adjustment`, letting the `financial` category (`is_expense=true`, but holds CC bill payments, loans, cash withdrawals, Splitwise settlements — transfers, not consumption) flow into the projection. That inflated the trailing-30d variable bucket to **$40,439** (~$27k of it a $10k Shilpa CC loan + $5.5k/$3.5k/$3.2k/$2.7k card payments), yielding a bogus **~$28k variable forecast** and **~$38k projected total**. Both `fetchMonthlyBurnInputs` and the freshly-shipped `budget_pace` now exclude `NON_CONSUMPTION_PARENTS` (`financial`, `other`) — the same guard `category_anomaly`/`category_trend` already use — so `budget_pace` also stops flagging `financial` ($100 target vs thousands of payments) as a phantom overspend. (~4,000 tokens)
- **`monthly_burn_forecast` disabled; forecasting deprioritized** — Per Mark ("downgrade the forecasting insights, they've all been terrible so far"), `monthly_burn_forecast` is disabled (`enabled=false`) and `budget_pace`'s `priority_weight` lowered 1.08→0.70. `spend_projection` was already disabled. Config-only (operator-editable `insight_strategy`), no deploy needed for the toggle. (~500 tokens)
<sub>Newsletter `budget_pace` stops linearly projecting early-posting fixed costs (rent no longer balloons to ~$6k)</sub>

##### Fixes
- **`budget_pace` projects accrued-through-today, not the full-month accrual (FEA-117)** — The archetype took each parent's **full-month** accrual from the income statement (rent already spread across all of July = $1,903) and still divided it by fraction-elapsed to "project" month-end — tripling an early-posting lump sum to a bogus ~$6,000 and repeatedly triggering Mark's "don't linearly project one-time costs" feedback. It now bases the projection on **accrued-through-today** (`daily_cost × overlap([month_start, today])`, via new `fetchAccruedMtdByCategory` → `features.accruedMtdByCategory`) extrapolated linearly: for fixed costs this reconstructs the *true* monthly total (home's $560 accrued by day 9 → ~$1,900, matching the real full-month figure) and for variable costs it's an honest run-rate. Facts now expose `accrued_mtd`, `projected_month_end` (already correct — report as-is), and `booked_full_month` (reference only), and the `prompt_guidance` was updated to forbid re-projecting cash/full-month amounts. No extra Anthropic cost; one small current-month DB query. (~5,000 tokens)
<sub>Newsletter cost cut via prompt caching + follow-up budget fix + cost observability (FEA-116) · Rakuten email imports read HTML forwarding notes and auto-propose the parent purchase with a confidence bar</sub>

##### Fixes
- **Newsletter cost cut ~70-90% on tool-heavy sends via prompt caching (FEA-116)** — Cost had doubled (avg $0.020→$0.045/send, spiking to **$0.165** for a 2026-07-09 `budget_pace` that ran ~36k input tokens) because `generateInsightText` ran a multi-turn `run_finance_query` loop that re-sent the entire growing context **uncached** every turn, re-billing the full prompt + facts + tool definition at 1x per round-trip. The static prefix (tool def + the day's prompt/facts/guidance) is now marked Anthropic `cache_control: ephemeral`, so each tool-loop turn re-reads it at 0.1x instead of 1x (the 5-min cache TTL easily spans one generation's seconds-long loop). Cost is now computed exactly from the `cache_creation`/`cache_read`/`input`/`output` token split (writes 1.25x, reads 0.1x). Mark flagged this directly: "we're hitting 11 cents a newsletter" / "it cost 16 cents to produce?". (~4,000 tokens)
- **Follow-up questions no longer "cap out" (FEA-116)** — Follow-ups kept deferring to "tomorrow" ("I hit my query limit trying to pull… so I wasn't able to"), because the main insight and the follow-up shared one `MAX_TOOL_CALLS=4` budget and the main insight's drill-downs exhausted it first. With caching making extra turns cheap, the budget is raised to 8 calls / 10 turns and the writer is instructed to run the follow-up's queries FIRST (they're already flagged highest-priority), so a follow-up is answered with real numbers this send instead of being punted. (~2,000 tokens)
- **Rakuten forwarding notes now survive HTML-only forwards** — Forwarded Rakuten cashback emails (whose merchant appears only as a logo image, so the merchant must be typed into the forward) were landing as `Rakuten - Unknown Store`: the inbound-email function's `extractForwardingNote` read only the `text/plain` body, which Apple Mail ships degraded/empty for these HTML notices, so the note was dropped and the merchant-resolving AI path was skipped. It now falls back to an HTML→text conversion (`htmlToText`, with divider-safe line-break normalization) when the plaintext body has no forwarding divider, so a `Merchant: Priceline` note is read and the import resolves to `Rakuten - Priceline`. (~3,000 tokens)
- **Rakuten cashback auto-proposes its parent purchase with a confidence bar** — Auto-linking never fired for note-driven imports because `findRakutenParentMatch` searched on `parsed_data.store_name`, which held the raw forwarding-note blob (`Merchant: Priceline (Comfort Inn Hotel) Category: Accommodation`) rather than a clean merchant, so the ledger `ILIKE` never matched. `cleanRakutenStore` now strips `Merchant:`/`Category:` labels, parentheticals, and extra lines to recover `Priceline`, and the matcher scores each in-window candidate (name + order-total amount + date proximity + lone-match bonus) and only proposes above a bar (`RAKUTEN_MATCH_BAR`, medium/high confidence). The review row and edit modal surface the suggested parent and its confidence for one-click approve / unlink. (~3,500 tokens)

##### Features
- **Newsletter cost observability (FEA-116)** — `insight_log` gained `tool_calls`, `cache_read_tokens`, and `cache_write_tokens` (migration `20260709222625_insight_log_cost_observability.sql`), populated on every send. The AI portal's newsletter tab adds an "avg cost/send (last 10)" KPI (green ≤$0.03 / yellow ≤$0.06 / red above) and per-row badges showing the query count (`Nq`) and a `cached` marker, so cost regressions are visible at a glance instead of inferred. (~2,500 tokens)

#### v2.10.6
<sub>Per-view tab visibility (Cashback + Portfolio hidden in Shilpa's view) with a footer Settings panel · Ledger linked-group accents now follow the theme color</sub>

##### Features
- **Per-view tab visibility + footer Settings panel** — Tabs can now be hidden per person-view. Cashback and Portfolio are hidden by default in **Shilpa's view** (Mark's / Combined views are unchanged). A new **Settings** link in the footer (next to *ai portal*) opens a per-view checklist of every tab; unchecking hides it from the top nav for that view only, and re-checking brings it back instantly. Hidden sets are stored per-view in `localStorage` (`dc_hidden_tabs`, exempted from the cache purge via `PERSISTENT_KEYS`); `DEFAULT_HIDDEN_TABS` seeds the initial hidden set and the persisted list overrides it once you toggle. Switching to a view where the current tab is hidden — or landing on a stale hash for one — now falls back to Income so you're never stranded. Helpers `hiddenTabsFor()` / `setHiddenTabsFor()` in `js/state.js`; `visibleTabIds`-style filtering, `isTabHidden()` and `renderSettings()` in `index.html`. (~6,500 tokens)

##### Fixes
- **Ledger linked-group accents follow the theme color** — The blue left-edge bars on linked transactions (parent rows, group summary rows, indented children) and the 🔗 count badge were hardcoded blue (`var(--b)` / `rgba(74,111,165,…)`). They now derive from the active view's `--accent` (via `color-mix()` for the translucent tints), so linked rows show blue on Mark's view, yellow on Shilpa's, and neutral gray in Combined — matching the tabs and switcher. (~1,500 tokens)

#### v2.10.5
<sub>Per-user theme colors + view-aware accent · view persists across refresh (defaults to Mark) · Splitwise groups newest-first</sub>

##### Features
- **Per-user theme colors + view-aware accent** — Each household member picks an accent color, and the active header view now drives the color of the selected tab and the Mark / Shilpa / Combined switcher, so it's always obvious whose books you're looking at. Colors persist per-owner in the `preferences` table (key `theme_color:<owner>`) — readable household-wide, writable only by that owner or an admin (existing `can_write` RLS), no migration needed. New `js/config.js` helpers: `loadThemeColors()` (in `loadProfile`), `ownerColor()` (chosen color, else a stable fallback by roster index so untouched setups look unchanged), `buildOwnerMeta()` (replaced **5 duplicated** inline owner-palette builders in Tags ×2 / Ledger / Balance Sheet, so owner chips everywhere follow the chosen colors), `applyAccent()` (a person → their color, **Combined → neutral gray `#8A8F98`**, legacy/single-user → the original green), and `saveThemeColor()`. A new `--accent` CSS var routes `.tab.on` / `.vw-btn.on` through `color-mix()`. Picker lives on the Onboarding tab as a "Your Theme" card: a curated 10-swatch grid where the acting member's color is check-marked and any color already held by another member is disabled (no two members share a color, enforced in the UI). (~13,000 tokens)

##### Fixes
- **Active view now persists across refresh; defaults to Mark on first entry** — Switching to Shilpa or Combined never survived a reload: `dc_view` is written to `localStorage`, but `purgeStaleCache()` in `js/config.js` (which runs before `state.js` reads it) deletes every `dc_`-prefixed key that isn't the current `dc_v2_*` cache prefix — silently wiping `dc_view` on every load, so the view always fell back to the default. Added a `PERSISTENT_KEYS` allowlist that exempts `dc_view` from the purge. Also changed the first-entry default (no valid stored view) from "the signed-in user's own view" to **Mark** (falling back to the signed-in owner, then Combined). Explicit Mark / Shilpa / Combined picks are now genuinely respected on reload. (~2,500 tokens)
- **Splitwise group dropdown lists newest first** — The reimburse form's group picker rendered groups in the order the Splitwise API returned them (oldest first). `fillSwGroups()` now sorts by group id descending (Splitwise ids are sequential, so highest = newest) before rendering, keeping "No group (direct split)" pinned at the top. (~500 tokens)

#### v2.10.4
<sub>Owner-scoped payment-account pickers across the app (multi-user separation) · pay-a-credit-card-bill from the Balance Sheet</sub>

##### Features
- **Pay a credit-card bill from the Balance Sheet** — Right-clicking a credit-card account row now offers a **"Pay Bill"** action (in addition to Balance Adjustment / Rename). It opens a modal pre-filled with the amount currently owed, lets you pick the funding account (dropdown populated from the household's checking/savings accounts scoped by `ownerQS()`, defaulting to Chase Chequing), and on save records the app's standard two-leg financial pair — a `Bill Paid: <card>` credit on the card (reduces the liability) and a matching `<card> Bill Payment` debit on the funding account (reduces cash) — using `CC_PAY_NAMES` so the descriptions match the CSV importer's format exactly. The pair is linked into one `transaction_group` so it nets to $0, caches are cleared, and an Undo toast removes both rows. Credit-card rows are tagged via a new `data-type` attribute so only they surface the action. (~4,000 tokens)

##### Fixes
- **Payment-account pickers now scoped to the active person view** — Every "Payment Account" dropdown in the **Entry** tab (new transaction, transfer "To Account", CSV import) plus every edit modal (Ledger edit/reimburse/cashback/batch/group-override, and the CSV/email/payslip import-review tables) was built from the global `PTS` constant — a single hardcoded list shared by the whole household. So Shilpa's Entry tab offered **Mark's** accounts (Chase Sapphire, Bilt, AMEX Rose Gold, TD…), and **custom accounts added in Onboarding — e.g. "Chase United Club" — never appeared at all**, because those live in `accounts.label`, not in `PTS` (which only has the legacy `"Chase United"`). Stored data was never leaking (transactions are separated by `transactions.owner` and every read is already owner-scoped); this was purely which *options* were offered. Added one shared helper in `js/helpers.js` — `acctLabelsReady()` (fetches `accounts.label` scoped by `ownerQS()`, cached per view) + `fillPtSelect()` — and routed all 11 payment pickers through it, mirroring the existing Ledger payment filter. It always preserves a row's existing value and pseudo-accounts (`Transfer`/`Splitwise`), and **falls back to the full `PTS` list when the viewer has no account rows**, so legacy/single-user data is unaffected. Onboarding invalidates the cache when an account is added so it appears immediately, and the CSV-import filename auto-detect no longer blanks the select when its guessed bank isn't one of the viewer's accounts. (~12,000 tokens)

#### v2.10.3
<sub>Bilt rent auto-detection + confirmed Splitwise split on import (FEA-114)</sub>

##### Features
- **Bilt rent auto-detected on import + one-click Shilpa split (FEA-114)** — The Bilt CSV posts each month's rent as two `$3,495` lines that both contain the word "Payment" (`Bilt Housing Payment`, the charge, and `Payment - Bilt Housing`, the card payoff), so the greedy `detectPayment:/payment/i` rule turned **both** into a `Bill Paid: Bilt → Chase Chequing` financial pair — the rent charge never became Rent. The only reliable charge-vs-payoff signal is the **sign** (charge = positive, payoff = negative), so `detectPayment` now requires a negative amount and a new `detectRent` (`/housing/i` + positive) classifies the charge. `transformCSVRow` emits it as `Rent - <Month YYYY>` (via `monthLabel`), category `rent`, payment `Bilt`, accrued across the whole month (`ACCRUAL_D.rent="month"`), and `applyAIResults` leaves `_isRent` rows untouched so the classification/description/accrual can't be clobbered. At commit the rent charge is auto-grouped with its same-month card-payoff pair (matching the prior-month manual grouping: Rent + Bill Paid + Bilt Card Payment). **Split with Shilpa is now confirm-during-import, not manual:** a "Split rent?" dialog appears before saving (per-charge checkbox, editable %, "Push to Splitwise" toggle — all default on), and on confirm `createRentSplit` writes the `Reimbursed - Rent - <Month> - Shilpa` credit into the same group (tagged with the import batch so Undo removes it) **and pushes a real 50/50 Splitwise expense via the API** (`pushRentSplitToSplitwise` reuses the saved friend/group mapping + `swCreateExpense`, non-fatal on failure). Partner name defaults to the other household member; ratio defaults to 50%. (~16,000 tokens)

#### v2.10.2
<sub>Splitwise multi-person group splits (FEA-29C) · newsletter archetype audit &amp; tuning (FEA-113) · income compensation breakdown (FEA-115)</sub>

##### Fixes
- **Cash-flow chart tooltip formatting** — The Expenses series on the Monthly Cash Flow chart (Income Statement tab) and the annual chart (cross-year "All" view) is drawn as a floating bar spanning `[net, income]`, so its tooltip dumped the raw range array (e.g. `Expenses: [17114, 29153]`) instead of the actual spend. Both charts now use a `tooltip.callbacks.label` that reports the real expense amount (`income − net`) and formats every money series with `fmtT` (full digits, comma separators, `()` for negatives), while Savings Rate renders as a clean `NN%` (or `—` for incomplete months). (~1,500 tokens)
- **Two never-firing newsletter archetypes fixed (FEA-113)** — `net_worth_velocity` required a 90-day snapshot window a full year back that the sparse snapshot cadence never populated (skip reason `yearago_window_only_1_points`), and `streak_or_gap` required `gap≥7` AND `rank≤3` simultaneously — neither had EVER fired. `net_worth_velocity` now fires on the recent window alone with the year-over-year comparison optional (omitted, not faked, when year-ago data is thin), and `streak_or_gap` adds a long-gap escape hatch (`gap≥14` qualifies regardless of rank). Validated live: `net_worth_velocity` fired for the first time on 2026-07-06 (7/10). (~3,000 tokens)
- **Newsletter chart rendering hardened (FEA-113)** — The 2026-07-06 `net_worth_velocity` chart uploaded to QuickChart but returned HTTP 400 on render, reaching the email as a broken error image; output had truncated against the `max_tokens: 2000` cap (1947 tokens). Raised generation `max_tokens` 2000→3500 (and the JSON-repair retry 1200→2500) so a 24-month multi-dataset chart config plus the write-up can't truncate mid-JSON, and added render-validation — each QuickChart short URL is GET-checked and a non-200 drops to the clean empty-state fallback instead of shipping a 400 image. Protects every archetype. (~1,500 tokens)

##### Features
- **Splitwise multi-person group splits (FEA-29C)** — The reimburse form's Splitwise push previously only created a two-person expense (you + one friend); picking a group filed it in that group but left everyone else owing $0. Now the group dropdown comes first, and selecting a group loads its full member list (the `groups` edge action returns each member's name plus your own `current_user_id` so you're excluded as the payer) and renders a **per-member checklist** — everyone pre-checked, each share editable, defaulting to an **equal split including yourself** (`cost ÷ N`) with a live "you owe / others owe / total" summary. On submit, `handleCreateExpense` accepts a `participants:[{user_id, owed}]` array and writes `users__0` (you: paid the whole cost, owe your share) + `users__1..N` (each member owes their share), with the payer absorbing any cent-rounding so all `owed_share`s sum exactly to `cost`. Members don't need to be your direct Splitwise friends — group membership is enough. The legacy single-friend "No group (direct split)" path and its `friend_user_id`/`friend_owed` payload are preserved as a fallback; the local reimbursement credit tracks the group split (what others owe you) regardless of the push checkbox. (~3,500 tokens)
- **Newsletter archetype tuning from feedback audit (FEA-113)** — Audited all 17 insight archetypes against logged ratings/feedback and retuned the worst offenders (all via the operator-editable `insight_strategy` columns — no deploy unless noted): **disabled** `spend_projection` (a naive linear projection that re-projected already-cleared fixed costs — the "math looks wrong" complaint — superseded by `monthly_burn_forecast`); **reframed** `large_transactions` (code) from a backward-looking logged-date charge list Mark rated 4/10 ("just noting transactions by the logged date… not novel") into a forward-looking **"new commitments & forward accrual"** view — charges whose service period began in the last 14 days, ranked by remaining `daily_cost × days left`; **rewrote** `category_yoy` guidance to REQUIRE a `run_finance_query` cross-year driver drill-down before naming any cause (fixing the 2/10 "you should be telling me exactly what's going on… if you're just guessing what is the point. Is this net accrual?") and to label figures as accrual + add a YTD run-rate; and raised `min_quality_score` floors on legacy archetypes so marginal days stay quiet. (~4,000 tokens)
- **Query-tool efficiency directive (FEA-113)** — After `net_worth_velocity` ran ~3 gratuitous `run_finance_query` calls on 2026-07-06 (20.1k input tokens, $0.089 — top of range) despite the facts already containing the series + annualized rate, strengthened the global tool prompt (each query is a full round-trip that re-bills the whole context; never query for a figure already in the facts; fold needs into 0-2 queries; derive simple arithmetic/projections directly) plus a per-archetype efficiency note. Grounded in real logged cost: baseline ~$0.022/send, ~$0.04–0.13 with 1–4 tool calls (hard-capped at 4). (~1,000 tokens)
- **More archetype audit fixes: category_trend, category_anomaly, budget_pace (FEA-113)** — Continued the one-by-one audit. `category_trend` (5.25/10) fired on noisy non-trends because its live `min_r2` floor was **0.10** while the code intended ≥0.35 — raised to 0.30 (and `min_relative_strength` 0.15→0.20, code defaults aligned) so it only fires on genuine, tight trends. `category_anomaly` (7.25/10) had **no** non-consumption guard and shipped an "Other Category Spike"; it now shares `category_trend`'s exclusion of `financial`/`other` (renamed `NON_CONSUMPTION_PARENTS`) so transfers and the catch-all bucket can't masquerade as a spending spike. `budget_pace` gained trip-tag separation guidance (query the tagged-trip portion of any over-pace category and report baseline-recurring vs trip spend separately, so a trip can't be mislabeled as overspending) and had its firing frequency cut (`monthly_max` 6→3, `cooldown` 4→7d, `min_quality_score` 0→0.15). (~2,500 tokens)
- **Income → compensation breakdown (FEA-115)** — Reworked the `income_breakdown` archetype from a bare "YTD income up N%" line (rated 5.5, and its total was inflated — the old `fetchYtdIncome` summed `abs(amount_usd)` over all income rows, counting **tax withholding, refunds, and Zelle self-transfers as income**) into a real owner-scoped compensation breakdown: equity (RSU vests) vs cash salary vs bonus/severance, effective tax rate, and 401K savings rate (employee deposits + employer match over gross), each YTD vs the same calendar day the prior 2 years. Classification is **word-boundary safe by construction** — the string "P·interest·Income" (and "interest income") had silently inflated an ad-hoc bucket ~400×, so both the TS `classifyIncomeDescription` helper and the reference SQL handed to the writer use `~* '\yinterest\y'` + an explicit deny-list, never bare substring matching; 401K "savings" nets only the deposit legs (rollovers excluded). Per Mark's steer, the AI keeps flexibility (approach C): the deterministic, validated `facts` are the ground-truth baseline, and the archetype's DB `prompt_guidance` now flips the old "don't speculate" rule into "call `run_finance_query` once to NAME the driver (which RSU grant / bonus / raise)" with two canonical reference queries, marks the archetype cash-basis, and raises the YoY firing gate 3%→6%. Validated live against your data (2025 gross $454k, eff-tax 33%, savings 10%; 2026 YTD cash correctly populated). Edge-function + migration `20260707005139_income_comp_guidance.sql` — committed, deploy pending. (~9,500 tokens)

#### v2.10.1
<sub>Adobe-style change history &amp; undo panel (FEA-112)</sub>

##### Features
- **Change history &amp; undo panel (FEA-112)** — A slide-out **History** panel (new `↺` button in the header, openable from any tab) turns the v2.9 `audit_log` backend (FEA-109) into an Adobe-style, user-facing undo. `js/history.js` reads the household's audit trail newest-first, groups rows by `txid` into one entry per action (a 300-row import shows as a single "Added 300 transactions · total $X" line), and renders human-readable labels built from the before/after JSONB — e.g. `Edited "Starbucks": amount $5.00 → $6.00`, `Deleted "Rent"`, `Added "Whole Foods" · $84.20 · 7/2/26` — color-coded by op (green add / yellow edit / red delete) with actor + relative time. Two revert actions per entry: **"Revert to here"** rolls back everything newer via a new atomic `disciplan.revert_to(p_id)` RPC (one transaction, one `txid` → redoable as a unit, disabled on the newest entry), and **"Revert just this"** undoes a single action via `revert_operation`, warning first when a newer un-reverted change touched the same row (the non-linear-history clobber case). Reverted actions render greyed + struck-through; each revert clears caches, re-renders the active tab, and reloads the list (the inverse change appears as a new entry — append-only trail). New migration `20260706004055_revert_to.sql` pushed to the live DB and verified in migration history; frontend-only deploy (v2.10.0 newsletter backend has since been deployed — 4 migrations pushed + both edge functions ACTIVE). (~6,500 tokens)

#### v2.10.0
<sub>Newsletter overhaul (FEA-110): per-recipient data isolation · self-tuning loop repair · DB-driven per-archetype guidance · agentic read-only query tool — plus follow-up Q&A (FEA-111)</sub>

##### Fixes
- **Newsletter data isolation (FEA-110)** — The `daily-insight` edge function ran as service-role and read the whole household's ledger (`get_income_statement`, `get_tag_summaries`, `run_data_health_check`, and every raw `transactions`/`tags`/`balance_snapshots`/`cashback_redemptions` query had **no owner filter**), so Shilpa's ~1,900 transactions were blended into Mark's newsletter — the top driver of recent 2-3/10 ratings ("this is pulling Shilpa's transaction data"). Every fetch is now scoped to a configurable `INSIGHT_OWNER` (default `mark`) via a `scopeToOwner()` helper + the existing `*_scoped` RPCs, plus a new owner-scoped `run_data_health_check_scoped`. Legacy whole-household mode preserved by unsetting the secret. (~4,000 tokens)
- **Self-tuning principles loop repaired (FEA-110)** — The inbound-email feedback distiller regenerated the *entire* principles document at `max_tokens: 800`; once the doc outgrew that budget it silently **truncated** — the live doc was cut off mid-sentence at `large_transactions`, dropping the whole GENERAL section. It now asks Haiku for ONE concise lesson (or `NONE`) and **appends** it under a `FEEDBACK-DERIVED LESSONS` section (bounded, never truncates), with a banned-prefix check on the lesson itself. The principles doc was reset to a clean GENERAL-only baseline (per-archetype specifics moved to `prompt_guidance`), and the AI portal gained a "Dismiss all" to clear a stalled pending queue. (~2,500 tokens)

##### Features
- **DB-driven per-archetype guidance (FEA-110)** — The per-insight writing/formatting guidance that was hardcoded in `buildArchetypePrompt` now lives in two operator-editable `insight_strategy` columns: `prompt_guidance` (free-text instructions injected into the prompt for the chosen insight) and `accrual_basis` (`accrual`/`cash`, so figures are described on the right basis — addressing repeated "this uses logged date not service date" feedback). Seeded for all 17 active archetypes and editable inline from the AI portal's strategy table, so tone/structure/emphasis can change with **no code deploy**. (~3,500 tokens)
- **Agentic read-only query tool (FEA-110)** — The newsletter writer can now fetch numbers the fixed archetype facts never computed (split spend by trip tag, verify a net-accrual figure, derive a YTD run-rate) via an Anthropic tool-use loop backed by a guarded `disciplan.insight_run_query()`. Safety: single read-only `SELECT`/`WITH` only, runs with `search_path = insight_ro` over owner-scoped views (base tables unreachable), schema-qualified/catalog references and comments rejected, statement timeout + 500-row cap, `EXECUTE` granted to `service_role` only. Owner is pinned via a GUC the views read (fail-closed) — the model can never see another member's data. Guardrails validated against the live DB (writes, schema-escape, catalog, comments all blocked; per-owner counts correct). (~4,500 tokens)
- **Follow-up Q&A in the next newsletter (FEA-111)** — When Mark replies to an insight with a question ("is this net accrual?", "what's the YoY rate?", "break entertainment into children"), `inbound-email` now queues it in a new `disciplan.insight_followups` table (only when the reply actually asks something — a "?" or an interrogative/imperative phrase — so pure praise/criticism doesn't create a dangling Q). The next day's `daily-insight` reads pending questions, answers them in a dedicated **"Following up on your question"** email block — using the read-only query tool to pull exact numbers — then marks them answered (only on a real, non-fallback send, so a bad day never swallows a question). The AI portal's Newsletter section surfaces pending/answered follow-ups with a "Dismiss all" escape hatch. Closes the loop so questions get real answers without a code change. (~4,000 tokens)

### v2.9 — Jun 28, 2026

#### v2.9.0
<sub>Change audit ledger with revert/undo · on-behalf-of onboarding · account-scoped Ledger payment filter</sub>

##### Features
- **Change audit ledger + revert/undo (FEA-109)** — New `disciplan.audit_log` records every INSERT/UPDATE/DELETE across all **18 owner-stamped tables** (transactions, accounts, balance_snapshots, tags, investment_*, cashback_*, splitwise_*, profiles, preferences, …) via one generic `SECURITY DEFINER` trigger (`fn_audit`). Each entry captures the full `old_data`/`new_data` JSONB, the columns that actually changed, the row's owner/household, **who** made the change (`actor` resolved from the JWT via `profiles`), and `txid_current()` so every row touched by a single REST request (a 300-row import, or an edit + its counter-leg) shares one undo group. No-op / `updated_at`-only writes are skipped so the log stays meaningful. Three `can_write`-gated RPCs reverse changes — `revert_audit_entry(id)`, `revert_operation(txid)` (undo a whole import/edit), and `undo_last()` — and because a revert issues normal DML it is itself audited, so undo is re-doable. RLS-scoped to the household; clients can read history but never write/tamper with it. Forward-looking (records from this deploy onward). Verified end-to-end on the live DB: insert → logged → `revert_operation` deleted the row, marked the original reverted, and captured the inverse DELETE attributed to the acting user. (~5,000 tokens)
- **On-behalf-of onboarding (FEA-107)** — A new `writeOwner()` helper (`js/config.js`) stamps newly-created rows to the active person-view when an admin is viewing another household member (e.g. Mark setting up Shilpa's books from his login), falling back to the signed-in user for Combined / own-view — mirroring the DB RLS `can_write()`. The Onboarding tab now computes an `acting` owner and scopes its account list, slug de-duplication, reconcile-balance RPC, and earliest-transaction lookup to that person (generalizing `importerQS` → `actQS`), and shows a read-only banner when you're viewing a member you can't write. Fixes accounts/imports/reconcile silently landing under the wrong owner when set up on someone else's behalf. (~2,500 tokens)
- **Ledger payment filter scoped to your accounts (FEA-108)** — The Ledger payment-type dropdown now lists only the payment types the viewer actually holds an account for (`accounts` scoped via `ownerQS()`) instead of the full 39-entry `PTS` list. Falls back to `PTS` before accounts load / when none exist, and always keeps the currently-selected payment type even if it has no account row. (~1,000 tokens)

### v2.8 — Jun 27, 2026

#### v2.8.2
<sub>Wells Fargo Checking/Savings CSV import with transfer pairing</sub>

##### Features
- **Wells Fargo import (FEA-106)** — Shilpa's Wells Fargo Checking & Savings statements (shared `DATE,DESCRIPTION,AMOUNT,CHECK #,STATUS` header) now import through the existing CSV pipeline via a new `wells_fargo` bank profile; the account auto-defaults from the filename (`Wells Fargo Savings`/`Wells Fargo Checking`, the latter added to `PTS`). A profile-level `classifyRow` (plumbed into `transformCSVRow`, guarded so Mark's `chase_checking` path is untouched) routes every row: **skips** payroll already captured by the payslip flow (`TAV EMPLOYER`/`PRONTO …PAYROLL`) and CC payments owned by the card import (`CHASE CREDIT CRD EPAY`, `BILT CARD PMT`, `AMEX EPAYMENT`); books Google payroll / interest / IRS refunds as **income**; parks Zelle (either direction) in **other**; and treats account-to-account moves (`ONLINE TRANSFER`, `ATM WITHDRAWAL`, `SCHWAB BROKERAGE`, `VENMO`, `Splitwise`, wires, Morgan Stanley) as **transfers**. Inflows post negative `amount_usd` / outflows positive so `balance = −SUM(amount_usd)` stays correct. Transfers get a counter-account dropdown in the review table and commit as a linked net-$0 financial swap (can't approve until the account is chosen); `findTransferPairs()` flags transfers whose opposite leg is already in the ledger (±2 days, matching amount) so re-imports and the second statement dedup cleanly. Verified the real `parseCSV`+`transformCSVRow` over both statements (347 + 16 rows): classification correct, all transfer pairs net to $0. (~6,000 tokens)

#### v2.8.1
<sub>Per-owner duplicate accounts + Combined-view owner break-out · Balance Sheet onboarded opening balances + account rename</sub>

##### Fixes
- **Two members can hold the same account** — Adding an account whose label matched one another household member already owned (e.g. both have "Charles Schwab") failed: `accounts.id` is a household-wide text-slug primary key, but both the duplicate-name guard and the slug derivation only looked at the *current owner's* rows, so Shilpa's add derived the existing `charles_schwab` id and collided on the PK (and the Combined header view also falsely blocked the name). Onboarding's "My Accounts" is now scoped to the signed-in user (`importerQS`) so the name check is per-person, and the slug is de-duplicated against **every** household account id with a readable per-owner suffix (`charles_schwab` → `charles_schwab_shilpa`, numeric fallback if needed). The `id` is internal only — transactions reference accounts by `payment_type` label — so existing data is untouched. (~2,000 tokens)

##### Features
- **Combined Balance Sheet owner break-out** — When 2+ household members hold the same account, the Combined view still shows the household total but now renders a small per-owner chip row underneath it (e.g. `Mark $12,300 · Shilpa $4,800`), reusing the Tags view's owner-color chips. Powered by one cached `get_ledger_balances_scoped` call per member (no DB migration); single-person and legacy single-user views are unchanged. (~1,500 tokens)
- **Onboarded accounts appear on the Balance Sheet immediately (FEA-104)** — Adding an account in Onboarding with a "Current Balance" now writes a single `adjustment`-category opening-balance transaction so the account shows on the Balance Sheet right away at its stated amount, instead of being invisible until transactions are imported. Sign follows the ledger convention (`net_balance = -SUM(amount_usd)`, so `amount_usd = -target`): assets land positive, credit/liabilities negative. The `adjustment` category keeps it out of the income statement, and the existing import → reconcile flow still trues up idempotently. (~1,500 tokens)
- **Rename an account / payment type from the Balance Sheet (FEA-105)** — The account-row right-click menu gained a second action, "Rename Account". It opens a small modal that PATCHes `transactions.payment_type` on every matching row plus the `accounts.label`, scoped via `ownerQS()` to match the active household/owner view, with a one-click Undo toast that reverses the rename. (~1,500 tokens)

#### v2.8.0
<sub>Pronto/Rippling payslip import for Shilpa</sub>

##### Features
- **Pronto payslip import (FEA-103)** — Shilpa's paychecks (Rippling-generated PDFs from `PRONTO.AI, INC.` and its PEO `TAV EMPLOYER, LP`, treated as one "Pronto" source) now import through the existing Payslip Import flow. Rather than bending Mark's Pinterest/Workday parser, a profile dispatcher (`detectPayslipProfile`) routes Rippling stubs to a new `parseRipplingPayslipPage()` that reads the SUMMARY block (Gross Pay / Deductions / Taxes / Net Pay), rolls the employee `DEDUCTIONS` lines (Medical/Dental/Vision/Life/LTD) into one `Medical Insurance Benefits` (`health`) row, and posts `Pronto Income` (−gross) + `Income Taxes and Social Security` (+taxes) — mirroring Mark's recording style with the same net-pay checksum. `payment_type` values match her real account labels exactly (`Wells Fargo Checking`, `Fidelity`) so the Balance Sheet buckets them correctly. **401K intelligence (future-proofed and already live on her Jun stub):** detects `401K (Pre-tax) Deduction` (and Roth/after-tax) in the deductions section, splits it out of the medical roll-up, and generates the Vanguard-style double entry to **Fidelity** (`account_type: investment`), plus a `401K Match` income row from the employer `CURRENT CO. CONTRIBUTION` column. Verified against all 5 sample stubs with the real pdf.js — every period reconciles to Net Pay. Mark's Pinterest path is byte-for-byte unchanged. (~4,000 tokens)

### v2.7 — Jun 25, 2026

#### v2.7.8
<sub>Per-account Splitwise keys + cross-channel dedup; orphan-link cleanup; balance-transfer entry</sub>

##### Features
- **Balance transfer / withdrawal entry** — The New Transaction form now handles money moving between two accounts (cash withdrawals, card balance transfers, any account-to-account move). When **Financial** is the category, a "Balance transfer / withdrawal" checkbox appears; checking it relabels Payment Account → **From Account** and reveals a **To Account** dropdown (any two payment types can pair). Submitting writes two linked transactions that net to $0 — `+amount` on the From account and `−amount` on the To account, both single-day `financial` rows sharing a `transaction_group_id` (so the ledger renders the $0.00 group header) — with each leg's description auto-suffixed `(from …)` / `(to …)`. A live preview shows direction + net, FX/currency is respected, and undo removes both legs. (~3,000 tokens)
- **Per-person Splitwise accounts (FEA-29D)** — Each household member can now connect their **own** Splitwise account instead of everyone sharing one key. A new service-role-only `splitwise_accounts` table stores each owner's API key (granted to `service_role` only, REVOKEd from `authenticated`/`anon`, so the public anon key can never read it); keys are set via a new `set_key` edge action that validates against `get_current_user` and never returns the key to the browser. The edge function resolves the key per logged-in owner (personal account row, else the original shared `SPLITWISE_API_KEY` env secret as the default/Mark account). The Splitwise Sync card gained a "Connect Splitwise" flow + connection status, and the sync controls are gated until connected so no one syncs against someone else's account. New `account_status` / `disconnect` actions. (~5,000 tokens)
- **Splitwise dedup keyed on (owner, expense_id)** — A Splitwise expense shared by two members has the *same* `expense_id` on both accounts, which collided with the old global primary key. `splitwise_expenses` is re-keyed on **(owner, expense_id)** (owner backfilled, NOT NULL), and every reconcile read/write + the write-back upsert is now owner-scoped, so both members can sync the same shared expense without clobbering each other. The review queue and all status mutations are scoped to the logged-in user (`importerQS()`). (~3,500 tokens)
- **Deterministic mirror↔Splitwise dedup** — When a reimbursement is both mirrored to a household member and pushed to Splitwise, the mirror proposal records the new `sw_expense_id`. On approval the recipient's ledger pre-registers that expense as `imported` (via a new `register_imported` edge action that computes the correct content hash from *their* perspective), so when they later sync their own Splitwise the shared expense is recognized as unchanged and never re-imported — no double-count, no fuzzy guessing. (~2,500 tokens)

##### Fixes
- **Deleting a linked transaction's partners unlinks the survivor** — When a delete (single or batch) leaves a transaction group with only one member, that lone member is now cleared back to unlinked (no more stray 🔗 badge); undo restores the link. A render guard also treats any single-member group as unlinked, cleaning up pre-existing orphans on load. (~1,500 tokens)
- **Reimburse defaults to Splitwise payment type** — The reimburse form's Payment Method now defaults to Splitwise. (~250 tokens)

#### v2.7.7
<sub>Splitwise write-back: friend + group dropdowns</sub>

##### Features
- **Friend & group dropdowns in the reimburse push (FEA-29C)** — The reimburse form's Splitwise section now loads your Splitwise friends and groups up front and shows two dropdowns: pick who's reimbursing you and (optionally) which Splitwise group the expense belongs to, instead of relying on an exact name match. Both are remembered per person label (new `sw_group_id`/`sw_group_name` on `splitwise_friend_map`) so they pre-select next time. The group id flows into `create_expense` (`group_id`, defaulting to `0` for a direct friend split). New `groups` action on `splitwise-sync` (`get_groups`, with the synthetic id-0 bucket filtered out and member ids exposed). (~3,000 tokens)

#### v2.7.6
<sub>Migration history reconciliation</sub>

##### Infra
- **Reconciled the Supabase migration history** — `supabase db push` had been failing with "Remote migration versions not found in local migrations directory" and migrations kept showing as un-applied even though their objects were live. Root causes: migrations applied out-of-band (dashboard SQL editor / `db query`, which don't record history), eight legacy 8-digit `YYYYMMDD` version names the CLI can't parse, and two duplicate version numbers (`20260410`, `20260626000003`). Fixed by normalizing all version filenames to valid 14-digit timestamps, renaming the duplicate `splitwise_friend_map` to `…0004`, and repairing the remote history table to match (every object was verified already-applied, so it was bookkeeping only — no SQL re-ran). `migration list` is now fully aligned and `db push` reports "up to date". Also deployed two previously-orphaned migrations (`get_tag_summaries_by_owner`, `normalize_merchant`). Runbook + prevention rules in `tasks/migration-history-reconcile.md`. (~9,000 tokens)

#### v2.7.5
<sub>Splitwise write-back: push reimbursements as Splitwise expenses</sub>

##### Features
- **Push reimbursements to Splitwise (FEA-29C v1)** — When you create a reimbursement in the ledger and the person is linked to a Splitwise friend, an opt-in "Also create in Splitwise" box (pre-checked once mapped) creates the matching Splitwise expense via `create_expense`: you paid the full `cost`, the friend owes their share, and your share is derived as `cost − friendOwed` so the paid/owed sums always reconcile to the cent. A friend picker in the reimburse form resolves the free-text person label (e.g. "Shilpa") to a real Splitwise friend via `get_friends` and remembers it in a new `disciplan.splitwise_friend_map` table, so the picker only appears once per person. The edge function inserts the returned `expense_id` into `splitwise_expenses` as `imported` with a matching `content_hash` + linkage (`expense_txn_id`/`reimburse_txn_id`/`transaction_group_id`), so the next sync recognizes Disciplan's own write and never re-imports it. Two new `splitwise-sync` actions (`friends`, `create_expense`); Splitwise push is non-fatal — the local reimbursement always saves and a failed push only surfaces a warning. (~5,500 tokens)

#### v2.7.4
<sub>Multi-owner tags with per-person sums</sub>

##### Features
- **Tags now have derived multi-owner ownership** — A tag's owners are derived from who actually has transactions tagged with it, not the single `tags.owner` creator column. The Tags grid metadata fetch is no longer owner-scoped (`householdQS()` instead of `ownerQS()`), so a tag created by Shilpa but contributed to by Mark (e.g. `tahiti`) now appears in Mark's single-person view showing only his accrual ("my half"). The Combined view shows the household total plus separate per-owner sum chips on each tag card, and a per-owner subtotal panel in the tag detail modal — both colored with the same owner palette as the Ledger. Powered by a new additive `get_tag_summaries_by_owner(p_household_id)` RPC (`GROUP BY tag, owner`); the original `get_tag_summaries`/`_scoped` RPCs are untouched so `daily-insight` and Combined aggregates are unchanged. Single-person views also only list tags that person contributed to or created. (~7,000 tokens)


#### v2.7.3
<sub>Balance Adjustment sign fix</sub>

##### Fixes
- **Balance Adjustment no longer flips the sign on mis-classified accounts** — The modal previously normalized liability-type accounts via `target = -abs(entered)`, which mangled the plug for an account typed as a liability but holding a positive balance (e.g. Venmo at +$1,474.01 → a $2,922.11 adjustment instead of $25.91). The entered value is now taken literally as displayed on the Balance Sheet (assets positive, liabilities negative) with no sign flipping, so `delta = net − target` is always correct regardless of classification. Input prefills with the signed current balance and the label/hint were updated accordingly. (~1,000 tokens)

#### v2.7.2
<sub>Right-click balance adjustment on the Balance Sheet</sub>

##### Features
- **Balance Adjustment from the Balance Sheet** — Right-clicking any asset or liability account row now opens a context menu whose first action is "Balance Adjustment". It pulls the freshest scoped ledger balance (`scopedRPC("get_ledger_balances")`), lets you state the account's real current value with a live preview of the plug, and writes a single `category_id:"adjustment"` transaction (`amount_usd = net − target`) so the live ledger trues up to reality without touching the income statement. Liabilities normalize the entered "amount owed" via `-abs()`; the new txn is dated today, clears the cache, re-renders the Balance Sheet, and offers an Undo. Mirrors the existing onboarding "Reconcile to Current Balance" math. (~2,500 tokens)

#### v2.7.1
<sub>Splitwise import service periods + recency; Rakuten cashback linking in email import</sub>

##### Features
- **Estimated service periods on Splitwise import** — Imported expenses now derive their service window from the category's accrual default (`getDefStart`/`getDefEnd` + `ACCRUAL_D`, e.g. furniture = 2 years, clothes = 1 year, rent/utilities = full month) instead of a static single day — so a "Furniture - Rubber Tree Plant" accrues over 730 days like every other transaction. The review card now shows editable Service Start → End fields that auto-update with the category (with an "auto: Nd" hint), stay overridable, and inherit the linked card charge's window when a receivable is linked. (~1,500 tokens)
- **Recency ordering in the Splitwise review queue** — New, changed, and dismissed lists now sort by expense date (newest first) instead of last-synced order. (~500 tokens)
- **Manual link-to-transaction for Rakuten cashback** — The email-import edit modal now has a "Link to Transaction" section: search the ledger and attach a forwarded Rakuten cashback to its original purchase (or Unlink / Change Link) before approving, with a 🔗 indicator + link summary in the review table. `commitEmailImports` applies the chosen link, and the reviewer's choice takes precedence over the auto-matcher. (~2,500 tokens)

##### Changes
- **Header view defaults to your own account** — New sessions now open scoped to the signed-in member's own ledger instead of Combined. `state.view` initializes to `null` when nothing is stored, and `renderViewSwitch()` resolves an unset/invalid view to `currentOwner` (Combined only as a no-owner fallback). An explicit "Combined" pick is still persisted to `dc_view` and respected on reload. (~500 tokens)

##### Fixes
- **Smarter Rakuten parent-purchase matching** — `linkRakutenCashback` now uses the order *total* (new `order_amount` parsed from the email) to find the matching purchase: it `ilike`s the cleaned store name in a -45/+15-day window and prefers the row whose amount matches the order total (±2%), falling back to the closest-dated match. Cashback is now **always** recorded in the rewards ledger even when no parent is found, and an explicit Unlink suppresses the fallback search. (~2,000 tokens)
- **Rakuten email parsing hardened (`inbound-email`)** — Prefers the explicitly-labeled "$X Cash Back" amount (new layout) over positional guesses, parses the "Amount $X" order total, and cleans store names from subjects like "Good news! Cash Back at Chewy is confirmed" → "Chewy". (~1,500 tokens)

#### v2.7.0
<sub>Import AI: learns recurring-subscription categories, fixes stale subscription months</sub>

##### Fixes
- **AI now learns recurring-subscription categories** — `get_merchant_patterns` / `_scoped` grouped by the *full* description, so every monthly charge ("Amazon Prime - June 2026", "Claude AI Subscription (Feb 2026)") counted as a unique group of 1, got dropped by `HAVING COUNT(*) > 2`, and never reached the AI's `HISTORICAL MERCHANT PATTERNS` map. New migration `20260626000002_merchant_patterns_normalized.sql` adds `disciplan.normalize_merchant()` (mirrors `normalizeMerchant` in `js/helpers.js`) and groups by the normalized merchant key *before* counting, so subscriptions accumulate across months and expose their dominant category. Amazon Prime / Claude (filed as Utilities for years) now surface as Utilities to the parser instead of guessing Tech/Personal. (~3,500 tokens)
- **Prompt defers to history over hardcoded merchant rules** — The categorize prompt previously hardcoded "Subscriptions (CLAUDE.AI) -> tech" and "Amazon -> personal", actively overriding the user's own history. Those are now last-resort defaults; `HISTORICAL MERCHANT PATTERNS` is the authoritative signal (after user rules), with explicit instruction to use a merchant's dominant historical category even when it contradicts the generic defaults. (~1,000 tokens)
- **Stale subscription month corrected deterministically** — The AI tended to copy a month from the few-shot sample descriptions (e.g. "April 2026" on a June charge). New `fixMonthSuffix()` rewrites any trailing `(Month YYYY)` / `- Month YYYY` to match the transaction's service month, applied in `applyAIResults`, so the displayed month always matches the accrual period regardless of what the model emitted. (~1,500 tokens)

---

### v2.6 — Jun 20, 2026

#### v2.6.9
<sub>Splitwise import: editable labels, tags, duplicate flagging, dismissed memory</sub>

##### Features
- **Editable label + tags on Splitwise import** — Each new-expense card now has an editable description field (pre-filled with the AI suggestion) and an optional tag input backed by a datalist of existing tags (auto-creates the tag via `ensureTagExists` on import). Because the corrected label is written straight to `transactions`, it feeds the same merchant-pattern / sample-description learning the AI uses for every future import — so corrections refine the model over time. (~2,000 tokens)
- **Fuzzy duplicate flagging** — Before importing, each card cross-references existing **Splitwise-account** transactions (manually entered or imported another way) and flags a "Possible duplicate" if one matches on net amount (±2% / $0.50) and date (±7 days), listing the candidates so you can judge by label. This complements the exact `expense_id` dedup for rows that entered the ledger outside the sync. (~1,500 tokens)
- **Dismissed memory** — Dismissing an expense now records `dismissed_at` (migration `20260626000001_splitwise_dismissed_at.sql`). A dismissed expense is re-surfaced only when it materially changes in Splitwise (or is manually Restored), and whenever it reappears the card shows a "Previously dismissed" badge with the date — so you never silently re-review something you already decided on. (~2,000 tokens)

#### v2.6.8
<sub>Splitwise sync refinements: AI parsing, sync window, manual linking, dismissed queue</sub>

##### Features
- **AI parsing for Splitwise imports** — New expenses now run through the same Claude categorization + description-cleanup pipeline used for CSV/email imports (merchant patterns, sample-description style, detected subscriptions, user rules). On load the review cards pre-fill the cleaned merchant name and suggested category (still editable), and import writes the cleaned description (`Reimbursed - <merchant>` for receivables), so Splitwise rows read like the rest of the ledger instead of raw Splitwise text. (~2,500 tokens)
- **Choose the sync window** — Added a "Sync period" control to the card: New-since-last-sync (incremental default), Last 30/90 days, Last 6/12 months, All time, or a Custom From/To range. Explicit windows pass `dated_after`/`dated_before` to the Edge Function and force a date-range fetch (for backfills), overriding the incremental `updated_after`. (~1,500 tokens)
- **Link to any transaction (manual search)** — The card-charge linker now has a "Search for a different charge" box: free-text search the ledger (non-Splitwise, by description) and pick any result to link the receivable to — not just the auto-matched candidates. Selected matches are added to the dropdown and inherit category + service window like the auto matches. (~1,500 tokens)
- **Dismissed transactions, reviewable** — Dismissed Splitwise expenses now appear in a collapsible "Dismissed (N)" section at the bottom of the queue, each with a one-click Restore that flips the row back to `pending` so it can be re-imported. (~1,000 tokens)

#### v2.6.7
<sub>Splitwise sync foundation: dedup + update-detection via a mapping table</sub>

##### Features
- **Splitwise expense tracking + reconciliation** — New `disciplan.splitwise_expenses` mapping table (migration `20260625000001_splitwise_expenses.sql`) keyed on the stable Splitwise `expense_id` and storing `sw_updated_at`, `sw_deleted_at`, a `content_hash`, the raw payload + derived candidate, and links to the resulting transaction(s). A new auth-gated Edge Function `splitwise-sync` (uses the `SPLITWISE_API_KEY` secret, never the browser) fetches `get_expenses` since the last sync and classifies each: never-seen → `pending`, changed-after-import (newer `updated_at` AND different content hash) → `needs_review` with the new payload in `pending_raw`, soft-deleted → `needs_review`, unchanged → skip. This makes "already imported?" an `expense_id` lookup and "changed in Splitwise?" a hash compare. It never writes `transactions` directly — import is human-gated. (~7,000 tokens)
- **Imports only the Splitwise *part*, with card-charge linking** — Rather than duplicating the full expense, sync imports only the portion that flows through your Splitwise balance (net = your `paid_share − owed_share`): when you fronted the bill, a reimbursement *credit* for what you're owed; when someone else paid, your owed *share* as an expense under the `Splitwise` payment type; when you paid exactly your share, nothing. For the you-paid case the review card auto-searches the ledger for the matching card charge (≈ amount, ±14 days, non-Splitwise) and suggests a link — on import it groups the credit with that charge, inherits its category + service window, and sets `related_transaction_id`, so the full charge (from your bank CSV) nets down to your real share without double-counting. (~4,000 tokens)
- **Splitwise Sync review queue (Entry tab)** — New collapsible "Splitwise Sync" card with a "Sync now" button and two groups: New expenses (pick/inherit a category, optional card link, Import with one-click Undo) and Changed-in-Splitwise (old-vs-new diff for amount/date/description; Apply re-creates *only the rows we created* — never your external card charge — and re-links; Delete-imported handles Splitwise deletions; Keep-mine acknowledges the change without touching imported rows so it stops re-flagging). (~3,500 tokens)

---

#### v2.6.6
<sub>Household roles: admin read/write all, members read-only on others</sub>

##### Features
- **Database-enforced household access control** — Added a `role` to profiles (`admin` = Mark, `member` = Shilpa) and replaced the permissive `USING(true)` policies with real RLS: reads stay shared (Combined view unchanged), but `INSERT/UPDATE/DELETE` on every owner-stamped table (transactions, accounts, balance snapshots, tags, cashback, investments, preferences, pending imports, group overrides, ai_rules) now require `can_write(owner, household)` — admin of the household, or the row's owner. Members literally cannot edit another member's data, even via the API. Also closed a privilege-escalation hole: `profiles`/`households` writes are now admin-only, so a member can't promote themselves. Helpers (`my_household`, `is_admin`, `can_write`) are `SECURITY DEFINER` to avoid policy recursion. Edge Functions use `service_role` and bypass RLS. (migration `20260620000004_household_rls.sql`) (~6,000 tokens)
- **Read-only ledger UX for non-owners** — The ledger edit modal renders read-only with a "Read-only - owned by {Name}" banner (no Save/Delete/link controls) for rows the signed-in member can't write, and batch Edit/Link/Delete refuse selections that include another member's transactions (Copy still works). UI mirrors the RLS so members never hit confusing save failures. (~1,500 tokens)

---

#### v2.6.5
<sub>Batch AI categorization for large imports + drop redundant key field</sub>

##### Fixes
- **Large imports now categorize (the real onboarding bug)** — `aiCategorize` sent every row in one Claude request capped at `max_tokens: 4000`, so a ~1,500-row Chase onboard could never fit its output and the truncated JSON silently failed (descriptions left raw, everything low-confidence). It now batches 40 rows/call, runs 4 in parallel, raises `max_tokens` to 8000, and merges results by index, keeping partial success if a batch fails. Fixes both the Onboarding and Entry importers; onboarding shows live `AI categorizing N/M` progress. (~3,000 tokens)

##### Changes
- **Removed the Anthropic key field from Onboarding** — logged-in household members proxy through the auth-gated `ai-categorize` function automatically, so the field (and its prefill/help copy) is gone. A personal key in `localStorage` still takes the direct path if present. (~500 tokens)

---

#### v2.6.4
<sub>Shared Claude key via auth-gated proxy + household pattern inheritance</sub>

##### Features
- **Shared Anthropic key (no per-user keys)** — Browser Claude calls now route through a new auth-gated Edge Function `ai-categorize` that holds the key server-side (`ANTHROPIC_API_KEY` secret) and only serves logged-in household members (verified via `/auth/v1/user`, `aud="authenticated"`). All AI calls go through a single `callClaude()` helper: a personal key (if set) still calls Anthropic directly, otherwise it proxies with the user's session token so the key never reaches the browser. `aiCategorize`, `aiGroupLabels`, and AI-portal synthesis were rewired; import gating now uses `aiAvailable()` (logged-in is enough). Deploy the function with Verify JWT off — auth is enforced in-code. (~3,000 tokens)
- **Household pattern inheritance** — A new member with no history now inherits the household's merchant patterns, sample descriptions, and AI rules (i.e. the established user's formatting) until they accumulate their own, so onboarding imports are cleaned in the existing house style. (~1,000 tokens)

##### Fixes
- **Onboarding status accuracy** — The import status line distinguishes "AI call failed" from "AI unavailable / no key" instead of always blaming a missing key, and turns amber when AI did not run. (~250 tokens)

---

#### v2.6.3
<sub>Fix onboarding add-account insert</sub>

##### Fixes
- **Onboarding: add-account failed with null id** — Adding an account in the Onboarding tab threw `null value in column "id" of relation "accounts" violates not-null constraint`, because `accounts.id` is a text slug primary key (e.g. `venmo`, `rakuten`) with no auto-generated default. Add-account now derives a unique slug `id` from the account name (`"Chase United Club"` -> `chase_united_club`, with numeric suffixes on collision) and includes it in the insert. Transactions still key off the account label via `payment_type`, so balance-sheet joins are unaffected. (~500 tokens)

---

#### v2.6.2
<sub>Ledger owner badges in Combined view</sub>

##### Features
- **Ledger: owner differentiation in Combined view** — When the header view is `Combined`, each ledger row now shows a colored owner pill (e.g. `Mark` / `Shilpa`) prepended to the description, including expanded linked-group members; collapsed group summary rows show a badge per distinct owner so cross-person reimbursement groups are obvious. The badge is gated to the Combined view of a multi-member household (`scopeOwner()==null && householdMembers.length>1`), so single-person views and the legacy single-user setup are unchanged. Owner was already in the ledger `select=*` fetch, so no query change was needed. (~1,500 tokens)

---

#### v2.6.1
<sub>Multi-file onboarding import</sub>

##### Features
- **Onboarding: multi-file CSV import** — The onboarding import accepts multiple CSV files at once, since Chase caps a single CSV download at ~1000 rows so an initial onboard spans several files. All selected files are parsed and merged into one candidate set (with a guard against mixing bank formats), rows repeated across overlapping date-range downloads are auto-skipped before AI/DB duplicate checks, and the merged set runs a single pass of AI categorization → duplicate detection → review. The status line reports file count, total rows, and cross-file duplicates skipped. (~1,500 tokens)

---

#### v2.6.0
<sub>Onboarding import module</sub>

##### Features
- **Onboarding tab** — A new per-user Onboarding tab lets a signed-in member add accounts, import their transactions, and reconcile to a current balance. "My Accounts" creates `accounts` rows (label / type / optional current balance, owner auto-stamped); the import card reuses the existing calibrated pipeline (`detectBankProfile` → `transformCSVRow` → `aiCategorize` → `renderReviewTable`/`commitImport`) with the chosen account as `payment_type`. A Chase United Club CSV is auto-detected by the existing `chase` bank profile — no new parser. (~3,500 tokens)
- **Per-user AI personalization** — The parser now learns from the importing user's own history: `fetchMerchantPatterns` calls a new owner-scoped RPC `get_merchant_patterns_scoped`, and `fetchSampleDescriptions` / `fetchAIRules` filter by the signed-in owner via a new `importerQS()` helper. `ai_rules` gained `owner` + `household_id` (backfilled to `mark`) so each member keeps their own description-formatting rules. (~2,000 tokens)
- **Opening-balance reconciliation** — After import, the Reconcile card reads the account's live ledger balance (`get_ledger_balances_scoped`), compares it to the stated current balance (sign derived from account type — asset vs credit/liability), and inserts a single `adjustment`-category transaction dated just before the earliest imported row to true up the Balance Sheet. The `adjustment` category is excluded from the income statement, so historical accruals are unaffected. (~1,500 tokens)

---

### v2.5 — Jun 20, 2026

#### v2.5.0
<sub>Multi-user households</sub>

##### Features
- **Multi-user households** — Disciplan is now multi-user. A new `households` + `profiles` schema maps each Supabase auth user to an `owner` (e.g. `mark`, `shilpa`) within a household, and every user-data table (`transactions`, `accounts`, `balance_snapshots`, `tags`, `cashback_*`, `investment_*`, `preferences`, `pending_imports`, `group_overrides`) gained `owner` + `household_id` columns (existing rows backfilled to `mark`). Writes are auto-stamped with the signed-in owner in `sb()`. (~6,000 tokens)
- **Mark | Shilpa | Combined view switcher** — A header segmented control scopes every tab at once. Combined uses the original aggregation RPCs untouched (guaranteed-identical numbers); single-person views call new owner/household-scoped RPC variants (`get_income_statement_scoped`, `get_ledger_balances_scoped`, `get_credit_balances_scoped`, `get_tag_summaries_scoped`, `detect_subscriptions_scoped`) and `&owner=`/`&household_id=` REST filters. In-session caches are namespaced by view. The switcher only appears once a household with 2+ profiles exists, so the app is unchanged until the migration is applied. (~7,000 tokens)
- **Cross-person reimbursement mirroring** — When you reimburse a household member, their share is queued as a pending expense in their ledger via a new `pending_shared_txns` table. The recipient sees a review banner on load and can Approve (inserts the expense into their ledger) or Reject each proposal. (~5,000 tokens)
- **Scoped for future RLS** — The schema is structured so per-household / per-owner Row Level Security (INF-05) becomes a policy-only change; policies remain permissive (`USING(true)`) for now. (~500 tokens)

---

### v2.4 — May 30, 2026

#### v2.4.4
<sub>Deployed 2026-06-11</sub>

##### Features
- **Tags tab: open empty tags** — Tags with zero matching transactions now remain clickable in the Tags grid and open the existing tag detail modal, making the two-step `Delete Tag` flow available for empty cleanup tags as well as tags with transaction history. (~500 tokens)

---

#### v2.4.3
<sub>Deployed 2026-06-11</sub>

##### Features
- **Reimburse flow: Transfer credit sub-account** — When the Reimburse modal's Payment Method is set to `Transfer`, a "Credit Sub-Account" selector now appears (reusing `buildCreditSelect`), offering a dropdown of recent credit account names plus an "Other…" option to add a new one. The selected credit is stored on the generated reimbursement transaction (`createReimbursement` now takes a `credit` arg, blanked for non-Transfer types), matching the entry form and ledger edit modal behavior. (~1,500 tokens)
- **Reimburse split: 100% preset** — Added a `100%` option as the first choice in the `SPLIT_PRESETS` row so a full reimbursement can be selected in one click; the default highlighted split remains 50%. (~500 tokens)

---

#### v2.4.2
<sub>Deployed 2026-06-11</sub>

##### Bug Fixes
- **Import service-period normalization** — CSV, email, and payslip import edit modals now clamp `service_end` so it can never precede `service_start` (`syncServiceStartToEnd`), and all three commit paths run `normalizeCandidateServicePeriod` to re-derive `service_days` and `daily_cost` from the final dates before insert. Prevents negative/zero service windows and stale accrual math from reaching the ledger. (~1,500 tokens)
- **Net-worth chart accuracy** — Balance Sheet "Net Worth Over Time" now counts `other`-type accounts as assets (matching the headline net-worth total), and pins the latest chart point to the live computed totals so the trend line ends exactly where the current net-worth figure sits. (~1,000 tokens)

##### Features
- **Tags tab search/sort state** — Added persistent `state.tagsView` (`{q, sort}`) backing the Tags tab search box and sort control so the chosen query/sort survives re-renders within a session. (~500 tokens)

##### Infrastructure
- **INF-06: Cache Version Key** — Persisted `localStorage` offline caches (FEA-32) are now namespaced by a `CACHE_VERSION` segment (`CACHE_PREFIX="dc_v2_"` in `js/config.js`). A one-time `purgeStaleCache()` runs on load and removes any legacy `dc_`-prefixed keys that don't match the current versioned prefix, so a stale RPC/response shape carried over from a prior deploy can no longer cause rendering errors — future schema/response changes just need a `CACHE_VERSION` bump to invalidate all persisted caches cleanly. The in-memory `_dc` tab cache (FEA-89) and unrelated keys (`anthropic_api_key`, `ai_model`, `sessionStorage` group labels) are untouched. (~3,500 tokens)

##### Docs
- **UI-01: IS Unrealized G/L card (roadmap reconciliation)** — Marked UI-01 complete after confirming the work already shipped in code: the Income Statement has a standalone "Unrealized G/L" 5th KPI card on a `.g5` grid (`js/income-stmt.js`), a dedicated detail-table row with per-month drilldown, a cross-year G/L column (`js/cross-year.js`), and the old "Show Inv" toggle (FEA-07) has been removed entirely. The ledger-filter emoji-compaction sub-item was dropped as not worth doing — the category/payment/tag selects and date inputs can't meaningfully become emoji-only, and Clear (✖) / Subscriptions (🔄) are already iconified. (~3,000 tokens)

---

#### v2.4.1
<sub>Pushed 2026-06-03</sub>

##### Features
- **FEA-101: Tag detail delete action** — Tags can now be deleted directly from the open tag detail modal via a two-click `Delete Tag` → `Confirm Delete` flow. The action clears the tag from all matching transactions before deleting the `tags` row, invalidates transaction-derived caches, closes the modal, and refreshes the Tags tab. Includes the in-progress Tags tab search/sort controls already present in `js/tags.js`. (~3,000 tokens)

---

#### v2.4.0
<sub>Deployed 2026-05-30</sub>

##### Bug Fixes
- **BUG-32: Daily insight cron missing Supabase gateway auth** — `pg_cron` continued to succeed after May 13, but `net._http_response` showed `401 UNAUTHORIZED_NO_AUTH_HEADER` because the `daily-insight` cron request only sent `X-Cron-Secret`; Supabase rejected the request before the Edge Function's own secret check could run. Patched the live cron command to include `Authorization: Bearer <anon>` and `apikey: <anon>`, increased `timeout_milliseconds` to `60000` for the heavier FEA-100 pipeline, and added migration `20260530000001_daily_insight_cron_auth.sql` that preserves the existing `X-Cron-Secret` by extracting it from `cron.job.command`. Verified with a `pg_net` dry-run: `insight_log.id=108`, `dry_run=true`, `parse_fallback=false`, no Postmark message ID. (~4,000 tokens)

---

### v2.3 — Apr 26, 2026

#### v2.3.6
<sub>Deployed 2026-05-14</sub>

##### Features
- **FEA-100: Newsletter engagement archetypes (Phase C)** — Six new accrual-aware archetypes added to the daily-insight pipeline plus selection-policy upgrades. Builders: `on_this_day_flashback` (storytelling — what your life *cost* on this calendar day in prior years, computed from `daily_cost` overlap not transaction-date amounts so rent/trips/annual subs surface correctly), `streak_or_gap` (rhythm — longest current spending gap among commitment-based parents `food`/`personal`/`entertainment`/`transportation`, ranked vs trailing-12mo distribution), `net_worth_velocity` (longhorizon — 90d net-worth delta vs same window 1y ago, monthly aggregates from `balance_snapshots`), `monthly_burn_forecast` (forward — projected total accrued cost for current month = already-accrued MTD + locked-in remainder + variable forecast, vs trailing-12mo monthly mean), `cashback_roi` (health — YTD effective rate per card with drag-card detection), `trip_year_in_review` (trips — annual rollup from `get_tag_summaries`, fires Jan 1-31 for prior year else YTD). Selection policy v2: `theme` column on `insight_strategy` (backfilled across all 17 archetypes); soft 0.7× score multiplier when same theme appeared in last 3 sends; novelty bonus of `0.3 × (1 − sent_count/5)` decays over first 5 sends so new archetypes get exploration head start. Migration `20260514000001_engagement_archetypes.sql` applied via `db query --linked --file`. Function deployed. Verified via 11-fixture dry-run replay (2025-08 through 2026-05): `on_this_day_flashback` fired 4× including today's "FA Cup Final at Wembley, Airbnb $88/day of $1,406 total" — perfect demo of accrual-correctness (transaction-date semantics would have collapsed the Airbnb to a single booking-day hit). `cashback_roi` fired with $1,742 YTD at 6.25% blended rate, per-card breakdown. AI portal strategy table gains read-only `theme` column. Mark's 2026-05-14 directive baked into design: every builder uses `daily_cost` accrual or has explicit cash-mechanics justification. Future-session tuning hook: query `insight_log` for per-archetype rating averages + comments after ~8-12 weeks of cron sends, recalibrate priority weights, deepen winners, retire bottom performers. (~12,500 impl+verify tokens / ~$0.55 session)

---

#### v2.3.5
<sub>Deployed 2026-05-13</sub>

##### Infrastructure
- **FEA-99: Disciplan schema namespace + explicit Data API grants** — Defensive prep ahead of Supabase's Oct 30, 2026 removal of auto-grants on `public`. Phase 1 (live): two new migrations — `20260513000002_data_api_grants.sql` adds explicit `GRANT SELECT/INSERT/UPDATE/DELETE` for `authenticated`, `GRANT ALL` for `service_role` on every existing object in `public`, plus `ALTER DEFAULT PRIVILEGES` so any future table auto-receives grants. `js/config.js` adds `DB_SCHEMA` constant (currently `"public"`), threads it into `createClient`, and sends `Accept-Profile`/`Content-Profile` headers on all Data API requests — functional no-op today, validates the PostgREST schema-routing mechanism for the upcoming move. Both Edge Functions (`daily-insight`, `inbound-email`) now read `DB_SCHEMA` env var (default `"public"`) and pass to `createClient`. Phase 2 (staged, not yet applied): `20260513000003_disciplan_schema.sql` is ready to move all 22 tables + functions/views from `public` → `disciplan` schema, namespacing them away from Nocturnal. Full 6-step rollout runbook + rollback SQL at `tasks/disciplan-schema-rollout.md`. CLAUDE.md updated with the new-table migration template requiring explicit GRANTs and `disciplan.`-qualified names. (~12,000 impl tokens / ~$0.60 session)

---

#### v2.3.1
<sub>Deployed 2026-04-27</sub>

##### Features
- **FEA-97: Newsletter Hybrid Insight Engine (Phase A/B)** — `daily-insight` Edge Function refactored from a single mega-prompt into a deterministic candidate pipeline (`archetypes.ts`, `selection.ts`, `types.ts`) with ε-greedy stochastic selection (`epsilon=0.15`) over scored candidates. Phase A fixes silent miscounts by reading `EXPENSE_CATS` / `PARENT_ROLLUP` dynamically from the `categories` table. Phase B reworks four archetypes: `tag_recap` (replaces `tag_burn_rate`; historical trip recaps with 1y/2y/3y anniversary boost ±10 days), `category_anomaly` smart-combo drill-down (merchant > tag > description by concentration), `category_trend` deep-dive (12 complete months only, relative-strength gate `≥0.15`, `min_r2=0.10`, excludes `financial`/`other`, multi-chart `chart_configs[]` for parent + child breakdown), `income_breakdown` YoY + 3Y CAGR pivot (requires `day_of_year ≥ 60` and `\|YoY\| ≥ 3%`). New tables: `insight_strategy`, `insight_selection_log`, `principles_pending`. New `insight_log.subject_key` column for structured dedup. Dry-run mode filters history by fixture cutoff so cooldowns evaluate correctly during historical replay; `scripts/replay-newsletter.sh` helper. 8 migrations. (~24,000 impl tokens / ~$1.20 session)
- **FEA-98: Newsletter Admin Portal v2 + Inbound Feedback Guardrails** — `#ai/Newsletter` tab gains 6 KPI cards (sends, rated %, avg rating, total cost, parse fallbacks, dry-run replays), strategy table (priority weights, cooldowns, monthly caps, last-used reasons), pending principles approval queue (approve/reject inline), recent selection traces, and a dry-run viewer separated from real sends. `inbound-email` function now routes Haiku-distilled principles updates through `principles_pending` (operator approval), auto-rejects updates with >30% length delta or banned override prefixes (`ignore`, `disregard`, `system:`) as prompt-injection defense, and calls `apply_strategy_feedback` RPC to feed ratings into the bandit (clamped to ±0.10 weight delta, bounded `[0.1, 2.0]`). (~6,000 impl tokens / ~$0.30 session)

---

#### v2.3
<sub>Deployed 2026-04-26</sub>

##### Bug Fixes
- **BUG-34: CSV import fails for Chase United (PGRST102 "All object keys must match")** — CC payment Side B rows were missing `ai_original` field, causing PostgREST to reject the bulk insert when both regular rows (with `ai_original`) and CC Side B rows (without) were batched together. Added `ai_original:null` to the Side B row object. (~500 impl tokens / ~$0.01 session)

---

### v2.2 — Apr 15, 2026

#### v2.2.3
<sub>Shipped 2026-04-17</sub>

##### Infrastructure
- **FEA-96: Automated Supabase Backup** — GitHub Actions workflow runs every Monday at 10am UTC, fetches all 6 tables (`transactions`, `categories`, `tags`, `accounts`, `balance_snapshots`, `portfolio_snapshots`) via paginated REST calls, uploads as a 90-day artifact (~2.5 MB/run). Sends Postmark success email to Gmail. Monthly cron job on Mac downloads the latest artifact to `data/backups/disciplan_backup_YYYYMMDD/` with a native Mac notification on completion. (~2,000 impl tokens / ~$0.08 session)

---

#### v2.2.2
<sub>Deployed 2026-04-15 (3)</sub>

##### Bug Fixes
- **BUG-33: GTL incorrectly inflated medical deduction** — GTL (Group Term Life) is IRS imputed income excluded from the Current row's Gross Pay and not reflected in Post Tax Deductions; it has zero cash impact. Removed GTL parsing from both PDF and XLSX parsers and dropped `+gtl` from the medical formula, which was overstating the Medical Insurance Benefits transaction by ~$16.96/payslip. (~300 impl tokens / ~$0.01 session)

---

#### v2.2.1
<sub>Deployed 2026-04-15 (2)</sub>

##### Bug Fixes
- **BUG-32: XLSX payslip — Connectivity Reimbursement and GTL not parsed** — Earnings rows in XLSX have 7 columns (`Description | Dates | Hours | Rate | Amount | YTD Hours | YTD Amount`); parser was reading `c[1]` (date string) instead of `c[4]` (amount), causing both Connectivity Reimbursement and GTL to parse as 0. Fixed by reading `earningsAmt = c[4]` for all Earnings section items. (~500 impl tokens / ~$0.02 session)

---

#### v2.2.0
<sub>Deployed 2026-04-15</sub>

##### Features
- **FEA-95: Payslip — Connectivity Reimbursement Fund** — Pinterest payslips now parse the "Connectivity Reimbursement Fund" benefit line from both PDF and XLSX formats (searched in Employer Paid Benefits and Post Tax Deductions sections, with fullText fallback for PDF). Generates a `utilities` / Chase Chequing credit transaction (negative amount) in the same payslip group. After commit, auto-links to the AT&T internet charge in the same calendar month: looks for `description ilike *AT&T*` with `service_start = first of month` and `service_end = last of month`; links via `linkToGroup` if found, leaves unlinked otherwise. (~2,500 impl tokens / ~$0.20 session)

##### Bug Fixes
- **BUG-31: Daily insight cron pg_net timeout** — The `daily-insight` pg_cron job had `timeout_milliseconds:=1000` (1 second). On April 15, slow DNS resolution (172ms) + SSL handshake (115ms) + function response (711ms) totalled 1001ms, causing pg_net to cut the connection mid-execution before Postmark was reached. Updated cron job to `timeout_milliseconds:=5000` via `cron.alter_job`. (<1K impl tokens / ~$0.05 session)

---

### v2.1 — Apr 4, 2026

#### v2.1.5
<sub>Deployed 2026-04-10</sub>

##### Features
- **FEA-94b: AI Portal — Newsletter tab** — Newsletter is now the first and primary section of the AI portal. Shows KPI row (emails sent, rated %, avg rating, total AI cost), performance breakdown by insight type (sorted by avg rating), full email log with inline feedback comments, and a live view of the current `insight_context` learned principles with an inline editor to curate them directly. (~1,500 impl tokens / ~$0.03 session)
- **FEA-94: AI Dev Portal** — New dev-only tab accessible at `#ai` (linked from footer). Five sections: (1) **Decision Log** — side-by-side table of AI suggestions vs committed values for CSV imports (`ai_original` jsonb column on `transactions`) and email imports (`final_category_id`, `was_edited` on `pending_imports`), color-coded for category changes (red/green) and description edits (yellow). (2) **Performance Dashboard** — category accuracy %, description acceptance rate, confidence calibration (high/medium/low vs actual accuracy), accuracy breakdown by email source. (3) **Feedback Interface** — freeform notes, one-click "Create Rule" from recent overrides, feedback log from new `ai_feedback` table. (4) **Rules Engine** — CRUD UI for persistent `ai_rules` table; active rules are injected as highest-priority prompt section into `aiCategorize()` on every import. (5) **Synthesis Agent** — "Analyze Feedback" button calls `claude-opus-4-6` with all feedback, overrides, and group label corrections; returns 3–8 structured rule suggestions; user accepts → `ai_rules`; runs logged to `ai_synthesis_runs` table. Covers all three AI features: CSV categorization, email import pipeline, and group label generation. (~8,000 impl tokens / ~$3.10 session)

##### Bug Fixes
- **BUG-30: AI portal footer link did nothing** — Footer `<a href="#ai">` changed the URL hash but didn't update `state.tab` or call `renderContent()`. Added `onclick` handler matching tab button pattern: sets `state.tab`, calls `history.replaceState`, `renderTabs()`, and `renderContent()`. (~50 impl tokens / ~$0.00 session)

---

#### v2.1.4
<sub>Deployed 2026-04-11</sub>

##### Features
- **FEA-93: CAD/non-USD FX rate auto-fill** — Selecting a non-USD currency in the Entry form now auto-populates the FX Rate field with the live rate from `DFX` (fetched from Frankfurter API at startup). Rate is editable. Hint updated to "Live rate · edit to override". Previously the field was blank, making it unclear what rate would be applied. (~500 impl tokens / ~$0.01 session)
- **FEA-88: Import Merchant Patterns RPC** — Replaced `fetchMerchantPatterns()` paginated loop (12K+ rows, ~13 round-trips) with a single `get_merchant_patterns` RPC call. Server aggregates `description + category_id` counts, returns top 200 patterns with count ≥ 3. Client normalizes via existing `normalizeMerchant()`. Import startup is now one fast RPC instead of a multi-second paginated fetch. (~500 impl tokens / ~$0.01 session)
- **FEA-91: Ledger search includes credit sub-accounts** — Added `credit.ilike.*q*` to the Ledger search OR filter alongside description, tag, and payment_type. Searching e.g. "Vanguard" or "Chase Savings" now matches transactions by their credit sub-account. (~100 impl tokens / ~$0.00 session)
- **FEA-92: Data Integrity Health Check** — New "Data Health" section in Export tab with an on-demand "Run Health Check" button. Runs 4 server-side checks via `run_data_health_check` RPC: (1) orphaned `transaction_group_id` groups with only 1 member, (2) `daily_cost × service_days` diverging from `amount_usd` by > $0.02, (3) tag values in transactions missing from the `tags` table, (4) potential duplicate transactions (same date + description + amount + payment_type). Results show ✓ Clean or ⚠ N issues with expandable detail rows. Duplicates check notes payslip rows may appear intentionally. (~1,500 impl tokens / ~$0.02 session)

##### Bug Fixes
- **BUG-29: Import rows button visually faded when enabled** — The paste-import modal's "Import N rows" button used `background: rgba(42,157,143,0.25)` and never updated it on enable, so the button looked dim/disabled even after a successful parse. `showPreview` now sets the background to `rgba(42,157,143,0.7)` on success and resets to `0.25` on no-rows. (~500 impl tokens / ~$0.00 session)

---

#### v2.1.3
<sub>Deployed 2026-04-09</sub>

##### Features
- **FEA-11 feedback loop end-to-end** — Reply-to-rate working: `In-Reply-To` header now correctly parsed (strips `@smtp.postmarkapp.com` domain suffix that Postmark appends to Message-IDs). Ratings and comments land in `insight_log`, and substantive comments are distilled into `insight_context` principles via Claude Haiku. First live feedback recorded: `income_breakdown` 7/10 — "Some of the insights could go deeper (i.e. what is the Y|Y rate, CAGR etc)". (~2,000 impl tokens / ~$0.03 session)

##### Bug Fixes
- **BUG-26b: Monthly expense totals under-counted vs IS tab** — `fmtMonthlyExpenses` showed only 11 categories, silently omitting `furniture`, `clothes`, `utilities`, `financial`. Switched to parent-level rollup (food = food+groceries+restaurant, home = home+rent+furniture, personal = personal+clothes+tech) matching IS tab logic exactly. Added Total column. (~1,000 tokens)
- **BUG-26c: Large-transaction service period not shown** — `fmtLargeTransactions` filtered by `date` (booking date) with no service period info, so Claude misattributed past-service transactions (e.g. Taiwan Airbnb logged Apr 7, service was 2025) to current month. Added `service_start → service_end` to display when service differs from log date. (~500 tokens)
- **BUG-26d: Data source switched to `get_income_statement` RPC** — Replaced TypeScript accrual reimplementation + paginated transaction loops with 3 RPC calls (one per year). RPC uses the same `daily_accruals` view the IS tab uses — correct by construction, no pagination risk. (~2,000 tokens)
- **BUG-28: IS Monthly Detail drilldown modal not appearing** — `showISDrilldown` built and wired the modal elements correctly but never appended them to the DOM — the final `bg.append(modal); document.body.append(bg)` lines were missing. Clicking any monthly cell now shows the drilldown popup. (~3,500 impl tokens / ~$0.05 session)

##### UI
- **FEA-11 — Outfit font in email header** — Added Google Fonts `@import` for Outfit + JetBrains Mono; applied to "the disciplan" header span and "DAILY INSIGHT" badge. Renders correctly in Apple Mail / iOS Mail; falls back to system sans-serif in Gmail. (~200 tokens)
- **FEA-11 — Email import inbound address updated to new Postmark account (disciplan.dev)** — Updated hardcoded fallback in `entry.js`, comment in `inbound-email/index.ts`, and `preferences` table row `inbound_email_address` in Supabase. The Entry tab now shows `8e70a9e284a1705b967239e049a59b65@inbound.postmarkapp.com` and `daily-insight` REPLY_TO matches. (~500 impl tokens / ~$0.01 session)

---

#### v2.1.2
<sub>Deployed 2026-04-07 22:43 UTC</sub>

##### Bug Fixes
- **BUG-26: Tags save — "Maximum call stack size exceeded"** — `openLedgerEditModal` and `openGroupEditModal` wrapped `onSaved` in a `_onSaved` closure, then immediately reassigned the parameter variable to `_onSaved`. The closure captured the variable (not the value), so `_onSaved` referenced itself, causing infinite recursion on every save from the Tags tab. Fixed by capturing the original callback as `_orig` before creating the wrapper. (~500 tokens)
- **BUG-27: Tags date picker — clicking end date snaps focus back to start** — Both the card inline editor and the modal date editor listened for `click` on their container. Clicking either date input bubbled up to the container, re-ran the setup code, and called `startIn.focus()` — resetting to the start date every time. Fixed by adding `e.stopPropagation()` on both date inputs after they are created. (~1,500 tokens)

##### Features
- **FEA-73: Income Tax Tracking in IS** — Collapsible Tax Payments card in the per-year Income Statement view. Shows 3 KPIs (YTD tax paid, effective rate = tax/gross income %, payment count), a monthly bar chart with running YTD line overlay (dual Y-axis), and a date-descending drilldown table (click any row to open the edit modal). Detection uses `category_id=financial` + regex `/\btax\b|\birs\b|\bftb\b/i` client-side — no schema changes required. Cross-year "All" view gains an Income Tax chart (bar = annual tax paid, line = effective rate %) and Tax + Tax% columns in the Annual Detail table (both conditionally hidden if no tax data exists). Tax data cached as `_dc['tax_all']` and included in `dcInvalidateTxns()`. (~8,000 tokens)
- **FEA-90: Year-over-Year Category Comparison** — Clicking any category column header in the Annual Detail table opens a modal showing that category's spending across all years. Bar chart (category color from `CC`), 3 KPIs (total all-time, avg/year, peak year). No new API calls — uses already-fetched `yearData`. Canvas ID keyed by `catId` to avoid chart conflicts. (~3,000 tokens)

##### Infrastructure
- **INF-07: Dual-Roadmap System** — Renamed `disciplan-roadmap.md` → `ROADMAP.md` (master, GitHub-only). Created `roadmap/` directory with three split files: `ACTIVE.md` (Next Up + Future, ~2K tokens), `RELEASES.md` (v0.5–v2.1 history, archive), `COMPLETED.md` (118 items, grep-only). Added `ROADMAP.md` to `.claudeignore` so Claude only loads the compact splits. Updated `CLAUDE.md` file map and workflow rules. Updated `README.md` with roadmap navigation. **84% token reduction** in Claude Code context per session (12.5K → 2K tokens for roadmap). (~6,000 tokens)
- **INF-07b: CLAUDE.md + MEMORY.md token trim** — Removed inline CC color map (17 lines) and payment types list from `CLAUDE.md`; replaced with pointers to `js/constants.js`. Fixed dead `tasks/` references in Self-Improvement Loop and Task Management sections. Condensed "Roadmap Workflow" memory entry (removed duplication with `CLAUDE.md`); removed "Editing Gotchas" memory entry (already in `CLAUDE.md:Known Patterns`). ~300 tokens saved per session. (~2,000 tokens)
- **INF-07c: Inverted roadmap architecture** — Made `roadmap/` splits the source of truth; `ROADMAP.md` is now a generated artifact built by `scripts/build-roadmap.sh`. Claude never reads or edits `ROADMAP.md` directly — eliminates the ~12K token chunk-read required every time release notes needed updating (file exceeded the 10K read limit, forcing 3 separate reads). Updated `CLAUDE.md` workflow rules, `MEMORY.md` roadmap workflow, split file comment headers, and `.claudeignore`. Workflow: edit splits → `bash scripts/build-roadmap.sh` → commit. (~2,500 tokens)

---

#### v2.1.1
<sub>Deployed 2026-04-06 18:52 UTC</sub>

##### Features
- **FEA-93: Subscription History Drilldown** — Clicking any row in the IS Subscriptions card (or the 🔄 badge on a subscription transaction in the Ledger) opens a modal showing the full transaction history for that merchant. Merchant matching uses `normalizeMerchant()` — strips trailing `(Month Year)` date suffixes, strips common prefixes (SQ \*, TST\*, etc.), lowercase first 2 words — so all variants of "Spotify (Jan 2026)", "Spotify (Feb 2026)" etc. group together. Modal shows 4 KPIs (total spend, occurrence count, monthly average `total / months_since_first`, first charged date), a scrollable transaction table (date, description, amount, payment type), and a footer with count + last charged date. Clicking any row opens `openLedgerEditModal` for that transaction. 🔄 badge click uses `stopPropagation` to avoid opening the edit modal for the parent row.

##### Performance
- **FEA-89: Lazy Tab Data Caching** — Tab switches no longer re-fetch data if the tab was already loaded this session. Added a `_dc` in-memory cache (keyed by `is_<year>`, `crossyear`, `bs`, `portfolio`) backed by `dcGet/dcSet/dcDel/dcInvalidateTxns/dcInvalidatePortfolio` helpers in `state.js`. IS, cross-year IS, Balance Sheet, and Portfolio each check the cache before fetching and populate it on miss. ↻ refresh button invalidates only the current tab's cache key, forcing a fresh fetch. Any transaction mutation (edit, delete, add via entry form, CSV/email import commit) calls `dcInvalidateTxns()`. Any portfolio mutation (lot add/edit/delete, price update, import) calls `dcInvalidatePortfolio()`. Common pattern of browsing between tabs without edits now requires zero redundant API calls.

---

#### v2.1.0
<sub>Deployed 2026-04-04 22:00 UTC</sub>

##### Features
- **FEA-11: Daily AI Finance Insight Newsletter** — Supabase Edge Function (`daily-insight`) runs on a daily cron at 8am PT. Fetches 14 months of accrual expense/income data, calls Claude Sonnet 4.6 to pick the highest-value insight type for the day (trained preferences: `category_yoy` 8/10, `budget_pace` 7/10, etc.), writes a tight 2-3 sentence write-up with a Chart.js chart rendered via QuickChart.io, and sends via Postmark to mark.q.ren2020@gmail.com. Email includes key stat callout, chart image, CTA button to open the app, token cost in footer, and reply instructions.

  Feedback loop: replying with `8/10 comment text` is caught by the existing `inbound-email` Edge Function, matched to the original email via `In-Reply-To` → `postmark_message_id`, and stored in `insight_log`. If the comment is substantive (>20 chars), Claude Haiku distills it into an `insight_context` principles document that is prepended to every future prompt — foundational learnings accumulate over time. Recent feedback (last 10 rated insights) is also included in the prompt.

  Model strategy: start with Sonnet; switch to Haiku once average rating ≥ 7.5 over 20 samples.

---

<details>
<summary><strong>Previous Releases</strong> (v0.5.0–v2.0)</summary>

### v2.0 — Apr 3, 2026

#### v2.0.1
<sub>Deployed 2026-04-04 00:19 UTC</sub>

##### Infrastructure
- **INF-03: Server-side tag accrual RPC** — Replaced client-side paginated fetch + JS accrual math in `renderTags()` with a single Supabase RPC `get_tag_summaries()`. Eliminates 5–12 REST calls (12,000+ rows transferred) on every Tags tab load. RPC computes `daily_cost × overlap_days` per tag/category in SQL and returns pre-aggregated totals. `showTagDetail()` still fetches individual transactions for the drill-down modal.
- **INF-04: Global Error Boundary** — `renderContent()` made `async`; all tab renderers now `await`ed inside a top-level `try/catch`. Previously, any unhandled async rejection left the content area blank ("Loading...") forever. Now shows a styled error card with the message and a Retry button. Error logged to console with tab name.

##### Fixes
- **BUG-25: Service Worker cache auto-rotation** — Replaced hardcoded `SW_VERSION` constant with `CACHE_STATIC` derived from a djb2 hash of `PRECACHE_URLS`. Cache key now auto-rotates whenever modules are added or removed, eliminating the manual version-bump requirement that caused v1.0.0 to persist through v1.2.x.

---

#### v2.0.0
<sub>Deployed 2026-04-03 17:44 UTC</sub>

##### Infrastructure
- **INF-02: Modular JS Split** — Split monolithic `index.html` (~3,800 lines) into 18 focused JS modules under `js/`. `index.html` reduced to ~250 lines (HTML shell, CSS, routing, auth). No build step — plain `<script>` tags with global scope. Each tab is its own file (30–500 lines), enabling ~90% token reduction in Claude Code per focused task. Added `CLAUDE.md` developer context and `.claudeignore`. Service Worker updated to v2.0.0 to cache all 18 modules.

---

### v1.2 — Apr 1, 2026

#### v1.2.2
<sub>Deployed 2026-04-01 22:15 UTC</sub>

##### Fixes
- **BUG-24:** Payslip import only generated 3 line items when payslip had pre-tax 401K or FSA deductions. Root cause: (1) parser looked for `"401(k) After-tax Deferral"` but Pinterest pre-tax 401K appears as bare `"401(k)"` in Pre Tax Deductions; (2) no regex for `"Flex Spending Health"` (FSA label); (3) medical formula used full `preTaxTotal` without subtracting the pre-tax 401K and FSA amounts, inflating medical by ~$2,496. Fixed: added `preTax401k` and `fsa` detection; updated medical formula to `preTaxTotal − preTax401k − fsa + postTaxNon401k + gtl`; generates Pre-tax 401K + Vanguard Deposited Pre-tax 401K entries; generates FSA Deposit + FSA Deposited (Transfer / credit: FSA 2026) entries. After-tax 401K descriptions renamed to `"401K (Post-tax)"` / `"Vanguard Deposited 401K (Post-tax)"` to match reference CSV.
- **BUG-24b:** 401K employer match still not detected after BUG-24. Root cause: `fullText` joins raw PDF items in extraction order, not visual order — in multi-column layouts this interleaves labels and values from different rows, breaking regex matching. Switched `preTax401k`, `fsa`, and employer match detection to use the `lines` array (Y-sorted rows, X-sorted within row) so each regex matches against a single physical line. Employer match now detected from `"(Company|Employer) Match \d"` pattern per line.
- **FEA-87: Payslip XLSX Import** — Payslip import now accepts `.xlsx` in addition to `.pdf`. `parsePayslipXLSX()` uses SheetJS (already loaded for lot import) to parse the structured section rows (Pre Tax Deductions, Employer Paid Benefits, etc.) by direct Description string match — no regex, no PDF column-layout ambiguity. Definitively fixes employer match and all other deduction detection issues. File input updated to accept both formats; label updated to "Payslip (PDF or XLSX)"; dispatcher branches on file extension.

---

#### v1.2.1
<sub>Deployed 2026-03-31 23:12 UTC</sub>

##### Features
- **FEA-85: Email Import AI Enhancements** — AI can now read natural language instructions in the forwarding note (before the forwarding divider) to set or override service period, subscription status, and improve categorization. (1) **Service period:** `servicePeriodHint` extracted from note — AI interprets natural language like "covers Jan 1–15" and returns `{start, end}` which `computeServicePeriod()` converts to exact accrual math (inclusive days, `daily_cost = amount/days`). (2) **Subscription detection:** `is_subscription` boolean — AI flags recurring services from note keywords ("subscription", "monthly"), known services (Netflix, Spotify), email signals, or transaction history patterns. Stored on `pending_imports`, visible in review UI. (3) **Transaction history context:** `lookupTransactionHistory()` queries last 5 matching transactions by description anchor (ilike first 20 chars) — passed as AI context for consistent categorization and subscription pattern recognition. Non-blocking; omitted on failure.
- **FEA-86: Income Ingestion Pre-tax 401K + FSA Pattern** — Updated reference CSV to handle pre-tax 401K deductions and 50% employer match (Pinterest/Google pattern). Pre-tax 401K: deduction on Chase Chequing (financial) + equal offsetting deposit to Vanguard. 401K Match: separate income entry on Vanguard. FSA: `FSA Deposit` on Chase Chequing + equal offsetting `FSA Deposited` on Transfer/credit: FSA 2026 — FSA 2026 sub-account appears under Credits & Transfers on Balance Sheet. Retroactively applied to all 5 prior 2026 Pinterest payroll periods for $141.65 YTD.

##### Fixes
- **BUG-23:** Aggregated annualized returns all displayed as <1% (e.g. VTSAX showing +0.1% instead of ~+12%). Root cause: `Math.pow(mv/cost_basis, 365.25/days) - 1` returns a decimal (e.g. 0.12), but `fPct()` calls `.toFixed(1)` directly expecting percentage points. Fixed by multiplying the formula result by 100: `(Math.pow(...) - 1) * 100`. Per-lot and weighted-average aggregation now display correctly.

---

#### v1.2.0
<sub>Deployed 2026-03-31 05:18 UTC</sub>

**Price history, import confirmation, live API refresh, and display polish.**

##### Features
- **FEA-82: Price History** — New `investment_price_history` table. Every price update (manual edit, import confirm, or live API fetch) archives the previous price before overwriting. Market Prices table shows a `⦿` history button per symbol — click to expand an inline history panel with date, archived price, and Δ from current value.
- **FEA-83: Price confirmation on lot import** — After inserting lots, the flow fetches proposed prices (Yahoo Finance / CSV implied) without saving, then shows a confirmation table (Symbol | Current | New | Δ | Source). User can confirm and apply or skip entirely.
- **FEA-84: ↻ Live API button in price edit** — Clicking a price to edit now shows a "↻ Live" button alongside the manual inputs. Fetches from Yahoo Finance (5s timeout), auto-populates price + today's date, and saves with `source="live"`. Turns red with tooltip on failure; inputs remain open for manual fallback.

##### UI
- **UI-07: Import lot formatting + shares 2dp** — Parsed shares normalized to 4dp / price to 2dp at parse time. All share columns (symbol rows, lot rows, import preview) standardized to 2 decimal places. Preview dates use consistent formatted display.

##### Fixes
- **BUG-22:** Annualized return calculation didn't match source CSV values. Was using `(latest_price / price_exec)^(365.25/days) - 1` (price-per-share ratio), which diverges from the correct formula when `cost_basis` is commission-adjusted or rounded differently from `shares × price_exec`. Fixed to `(shares × latest_price / cost_basis)^(365.25/days) - 1` — exact match to spreadsheet formula `(Market Value / Book Value)^(365.25/days) - 1`. Aggregation (cost-basis-weighted average) was already correct.

---

### v1.1 — Mar 27, 2026

#### v1.1.3
<sub>Deployed 2026-03-28 01:02 UTC</sub>

- **BUG-20c:** Lot import button count frozen on deselect; deselected new lots not remembered. Root cause: per-row checkbox handler called `textContent` on the button which destroyed the inner `<span>`, causing subsequent `getElementById("pfIlImportCount")` calls to null-crash and halt execution. Fix: replaced span-based update with a single `updateLotImportBtn()` helper using `btn.textContent` cleanly. Added `localStorage.rejected_lots` (keyed by `symbol:date:shares`) — deselecting a new lot saves it as rejected; re-checking removes it. Rejected lots start pre-unchecked on future imports. Select-all also persists rejections per row.
- **BUG-21b:** Skipped/rejected auto-link suggestions had no persistence — "Skip All" dismissed the modal but the same pairs reappeared every page load. Added `rejected_links` in `localStorage` (keyed by sorted transaction ID pairs). Scan filters out rejected pairs before showing the modal. Unchecking a link + "Link Selected" permanently rejects unchecked items. "Reject All" (renamed from "Skip All") rejects all. ✕ closes without rejecting (genuine snooze).

---

#### v1.1.2
<sub>Deployed 2026-03-28 00:52 UTC</sub>

- **BUG-21:** Skipped auto-link suggestions were lost until the next email import. Added a scan on first ledger open each page load (`_linkScanDone` flag prevents repeat scans on filter/pagination). Skipped links resurface on next page refresh since transactions remain `transaction_group_id = null`.
- **BUG-20b: Fuzzy lot dedup** — Exact `shares.toFixed(4)` key still missed duplicates where share counts differed by rounding or manual-entry precision. New approach: symbol + date + shares within 2% tolerance (`|s1-s2| / max(s1,s2) < 0.02`). Catches rounding to integers, minor float drift, and data entry differences without conflating genuinely distinct same-day lots (e.g. 8 shares vs 2 shares stay separate).
- **UI-06: Version badge in header** — `v1.1.1` shown next to the logo in dim monospace; updates with each release.

---

#### v1.1.1
<sub>Deployed 2026-03-27 23:34 UTC</sub>

- **FEA-81: Portfolio Lot CSV/XLSX Import** — "↑ Import Lots" in Holdings header. Parses Schwab, eTrade, and Health Equity files (2+ detection signals each), deduplicates against existing lots, shows preview with New/Exists badges, then bulk-inserts and refreshes prices via Yahoo Finance (CSV implied-price fallback). Source badge (Live/CSV/Manual) in Market Prices table. Ann return now dynamic CAGR at render time.
- **BUG-20: Import lot dedup + per-row checkboxes** — Old dedup key used `price_exec` which broke on Supabase ISO timestamps and float drift. New key: `symbol + date(0,10) + shares.toFixed(4)`. Preview now shows a checkbox per row (new = pre-checked, existing = unchecked); select-all header toggle; Import button imports only checked rows.

#### v1.1.0
<sub>Deployed 2026-03-27 21:01 UTC</sub>

**IS drilldown grouping, auto-link confirmation, market prices, portfolio polish.**

##### Features
- **FEA-80: IS Drilldown Linked Transaction Grouping** — IS drilldown modal now collapses linked transactions (same `transaction_group_id`) into parent summary rows with blue left border, 🔗 count badge, group label, and chevron expand/collapse. Child rows hidden by default; click parent to reveal. Clicking a child row opens the edit modal. Consistent with the existing pattern in Ledger and Tags detail modal.
- **FEA-79: Auto-Link Confirmation Modal** — Reimbursement auto-linking now shows a confirmation modal before applying any links. Each proposed pair (expense + reimbursement) is listed with descriptions, amounts, and confidence score. All links pre-checked; uncheck any to skip. "Link Selected" applies only checked items; "Skip All" dismisses without linking. Fixes repeated bad links (e.g. Yadav → Balance adjustment) caused by unlinked transactions re-entering the scoring pool.
- **FEA-78: Market Prices Table** — New card in the Portfolio tab listing all active holdings with their current price, source badge (Live/CSV/Manual), and "as of" date. Click any price cell to edit inline (price + date inputs). Saves to `investment_symbols.latest_price` / `price_as_of` / `price_source` via PATCH, then re-renders the full portfolio so all market values, gains, and KPIs update immediately.

##### UI
- **UI-05: Emoji favicon** — Browser tab now shows 💵 instead of the default globe icon.

##### Fixes
- **BUG-19:** Rakuten cashback imported as `income` category instead of inheriting from the linked parent purchase. Edge Function was hardcoding `category_id: "income"`. Changed to `null` — `linkRakutenCashback` already patches the category from the parent when found; unlinked imports now require manual assignment rather than silently miscategorizing.
- **BUG-18:** "+ Add Holdings" button rendered full-width due to `.btn` class having `width:100%`. Fixed by adding `width:auto` inline style to the button.

---

### v0.9.0 — Mar 23, 2026
<sub>Deployed 2026-03-24</sub>

**Linked transaction aggregation, budget auto-sum fix, and UI polish.**

#### Features
- **FEA-37: Rakuten Cashback Email Import** — Rakuten parser in Edge Function extracts cashback amount and order date from forwarded emails (detects Rakuten via email body for forwarded messages). Store name provided via forwarding note. Parser description ("Rakuten - {Store}") is protected from AI override. On commit, auto-links cashback to the parent purchase transaction via fuzzy store name match (±30 days), inherits parent's category and service dates, and creates a `cashback_redemptions` record (card: "Rakuten") so it appears in the Cashback tab.
- **FEA-69: Linked Transaction Aggregation in Ledger** — Linked transactions (same `transaction_group_id`) collapse into a single summary row by default showing net amount, dominant category/payment/tag, and union service period. Click chevron to expand and reveal indented child rows. AI-powered smart labels via Claude API (cached in sessionStorage) with heuristic fallback. Group checkbox selects all members. Clicking a linked transaction in the edit modal opens that transaction directly. Changing service dates on a linked transaction prompts to update all other linked transactions.

#### UI
- **UI-02: Unrealized G/L Sign + Color** — IS KPI card for Unrealized G/L now shows `+$84K` (green) for gains and `($84K)` (red) for losses, instead of static teal color.
- **UI-03: Cashback Points Redemption Rate** — Points redemptions in the Cashback tab now show points count and cents-per-point rate inline to the left of the dollar value (e.g., `14,060 pts · 1.63¢/pt  $229.18`).
- **UI-04: IS Average Uses Completed Months Only** — Monthly Detail table averages now sum only completed months (e.g., Jan+Feb in March) and divide by that count, instead of including the current partial month.

#### Fixes
- **BUG-17:** Rakuten email import fixes — Detection now checks email body (not just `from` address) for forwarded emails. Amount extraction skips nav link text ("Earn $50") and finds the actual cashback amount near order data. Auto-linking inherits parent transaction's category and service dates. Cashback redemption record uses card "Rakuten" and correct `cashback_type` ("Dollar Value").
- **BUG-16:** Budget target auto-sum — Total Expenses target now auto-sums from parent category targets. Parent categories with subcategories (food, home, entertainment, personal) auto-sum from their children. Savings Rate target = 100% − Total Expenses target. These rows are no longer manually editable.

---

### v0.8.0 — Mar 20, 2026
<sub>Deployed 2026-03-20</sub>

**Subscription detection, live FX rates, investment visibility, AI model selection, BS reorder, and bug fixes.**

#### Features
- **FEA-07: Investment Category Toggle in IS** — "Show Inv" / "Hide Inv" toggle button in Income Statement and cross-year headers. When toggled on, investment appears as a top-level expense row in the detail table, pie chart, stacked chart, budget chart, and totals. IS drilldown includes investment transactions when toggled on. Tags, reimbursement, and cashback remain unaffected.
- **FEA-34: Live FX Rates + CAD Display** — Fetches live exchange rates from frankfurter.app on app load, updating all DFX currencies dynamically. Balance Sheet TD accounts show accurate CAD equivalents using the live rate. BS subtitle displays current CAD/USD rate and date. New transactions entered via the Entry form or Edit modal automatically use the live rate. Falls back to hardcoded defaults if the API is unavailable.
- **FEA-68: AI Model Selector for CSV Import** — Model dropdown in CSV import UI with Haiku 4.5 (fast, default) and Sonnet 4 (quality) options. Choice persisted in localStorage. Haiku is significantly cheaper and faster; Sonnet available when higher categorization accuracy is needed.
- **FEA-67: Subscription Detection & Management** — Supabase RPC `detect_subscriptions` analyzes transaction history to identify recurring subscriptions (3+ occurrences, ~monthly cadence or month/year in description, consistent amounts, service_days > 1). Excludes rent/income/investment. Results fed into CSV import AI prompt for better categorization + auto-applies month accrual for detected subscriptions. IS tab gets a collapsible "Subscriptions" card showing active/stopped subscriptions with KPIs (count, monthly/annual cost) and sortable table. Ledger rows display 🔄 badge for subscription transactions, with a "Subs" filter toggle to show only subscriptions.
- **FEA-70: Balance Sheet KPI Reorder** — Reordered summary cards: Assets → Liabilities → Credits & Transfers → Net Worth (previously Net Worth appeared before Credits).
- **FEA-71: Manual Subscription Flag** — Added `is_subscription` boolean column to transactions. Edit modal and entry form have a "Subscription" checkbox. Flagging any transaction as a subscription makes all transactions from that merchant appear as subscriptions (via `detect_subscriptions` RPC UNION with manual flags). Enables tracking annual or infrequent subscriptions (e.g. Flighty Pro) that auto-detection misses.
- **FEA-72: Transfer Credit Sub-Account Dropdown** — When payment type is "Transfer", a credit sub-account dropdown appears in both the entry form and edit modal. Populated from existing credit names in the DB, with an "Other…" option for custom entry. Saves to the `credit` field, which determines where the transaction posts in the Balance Sheet's Credits & Transfers section. Automatically hidden when payment type is not Transfer.

#### Fixes
- **BUG-15:** Tag date editing broken — Both tag card and tag detail modal date editors were using direct `fetch()` with the anon key instead of the authenticated session token, causing "failed to fetch" errors with RLS policies. Fixed by routing through `sb()` helper which uses `authHeaders()`.

---

### v0.7.0 — Mar 16, 2026
<sub>Deployed 2026-03-16 19:47 UTC</sub>

**Portfolio grouping, tags editing, import improvements, and reimbursement enhancements.**

#### Features
- **FEA-57: Manual Cashback Redemption Form** — "+ Add" button on Recent Redemptions section in Cashback tab. Inline collapsible form creates standalone `cashback_redemptions` records (no linked transaction). Fields: date, item, card (from CB_COLORS), type (Dollar Value/Points), dollar value, points redeemed + rate. Points mode auto-computes dollar value. Undo toast support.
- **FEA-58: Ledger Tag Filter** — Tag dropdown in ledger filter bar (between Payment Type and Date Range). Populated from `tags` table. Filters via `&tag=eq.<name>` Supabase query. Resets with Clear button.
- **FEA-59: Portfolio Institution Grouping** — Holdings section groups accounts by institution. Multi-account institutions (Charles Schwab, eTrade) render as expandable parent rows with aggregated Cost/Market/Gain/Return/Ann. totals and blue left border accent. Three-level drill-down: Institution → Account → Symbol/Lots. Single-account institutions remain flat.
- **FEA-60: Editable Target Allocation** — Click any target percentage in the Asset Allocation legend to inline-edit. Number input replaces the label; Enter/blur commits, Escape cancels. Red warning if targets don't sum to 100%. Subtitle updates dynamically. In-memory only (resets on reload).
- **FEA-61: Monthly Accrual Defaults for Imports** — Categories with "month" accrual type (rent, utilities) now default `service_start` to the 1st of the month and `service_end` to end of month during CSV/email import. All edit modals and category-change handlers updated. AI prompt expanded to append month/year to subscriptions, utilities, and gym memberships (e.g. "Trainability Gym (Jan 2026)").
- **FEA-62: CC Bill Payment Auto-Linking** — CC payment Side A ("Bill Paid: Chase Sapphire") and Side B ("Chase Sapphire Bill Payment") transactions created during CSV import are now automatically linked via `transaction_group_id`. Uses existing `linkToGroup()` after batch insert.
- **FEA-63: Reimbursement Form Improvements** — Person dropdown now only shows recently used reimbursement recipients (ordered by most recent), not Transfer credit names. Added "Manual" split option for entering any dollar amount directly, uncapped (can exceed original transaction amount).
- **FEA-64: Editable Tag Dates** — Click the date range under any tag card title to inline-edit start/end dates with date pickers. Changes PATCH the `tags` table in Supabase and re-render the tag card with recalculated accrual totals. Same editing available in the tag detail modal. Escape to cancel, validation ensures start ≤ end.
- **FEA-65: Tag Out-of-Window Flags** — Tag detail modal transaction rows are visually flagged when their service period falls outside the tag's date window. Two levels: red dashed outline + red tint for completely outside (zero overlap, $0 accrual — possible date error), orange dashed outline for partial overlap. Hover tooltip shows actual service dates. Zero-overlap transactions now included in the list instead of being silently hidden.
- **FEA-66: Import Link to Staged Candidates** — CSV import "Link to Transaction" search now also shows staged (unsaved) candidates from the same import batch. Results split into "Staged in this import" and "Existing transactions" sections. Staged results display a yellow "Staged" badge. On commit, staged-to-staged links are resolved using `linkToGroup()` with deduplication to prevent double-linking.

#### Fixes
- **BUG-14:** IS category column truncation — Widened fixed-layout category column from 110px to 140px so full names (e.g. "Entertainment") display without clipping.

---

### v0.6.0 — Mar 15, 2026
<sub>Deployed 2026-03-15</sub>

**Cashback tracking, PWA, drilldowns, and entertainment subcategories.**

#### Features
- **FEA-14: Cashback & Rewards Tab** — New tab with KPI cards (total redeemed, annual fees, net CC gain, active cards), per-card summary table, stacked bar chart by year, and recent redemptions list. 208 historical redemptions imported. Cashback button in ledger edit creates linked income transaction + cashback record with undo support.
- **FEA-23: Offline Caching / PWA** — Service Worker caches app shell with stale-while-revalidate strategy. `localStorage`-based API data caching with LRU eviction. PWA manifest enables Add to Home Screen. Offline mode messaging for Entry/Export tabs. "New version available" banner on SW update.
- **FEA-56: Ledger Copy-Paste** — Copy button in batch action bar exports selected rows as TSV for pasting into spreadsheets.
- **FEA-28: Monthly IS Drilldown** — Click any month x category cell to see top transactions sorted by accrual contribution. Supports parent categories, subcategories, Total Expenses, and Income. Click-through to ledger edit modal.
- **FEA-55: Bilt CSV Import** — Bilt credit card CSV support with dual format detection (new + legacy headerless). Bilt-specific AI categorization hints.
- **FEA-53: Import Edit Modal Linking** — "Link to Transaction" search UI in CSV import edit modal. Pre-link candidates to existing transactions before commit.
- **FEA-03: Entertainment Subcategories** — Added `accommodation` and `games` as subcategories under Entertainment. LLM-assisted migration reclassified 351 of 1,299 entertainment transactions (167 accommodation, 184 games) via Claude Haiku with grouped human review.

#### Fixes
- Mobile IS: hide month columns, add tap-to-expand with chevrons

---

### v0.5.0 — Mar 14, 2026

**Import linking, AMEX import, payslip improvements, batch ledger ops.**

#### Features
- **FEA-53: Transaction Linking in Import** — Link imported candidates to existing transactions during CSV import review.
- **FEA-48: AMEX Rose Gold CSV Import** — AMEX bank profile with header auto-detection, column mapping, `detectPayment` for AUTOPAY rows, `detectCredit` for AMEX credit/reward rows.
- **FEA-50: 401K Company Match in Payslip** — Parses employer match lines, generates separate "401K Match" income transaction on Vanguard.
- **FEA-49: Linked Group Visual Separation** — Horizontal dividers between different linked groups in ledger. Payslip auto-linking via `transaction_group_id`.
- **FEA-47: Ledger Batch Selection & Operations** — Multi-select checkboxes with floating action bar. Batch Edit, Link, Delete with two-click confirmation.

#### Fixes
- **BUG-12:** Credits & Transfers total no longer offsets real liabilities in Balance Sheet.
- **BUG-13:** Payslip duplicate detection now compares service dates, preventing false positives.
- Hide ledger checkboxes behind Select button toggle.

</details>

---



## 🔧 Next Up

| ID | Item | Type | Priority | Details |
|----|------|------|----------|---------|
| FEA-135 | **Import agent** | Feature | **High** | One agent behind every way data comes in (forwarded email, bank feed, statements, notes typed in the app), replacing hand-written matching rules where a replay shows it does at least as well. **Decided with Mark (Dec 28):** it never saves to the ledger on its own (review stays, with one-tap approval for confident rows); it asks its questions on the row in the review screen; Mark and Shilpa can both send to it, each with their own rules and memory. **Stays in code:** amounts from the bank or email, accrual math, duplicate checks, a transaction id in a note always wins. **Step 1, forwarded emails:** tool-using review (search ledger, waiting imports, tags/trips, subscriptions, past corrections), max ~4 lookups, prompt caching, only the sender's note is instruction and the forwarded email is data. Replay past imports against what was saved before it goes live. **Step 2:** bank feed and statements, run on the server when data arrives (today they are labelled in the browser on open), reading the batch notes in `bank_sync_runs.context`. **Step 3:** questions and learning. **Also needed (audit):** a run log with tokens, cost, lookups and decisions per import; record proposed vs final for every field (link, tag, dates, split), not only category and description; rule upkeep (merge duplicates, expiry, conflicts); pin the model and rerun the replay before upgrading; read PDF and photo receipts; a monthly AI budget with an alert; require the webhook secret before the agent gets search tools. |
| FEA-29B | **Splitwise API Sync** | Feature | **Medium** | Splitwise has a free Self-Serve API (dev.splitwise.com) that supports OAuth2 and provides `getExpenses()` with date filters, plus `getFriends()` and `getGroups()`. Build a sync feature that: (1) authenticates with Splitwise via OAuth2 (register app at secure.splitwise.com/oauth_clients), (2) fetches expenses where the user owes or is owed money, (3) maps Splitwise expenses to Disciplan transactions — expenses you paid get the actual category + a Splitwise reimbursement credit for others' shares, expenses others paid show as your owed share under the "Splitwise" payment type, (4) maintains a "Splitwise" account in the balance sheet that tracks your net balance (what you're owed minus what you owe), which should stay in sync with your actual Splitwise balance. REST API called directly with fetch(). Rate limits are conservative so sync should be periodic (manual trigger or daily), not real-time. Supersedes FEA-16. **Depends on:** FEA-29A (done), FEA-38 (Working Capital reclassification). **Progress (v2.6.7–v2.6.9):** dedup + update-detection FOUNDATION done — `splitwise_expenses` mapping table, `splitwise-sync` Edge Function (API-key auth, not OAuth2 yet), Splitwise-part-only mapping (receivable credit / owed share) with card-charge match + link suggestion, the Entry-tab review queue (new + changed-in-Splitwise), AI parsing of imports, sync-period control, manual link search, editable label + tags, fuzzy duplicate flagging, and dismissed-memory (`dismissed_at` + re-surface-on-change). **Remaining:** OAuth2 (currently personal API key), the balance-sheet "Splitwise" net-balance account, scoring/auto-confidence on card-match suggestions, and optional daily-cron sync. |
| FEA-29C | **Push expenses TO Splitwise (write-back)** | Feature | Low | Reverse direction of FEA-29B: create a Splitwise expense from Disciplan via `POST /create_expense` (same `secure.splitwise.com/api/v3.0` base + existing `SPLITWISE_API_KEY` — no new auth). Supports equal split (`split_equally`+`group_id`) or exact shares (`users__N__user_id`/`paid_share`/`owed_share`, shares must sum to `cost` as a 2-decimal string). New edge action (e.g. `splitwise-create` or a `mode` branch in `splitwise-sync`) that posts the expense, then **inserts the returned `expense_id` into `splitwise_expenses` with `sync_status='imported'`** so the existing dedup stops the next sync from re-importing your own write. UI: a "Push to Splitwise" action on the Entry form / a ledger transaction — pick friend/group (add `get_friends`/`get_groups` fetches) + split, confirm, create. **Scope guardrails:** create-only v1 (no bidirectional edit/delete — conflict resolution is gnarly); explicit confirmation since writes create real shared records others are notified about; watch cent-rounding on share sums. **Depends on:** FEA-29B foundation (done). **Progress (v2.7.5):** v1 shipped — reimburse → `create_expense`. Reimburse form has a friend picker that maps the free-text person label to a Splitwise friend (new `splitwise_friend_map` table) and a pre-checked "Also create in Splitwise" opt-in box; on submit it posts exact shares (you paid `cost`, friend owes their share, `yourOwed = cost − friendOwed` to avoid drift) and inserts the returned `expense_id` into `splitwise_expenses` as `imported` so the next sync never re-imports the write. New `friends`/`create_expense` actions on `splitwise-sync`; Splitwise failure is non-fatal. **Progress (v2.7.7):** friend + group dropdowns (loads `get_friends`/`get_groups` up front, no more exact-name match), `group_id` flows into `create_expense`, friend+group remembered per label. **Progress (v2.10.2):** multi-person group splits shipped — select a group first, its members load as a per-member checklist (all pre-checked, equal split incl. yourself, each share editable); `create_expense` now takes a `participants:[{user_id, owed}]` array (`users__0..N`, payer absorbs cent-rounding), members needn't be direct friends. Single-friend path preserved as fallback. **Progress (v2.13.0):** CSV import review can stage the same Reimburse/Splitwise split before Save Approved (`js/reimburse-form.js` shared with the ledger). **Progress (v2.13.2):** CSV Save Approved confirms which staged splits to create on Splitwise and reports Created/Failed after import; friend labels auto-match when the owner has no `splitwise_friend_map` row yet. **Remaining:** Splitwise category mapping, bidirectional edit/delete, remember group-only selection across sessions (needs nullable `sw_user_id`). |
| FEA-29D | **Per-account Splitwise keys + cross-channel dedup** | Feature | Medium | Multi-user Splitwise: each household member connects their **own** Splitwise account instead of a single shared key. **Shipped (v2.7.8):** service-role-only `splitwise_accounts` table (api key REVOKEd from authenticated/anon; written via `set_key` edge action, never returned to browser); per-owner key resolution in the edge fn (personal row, else env fallback); `account_status`/`disconnect` actions; Connect-Splitwise UI + gating in the Sync card. `splitwise_expenses` re-keyed to **(owner, expense_id)** so two members can sync the same shared expense without collision; all reconcile + write-back ops owner-scoped. Deterministic mirror↔Splitwise dedup: reimburse push stamps `pending_shared_txns.sw_expense_id`, and approving the mirror pre-registers the shared expense as `imported` (new `register_imported` edge action computing the recipient-side content hash) so their own sync skips it. **Progress (v2.13.0):** env `SPLITWISE_API_KEY` fallback is Mark-only; other members must `set_key` their own Splitwise account (no silent inherit). **Progress (v2.13.2):** write-back friend map is scoped to `writeOwner()` (the ledger being written), and Splitwise friends are auto-matched by first name so Shilpa's key can push to Mark without a pre-saved map. **Remaining/idea:** per-owner "Splitwise account" balance reconciliation, disconnect UI surface, optional silent-create. |

---

## 🔮 Future

| ID | Item | Type | Priority | Details |
|----|------|------|----------|---------|
| FEA-09 | **Plaid Integration** | Feature | High | Phase 4 of FEA-129: Plaid linked inside Disciplan, tokens server-side, cron edge function calling `ingest_bank_feed` with `source='plaid_direct'`. Removes the manual Claude sync for Mark and Shilpa. |
| FEA-13 | **Income Tracking & Net Savings** | Feature | Medium | Already partially done (IS shows income + savings rate). Could integrate deeper with Investments tab for full financial picture. |
| FEA-17 | **Recurring Transaction Templates** | Feature | Low | Auto-generate recurring expenses (rent, subscriptions) each month instead of manual entry. Would reduce data entry burden before Plaid is live. |
| FEA-25 | **Live Stock Prices in Portfolio** | Feature | High | Fetch real-time (or daily-close) stock/ETF/crypto prices from a free API and display live market values on the Portfolio tab. Currently portfolio valuations are static snapshots — this would show up-to-date prices alongside cost basis for accurate unrealized gain/loss. API options: Yahoo Finance (unofficial), Alpha Vantage (free tier: 25 req/day), Finnhub, or Twelve Data. Implementation: (1) on Portfolio tab load, collect unique ticker symbols from `investment_lots`, (2) batch-fetch current prices, (3) compute live market value per lot/symbol/account (shares × current price), (4) update KPI cards (Market Value, Unrealized Gain, Total Return %) with live figures, (5) show "as of" timestamp and a manual refresh button. Considerations: API rate limits (cache prices for 15 min), handle market-hours vs after-hours, crypto tickers may need different API, Schwab 401K has no ticker (keep hardcoded or manual). |
| INF-05 | **Supabase RLS Policies** | Infra | Medium | Auth is Phase 1 only — no Row Level Security on transactions or other tables. The anon key is visible in source, meaning anyone inspecting the page can read/write all data via the REST API. Add RLS policies (`user_id = auth.uid()`) to: `transactions`, `tags`, `accounts`, `balance_snapshots`, `pending_imports`, `cashback_redemptions`, `investment_lots`, `investment_symbols`, `investment_accounts`, and `group_overrides`. Not urgent for single-user but becomes critical if sharing the URL or adding users. **Depends on:** FEA-10 (auth, done). |

---

<details>
<summary><strong>✅ Completed</strong> (188 items)</summary>



| ID | Item | Type | Completed |
|----|------|------|-----------|
| FEA-140 | **Email imports save to the forwarder's ledger** — `emailImportOwner()` in `js/import-review.js` reads `parsed_data.sent_by`; `emailInboxQS()` limits members to their own emails; cashback records take the owner of their transaction. Tests: `scripts/verify-email-import.mjs`. | Bug → Done | Dec 29 |
| FEA-139 | **Splits on behalf of another member** — `splitOwner(txn)` in `js/linking.js` replaces `currentOwner` in reimbursements and shares; `splitwiseHandoff` stops a push from the wrong payer. Tests: two cases in `scripts/verify-split-queue.mjs`. | Bug → Done | Dec 29 |
| FEA-138 | **Inferred utility periods** — `utilityPeriod()` in `js/helpers.js` reads the text, trip tag window, subscription flag, amount and the categorizer's `days`; `getDefStart/getDefEnd` take `(text, ctx)` and `setDefaultPeriod(c)` replaces the repeated import code. `import-agent` gains `single_day`. Tests: `scripts/verify-utility-periods.mjs`. | Feature → Done | Dec 29 |
| FEA-137 | **Receiver can push a share to Splitwise** — `splitwise-share` creates the expense from the owing member's connection with `users[0]` = payer, dedupes by a `Disciplan #<txn>` note, and writes the payer's `splitwise_expenses` row. Shared-transactions modal gains Approve all. Tests: `scripts/verify-splitwise-share.mjs`. | Feature → Done | Dec 29 |
| FEA-136 | **Resumable import splits** — `js/split-queue.js` stores each split in localStorage before it runs and drops it when the reimbursement, the member share and the Splitwise expense all exist; a banner finishes leftovers after a reload. Bank feed rows are marked imported before the splits. Ledger select mode gains Split. `scripts/verify-split-queue.mjs` cuts the save at every request. | Feature → Done | Dec 28 |
| FEA-134 | **Forwarding notes with explicit links and fields** — `inbound-email` reads transaction ids and `Store/Link/Amount/Tag(s)/Category` fields from the note; a named id is stored as `proposed_link.source='explicit'` and nothing automatic replaces it (webhook, `loadEmailImports`, `refreshEmailLinks`). Account names and account movements are left out of merchant matching; repeat Rakuten orders settle on `parsed_data.order_id`. Tests: `scripts/verify-email-import.mjs`. | Feature → Done | Dec 28 |
| FEA-133 | **Google sign-in + forgot/change password** — "Continue with Google" (`signInWithOAuth`) attaches to the existing user by matching email (signups stay disabled; Google app in Testing with Mark + Shilpa as test users). "Forgot password?" (`resetPasswordForEmail`) emails a link that opens a set-new-password form (`AUTH_REDIRECT` in `js/config.js` reads the redirect hash before supabase-js consumes it); Settings Account card has Change password. Auth email goes through Postmark SMTP (server `disciplan`, sender mark@disciplan.dev). Auth startup waits for DOMContentLoaded; auth `site_url` fixed from localhost. | Feature → Done | Dec 16 |
| FEA-132 | **Bank feed corrections from later emails** — Bank-feed emails apply in arrival order (latest wins). Waiting rows take the newer copy; a resend without `hints` keeps them. Changed date/authorized_date/amount on imported/covered rows, and ids in `accounts[].removed`, open `bank_feed_corrections` (one open per feed row) that the owner applies, deletes or ignores in Bank feed via `bank_feed_correction_resolve`; reverting supersedes, ignored stays closed. Apply needs the ledger amount to match the old bank amount and shifts date/service period. Reply email reports corrections and removals; Shilpa's instructions updated. | Feature → Done | Dec 13 |
| FEA-131 | **Batch Splitwise splits + subscription toggle in import review** — Select rows (table checkboxes, phone Select mode) and stage one split across them: person, Splitwise friend or group (equal among checked members), ratio / custom % / $ each, per-row overrides, optional push; stages the same `_reimburse` spec as the single-row Reimburse. Each import row shows its predicted subscription (`subscription_match_preview`, sharing `subscription_match` with the trigger) with a toggle in the table, cards, edit form and one-by-one review, plus the email parser's `is_subscription` hint. Explicit `is_subscription=false` on insert now opts out of auto-linking; NULL still auto-links. | Feature → Done | Dec 13 |
| FEA-130 | **Subscriptions & fixed bills portal** — `disciplan.subscriptions` + `transactions.subscription_id`; `subscription_scan` labels history per owner (sure matches linked, unsure ones queued for review), the `transactions_link_subscription` trigger links new charges from known merchants at a similar price and syncs the Subscription checkbox. Ledger 🔄 portal with accrual monthly spend split into subscriptions vs bills, 30-day renewals, price changes, review queue, merge and per-subscription detail. Replaces `detect_subscriptions*`. | Feature → Done | Dec 13 |
| FEA-129E | **Bank feed for Shilpa via email** — Her Claude emails the Plaid payload with a sync token to the Postmark inbound address; `bank_feed_email_receive` checks sender and token hash, dedupes by Message-ID, links her own bank and card accounts by label (never one mapped to someone else) and stages rows as `plaid_email`; `inbound-email` replies with the summary and next fetch dates. Adds the `wells_fargo` bank feed adapter and trip-tag suggestions for emailed rows. | Feature → Done | Dec 10 |
| FEA-129C | **Mobile import review** — One-at-a-time full-screen review on phones (shared `buildImportEditForm`, Skip / Approve, Save at the end), a card list in place of the review table, and iOS date-input and ledger edit sheet fixes. | Feature → Done | Dec 9 |
| FEA-129D | **Bank reconciliation + missing-transaction diagnostics** — Balance Sheet dots and bank-vs-Disciplan lines, an Import card status line, and a diagnostics sheet (gap trend and history, waiting/dismissed/covered/ledger-only rows, one- and two-row gap matches) backed by `bank_feed_diagnostics`. Manual fixes only. | Feature → Done | Dec 8 |
| FEA-129B | **Bank feed input in statement import** — Staged Plaid rows become statement rows and run through the existing AI, dedup, transfer, Zelle and card-payment steps, review table and `commitImport`; Claude's hints set tags, service periods and links; saved and skipped rows write back to staging. | Feature → Done | Dec 8 |
| FEA-129A | **Bank feed: staging schema + ingest RPC** — `bank_account_map`, `bank_feed_txns`, `bank_balance_checks`, `bank_sync_runs` plus `ingest_bank_feed` (idempotent, posted-only, auto-cover of ledger/payslip/card-payment matches, balance check), `bank_feed_state` and `map_bank_account`. Applied via the Management API with its `schema_migrations` row. | Feature → Done | Dec 7 |
| INF-08 | **Migration history backfill** — Four versions applied to live `schema_migrations` with no repo file (`20260731170000`, `20261014105200`, `20261106172000`, `20261106174900`) are now committed. Local and remote both list the same 51 versions, a clean base for FEA-129A. | Infra → Done | Dec 7 |
| FEA-128 | **AI fallback for payslip and CSV import** — Rule-based parsers run first. Claude is called only when they find nothing or a payslip fails the net-pay check (payslips), or when no bank layout matches or most rows do not parse (CSVs). For payslips Claude extracts the current-period numbers, which feed the existing `generatePayslipTransactions`. For CSVs it maps columns, date format and charge sign, and rows are rewritten into a known profile or a generic one. Claude output is validated (net-pay reconciliation, column existence, readable dates, USD only); unknown employers are blocked until a `PAYSLIP_PROFILES` entry with `employerMatch` exists. AI-parsed stubs are badged, and ones that do not reconcile are excluded from Approve All. | Feature → Done | Nov 22 |
| FEA-127 | **Wells Fargo statement PDF import** — Everyday Checking (and Way2Save) PDFs parse through the existing `wells_fargo` CSV pipeline. Card bill pays are skipped and flagged when the matching `Bill Paid:` row is not in the ledger yet; checking→savings online transfers post as a linked net-$0 pair. Running-balance solver distinguishes deposits from withdrawals. | Feature → Done | Oct 20 |
| FEA-126 | **Budget targets shared backend** — `disciplan.budget_targets` stores household-scoped `% of income` targets (seeded 2019–2026 from `BUDGET_TARGETS`). The Income Statement loads/saves via PostgREST upsert (localStorage diffs migrate once). The `daily-insight` edge function reads the same rows, derives monthly dollar ceilings from trailing-12 income rounded to `$50` for pace archetypes, adds a `BUDGET TARGETS` block to every writer prompt, and registers `insight_ro.budget_targets` for `run_finance_query`. | Feature → Done | Sep 18 |
| FEA-125 | **Elect a ledger or import credit as cashback** — Negative-amount rows carry a **🏆 Cashback** checkbox beside Subscription (ledger) or Tag (CSV/email/payslip import edit). Ticking it writes a `cashback_redemptions` row inferred from the transaction (date, description, payment account, `\|amount\|` as Dollar Value) so the credit shows on the Cashback tab with no second income transaction; unticking (ledger) or import undo removes it. Tagged rows show a trophy. The Cashback *button* keeps its original FEA-14 meaning — mint a new cashback credit linked to a purchase — and is hidden on credits. Rakuten email cashback stays auto-elected and can be unchecked. Points/rate stay editable from the Cashback tab. | Feature → Done | Sep 1 |
| FEA-124 | **Shilpa monthly finance checklist** — A floating, collapsible checklist follows Shilpa's person-view across every tab and resets by calendar month. The paycheck task infers expected semi-monthly Pronto service periods, lists matured gaps as nested subtasks, and waits seven days after each period ends before calling it missing. Credit-card and debit/checking items complete automatically after matching imports. Account balances use a resumable per-account workflow: enter a statement balance or skip, upsert the day's balance snapshot, and create an idempotent adjustment only when the live ledger differs; the parent item completes after all active accounts are handled. State persists cross-device in an owner/month `preferences` row, with no migration. | Feature → Done | Jul 25 |
| FEA-116 | **Newsletter cost cut (prompt caching) + follow-up budget fix + cost observability** — Cost had doubled (avg $0.020→$0.045/send, spiking to $0.165 for a `budget_pace` that ran ~36k input tokens) because `generateInsightText`'s multi-turn `run_finance_query` loop re-sent the entire growing context uncached every turn. The static prefix (tool def + day's prompt/facts/guidance) is now marked Anthropic `cache_control: ephemeral` so each tool turn re-reads it at 0.1x instead of 1x; cost computed exactly from the cache_creation/cache_read/input/output split. Follow-ups that kept "capping out" (deferring to tomorrow because the main insight exhausted the shared 4-call budget) are fixed by raising the budget to 8 calls / 10 turns (cheap now that turns are cached) and instructing the writer to run follow-up queries first. Observability: `insight_log` gained `tool_calls` + `cache_read_tokens` + `cache_write_tokens` (migration `20260709222625`), surfaced in the AI portal as an "avg cost/send (last 10)" KPI + per-row query-count/`cached` badges. Edge-function + migration; committed, deploy pending. | Feature → Done | Jul 9 |
| FEA-115 | **Income → compensation breakdown newsletter** — Reworked the `income_breakdown` archetype from a bare "YTD income up N%" line (5.5/10, and inflated — the old `fetchYtdIncome` summed `abs(amount_usd)` over all income rows, counting tax withholding, refunds, and Zelle self-transfers as income) into an owner-scoped compensation breakdown: equity (RSU vests) vs cash salary vs bonus/severance, effective tax rate, and 401K savings rate (employee deposits + employer match over gross), each YTD vs the same calendar day the prior 2 years. Classification is word-boundary safe by construction — "P·interest·Income"/"interest income" had inflated an ad-hoc bucket ~400×, so both the TS `classifyIncomeDescription` helper and the reference SQL use `~* '\yinterest\y'` + a deny-list, never bare substrings; 401K savings nets only deposit legs (rollovers excluded). Approach C: deterministic validated `facts` are ground truth, and the DB `prompt_guidance` flips "don't speculate" into "call `run_finance_query` once to NAME the driver" with two canonical reference queries, marks the archetype cash-basis, and raises the YoY gate 3%→6%. Validated live (2025 gross $454k, eff-tax 33%, savings 10%; 2026 YTD cash correctly populated). Edge-function + migration `20260707005139_income_comp_guidance.sql`; committed, deploy pending. | Feature → Done | Jul 6 |
| FEA-114 | **Bilt rent auto-detection + confirmed Splitwise split on import** — The Bilt CSV posts rent as two `$3,495` lines both containing "Payment" (`Bilt Housing Payment` charge + `Payment - Bilt Housing` payoff), so the greedy `detectPayment:/payment/i` turned both into a `Bill Paid: Bilt` financial pair and rent never registered. Sign is the only reliable signal: `detectPayment` now requires a negative amount; new `detectRent` (`/housing/i` + positive) classifies the charge as `Rent - <Month YYYY>`, category `rent`, payment `Bilt`, accrued over the whole month, and `_isRent` rows are shielded from AI re-categorization. At commit the rent charge is auto-grouped with its same-month card-payoff pair. Split with the partner (Shilpa) is confirm-during-import via a "Split rent?" dialog (per-charge checkbox, editable %, Splitwise-push toggle, all default on); on confirm `createRentSplit` writes the `Reimbursed - Rent - <Month> - Shilpa` credit into the same group (import-batch tagged for Undo) and pushes a real 50/50 Splitwise expense via `swCreateExpense`. Frontend-only deploy at v2.10.3. | Feature → Done | Jul 6 |
| FEA-112 | **Change history &amp; undo panel** — Slide-out History panel (header `↺`, any tab) over the FEA-109 `audit_log`: reads the household trail newest-first, groups rows by `txid` into one entry per action, and renders human-readable labels from the before/after JSONB (`Edited "Starbucks": amount $5.00 → $6.00`, `Deleted "Rent"`), color-coded by op with actor + relative time. **"Revert to here"** rolls back everything newer via a new atomic `disciplan.revert_to(p_id)` RPC (one txn/`txid`, redoable); **"Revert just this"** undoes one action via `revert_operation`, warning on the newer-change clobber case. Reverted entries greyed/struck-through; each revert re-renders the active tab + reloads the list. Migration `20260706004055_revert_to.sql` pushed and verified in remote history. Frontend-only deploy at v2.10.1. | Feature → Done | Jul 5 |
| FEA-113 | **Newsletter archetype audit & tuning** — Audited all 17 insight archetypes against logged ratings/feedback and retuned: fixed two never-firing archetypes (`net_worth_velocity` year-ago window made optional; `streak_or_gap` long-gap escape hatch — `net_worth_velocity` then fired for the first time on 2026-07-06), disabled the buggy `spend_projection` (superseded by `monthly_burn_forecast`), set `service_expiry` to monthly cadence, reframed `large_transactions` into forward-looking "new commitments & forward accrual", rewrote `category_yoy` guidance to require a query-tool cross-year driver drill-down + accrual labeling, hardened chart rendering (`max_tokens` 2000→3500 + QuickChart render-validation so a 400 never reaches the inbox), and added a query-tool efficiency directive (never re-query facts; 0-2 queries; derive arithmetic directly). Config/guidance changes live via operator-editable `insight_strategy` columns; code changes deployed to `daily-insight`. | Feature → Done | Jul 6 |
| FEA-111 | **Newsletter follow-up Q&A** — Replies that ask a question (detected by a `?` or an interrogative/imperative phrase) are queued in `disciplan.insight_followups` by `inbound-email`. The next `daily-insight` reads pending questions, answers them in a dedicated "Following up on your question" email block (using the read-only query tool for exact numbers), and marks them answered only on a real, non-fallback send. AI portal surfaces pending/answered follow-ups with a "Dismiss all" escape hatch. Closes the feedback loop so questions get answered without a code change. Migration validated against the live DB in a rolled-back transaction. | Feature → Done | Jul 5 |
| FEA-110 | **Newsletter: data isolation + steerability overhaul** — (1) Scoped the `daily-insight` edge function to a single `INSIGHT_OWNER` (default `mark`) via a `scopeToOwner()` helper + `*_scoped` RPCs + new `run_data_health_check_scoped`, ending the leak of other household members' transactions into the newsletter (top cause of recent 2-3/10 ratings). (2) Fixed the self-tuning loop: the inbound-email distiller no longer rewrites (and silently truncates) the whole principles doc — it appends one bounded lesson under `FEEDBACK-DERIVED LESSONS`; principles reset to a clean GENERAL-only baseline; portal "Dismiss all" for a stalled queue. (3) Moved hardcoded per-archetype prompt guidance into editable `insight_strategy.prompt_guidance` + `accrual_basis` columns (seeded for 17 archetypes, edited inline in the AI portal — no deploy). (4) Added a guarded, read-only, owner-scoped ad-hoc SQL tool (`insight_run_query` over `insight_ro` views, service_role-only, single SELECT, catalog/schema-escape blocked, GUC-pinned owner, row cap) wired to an Anthropic tool-use loop so the writer can fetch data the fixed facts lack. Migrations validated against the live DB in rolled-back transactions. | Feature → Done | Jul 5 |
| FEA-109 | **Change audit ledger + revert/undo** — `disciplan.audit_log` records every INSERT/UPDATE/DELETE on all 18 owner-stamped tables via one generic `SECURITY DEFINER` trigger (`fn_audit`): full `old_data`/`new_data` JSONB, changed columns, row owner/household, `actor` (resolved from JWT via `profiles`), and `txid_current()` to group an operation. Skips no-op/`updated_at`-only writes. `can_write`-gated RPCs `revert_audit_entry(id)`, `revert_operation(txid)`, `undo_last()` reverse changes (and are themselves audited → redoable). RLS-scoped reads, tamper-proof writes, forward-looking. Verified insert→revert round trip on the live DB. | Feature → Done | Jun 28 |
| FEA-108 | **Ledger payment filter scoped to accounts** — The Ledger payment-type dropdown lists only payment types the viewer holds an account for (`accounts` via `ownerQS()`) rather than the full `PTS` list; falls back to `PTS` before load/when empty and keeps the active selection. | Feature → Done | Jun 28 |
| FEA-107 | **On-behalf-of onboarding** — `writeOwner()` (`js/config.js`) stamps new rows to the active person-view when an admin views another member (else the signed-in user), mirroring RLS `can_write()`. Onboarding scopes its account list, slug dedup, reconcile RPC, and earliest-date lookup to the `acting` owner (`actQS`), with a read-only banner when viewing a member you can't write. Fixes accounts/imports landing under the wrong owner. | Feature → Done | Jun 28 |
| FEA-106 | **Wells Fargo Checking/Savings CSV import** — New `wells_fargo` bank profile imports Shilpa's WF statements through the existing CSV pipeline; account auto-defaults from filename (`Wells Fargo Savings`/`Wells Fargo Checking`). A profile `classifyRow` (plumbed into `transformCSVRow`, guarded so Mark's path is untouched) skips payslip-owned payroll and card-import-owned CC payments, books Google payroll/interest/IRS refunds as income, parks Zelle in `other`, and treats account-to-account moves (online transfer, ATM, Schwab, Venmo, Splitwise, wires) as transfers. Inflows post negative `amount_usd` to keep `balance = -SUM`. Transfers get a counter-account dropdown + commit as a linked net-$0 swap; `findTransferPairs()` dedups legs already in the ledger (±2 days). Verified over both statements (347+16 rows). | Feature → Done | Jun 27 |
| FEA-105 | **Rename account from Balance Sheet** — The account-row right-click menu gained a "Rename Account" action that PATCHes `transactions.payment_type` on every matching row plus the `accounts.label`, scoped via `ownerQS()` to match the active household/owner view. One-click Undo toast reverses the rename. | Feature → Done | Jun 27 |
| FEA-104 | **Onboarded accounts show on the Balance Sheet** — Adding an account in Onboarding with a "Current Balance" now writes a single `adjustment`-category opening-balance transaction (`amount_usd = -target`, target signed by account type) so the account appears on the Balance Sheet immediately at its stated amount. Excluded from the income statement; import → reconcile still trues up idempotently. | Feature → Done | Jun 27 |
| FEA-103 | **Pronto/Rippling payslip import** — Shilpa's Rippling paystubs (`PRONTO.AI` + PEO `TAV EMPLOYER, LP`, one "Pronto" source) import via the existing Payslip flow. New `detectPayslipProfile` dispatcher + `parseRipplingPayslipPage()` reads the SUMMARY block, rolls employee DEDUCTIONS into one `Medical Insurance Benefits` (`health`) row, and posts `Pronto Income`/`Income Taxes and Social Security` with the same net-pay checksum as Mark's. `payment_type` strings match her account labels (`Wells Fargo Checking`, `Fidelity`) for correct Balance Sheet bucketing. Detects `401K (Pre-tax)`/Roth deductions + employer match (CO. CONTRIBUTION column) → Fidelity double-entry + `401K Match` income. Verified on all 5 sample stubs with real pdf.js; Pinterest path untouched. | Feature → Done | Jun 27 |
| FEA-102 | **Onboarding import module** — New per-user Onboarding tab: add accounts (`accounts` rows, owner-stamped), import a CSV through the existing calibrated pipeline (Chase United Club auto-detected by the `chase` profile, `payment_type` = account label), and reconcile to a current balance via a single `adjustment` transaction dated before the earliest import (sign from account type; excluded from the income statement). AI personalization is now owner-scoped: `get_merchant_patterns_scoped` RPC + `importerQS()` scope `fetchMerchantPatterns`/`fetchSampleDescriptions`/`fetchAIRules` to the signed-in user, and `ai_rules` gained `owner`/`household_id`. | Feature → Done | Jun 20 |
| INF-06 | **Cache Version Key** — Persisted `localStorage` offline caches (FEA-32) are now namespaced by `CACHE_VERSION` (`dc_v2_` prefix in `js/config.js`). On load, a one-time purge removes any legacy `dc_`-prefixed keys that don't match the current version, so a stale RPC/response shape from a prior deploy can no longer mis-render — bumping `CACHE_VERSION` invalidates all persisted caches cleanly. In-memory `_dc` cache (FEA-89) unaffected. | Infra → Done | Jun 11 |
| UI-01 | **IS Unrealized G/L Card** — Income Statement shows investment as a standalone "Unrealized G/L" 5th KPI card on a `.g5` grid (separate from expenses/savings rate), with a dedicated detail-table row supporting per-month drilldown and a cross-year G/L column. The old "Show Inv" toggle (FEA-07) was removed entirely. Ledger-filter emoji-compaction sub-item dropped as not worthwhile (selects/date inputs can't be emoji-only; Clear/Subscriptions already iconified). | UI → Done | Jun 11 |
| FEA-101 | **Tag detail delete action** — Tags can be deleted directly from the open tag detail modal with a two-click `Delete Tag` → `Confirm Delete` flow. Deletion clears the tag from all matching transactions, deletes the `tags` row, invalidates transaction-derived caches, closes the modal, and refreshes the Tags tab. Also ships the in-progress Tags search/sort controls already present in `js/tags.js`. | Feature → Done | Jun 3 |
| BUG-32 | **Daily insight cron missing Supabase gateway auth** — `pg_cron` kept firing successfully, but `net._http_response` returned `401 UNAUTHORIZED_NO_AUTH_HEADER` because the `daily-insight` cron request only sent `X-Cron-Secret`; Supabase rejected it before the Edge Function's CRON_SECRET check ran. Live cron now sends `Authorization: Bearer <anon>` and `apikey: <anon>`, uses a `60000ms` pg_net timeout, and has a migration (`20260530000001_daily_insight_cron_auth.sql`) that preserves the existing cron secret by extracting it from `cron.job.command`. Verified with a pg_net dry-run producing `insight_log.id=108`, `dry_run=true`, `parse_fallback=false`, no Postmark send. | Bug → Done | May 30 |
| FEA-100 | **Newsletter engagement archetypes (Phase C)** — Six new accrual-aware archetypes added to `daily-insight`: `on_this_day_flashback` (storytelling — daily-cost overlap on this calendar day across prior 9 years; rent/trips/annual subs surface correctly), `streak_or_gap` (rhythm — longest current spending gap among commitment-based parents food/personal/entertainment/transportation, ranked vs trailing-12mo), `net_worth_velocity` (longhorizon — 90d net-worth delta vs same window 1y ago from `balance_snapshots`), `monthly_burn_forecast` (forward — projected total accrued cost for current month from already-accrued MTD + locked-in remainder + variable forecast), `cashback_roi` (health — YTD effective rate per card with drag-card detection), `trip_year_in_review` (trips — annual rollup from `get_tag_summaries`). Selection policy v2: `theme` column on `insight_strategy` backfilled across all 17 archetypes; soft 0.7× score multiplier when same theme appeared in last 3 sends; novelty bonus `0.3 × (1 − sent_count/5)` decays over first 5 sends. AI portal strategy table gains read-only `theme` column. Verified via 11-fixture replay; today's flashback fired with "FA Cup Final at Wembley, Airbnb $88/day of $1,406 total" — accrual-correctness demo (transaction-date semantics would have collapsed the Airbnb to a single booking-day hit). | Feature → Done | May 14 |
| FEA-98 | **Newsletter Admin Portal v2 + Inbound Feedback Guardrails** — `#ai/Newsletter` tab gains 6 KPI cards (sends, rated %, avg rating, total cost, parse fallbacks, dry-run replays), strategy table (priority weights, cooldowns, monthly caps, last-used reasons), pending principles approval queue (approve/reject inline), recent selection traces (top-N candidates with eligibility reasons), and a dry-run viewer separated from real sends. Inbound `inbound-email` function now (1) routes any Haiku-distilled principles update into `principles_pending` instead of writing `insight_context` directly, (2) auto-rejects updates with >30% length delta or banned override prefixes (`ignore`, `disregard`, `system:`, etc.) as prompt-injection defense, (3) calls `apply_strategy_feedback` RPC to feed the rating into the bandit (clamped to ±0.10 weight delta, bounded `[0.1, 2.0]`) so a single bad rating cannot zero out an archetype. | Feature → Done | Apr 27 |
| FEA-97 | **Newsletter Hybrid Insight Engine — Phase A/B archetype reworks** — Refactored `daily-insight` from a single mega-prompt into a deterministic candidate pipeline (`archetypes.ts` + `selection.ts` + `types.ts`) with ε-greedy stochastic selection (`epsilon=0.15`) over scored candidates. Phase A: fixed silent miscounts by reading `EXPENSE_CATS` / `PARENT_ROLLUP` dynamically from the `categories` table at runtime (was hardcoded). Phase B archetype reworks: `tag_recap` replaces `tag_burn_rate` (historical trip recap with 1y/2y/3y anniversary boost ±10 days, overrides recency decay), `category_anomaly` smart-combo drill-down (merchant > tag > description rollup based on concentration), `category_trend` deep-dive (12 *complete* months only, recent-parent exclusion, relative-strength gate `≥0.15` instead of absolute slope, `min_r2=0.10`, excludes `financial`/`other` parents, multi-chart `chart_configs[]` for parent + child stacked bar), `income_breakdown` YoY + 3Y CAGR pivot (requires `day_of_year ≥ 60` and `\|YoY\| ≥ 3%` to avoid partial-month timing). New tables: `insight_strategy` (per-archetype enabled/cooldown/monthly cap/quality score/last-used reason), `insight_selection_log` (full candidate trace), `principles_pending` (approval queue). New `subject_key` column on `insight_log` for structured deduplication (`tag:cozumel`, `parent:food`). Dry-run mode (`?fixture=YYYY-MM-DD`) filters history by fixture cutoff so cooldowns evaluate correctly during historical replay; dry-run responses include `candidates_trace` for debugging. `replay-newsletter.sh` helper for fixture-based testing. 8 migrations. | Feature → Done | Apr 27 |
| FEA-96 | **Automated Supabase Backup** — GitHub Actions runs weekly, backs up all 6 tables as CSVs (~2.5 MB), uploads 90-day artifact, emails Gmail via Postmark on success. Monthly Mac cron pulls artifact locally with native notification. | Infrastructure → Done | Apr 17 |
| FEA-95 | **Payslip — Connectivity Reimbursement Fund** — Pinterest payslips now parse the "Connectivity Reimbursement Fund" benefit line (PDF + XLSX, Employer Paid Benefits and Post Tax Deductions sections). Generates a `utilities` / Chase Chequing credit in the same payslip group. Auto-links to the AT&T internet charge in the same calendar month on commit. | Feature → Done | Apr 15 |
| BUG-31 | **Daily insight cron pg_net timeout** — `daily-insight` pg_cron job had `timeout_milliseconds:=1000`. Slow DNS (172ms) + SSL (115ms) + function response (711ms) = 1001ms caused pg_net to cut the connection before Postmark was reached. Updated to `timeout_milliseconds:=5000` via `cron.alter_job`. | Bug → Done | Apr 15 |
| FEA-94 | **AI Dev Portal** — Dev-only `#ai` tab (linked from footer) with Decision Log, Performance Dashboard, Feedback Interface, Rules Engine, and Synthesis Agent (`claude-opus-4-6`). Captures `ai_original` on transactions and feedback columns on email imports. Active `ai_rules` injected into every import prompt. | Feature → Done | Apr 10 |
| FEA-93 | **CAD/non-USD FX Rate Auto-Fill** — Selecting a non-USD currency in the Entry form auto-populates the FX Rate field with the live rate from `DFX`. Editable override. Hint updated to "Live rate · edit to override". | Feature → Done | Apr 11 |
| BUG-29 | **Import rows button visually faded when enabled** — Paste-import modal button had `rgba(42,157,143,0.25)` background that never updated on enable. `showPreview` now brightens to `0.7` on success, resets to `0.25` on no-rows. | Bug → Done | Apr 11 |
| FEA-91 | **Full-Text Transaction Search** — Added `credit.ilike.*q*` to Ledger search OR filter. Searching by credit sub-account (e.g. "Vanguard", "Chase Savings") now works alongside description, tag, and payment_type. | Feature → Done | Apr 10 |
| FEA-92 | **Data Integrity Health Check** — On-demand "Run Health Check" in Export tab. 4 server-side checks via RPC: orphaned groups, accrual math errors, missing tags, potential duplicates. Results show ✓ Clean or ⚠ N issues with expandable detail rows. | Feature → Done | Apr 10 |
| FEA-88 | **Import Merchant Patterns RPC** — Replaced paginated 12K+ row fetch with a single `get_merchant_patterns` RPC (server-side aggregation, top 200 patterns). Import startup time reduced from multi-second paginated loop to one fast RPC call. | Feature → Done | Apr 10 |
| BUG-27 | **Tags date picker focus reset** — Card and modal date editors both re-fired their container `click` listener when clicking an input, re-running setup and snapping focus back to the start date. Fixed by adding `stopPropagation` to both date inputs after creation. | Bug → Done | Apr 7 |
| BUG-26 | **Tags save stack overflow** — `openLedgerEditModal`/`openGroupEditModal` created a `_onSaved` closure over the `onSaved` parameter, then immediately reassigned the parameter to `_onSaved`, making the closure self-referential. Fixed by capturing the original callback as `_orig` before wrapping. | Bug → Done | Apr 7 |
| INF-07c | **Inverted roadmap architecture** — `roadmap/` splits are now source of truth; `ROADMAP.md` is generated by `scripts/build-roadmap.sh`. Eliminates ~12K token chunk-read on every release notes update. Workflow: edit splits → run build script → commit. | Infra → Done | Apr 7 |
| FEA-90 | **Year-over-Year Category Comparison** — Click any category header in cross-year Annual Detail table → modal with bar chart + 3 KPIs (total, avg/year, peak year). Uses cached `yearData`, no new API calls. Canvas ID keyed by `catId`. | Feature → Done | Apr 7 |
| INF-07b | **CLAUDE.md + MEMORY.md token trim** — Removed inline CC color map + payment types list from `CLAUDE.md` (replaced with `js/constants.js` pointers). Fixed dead `tasks/` references. Condensed Roadmap Workflow memory; removed duplicate Editing Gotchas memory. ~300 tokens saved per session. | Infra → Done | Apr 7 |
| INF-07 | **Dual-Roadmap System** — Renamed `disciplan-roadmap.md` → `ROADMAP.md` (master, GitHub-only). Created `roadmap/ACTIVE.md` (Next Up + Future, ~2K tokens), `roadmap/RELEASES.md` (history archive), `roadmap/COMPLETED.md` (118 items, grep-only). `ROADMAP.md` added to `.claudeignore`. 84% token reduction in Claude Code context per session. | Infra → Done | Apr 7 |
| FEA-73 | **Income Tax Tracking in IS** — Collapsible Tax Payments card per year: 3 KPIs (YTD paid, effective rate %, count), monthly bar + YTD line chart, drilldown table with edit click-through. Cross-year: annual tax bar + effective rate line chart, Tax/Tax% columns in detail table. Detection: `category_id=financial` + `/\btax\b|\birs\b|\bftb\b/i`. Cached as `tax_all`. | Feature → Done | Apr 7 |
| FEA-93 | **Subscription History Drilldown** — Clicking a subscription row in IS or 🔄 badge in Ledger opens a modal with merchant history. KPIs: total spend, occurrence count, monthly avg, first charged. Scrollable table with click-through to edit modal. `normalizeMerchant()` groups all date-suffixed variants. | Feature → Done | Apr 6 |
| FEA-89 | **Lazy Tab Data Caching** — In-memory `_dc` cache prevents redundant API calls on tab switches. IS (per year), cross-year IS, Balance Sheet, and Portfolio each cache their fetch results. ↻ invalidates current tab only. Mutations call `dcInvalidateTxns()` or `dcInvalidatePortfolio()` to keep data fresh after edits. | Feature → Done | Apr 6 |
| FEA-11 | **Daily AI Finance Insight Newsletter** — `daily-insight` Edge Function sends a daily email (8am PT) via Postmark with Claude-written insight, QuickChart chart, and feedback loop. Replies rated `X/10` update `insight_log`; substantive comments distilled into `insight_context` principles by Haiku. Foundational learnings accumulate across emails. Trained on 15 insight types before launch. | Feature → Done | Apr 4 |
| FEA-87 | **Payslip XLSX Import** — `.xlsx` accepted alongside PDF. `parsePayslipXLSX()` parses structured section rows by Description string match (no regex, no PDF layout ambiguity). Definitively fixes employer match detection. File input + label updated. | Feature → Done | Apr 1 |
| BUG-24b | **401K employer match not detected after BUG-24 fix** — `fullText` joins raw PDF items in extraction order; multi-column layout interleaves labels and values. Switched `preTax401k`, FSA, and match detection to `lines` array (Y-sorted rows). Employer match now reliably detected per physical line. | Bug → Done | Apr 1 |
| BUG-24 | **Payslip import missing pre-tax 401K and FSA line items** — Parser only matched `401(k) After-tax Deferral`; Pinterest uses bare `401(k)` in Pre Tax Deductions. Added `preTax401k` + `fsa` (`Flex Spending Health`) detection. Fixed medical formula to subtract both. Added FSA double-entry (Transfer / credit: FSA 2026). 3 items → 8 items on 03/31/26 payslip. | Bug → Done | Apr 1 |
| FEA-86 | **Income Ingestion Pre-tax 401K + FSA Pattern** — Reference CSV updated for Pinterest/Google pre-tax 401K (Chase deduction + Vanguard deposit + 50% match income) and FSA double-entry (FSA Deposit on Chase + FSA Deposited to Transfer/FSA 2026 sub-account). Retroactively applied to all 5 prior 2026 payroll periods. | Feature → Done | Mar 31 |
| FEA-85 | **Email Import AI Enhancements** — Natural language service period hints from forwarding note, `is_subscription` flagging (from keywords, known services, or history patterns), and last-5-match transaction history passed as AI context. `computeServicePeriod()` does exact accrual math from AI-returned `{start, end}`. | Feature → Done | Mar 31 |
| BUG-23 | **Annualized returns displayed as <1%** — `Math.pow(...)-1` returns a decimal (0.12); `fPct()` expects percentage points. Fixed by multiplying formula result by 100. | Bug → Done | Mar 30 |
| BUG-22 | **Annualized return mismatch with source CSVs** — Was computing `(price/price_exec)^(365.25/days)-1`. Fixed to `(shares×price/cost_basis)^(365.25/days)-1` to match spreadsheet formula `(Market/Book)^(365.25/days)-1`, correctly handling commission-adjusted cost basis. | Bug → Done | Mar 30 |
| FEA-84 | **↻ Live API button in price edit** — "↻ Live" button in inline price editor fetches Yahoo Finance (5s timeout), auto-populates price + today's date, saves with `source="live"`. Turns red on failure. | Feature → Done | Mar 30 |
| UI-07 | **Import lot formatting + shares 2dp** — Shares display standardized to 2dp everywhere. Parsed lots normalized to 4dp shares / 2dp price. Preview dates use `fmtD()`. | UI → Done | Mar 30 |
| FEA-83 | **Price confirmation on lot import** — Import flow fetches proposed prices (Yahoo/implied) without saving, shows confirmation table (Symbol / Current / New / Δ / Source) before applying. User can confirm or skip. | Feature → Done | Mar 30 |
| FEA-82 | **Price history** — `investment_price_history` table logs old price before every update. Market Prices table has `⦿` per symbol to view inline history with Δ from current. | Feature → Done | Mar 30 |
| BUG-20c | **Lot import count frozen + deselections not remembered** — Per-row checkbox handler was calling `textContent` on the import button (destroying inner `<span>`), causing `getElementById("pfIlImportCount")` to null-crash and freeze the count display. Fixed with single `updateLotImportBtn()` helper. Added `localStorage.rejected_lots` (keyed `symbol:date:shares`) — unchecking a new lot persists the rejection; re-checking removes it. Rejected lots start pre-unchecked on future imports. | Bug → Done | Mar 27 |
| BUG-21b | **Auto-link rejections not persisted** — Skipping the modal had no memory; same bad pairs reappeared every page load. Added `localStorage.rejected_links` (sorted ID pairs). Scan filters rejected pairs before showing modal. Unchecking + "Link Selected" rejects unchecked items; "Reject All" rejects everything. ✕ snoozes without rejecting. | Bug → Done | Mar 27 |
| BUG-21 | **Skipped auto-links not re-surfaced** — Skipped suggestions were lost until the next email import. Added scan on first ledger open per page load (`_linkScanDone` flag prevents repeat scans on filter/pagination). Skipped links return on next page refresh since transactions stay `transaction_group_id = null`. | Bug → Done | Mar 27 |
| UI-06 | **Version badge in header** — `v1.1.x` shown next to the logo in dim monospace. | UI → Done | Mar 27 |
| BUG-20b | **Fuzzy lot dedup** — Exact share key still missed duplicates from rounding/manual-entry differences. New: symbol + date + shares within 2% tolerance. | Bug → Done | Mar 27 |
| BUG-20 | **Import lot dedup false positives + no row control** — Dedup key used `price_exec.toFixed(4)` which failed when Supabase returned ISO timestamps for `lot_date` and on float drift. Fixed key: `symbol + date.slice(0,10) + shares.toFixed(4)`. Added per-row checkboxes (new = pre-checked, exists = unchecked), select-all toggle, and Import button respects selection. | Bug → Done | Mar 27 |
| FEA-81 | **Portfolio Lot CSV/XLSX Import** — "↑ Import Lots" button in Holdings header. Supports Schwab, eTrade, and Health Equity formats (2+ detection signals each). Deduplicates against existing lots (symbol+date+price key). Preview table with New/Exists badges. Imports missing symbols and lots, then refreshes prices via Yahoo Finance (5s timeout) with CSV implied-price fallback. `price_source` column (`live`/`csv`/`manual`) shown as badge in Market Prices table. Ann return now computed dynamically via CAGR at render time. XLSX supported via lazy-loaded SheetJS CDN. | Feature → Done | Mar 27 |
| BUG-19 | **Rakuten cashback miscategorized as income** — Edge Function hardcoded `category_id: "income"`. Changed to `null`; category is now inherited from the parent purchase via `linkRakutenCashback`. Unlinked imports require manual assignment. | Bug → Done | Mar 27 |
| UI-05 | **Emoji favicon** — Browser tab shows 💵 via SVG data URL favicon instead of the default globe icon. | UI → Done | Mar 27 |
| FEA-80 | **IS Drilldown Linked Transaction Grouping** — IS drilldown modal now collapses linked transactions into parent summary rows (blue border, 🔗 badge, label, chevron). Child rows hidden by default; click parent to expand. Consistent with Ledger and Tags modal grouping. | Feature → Done | Mar 27 |
| FEA-79 | **Auto-Link Confirmation Modal** — Reimbursement auto-linking now shows a confirmation modal before applying any links. Each proposed pair lists expense + reimbursement with descriptions, amounts, and confidence score. All pre-checked; uncheck any to skip. Fixes repeated bad links (e.g. Yadav → Balance adjustment). | Feature → Done | Mar 27 |
| FEA-78 | **Market Prices Table** — New card in the Portfolio tab showing all active holdings with their current price and as-of date. Click any price cell to edit inline (price + date). PATCHes `investment_symbols` and re-renders the full portfolio so market values, gains, and KPIs update immediately. Manual entry now; API sync planned. | Feature → Done | Mar 25 |
| BUG-18 | **"+ Add Holdings" button full-width** — `.btn` class has `width:100%` which caused the button in the Holdings card header to render full-width. Fixed by adding `width:auto` inline style. | Bug → Done | Mar 25 |
| FEA-76 | **Editable Group Summary with AI Learning** — Clicking a linked group summary row opens a Group Detail Modal with editable description, category, payment type, and tag. Manual edits persist in `group_overrides` Supabase table. AI labels incorporate past corrections as few-shot examples. Reset button reverts to auto-computed values. | Feature → Done | Mar 25 |
| FEA-77 | **Portfolio Lot Management** — Inline edit shares/price on lot rows (PATCH with auto cost_basis), "+ Add Lot" row within expanded symbols (POST), "+ Add Holdings" button with account/symbol/lot creation form (supports new accounts and symbols), delete lot with two-click confirmation (DELETE). Full portfolio re-render on every change. | Feature → Done | Mar 25 |
| FEA-75 | **Tag Detail Linked Transaction Grouping** — Tag detail modal collapses linked transactions into expandable summary rows (net amount/accrual, dominant category, 🔗 badge, group label). Chevron expands indented child rows. Groups sorted by |net accrual|. Overlap styling inherited from worst child. | Feature → Done | Mar 25 |
| UI-04 | **IS Average Uses Completed Months Only** — Monthly Detail averages sum only completed months and divide by that count, excluding the current partial month. Applies to categories, totals, income, net savings, and savings rate. | UI → Done | Mar 23 |
| UI-03 | **Cashback Points Redemption Rate** — Points redemptions show pts count and ¢/pt rate inline to the left of the dollar value in the Recent Redemptions table. | UI → Done | Mar 23 |
| FEA-37 | **Rakuten Cashback Email Import** — Rakuten parser in Edge Function extracts cashback amount and order date from forwarded emails (detects via email body). Store name from forwarding note. On commit, auto-links to parent purchase (fuzzy store match ±30 days), inherits category + service dates, creates `cashback_redemptions` record (card: Rakuten). | Feature → Done | Mar 24 |
| FEA-69 | **Linked Transaction Aggregation in Ledger** — Linked groups collapse into summary rows (net amount, dominant fields, union service period, AI smart labels). Click to expand child rows. Edit modal links open target transaction directly. Service date changes prompt to update all linked members. | Feature → Done | Mar 23 |
| UI-02 | **Unrealized G/L Sign + Color** — IS KPI card shows +$X (green) for gains, ($X) (red) for losses instead of static teal. | UI → Done | Mar 23 |
| BUG-16 | **Budget Target Auto-Sum** — Total Expenses auto-sums from parent category targets. Parents with subcategories auto-sum from children. Savings Rate = 100% − expenses. No longer manually editable. | Bug → Done | Mar 23 |
| FEA-72 | **Transfer Credit Sub-Account Dropdown** — Credit sub-account dropdown in entry form and edit modal, visible when payment type is "Transfer". Populated from existing DB credit names + "Other…" for custom entry. Saves to `credit` field for Balance Sheet Credits & Transfers posting. | Feature → Done | Mar 20 |
| FEA-71 | **Manual Subscription Flag** — Added `is_subscription` column to transactions. Checkbox in edit modal and entry form. Flagging one transaction makes all same-merchant transactions appear as subscriptions via updated `detect_subscriptions` RPC. Covers annual/infrequent subscriptions that auto-detection misses. | Feature → Done | Mar 20 |
| BUG-15 | **Tag Date Edit Auth Fix** — Tag card and tag detail modal date editors were bypassing `authHeaders()` with direct `fetch()` using the anon key, causing "failed to fetch" errors under RLS. Fixed both to use `sb()` helper. | Bug → Done | Mar 19 |
| FEA-68 | **AI Model Selector for CSV Import** — Added model dropdown (Haiku 4.5 default, Sonnet 4 option) to CSV import UI. Choice persisted in localStorage. Haiku is cheaper/faster; Sonnet available for higher quality when needed. | Feature → Done | Mar 18 |
| FEA-34 | **Live FX Rates + CAD Display** — Fetches live exchange rates from frankfurter.app on app load, updates DFX for all supported currencies. Balance Sheet TD accounts show accurate CAD equivalents using live rate. BS subtitle displays current CAD/USD rate + date. New transactions use live rate. Falls back to default rates if API unavailable. | Feature → Done | Mar 18 |
| FEA-07 | **Investment Category Toggle in IS** — Added "Show Inv" toggle in IS and cross-year headers. When toggled on, investment appears as a top-level expense row in the detail table, pie chart, stacked chart, and totals. Drilldown includes investment txns when toggled on. Tags/reimbursement still exclude investment. | Feature → Done | Mar 18 |
| FEA-70 | **Balance Sheet KPI Reorder** — Reordered summary cards: Assets → Liabilities → Credits & Transfers → Net Worth (previously Net Worth was before Credits). | UI → Done | Mar 16 |
| FEA-66 | **Import Link to Staged Candidates** — CSV import "Link to Transaction" search now includes staged candidates from the same batch. Split results with "Staged" badge. Staged-to-staged links resolved on commit via `linkToGroup()` with dedup. | Feature → Done | Mar 16 |
| FEA-65 | **Tag Out-of-Window Flags** — Tag detail transaction rows flagged when service period falls outside tag window. Red dashed outline + tint for zero overlap (possible date error, previously hidden), orange dashed outline for partial overlap. Hover tooltips show service dates. | Feature → Done | Mar 16 |
| FEA-64 | **Editable Tag Dates** — Click date range under tag card or in tag detail modal to inline-edit start/end dates. PATCHes `tags` table and re-renders with recalculated accrual totals. Escape to cancel, validates start ≤ end. | Feature → Done | Mar 16 |
| BUG-14 | **IS Category Column Truncation** — Widened fixed-layout category column from 110px to 140px so full names display without clipping. | Bug → Done | Mar 16 |
| FEA-63 | **Reimbursement Form Improvements** — Person dropdown shows only recent reimbursement recipients (MRU order), not Transfer credits. Added "Manual" split option for entering any dollar amount directly, uncapped. | Feature → Done | Mar 16 |
| FEA-62 | **CC Bill Payment Auto-Linking** — CSV import auto-links CC payment Side A/B pairs via `transaction_group_id` using `linkToGroup()` after batch insert. | Feature → Done | Mar 16 |
| FEA-61 | **Monthly Accrual Defaults for Imports** — "Month" accrual categories default service_start to 1st of month, service_end to end of month. AI prompt appends month/year to subscriptions, utilities, gym memberships. | Feature → Done | Mar 16 |
| FEA-60 | **Editable Target Allocation** — Click target percentages in Portfolio Asset Allocation legend to inline-edit. Number input with Enter/blur commit, Escape cancel. Red warning if sum ≠ 100%. Subtitle updates dynamically. In-memory only. | Feature → Done | Mar 15 |
| FEA-59 | **Portfolio Institution Grouping** — Holdings groups accounts by institution. Multi-account institutions (Charles Schwab, eTrade) render as expandable parent rows with aggregated totals and blue left border. Three-level expand: Institution → Account → Symbol/Lots. Single-account institutions stay flat. | Feature → Done | Mar 15 |
| FEA-58 | **Ledger Tag Filter** — Tag dropdown in ledger filter bar between Payment Type and Date Range. Populated from `tags` table, filters via Supabase `tag=eq.` query. Included in Clear reset. | Feature → Done | Mar 15 |
| FEA-57 | **Manual Cashback Redemption Form** — "+ Add" button on Recent Redemptions in Cashback tab. Inline form creates standalone `cashback_redemptions` records with date, item, card, type (Dollar Value/Points), amount, and optional points+rate fields. Undo toast support. | Feature → Done | Mar 15 |
| FEA-03 | **Entertainment Subcategories (Accommodation, Games)** — Added `accommodation` and `games` as subcategories under Entertainment, following existing parent/child pattern. Updated SUB_MAP, CC color map (#D4726A, #C4625A), CATS_LIST, BUDGET_TARGETS, pMap (export), AI categorization prompt, AMEX_CAT_MAP (Travel-Lodging → accommodation). Created category rows in Supabase. LLM-assisted migration reclassified 351 of 1,299 entertainment transactions (167 accommodation, 184 games) via Claude Haiku batch classification with grouped human review. | Feature → Done | Mar 15 |
| FEA-28 | **Monthly IS Drilldown to Top Ledger Items** — Clicking month×category cells in the IS detail table opens a modal showing top transactions sorted by accrual contribution (daily_cost × overlap days). Shows KPI cards, transaction table with click-through to ledger edit. Works on desktop and mobile. | Feature → Done | Mar 2025 |
| FEA-14 | **Cashback & Rewards Tab** — New "Cashback" tab with KPI cards (total redeemed, annual fees, net CC gain, active cards), per-card summary table with color dots, stacked bar chart by year, and recent redemptions table. 208 historical redemptions imported from CSV. Cashback button in ledger edit modal creates dual-write: negative income transaction (linked) + cashback_redemptions record. Undo support for both. | Feature → Done | Mar 14 |
| FEA-54 | **Global Undo Button** — Toast/snackbar with "Undo" button appears after every mutation (single/batch delete, single/batch edit, new entry, CSV/email/payslip import commits). Auto-dismisses after 10s. Only one undo at a time (latest replaces previous). Deletes re-POST the original rows with preserved IDs. Edits PATCH back previous field values. Import undos DELETE by `import_batch`. Slide-up animation, dismiss button, "Undoing..." loading state. | Feature → Done | Mar 14 |
| FEA-23 | **Offline Caching / PWA** — Service Worker (`sw.js`) caches app shell (index.html, Chart.js, Supabase JS, PDF.js, Google Fonts) with stale-while-revalidate for HTML and cache-first for versioned CDN assets. Upgraded `sessionStorage` → `localStorage` for persistent API data caching with LRU eviction on quota exceeded. PWA manifest (`manifest.json`) with icons enables Add to Home Screen / install. Entry and Export tabs show "Offline Mode" message when disconnected; other tabs serve cached data. Online/offline events reactively update UI. "New version available — Refresh" banner on SW update detection. | Feature → Done | Mar 14 |
| FEA-56 | **Ledger Copy-Paste for Selected Rows** — Added "📋 Copy" button to ledger batch action bar. Copies selected transactions to clipboard as TSV (same column format as Export tab: date, service dates, description, category, amounts, payment type, credit, tag, daily cost) for pasting into spreadsheets. Shows "Copied!" feedback for 1.5s. | Feature → Done | Mar 14 |
| FEA-12 | **Budgeting / Targets** — Historical budget targets (% Desired from original CSV summaries, 2019-2025) embedded as `BUDGET_TARGETS` constant. Income Statement shows: (1) horizontal bar chart comparing actual % vs target % per category with over-budget bars in red, (2) Tgt and Δ columns in the Monthly Detail table showing target percentage and color-coded delta (green=under budget, red=over budget). Targets are per-year and change historically. 2026+ falls back to 2025 targets. Hidden on "All" year view and on mobile. | Feature → Done | Mar 14 |
| FEA-44 | **Tag Drilldown to Ledger Items** — Clicking a tag card opens a detail modal showing all contributing transactions sorted by accrual contribution. Table shows date, description, category, amount, accrual amount, and overlap days. Clicking a row opens the ledger edit modal. Cross-tab navigation: `state.tagDetail` auto-opens a tag's drilldown when navigating from the Ledger tab. | Feature → Done | Mar 14 |
| FEA-53 | **Import Edit Modal: Link to Transaction** — Added "Link to Transaction" search UI to CSV import edit modal. Users can search existing DB transactions by description, select one to pre-link, and see linked transaction details with Unlink button. Link stored on candidate as `_linkToTransactionId`/`_linkToGroupId`. On commit, `commitImport` captures inserted row IDs and PATCHes `transaction_group_id` on both the new and target transactions. Review table shows 🔗 indicator for linked candidates. Mirrors ledger link UI pattern. | Feature → Done | Mar 14 |
| FEA-52 | **Chase Chequing CSV Import** — Added `chase_checking` bank profile with header auto-detection (`Posting Date` + `Details` + `Balance`), bill payment detection (AMEX, Chase CC autopay, Apple Card, Capital One/WF, Bilt, LOAN_PMT), Pinterest payroll detection (auto-skipped as payslip-imported), and credit→income defaults. Checking-specific AI categorization context for Zelle, Venmo, ATM, PG&E, IRS, etc. Fixed CSV row filter to handle non-numeric first columns. Payment type auto-set to "Chase Chequing" from profile detection. | Feature → Done | Mar 13 |
| FEA-51 | **Balance Sheet Snapshot Pre-Fill** — "Take Snapshot" button now pre-fills all account inputs with live ledger balances instead of requiring manual entry. Values are editable before saving. Accounts with zero balances left empty. | Feature → Done | Mar 12 |
| FEA-48 | **AMEX Rose Gold CSV Import** — Added `amex` bank profile to CSV import pipeline with header auto-detection, column mapping, `detectPayment` for AUTOPAY rows, `detectCredit` for AMEX credit/reward rows. `AMEX_CAT_MAP` maps AMEX categories (e.g. "Restaurant-Restaurant", "Merchandise & Supplies-Groceries") to Disciplan categories as AI fallback. Updated `transformCSVRow` to handle missing type column. AI description cleanup applies existing style guide for proper formatting. | Feature → Done | Mar 12 |
| BUG-12 | **Balance Sheet Total Liabilities Fix** — Credits & Transfers total (`creditTotal`) was being added to `totL`, offsetting real liabilities (e.g. -$11,184 showed as $957). Fixed by removing `creditTotal` from `totL` and adding it only to net worth calculation. | Bug → Done | Mar 12 |
| BUG-13 | **Payslip Duplicate Detection Service Dates** — `findDuplicates` now compares `service_start` and `service_end` in addition to date/amount, preventing false positives when importing payslips with same date but different service periods. | Bug → Done | Mar 12 |
| FEA-50 | **401K Company Match in Payslip Parser** — Added parsing for "401(k) Company Match" / "Employer Match" lines in payslip PDFs. Generates a separate "401K Match" income transaction on Vanguard, matching historical pattern (e.g. 1/29/25 Google 401K match). | Feature → Done | Mar 12 |
| FEA-49 | **Linked Group Visual Separation + Payslip Auto-Linking** — Adjacent linked transaction groups in the ledger now show a subtle horizontal divider between different `transaction_group_id` groups instead of one continuous blue border. Payslip import (`commitPayslipImport`) now auto-links salary/tax/benefits/401K transactions by capturing POST return values and PATCHing `transaction_group_id` based on `_group`. | Feature → Done | Mar 12 |
| FEA-47 | **Ledger Batch Selection & Operations** — Multi-select checkboxes on ledger rows with select-all header. Floating action bar appears at bottom when items selected, with Edit/Link/Delete/Cancel buttons. Batch Edit modal applies optional field changes (category, tag, payment type, date, service period) across all selected; recalculates daily_cost per-transaction when service period changes. Batch Link groups selected transactions under one transaction_group_id with existing group merge support. Batch Delete uses two-click confirmation pattern. Selection clears on page/filter change and after operations. | Feature → Done | Mar 12 |
| DAT-05 | **Recategorize Ledger Adjustments to "Adjustment" Category** — Two batches: 15 DAT-04 Credits & Transfers adjustments (IDs 12713-12727) and 13 zero-balance/correction adjustments (IDs 12751-12780) recategorized from `financial` → `adjustment`. Adjustment category excluded from Income Statement (not in `PARENT_CATS`, skipped in cross-year view), Tags, and reimbursement logic. Added `adjustment` color (#B0BEC5 gray) to CC map and CATS_LIST. | Data → Done | Mar 11 |
| FEA-46 | **Linked Transaction Viewer** — New `transaction_group_id` column enables transaction groups of 3+ (vs. old 1:1 `related_transaction_id` pairs). Edit modal shows all group members with descriptions, dates, amounts, and payment types. Net Amount footer aggregates all linked amounts. Individual Unlink buttons per member. "Link Another Transaction" button to add to existing groups. Ledger shows group count badge (e.g. `🔗3`) for groups > 2. Auto-linking and reimbursement creation use group-based linking with group merge support. | Feature → Done | Mar 11 |
| FEA-45 | **Payslip Import** — Upload Pinterest payslip PDFs. pdf.js integration parses each page, detects regular pay vs RSU vesting, generates 3-5 transactions per pay period matching Mark's existing income recording style (Pinterest Income, Income Taxes, Medical Insurance Benefits, 401K double-entry). Review table with pay-period grouping, net pay checksum validation, edit modal, duplicate detection, batch commit. | Feature → Done | Mar 11 |
| DAT-04 | **Fix USD→CAD→USD Round-Trip on Original Import** — Original import used the `Amount in CAD` column (USD × 1.37) and converted back at 0.73, introducing rounding errors. Cumulative error: $9,339.27 across 7,844 USD transactions. Fixed via bulk SQL: `SET amount_usd = original_amount, daily_cost = original_amount / service_days` for all original-import USD transactions. Re-ran Credits & Transfers balance adjustments (15 new adjustments) to restore targets. | Data → Done | Mar 8 |
| FEA-42 | **Auto-Create Tags on New Tag Names** — When a tag name is used that doesn't exist in the `tags` table, a "New Tag Detected" modal prompts for start_date, end_date, and tag_type, then POSTs to Supabase. Skip button saves without creating a tag row. Shared `ensureTagExists()` helper hooked into all 4 save points. Bulk imports deduplicate to unique tag names so the modal only appears once per new tag. | Feature → Done | Mar 8 |
| FEA-43 | **Manual Transaction Linking in Ledger Edit Modal** — "Link to Transaction" button in edit modal when no link exists. Inline search UI: type description, search ledger, click result to select, confirm to create bidirectional `related_transaction_id` link. Shows linked transaction details + unlink button after linking. Supports Rakuten cashback→purchase linking and general-purpose manual linking. | Feature → Done | Mar 8 |
| FEA-38 | **Balance Sheet: Working Capital Section + Credits & Transfers Promotion** | Feature | Mar 8 |
| FEA-29A | **One-Click Reimburse on Ledger Items** — "Reimburse" button in ledger edit modal for expense transactions. Split presets (50%, 33%, 25%, custom) with live amount calculation. Friends dropdown derived dynamically from Transfer credit history + Venmo reimbursement patterns. Creates negative offsetting transaction with same category/tag/service period and automatic bidirectional `related_transaction_id` linking. Description format: "Reimbursed - {desc} - {Person}". | Feature → Done | Mar 8 |
| FEA-41 | **Reimbursement Auto-Linking + Ledger Grouping** — Automatic detection and linking of Venmo reimbursements to their original expenses. Scoring algorithm (amount match + date proximity + description fuzzy match + category/tag match, threshold ≥ 60) runs on app init and post-email-import. Reimbursement inherits expense's date, service_start, service_end (with recalculated daily_cost/service_days) so accruals align. Ledger shows linked pairs with blue left border + 🔗 icon. | Feature → Done | Mar 8 |
| FEA-40 | **Email-to-Ledger Import Pipeline** — Forward transaction emails (Venmo, etc.) to Postmark inbound address → Supabase Edge Function parses with source-specific templates → `pending_imports` staging table → frontend review UI. Venmo parser handles outgoing/incoming/forwarded. Forwarding note metadata supports category, tag, payment type hints. Dedup via `email_message_id`. Banner shows pending count on app load. | Feature → Done | Mar 8 |
| BUG-25 | **SW Cache Auto-Rotation** — Replaced hardcoded `SW_VERSION` with `CACHE_STATIC` derived from a djb2 hash of `PRECACHE_URLS`. Cache key auto-rotates whenever modules are added/removed; no manual version bump needed. | Bug → Done | Apr 3 |
| INF-04 | **Global Error Boundary** — `renderContent()` made async; all tab renderers awaited inside top-level try/catch. Unhandled async rejections now show a styled error card with message + Retry button instead of leaving content blank. | Infra → Done | Apr 3 |
| INF-03 | **Server-Side Tag Accrual RPC** — Supabase RPC `get_tag_summaries()` computes `daily_cost × overlap_days` per tag/category in SQL. `renderTags()` replaced 5–12 paginated REST calls (12K+ rows) with a single RPC call returning pre-aggregated totals. `showTagDetail()` still fetches individual transactions for drill-down. | Infra → Done | Apr 3 |
| INF-02 | **Modular JS Split** — Split monolithic `index.html` (~3,800 lines) into 18 focused JS modules under `js/`. `index.html` reduced to ~250 lines. No build step — plain `<script>` tags, global scope. Each tab is its own file. SW updated to v2.0.0. Added `CLAUDE.md` and `.claudeignore`. | Infra → Done | Apr 3 |
| INF-01 | **Git CI/CD** — GitHub repo (`markqren/disciplan`) + Netlify auto-deploy from `main` branch. Every `git push` triggers a production build. | Infra → Done | Feb 18 |
| FEA-39 | **"Since Last Export" Button** — Tracks highest transaction `id` at export time in `localStorage`. Subsequent clicks only export transactions added after that point. Button label shows last export date. Only the "Since Last Export" button advances the marker. | Feature → Done | Mar 1 |
| BUG-11 | **Import Auto-Detect Overrides Manual Payment Type** — Chase CSV filename auto-detection was overwriting the payment type dropdown to "Chase Sapphire" on every Import click, even after manual selection. Fixed by tracking `impPtManual` flag — auto-detect only runs if the user hasn't changed the dropdown. | Bug → Done | Mar 1 |
| FEA-36 | **CC Payment Auto-Ledger Pairs** — Chase CSV imports now process "Payment" rows instead of skipping them. Each CC payment generates a double-entry pair (Side A on credit card, Side B on Chase Chequing). Pre-approved with 💳 badge in review table. Net ledger impact = zero. | Feature → Done | Mar 1 |
| FEA-35 | **Credits & Transfers Sub-Ledger** — Balance Sheet breaks out Transfer transactions by `credit` field into an expandable "Credits & Transfers" section. Uses `get_credit_balances()` RPC. Positive = owed to Mark (green), negative = Mark owes (red). Transaction count tooltips. Collapsed by default. | Feature → Done | Mar 1 |
| FEA-33 | **TD Account CAD Tooltips** — TD-prefixed account balances in Balance Sheet show a hover tooltip with CAD equivalent (`CA$` = `USD / 0.73`). | Feature → Done | Mar 1 |
| BUG-10 | **Balance Sheet: Live Ledger Balances** — Balance Sheet was only showing manual snapshot balances. Added `get_ledger_balances()` RPC. `renderBS` now calls RPC and groups results by account_type. Validated: Chase Chequing = $137,611.08 (off by $0.01 from spreadsheet SOT). | Bug → Done | Mar 1 |
| DAT-01 | **Reconcile missing transactions** — Full CSV-vs-SQL reconciliation of 12,064 transactions. Original estimate of ~73 missing was incorrect (character encoding differences). India $1,184 flight confirmed present. All non-zero transactions accounted for. | Data → Done | Mar 1 |
| DAT-03 | **Mojibake description cleanup** — ~231 transaction descriptions had `â€™` instead of `'`. Bulk UPDATE to fix curly apostrophes, em dashes, and accented characters. Affected: Trader Joe's, Tony's, McDonald's, etc. | Data → Done | Mar 1 |
| FEA-32 | **Lightweight Offline Cache** — `sb()` and `sbRPC()` cache every successful GET response in `sessionStorage`. On fetch failure, returns cached data. Yellow banner shows "Showing cached data · Xm ago". Only caches reads, not writes. | Feature → Done | Feb 28 |
| FEA-30 | **Persist Tab State on Refresh** — URL hash routing (`#ledger`, `#income-all`, etc.) syncs `state.tab` and `state.year` to `location.hash`. On page load, `init()` reads hash and restores state before first render. | Feature → Done | Feb 28 |
| FEA-31 | **In-App Refresh Button** — `↻` button in header re-renders current tab by calling `renderContent()` without full page reload. CSS spin animation on click for visual feedback. | Feature → Done | Feb 28 |
| BUG-09 | **Delete/edit transaction 401 fix** — `sb()` helper had a header-overwrite bug: trailing `...opts` re-set `headers` to just custom headers, dropping auth. Fixed by destructuring opts before spreading. Affected PATCH, DELETE, and commitImport POST. | Bug → Done | Feb 28 |
| FEA-21 | **Ledger Edit/Delete** — Click any ledger row to open edit modal. All fields editable: date, description, category, amount, service period, payment account, tag. Live accrual preview. Save via PATCH, delete via two-click confirmation DELETE. | Feature → Done | Feb 27 |
| FEA-26 | **Import Batch Tracking** — `commitImport` generates a batch ID and sets `import_batch` on all inserted rows. Enables rollback and audit trail. | Feature → Done | Feb 27 |
| FEA-27 | **Store Original Bank Metadata** — `commitImport` now persists `bank_description` (raw bank text) and `bank_category` (bank's category) from CSV import. Preserves mapping chain for auditing and AI improvement. | Feature → Done | Feb 27 |
| BUG-08 | **Import: Prevent double-submit** — Added `saving` guard variable to Save button click handler. Combined with `saveBtn.disabled=true`. `commitImport` already filters by `_status==="approved"`. | Bug → Done | Feb 26 |
| FEA-24 | **CSV Transaction Import** — Upload bank CSV statements (Chase profile) and auto-translate to Disciplan ledger format. Claude API integration for AI categorization with localStorage API key management. Duplicate detection, review table with status cycling, inline category dropdown, bulk actions, full edit modal with accrual preview. Batch POST to Supabase with success summary. Mobile-responsive. | Feature → Done | Feb 26 |
| FEA-05 | **Portfolio Tab** — New tab showing investment holdings across 10 accounts. Fetches from 3 Supabase tables. 5 KPI stat cards (Market Value, Cost Basis, Unrealized Gain, Total Return %, Ann. Return %). Asset Allocation doughnut chart, Account Performance stacked bar chart. Expandable holdings drill-down: account → symbol → lot level. Cost-basis-weighted annualized returns at all levels. Mobile-responsive. | Feature → Done | Feb 21 |
| FEA-10 | **Authentication (Phase 1)** — Supabase Auth login gate with email/password. Session persists via localStorage. Sign-out button in tab bar. Replaced static `HDRS` with `authHeaders()` that uses session JWT. No RLS yet, no signup form. | Feature → Done | Feb 20 |
| TD-03 | **Savings Rate % right-align** — Added `text-align:right` to savings rate percentage cells in monthly detail table. | To Do → Done | Feb 20 |
| TD-04 | **Furniture default duration = 2 years** — Added `furniture:730` to `ACCRUAL_D` so furniture transactions auto-fill a 2-year service period. | To Do → Done | Feb 20 |
| TD-05 | **Chart right y-axis alignment** — Switched savings rate % axis labels to monospace font (JetBrains Mono) with padded numbers so `%` signs align. Applied to both monthly and cross-year charts. | To Do → Done | Feb 20 |
| FEA-20 | **Monthly Cash Flow Waterfall** — Applied floating-bar waterfall style to both monthly and cross-year charts. Blue=income, red=expenses (floating from net to income level), green=net savings. Added savings rate % line (yellow) on right axis. | Feature → Done | Feb 20 |
| DAT-02 | **szója boys encoding** — Verified encoding is correct: stored as proper Unicode `ó` in both tags table and transactions (179 txns). Not mojibake. No fix needed. | Data → Resolved | Feb 19 |
| BUG-07 | **Tag totals: negative daily_cost + szója boys dates** — `daily_cost>0` filter silently dropped credits/reimbursements from tag totals. Changed to `daily_cost!=null`. Also fixed szója boys tag dates in Supabase. Validated: Japan=$6,980, Szója=$6,765, Ski=$2,845. | Bug → Done | Feb 19 |
| BUG-04 | **Cross-Year Summary Fixed** — Referenced `r.total_amount` instead of `r.amount` from RPC, and included `investment` deposits in income total. Fixed to skip investment and use correct field name. | Bug → Done | Feb 19 |
| BUG-05 | **Accrual-based tag totals** — Tags now compute `daily_cost × overlap_days` instead of summing raw `amount_usd`. Validated: Japan=$6,980, Szója=$6,765, Ski=$2,845. | Bug → Done | Feb 19 |
| BUG-06 | **Audit Accounts & Liabilities** — Full audit: all 39 payment types in transactions exist in `import-accounts.sql`. PTS dropdown in code expanded from 15 to all 39 entries. | Bug → Done | Feb 19 |
| FEA-04 | **Balance Sheet Snapshots** — Added "📸 Take Snapshot" button. Warning banner if last snapshot >30 days old. Modal form shows all active accounts grouped by type with balance inputs. Saves to `balance_snapshots` table via POST. | Feature → Done | Feb 19 |
| FEA-06 | **Ledger filter & sort** — Filter bar with description search, category dropdown, payment type dropdown (all 39 types), date range, and Clear button. All filters map to Supabase PostgREST query params. | Feature → Done | Feb 19 |
| FEA-08 | **Ledger payment type column** — Added Payment column to ledger table (hidden on mobile via `hide-m` class). | Feature → Done | Feb 19 |
| TD-01 | **Show Full Digits in Tables** — Added `fmtT()` formatter showing `$12,345` instead of `$12.3K`. Applied to IS detail table, totals, avg column, and cross-year detail table. | To Do → Done | Feb 19 |
| TD-02 | **Collapse Subcategories by Default** — Parent rows with subcategories show a `▸` toggle. Click to expand/collapse. Subcategories hidden by default via `.hidden` CSS class. | To Do → Done | Feb 19 |
| FEA-15 | **Cross-year waterfall chart + savings rate** — Changed cross-year chart to waterfall style. Added savings rate line on right-side percentage axis. | Feature → Done | Feb 19 |
| TD-00 | **UI Theme & Readability Overhaul** — Larger fonts, better contrast, wider spacing, alternating row stripes, hover states, table-layout:fixed for even columns. | To Do → Done | Feb 18 |
| BUG-01 | **Fix Soja Boyz Tag Overlap** — Positive-only filter counted gross transfers but ignored offsetting negatives. Fixed to sum net amounts. Also fixed 0-txn bug (Supabase 1000-row default limit) with paginated fetch. | Bug → Done | Feb 18 |
| FEA-01 | **Mobile Responsiveness** — `hide-m` class hides Service Period + Daily Cost columns on <700px. Tabs, fonts, stat cards scale down. Entry form stacks vertically. | Idea → Done | Feb 18 |
| BUG-02 | **Emoji/encoding fix** — Stat card emojis, · separators, ✓ checkmark were triple-encoded mojibake. All replaced with clean UTF-8. | Bug → Done | Feb 18 |
| FEA-02 | **Average column** — Added Avg column to IS monthly detail table (total ÷ active months). | Feature → Done | Feb 18 |
| BUG-03 | **Tag date ranges** — 20 tags had wrong start/end dates in Supabase. Parsed correct dates from original CSV filenames and ran SQL fix. | Bug → Done | Feb 18 |
| FEA-18 | **Cross-year summary** — "All" year tab on Income Statement showing annual income/expenses/savings 2017–2026 with bar chart and detail table. | Feature → Done | Feb 18 |
| FEA-19 | **Export tab** — All Transactions TSV, New Only TSV, Full JSON Backup. TSV maps subcategories back to parent names for Numbers compatibility. | Feature → Done | Feb 18 |
| BUG-00 | **TD TFSA reclassification** — Was showing as credit card; reclassified to investment account type via SQL update. | Bug → Done | Feb 18 |

</details>
