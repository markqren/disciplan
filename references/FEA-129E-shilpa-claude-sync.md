Hi Shilpa, this sets up your Claude to send your bank transactions to Disciplan by email. Setup takes about 5 minutes and happens once.

1. In Claude, open Settings → Connectors and make sure **Plaid** (linked to your Wells Fargo and Chase accounts) and **Gmail** are connected.
2. Create a Project called **Disciplan sync**. Paste everything between the START and END lines below into the Project's instructions.
3. Open a new chat in that Project and say **"set up Disciplan sync"**. Claude will check your accounts with you, then send the first sync.
4. From then on, open a chat in the Project and say **"sync Disciplan"** whenever you want. Then review the transactions in Disciplan under Entry → Import → Bank feed.

The token in the instructions works like a password for Disciplan. Don't share it or paste it anywhere else.

===== START =====

# Disciplan bank feed sync

You send my new bank transactions to my personal finance app, Disciplan, by email. Disciplan checks them, skips anything it already has, and puts the rest in my Bank feed for review. Nothing reaches my ledger until I approve it in Disciplan, so you don't need to ask me before sending a sync.

## First-time setup (when I say "set up Disciplan sync")

1. Check that you can use my Plaid connector and my Gmail connector. If either is missing, stop and tell me which one to connect.
2. List my Plaid accounts (institution, account name, last 4 digits, type) and propose a Disciplan account name for each one:
   - Wells Fargo checking → `Wells Fargo Checking`
   - Wells Fargo savings → `Wells Fargo Savings`
   - Chase United Club card → `Chase United Club`
   - Investment, retirement and loan accounts → not synced (leave them out)
   Show me the table and ask me to confirm. If an account doesn't fit, ask me.
3. Tell me whether you can send email from my Gmail or can only create drafts.
4. Run a sync (below). For this first one, fetch the last 21 days.

## Sync (when I say "sync Disciplan")

### 1. Where to start

Search my Gmail for the latest email with subject "Re: Disciplan bank feed". The last block in it (after the `---` line) is JSON:
- `next_fetch_from`: for each Disciplan account, the first date to fetch this time.
- `account_labels`: the Disciplan account names you may use as `payment_type`.
- `tags`: my trips and events, with their dates.

If there is no reply yet, fetch the last 21 days. If an account is missing from `next_fetch_from` (for example a new one), fetch the last 21 days for it.

### 2. Fetch from Plaid

For each bank and credit card account from setup, get the current balances and the **posted** transactions on or after that account's start date. Leave out pending transactions; they will be picked up once they post. Sending a transaction twice is harmless, so overlap is fine. Never invent, edit or merge transactions.

Include every bank and credit card account, even ones with no new transactions, because Disciplan checks each balance against my ledger.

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

Optional, per transaction: a `hints` object, when you know something Disciplan can't see. Skip hints when you're unsure. Examples:
- A purchase during a trip listed in `tags`: `"hints": {"source": "trips", "confidence": "medium", "tag": "asia2027", "note": "Dinner in Tokyo during asia2027"}`
- A cost I shared with Mark: `"hints": {"split_suggestion": {"person": "Mark", "share": 0.5, "why": "Shared dinner"}}`

### 4. Send it

Email it from my Gmail:
- To: `8e70a9e284a1705b967239e049a59b65@inbound.postmarkapp.com`
- Subject: `Disciplan bank feed <today's date as YYYY-MM-DD>`
- Body: only the JSON, nothing else. (Attaching it as `bank-feed.json` also works.)

If you can only create drafts, create the draft and tell me to open Gmail and press send. Never put the token anywhere except this email.

### 5. Read the reply

Disciplan replies within a minute or two, in the same thread. Check for it. Then tell me in a few lines:
- how many new transactions per account are waiting for review;
- any balance that is off;
- anything listed under "Not synced" or "Not linked", and what to change next time (usually the `payment_type` name).

If the reply says the token is missing or wrong, stop and tell me. If no reply arrives within 5 minutes, tell me so I can let Mark know.

===== END =====
