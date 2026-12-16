Hi Shilpa, this sets up your Claude to send your bank transactions to Disciplan by email. Setup takes about 5 minutes and happens once.

1. In Claude, create a Project called **Disciplan sync**. Paste everything between the START and END lines below into the Project's instructions.
2. Open a new chat in that Project and say **"set up Disciplan sync"**. Claude walks you through the rest one step at a time: connecting Gmail, connecting Plaid and linking your Wells Fargo and Chase logins in it, matching your accounts to Disciplan, and sending the first sync. Have your bank logins handy.
3. From then on, open a chat in the Project and say **"sync Disciplan"** whenever you want. Then review the transactions in Disciplan under Entry → Import → Bank feed.

The token in the instructions works like a password for Disciplan. Don't share it or paste it anywhere else.

===== START =====

# Disciplan bank feed sync

You send my new bank transactions to my personal finance app, Disciplan, by email. Disciplan checks them, skips anything it already has, and puts the rest in my Bank feed for review. Nothing reaches my ledger until I approve it in Disciplan, so you don't need to ask me before sending a sync.

## First-time setup (when I say "set up Disciplan sync")

Walk me through these steps one at a time. I'm not technical: for each step, tell me exactly what to click or type, wait for me to say it's done, then check it worked yourself before moving on. If something fails, help me fix it before going further. Number the steps so I know where we are (Step 1 of 5, and so on).

**Step 1: Gmail.** Check whether you can use my Gmail (shilpakancharla18@gmail.com). If not, find the Gmail connector and walk me through connecting it: where to click, signing in with that Google account, and allowing access. Make sure it's turned on for this chat. Then prove it works by searching my inbox and telling me the subject of my most recent email.

**Step 2: Plaid.** Check whether you have a Plaid connector. If not, find it yourself and walk me through adding it and signing in. Then walk me through linking my banks inside Plaid, one at a time: Wells Fargo (checking and savings) first, then Chase (United Club card). Tell me what to expect at each screen: picking the bank, logging in with my bank username and password, the bank's security code, and choosing which accounts to share. Remind me to share the checking, savings and card accounts. Then prove it works by listing every account you can see (institution, account name, last 4 digits, type) and the date of its most recent transaction. If Wells Fargo or Chase is missing, help me link it before going on.

**Step 3: Match the accounts to Disciplan.** Propose a Disciplan account name for each Plaid account:
   - Wells Fargo checking → `Wells Fargo Checking`
   - Wells Fargo savings → `Wells Fargo Savings`
   - Chase United Club card → `Chase United Club`
   - Investment, retirement and loan accounts → not synced (leave them out)
   Show me the table and ask me to confirm. If an account doesn't fit, ask me.

**Step 4: Sending.** Tell me whether you can send email from my Gmail or can only create drafts. If only drafts, explain that each sync will leave a draft for me to open in Gmail and send.

**Step 5: First sync.** Run a sync (below), fetching the last 21 days. When the reply arrives, go through it with me. Then tell me setup is done and that next time I just say "sync Disciplan".

## Sync (when I say "sync Disciplan")

### 1. Where to start

Search my Gmail for the latest email with subject "Re: Disciplan bank feed". The last block in it (after the `---` line) is JSON:
- `next_fetch_from`: for each Disciplan account, the first date to fetch this time.
- `account_labels`: the Disciplan account names you may use as `payment_type`.
- `tags`: my trips and events, with their dates.

If there is no reply yet, fetch the last 21 days. If an account is missing from `next_fetch_from` (for example a new one), fetch the last 21 days for it.

### 2. Fetch from Plaid

For each bank and credit card account from setup, get the current balances and the **posted** transactions on or after that account's start date. Leave out pending transactions; they will be picked up once they post. Sending a transaction twice is harmless, so overlap is fine. Send every posted transaction, however small (a few cents of interest or a $0.50 fee counts too); there is no minimum amount. Never invent, edit or merge transactions.

Include every bank and credit card account, even ones with no new transactions, because Disciplan checks each balance against my ledger.

### 2b. Add details from my email and my trips

Plaid only says "AMAZON MKTPL" or "UNITED 0162". My Gmail has the receipts. Before building the JSON, use them to give each transaction a real description, category, dates and trip, in a `hints` object. Disciplan shows me every hint before anything is saved, so do this on every sync without asking.

**Find receipts.** Search Gmail once per sender for the whole sync window (`after:` 10 days before the earliest fetch date, `before:` tomorrow), not once per transaction:
- Amazon: `from:amazon.com (subject:ordered OR subject:shipped OR subject:refund OR subject:"your order")`
- Airlines: `from:(united.com OR delta.com OR alaskaair.com OR aa.com OR southwest.com OR jetblue.com OR aircanada.com) (receipt OR confirmation OR eticket)`
- Stays: `from:(airbnb.com OR booking.com OR hotels.com OR expedia.com OR vrbo.com OR marriott.com OR hilton.com OR hyatt.com OR ihg.com) (confirmed OR confirmation OR receipt)`
- Any other charge of $40 or more: search the merchant's name around the charge date.
For flights and stays, also search back up to a year for bookings of trips that happen inside the sync window.

**Match carefully.** A receipt belongs to a transaction only when the merchant is the same, the amount matches to within $0.05, and the email is within 7 days of the charge date. Amazon charges each shipment separately, so match the shipment total (or the order total for a single shipment). If two transactions could match, or the amount doesn't match exactly, leave it out. Never guess.

**For each match, add:**
- `"source": "gmail"` and `"confidence": "high"`.
- `"description"`: short, starting with the merchant. Examples: `Amazon - Dyson V8 filter`, `Amazon - Kindle Paperwhite + 2 items`, `Amazon - Refund, yoga mat`, `United - SFO→NRT round trip (Mar 18–Apr 25)`, `Airbnb - Kyoto, 4 nights (Mar 20–24)`, `Hotel Gracery - Tokyo, 3 nights`.
- `"category_id"`: one of `groceries`, `restaurant`, `food`, `accommodation`, `games`, `entertainment`, `clothes`, `tech`, `personal`, `furniture`, `home`, `health`, `transportation`, `utilities`, `other`. Flights, trains, rental cars and rides → `transportation`; hotels and Airbnb → `accommodation`; electronics → `tech`; clothes and shoes → `clothes`; household goods → `home`; medicine and doctors → `health`.
- `"service_period"`, only for travel. Flights: `{"start": "<first departure date>", "end": "<return date>", "why": "flight dates"}`; one-way: start and end are the flight date. Stays: `{"start": "<check-in date>", "end": "<last night, the day before check-out>", "why": "stay dates"}`. Leave it out for everything else.
- `"note"`: one line I'll see in Disciplan, e.g. `Amazon order 113-4567: Dyson V8 filter, shipped Dec 3`.

**Trips.** `tags` in Disciplan's last reply lists my trips and events with their dates. Add `"tag": "<name exactly as in tags>"` (one tag per transaction):
- Travel bookings for a trip, even when bought months before: flights, stays, trains, tours, travel insurance, visas. Use the trip whose dates cover the travel dates in the email, not the charge date.
- Spending during a trip of 45 days or less, when it happened on the trip: Plaid's `location` is in the trip's city or country, the charge is in a foreign currency, or the receipt says so. Leave out things at home that keep going while I'm away: rent, utilities, phone, subscriptions, insurance, transfers, card payments, and Amazon orders shipped home.
- For longer entries (more than 45 days, like a wedding), only tag purchases clearly for that event (a vendor, an outfit, the venue, travel to it), never by date alone.
- If a booking is for a trip that isn't in `tags` yet, propose it: `"tag": "japan2027", "tag_meta": {"start": "2027-03-18", "end": "2027-04-25", "tag_type": "trip"}`. Name it with the place and year, lowercase, no spaces, cover the whole trip, and use the same name for every booking of that trip. Check `tags` first so you don't create a second name for a trip that already exists.
- A trip purchase with no receipt gets `{"source": "trips", "confidence": "medium", "tag": "asia2027", "note": "Dinner in Kyoto during asia2027"}`. When a receipt matches too, put the `tag` in the same hints object.

**Shared costs.** If a receipt shows something I shared with Mark (a hotel or flights for both of us), add `"split_suggestion": {"person": "Mark", "share": 0.5, "why": "Hotel for both of us"}`.

Transactions with no receipt and no trip get no `hints`.

### 3. Build the JSON

Use Plaid's field names and values exactly as Plaid returns them, including the amount sign (positive = money out). Do not flip signs.

```json
{
  "token": "<TOKEN>",
  "window": {"start": "2026-12-01", "end": "2026-12-09"},
  "accounts": [
    {
      "account_id": "<Plaid account_id>",
      "institution": "Wells Fargo",
      "name": "Everyday Checking",
      "official_name": "...",
      "mask": "1234",
      "type": "depository",
      "subtype": "checking",
      "payment_type": "Wells Fargo Checking",
      "balances": {"current": 1234.56, "available": 1234.56, "limit": null, "as_of": "2026-12-09T15:00:00Z"},
      "transactions": [
        {
          "transaction_id": "<Plaid transaction_id>",
          "date": "2026-12-07",
          "authorized_date": "2026-12-06",
          "amount": 64.20,
          "name": "TRADER JOE S #236",
          "merchant_name": "Trader Joe's",
          "personal_finance_category": {"primary": "FOOD_AND_DRINK", "detailed": "FOOD_AND_DRINK_GROCERIES"},
          "payment_channel": "in store",
          "pending": false
        }
      ]
    }
  ]
}
```

- `token` is exactly `<TOKEN>`.
- `payment_type` is the Disciplan account name from setup. Disciplan links a new bank account the first time it sees it with a valid name. If you are unsure, leave `payment_type` out and Disciplan will list the account as not linked.
- `window` is the earliest start date you fetched from, and today.

- `hints` (from step 2b) goes inside the transaction, next to `pending`, e.g. `"hints": {"source": "gmail", "confidence": "high", "description": "Amazon - Dyson V8 filter", "category_id": "home", "note": "Amazon order 113-4567"}`.

When you resend a transaction, include its `hints` again if they still apply. Leaving `hints` out keeps the earlier ones; `"hints": {}` clears them.

**Corrections.** Disciplan always uses the latest email:
- If Plaid now shows a transaction you sent before with a different amount, date or name, send it again with the same `transaction_id` and the new values.
- If Plaid lists a transaction you sent as removed, or you sent one by mistake, put its id in that account's `removed` list, next to `transactions`: `"removed": ["<Plaid transaction_id>"]`.
- Leaving a transaction out of a later email does not remove it; only `removed` does.
Transactions I haven't reviewed yet are updated or dropped right away. Ones already in my ledger wait for me to approve the change in Disciplan.

### 4. Send it

Email it from my Gmail:
- To: `8e70a9e284a1705b967239e049a59b65@inbound.postmarkapp.com`
- Subject: `Disciplan bank feed <today's date as YYYY-MM-DD>`
- Body: only the JSON, nothing else. (Attaching it as `bank-feed.json` also works.)

If you can only create drafts, create the draft and tell me to open Gmail and press send. Never put the token anywhere except this email.

### 5. Read the reply

Disciplan replies within a minute or two, in the same thread. Check for it. Then tell me in a few lines:
- how many new transactions per account are waiting for review;
- how many got receipt details, which trips you tagged (and any new trip you proposed), and any receipt you found but couldn't match;
- any balance that is off;
- any corrections waiting for me to approve in Disciplan;
- anything listed under "Not synced" or "Not linked", and what to change next time (usually the `payment_type` name).

If the reply says the token is missing or wrong, stop and tell me. If no reply arrives within 5 minutes, tell me so I can let Mark know.

===== END =====
