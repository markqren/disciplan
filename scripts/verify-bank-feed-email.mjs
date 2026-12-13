// Checks the FEA-129E email parsing and reply text (supabase/functions/inbound-email/bank-feed-email.ts).
//   node scripts/verify-bank-feed-email.mjs      (Node 22.18+ runs the .ts directly)
import assert from "node:assert/strict";
import {
  BANK_FEED_SUBJECT, bankFeedMessageId, bankFeedReply, bankFeedReplyEmail, extractBankFeedPayload, senderEmail,
} from "../supabase/functions/inbound-email/bank-feed-email.ts";

const htmlToText = (html) => html.replace(/<\s*br\s*\/?>/gi, "\n").replace(/<\/\s*div\s*>/gi, "\n")
  .replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

const feed = {
  token: "dbf_x",
  accounts: [{ account_id: "a1", institution: "Wells Fargo", mask: "1234", payment_type: "Wells Fargo Checking",
    transactions: [{ transaction_id: "t1", date: "2026-12-07", amount: 12.5, name: "TRADER JOE'S #123 SAN FRANCISCO CA" }] }],
};
const json = JSON.stringify(feed, null, 2);

assert.ok(BANK_FEED_SUBJECT.test("Disciplan bank feed 2026-12-09"));
assert.ok(BANK_FEED_SUBJECT.test("Re: Disciplan Bank Feed"));
assert.ok(!BANK_FEED_SUBJECT.test("Disciplan insight"));

assert.equal(senderEmail({ FromFull: { Email: "Shilpa@Gmail.com" }, From: "x" }), "shilpa@gmail.com");
assert.equal(senderEmail({ From: "Shilpa K <shilpa@gmail.com>" }), "shilpa@gmail.com");
assert.equal(senderEmail({ From: "shilpa@gmail.com" }), "shilpa@gmail.com");
assert.equal(senderEmail({}), "");

assert.equal(bankFeedMessageId({ MessageID: "pm-1", Headers: [{ Name: "Message-ID", Value: "<abc@mail.gmail.com>" }] }), "<abc@mail.gmail.com>");
assert.equal(bankFeedMessageId({ MessageID: "pm-1", Headers: [] }), "pm-1");

// Plain body with a note and a fenced block.
assert.deepEqual(extractBankFeedPayload({ TextBody: "Hi Disciplan,\n\n```json\n" + json + "\n```\nThanks" }, htmlToText), feed);
// Hard-wrapped plain text (wrap inside a string).
const wrapped = JSON.stringify(feed).replace("SAN FRANCISCO", "SAN\nFRANCISCO");
assert.equal(extractBankFeedPayload({ TextBody: wrapped }, htmlToText).accounts[0].transactions[0].name,
  "TRADER JOE'S #123 SAN FRANCISCO CA");
// Gmail HTML only, one div per line, quotes as entities.
const html = json.split("\n").map((l) => `<div>${l.replace(/"/g, "&quot;").replace(/ /g, "&nbsp;")}</div>`).join("");
assert.deepEqual(extractBankFeedPayload({ TextBody: "", HtmlBody: html }, htmlToText), feed);
// Attachment wins, even with a useless body.
const b64 = Buffer.from(json).toString("base64");
assert.deepEqual(extractBankFeedPayload({ TextBody: "see attached {not json}",
  Attachments: [{ Name: "bank-feed.json", ContentType: "application/json", Content: b64 }] }, htmlToText), feed);
// JSON without accounts, or no JSON at all.
assert.equal(extractBankFeedPayload({ TextBody: '{"hello": 1}' }, htmlToText), null);
assert.equal(extractBankFeedPayload({ TextBody: "nothing here" }, htmlToText), null);

const staged = {
  status: "staged", ok: true, run_id: 42, known_sender: true, owner: "shilpa",
  linked_accounts: [{ account_id: "a1", mask: "1234", payment_type: "Wells Fargo Checking", profile: "wells_fargo", feed_start_date: "2026-11-09" }],
  accounts: [{ payment_type: "Wells Fargo Checking", mask: "1234", new: 3, auto_covered: 1, possible_duplicates: 1, updated: 0, unchanged: 0,
    waiting_import: 2, balance: { status: "mismatch", bank_equiv: 950, ledger: 900, unimported_impact: -50, gap: 100 } }],
  refused_accounts: [{ account_id: "x", mask: "9999", payment_type: "Chase Sapphire", reason: "This bank account is linked to someone else in Disciplan." }],
  unmapped_accounts: [],
  skipped: { pending: 2, before_feed_start: 0 },
  next_sync: { accounts: [{ payment_type: "Wells Fargo Checking", mask: "1234", fetch_from: "2026-12-02" }],
    account_labels: ["Chase United Club", "Wells Fargo Checking", "Wells Fargo Savings"],
    tags: [{ name: "asia2027", start_date: "2027-01-02", end_date: "2027-01-20", tag_type: "trip" }] },
};
const text = bankFeedReply(staged);
assert.match(text, /^Disciplan received the bank feed/);
assert.match(text, /Linked new bank account \(…1234\) to Wells Fargo Checking \(statement format wells_fargo\)/);
assert.match(text, /Wells Fargo Checking \(…1234\): 3 new transactions, 1 already in Disciplan, 1 possible duplicate to check; 2 waiting for review; balance is off by \$100\.00: bank \$950\.00, Disciplan \$850\.00/);
assert.match(text, /account \(…9999\) labeled "Chase Sapphire": This bank account is linked to someone else/);
assert.match(text, /Valid payment_type values: Chase United Club, Wells Fargo Checking, Wells Fargo Savings/);
assert.match(text, /Skipped 2 pending transactions/);
assert.match(text, /- Wells Fargo Checking \(…1234\): 2026-12-02/);
const facts = JSON.parse(text.split("\n---\n")[1]);
assert.deepEqual(facts.next_fetch_from, { "Wells Fargo Checking": "2026-12-02" });
assert.equal(facts.tags[0].name, "asia2027");
assert.ok(!text.includes("dbf_"), "reply never echoes a token");

const bad = bankFeedReply({ status: "rejected", known_sender: true, errors: ["token missing or wrong"] });
assert.match(bad, /did not accept/);
assert.match(bad, /- token missing or wrong/);
const invalid = bankFeedReply({ status: "invalid", errors: ["accounts[0].transactions[0]: date must be YYYY-MM-DD"],
  refused_accounts: [], account_labels: ["Wells Fargo Checking"] });
assert.match(invalid, /date must be YYYY-MM-DD/);
assert.match(invalid, /Valid payment_type values: Wells Fargo Checking/);

const corr = bankFeedReply({ status: "staged", accounts: [{ payment_type: "Chase United Club", new: 0, unchanged: 4,
  removed: 1, corrections: 2, removed_not_found: 1, waiting_import: 0, balance: { status: "ok", gap: 0 } }] });
assert.match(corr, /Chase United Club: 0 new transactions, 4 sent before, 1 removed before review, 2 corrections to transactions already in the ledger \(approve in Disciplan\), 1 removed ID not found;/);

const mail = bankFeedReplyEmail({ Subject: "Disciplan bank feed", Headers: [{ Name: "Message-ID", Value: "<abc@mail.gmail.com>" }] },
  "shilpa@gmail.com", "bot@disciplan.dev", "hi");
assert.equal(mail.Subject, "Re: Disciplan bank feed");
assert.deepEqual(mail.Headers, [{ Name: "In-Reply-To", Value: "<abc@mail.gmail.com>" }, { Name: "References", Value: "<abc@mail.gmail.com>" }]);
assert.equal(bankFeedReplyEmail({ Subject: "RE: Disciplan bank feed" }, "a", "b", "c").Subject, "RE: Disciplan bank feed");

console.log(text);
console.log("\nbank feed email checks passed");
