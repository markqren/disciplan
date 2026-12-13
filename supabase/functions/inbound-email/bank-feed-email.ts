// FEA-129E: bank feed by email. A household member's Claude (no Supabase access)
// emails the ingest_bank_feed payload plus a token with subject "Disciplan bank feed".
// index.ts hands the Postmark payload here, calls bank_feed_email_receive, and
// replies with bankFeedReply. Pure functions only, so node can test them.

export const BANK_FEED_SUBJECT = /disciplan bank feed/i;

type PostmarkHeader = { Name: string; Value: string };
type PostmarkAttachment = { Name?: string; Content?: string; ContentType?: string };

export function senderEmail(payload: any): string {
  const full = payload?.FromFull?.Email;
  if (typeof full === "string" && full.includes("@")) return full.trim().toLowerCase();
  const from = String(payload?.From || "");
  const m = from.match(/<([^>]+@[^>]+)>/) || from.match(/([^\s<>"]+@[^\s<>"]+)/);
  return m ? m[1].trim().toLowerCase() : "";
}

export function headerValue(payload: any, name: string): string {
  const headers: PostmarkHeader[] = Array.isArray(payload?.Headers) ? payload.Headers : [];
  const h = headers.find((x) => x?.Name?.toLowerCase() === name.toLowerCase());
  return h?.Value || "";
}

// The email's own Message-ID survives Postmark retries; Postmark's MessageID is the fallback.
export function bankFeedMessageId(payload: any): string {
  return headerValue(payload, "Message-ID") || payload?.MessageID || "";
}

function decodeBase64(b64: string): string {
  const bin = atob(b64.replace(/\s+/g, ""));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

function parseCandidate(text: string): any | null {
  const unfenced = text.replace(/```(?:json)?/gi, "");
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  const body = unfenced.slice(start, end + 1);
  // Mail clients may hard-wrap long lines (usually at a space they drop); a wrap
  // inside a string breaks JSON.parse.
  for (const variant of [body, body.replace(/\r?\n/g, " "), body.replace(/\r?\n/g, "")]) {
    try {
      const obj = JSON.parse(variant);
      if (obj && typeof obj === "object" && Array.isArray(obj.accounts)) return obj;
    } catch { /* next variant */ }
  }
  return null;
}

// Finds the payload in a .json attachment, the plain-text body, or the HTML body.
export function extractBankFeedPayload(payload: any, htmlToText: (html: string) => string): any | null {
  const texts: string[] = [];
  const atts: PostmarkAttachment[] = Array.isArray(payload?.Attachments) ? payload.Attachments : [];
  for (const a of atts) {
    if (!a?.Content) continue;
    if (/json|text\/plain/i.test(a.ContentType || "") || /\.(json|txt)$/i.test(a.Name || "")) {
      try { texts.push(decodeBase64(a.Content)); } catch { /* not base64 */ }
    }
  }
  if (payload?.TextBody) texts.push(String(payload.TextBody));
  if (payload?.HtmlBody) texts.push(htmlToText(String(payload.HtmlBody)));
  for (const t of texts) {
    const obj = parseCandidate(t);
    if (obj) return obj;
  }
  return null;
}

const money = (n: unknown) => {
  const v = Number(n);
  return Number.isFinite(v) ? (v < 0 ? "-$" : "$") + Math.abs(v).toFixed(2) : "?";
};
const maskOf = (x: any) => (x?.mask ? ` (…${x.mask})` : "");
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function balanceLine(b: any): string {
  if (!b || b.status === "no_balance") return "no balance in the payload, so no balance check";
  if (b.status === "ok") return `balance matches Disciplan (${money(b.bank_equiv)})`;
  const disciplan = Number(b.ledger || 0) + Number(b.unimported_impact || 0);
  return `balance is off by ${money(b.gap)}: bank ${money(b.bank_equiv)}, Disciplan ${money(disciplan)} counting rows still waiting for review`;
}

// Plain-text reply for the sender's Claude to read: what landed, what didn't and
// why, and where to start the next fetch. Ends with the same facts as JSON.
export function bankFeedReply(result: any): string {
  const lines: string[] = [];
  const errors: string[] = Array.isArray(result?.errors) ? result.errors : [];
  const labels: string[] = Array.isArray(result?.account_labels) ? result.account_labels
    : Array.isArray(result?.next_sync?.account_labels) ? result.next_sync.account_labels : [];

  if (result?.status === "staged") {
    lines.push("Disciplan received the bank feed. New transactions are waiting for review in Disciplan's bank feed.");
  } else {
    lines.push("Disciplan did not accept this bank feed email. Nothing was imported.");
    for (const e of errors) lines.push(`- ${e}`);
  }

  for (const a of result?.linked_accounts || []) {
    lines.push("", `Linked new bank account${maskOf(a)} to ${a.payment_type} (statement format ${a.profile}). ` +
      `Its feed starts ${a.feed_start_date}; earlier transactions are skipped.`);
  }

  const accts = result?.accounts || [];
  if (accts.length) lines.push("");
  for (const a of accts) {
    const parts = [`${plural(a.new || 0, "new transaction")}`];
    if (a.auto_covered) parts.push(`${a.auto_covered} already in Disciplan`);
    if (a.possible_duplicates) parts.push(`${plural(a.possible_duplicates, "possible duplicate")} to check`);
    if (a.updated) parts.push(`${a.updated} updated`);
    if (a.unchanged) parts.push(`${a.unchanged} sent before`);
    if (a.removed) parts.push(`${a.removed} removed before review`);
    if (a.corrections) parts.push(`${plural(a.corrections, "correction")} to transactions already in the ledger (approve in Disciplan)`);
    if (a.removed_not_found) parts.push(`${plural(a.removed_not_found, "removed ID")} not found`);
    lines.push(`${a.payment_type}${maskOf(a)}: ${parts.join(", ")}; ${a.waiting_import || 0} waiting for review; ${balanceLine(a.balance)}.`);
  }

  const refused = result?.refused_accounts || [];
  if (refused.length) {
    lines.push("", "Not synced:");
    for (const r of refused) lines.push(`- account${maskOf(r)}${r.payment_type ? ` labeled "${r.payment_type}"` : ""}: ${r.reason}`);
  }
  const unmapped = result?.unmapped_accounts || [];
  if (unmapped.length) {
    lines.push("", "Not linked to a Disciplan account yet (add payment_type to link them):");
    for (const u of unmapped) lines.push(`- ${u.institution || ""} ${u.name || ""}${maskOf(u)}`.replace(/\s+/g, " "));
  }
  if ((refused.length || unmapped.length || result?.status === "invalid") && labels.length) {
    lines.push(`Valid payment_type values: ${labels.join(", ")}`);
  }

  const sk = result?.skipped || {};
  if (sk.pending || sk.before_feed_start) {
    lines.push("", `Skipped ${plural(sk.pending || 0, "pending transaction")} (send them again once posted) and ` +
      `${sk.before_feed_start || 0} dated before the feed start.`);
  }

  const next = result?.next_sync?.accounts || [];
  if (next.length) {
    lines.push("", "Next sync: fetch posted transactions on or after these dates:");
    for (const n of next) lines.push(`- ${n.payment_type}${maskOf(n)}: ${n.fetch_from}`);
  }

  const facts = {
    status: result?.status,
    run_id: result?.run_id ?? null,
    next_fetch_from: Object.fromEntries(next.map((n: any) => [n.payment_type, n.fetch_from])),
    account_labels: labels,
    tags: result?.next_sync?.tags || [],
  };
  lines.push("", "---", JSON.stringify(facts, null, 1));
  return lines.join("\n");
}

// Postmark send body for the reply, threaded under the original email.
export function bankFeedReplyEmail(payload: any, to: string, from: string, text: string) {
  const msgId = headerValue(payload, "Message-ID");
  const subject = String(payload?.Subject || "Disciplan bank feed");
  const headers = msgId ? [{ Name: "In-Reply-To", Value: msgId }, { Name: "References", Value: msgId }] : [];
  return {
    From: from,
    To: to,
    Subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`,
    TextBody: text,
    Headers: headers,
    MessageStream: "outbound",
  };
}
