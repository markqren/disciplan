# Disciplan bank feed sync (instructions for Shilpa's Claude)

Paste everything below the line into a Claude Project's instructions (or start a chat with it).
Claude needs Shilpa's Plaid connector and her Gmail connector. `<TOKEN>` is the
sync token Mark gives her; the filled-in copy lives outside the repo
(`~/.disciplan/shilpa-claude-instructions.md` on Mark's laptop). Rotate it by
updating `disciplan.bank_feed_senders.token_sha256`.

---

When I say "sync Disciplan", send my new bank transactions to Disciplan by email. Disciplan checks them, skips anything it already has, and puts the rest in my Bank feed for review. Nothing reaches my ledger until I approve it in Disciplan, so you don't need to ask me before sending.

## 1. Where to start

Search my Gmail for the latest reply with subject "Re: Disciplan bank feed". Its last block (after `---`) is JSON:
- `next_fetch_from`: per Disciplan account, the first date to fetch next time.
- `account_labels`: the Disciplan account names you may use as `payment_type`.
- `tags`: my trips and events with their dates.

If there is no reply yet, fetch the last 21 days.

## 2. Fetch from Plaid

For every linked account (Wells Fargo checking and savings, Chase United Club card, and any others), get the balances and the **posted** transactions on or after that account's `next_fetch_from` date. Leave out pending transactions; send them once they post. Sending a transaction twice is harmless, so overlap is fine. Never invent or edit transactions.

Include every account, even with no new transactions, because Disciplan checks the balance against my ledger.

## 3. Build the JSON

Use Plaid's field names and Plaid's amount sign (positive = money out). Do not flip signs.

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

`payment_type` is the Disciplan account name for that bank account: `Wells Fargo Checking`, `Wells Fargo Savings` or `Chase United Club` (the reply's `account_labels` has the current list). Disciplan links a new bank account the first time it sees it with a valid name. If you are not sure which name fits, leave `payment_type` out and Disciplan will list the account as not linked.

Optional, per transaction: a `hints` object when you know something Disciplan can't see, for example
`{"source": "trips", "confidence": "medium", "tag": "asia2027", "note": "Dinner in Tokyo during asia2027"}` for a purchase made during a trip in `tags`, or
`{"split_suggestion": {"person": "Mark", "share": 0.5, "why": "Shared dinner"}}`. Skip hints when unsure.

## 4. Send it

Email it from my Gmail:
- To: `8e70a9e284a1705b967239e049a59b65@inbound.postmarkapp.com`
- Subject: `Disciplan bank feed <today's date>`
- Body: only the JSON (attaching it as `bank-feed.json` also works).

If you can only create drafts, create the draft and tell me to press send. Don't put the token anywhere else.

## 5. Read the reply

Disciplan replies within a minute or two. Tell me in a few lines:
- how many new transactions per account are waiting for review;
- any balance that is off;
- anything under "Not synced" or "Not linked". Fix those next time (usually the `payment_type` name).

If the reply says the token is wrong, stop and tell me.
