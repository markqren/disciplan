// splitwise-share (FEA-137): put a share someone sent me on Splitwise, with them as
// the payer.
//
// A split normally reaches Splitwise from the payer's side. When that push never
// happened, the member who owes can add it here from their own Splitwise connection.
// Everything comes from the saved share and its charge; the request only names the share.
//   POST { share_id }  →  { status: "ok", expense_id, existing? }
// Both members get a splitwise_expenses row marked imported (the payer's here, the
// caller's when they approve the share), so neither Splitwise sync brings it in again.
// It never writes to transactions.
// deno-lint-ignore-file no-explicit-any

import { openDb, signedInUser, splitwiseFor } from "./net.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const cents = (v: unknown) => Math.round((parseFloat(String(v)) || 0) * 100);
const money = (c: number) => (c / 100).toFixed(2);

// ── Same as splitwise-sync: scripts/verify-splitwise-share.mjs fails if they drift ──
const num = (v: any) => { const n = parseFloat(v || "0"); return isNaN(n) ? 0 : n; };
const shareFor = (e: any, uid: number) => Array.isArray(e.users) ? e.users.find((u: any) => (u.user_id ?? u.user?.id) === uid) || null : null;

export function contentHash(expense: any, uid: number): string {
  const me = shareFor(expense, uid);
  const canon = [
    expense.cost || "", (expense.date || "").slice(0, 10), (expense.description || "").trim(), expense.currency_code || "",
    me?.paid_share || "0", me?.owed_share || "0", expense.deleted_at ? "del" : "", expense.payment ? "pay" : "",
  ].join("|");
  let h = 5381;
  for (let i = 0; i < canon.length; i++) h = ((h << 5) + h + canon.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

// The payer is owed (paid - owed): a credit against the card charge they paid with.
export function payerCandidate(expense: any, uid: number) {
  const me = shareFor(expense, uid), paid = num(me?.paid_share), net = Math.round((paid - num(me?.owed_share)) * 100) / 100;
  const date = (expense.date || expense.created_at || "").slice(0, 10);
  return {
    role: "reimburse", date, description: `Reimbursed - ${(expense.description || "Splitwise expense").trim()}`, amount_usd: -net,
    category_id: null, payment_type: "Splitwise", tag: "", currency: expense.currency_code || "USD",
    service_start: date, service_end: date, match_amount: Math.round(paid * 100) / 100, match_date: date,
  };
}

const dayAfter = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

export async function pushShare(db: any, owner: string, shareId: number) {
  const one = async (q: any) => { const { data, error } = await q.limit(1); if (error) throw new Error(error.message); return data?.[0] || null; };
  const share = await one(db.from("pending_shared_txns").select("*").eq("id", shareId));
  if (!share || share.to_owner !== owner) return { code: 404, error: "That share was not sent to you" };
  if (share.status === "rejected") return { code: 409, error: "That share was rejected" };
  if (share.sw_expense_id) return { expense_id: share.sw_expense_id, existing: true };

  const charge = await one(db.from("transactions").select("id,owner,date,description,amount_usd,tags,transaction_group_id").eq("id", share.source_txn_id));
  if (!charge || charge.owner !== share.from_owner) return { code: 409, error: "The original charge is gone" };
  const cost = cents(charge.amount_usd), owed = cents(share.proposed_txn?.amount_usd);
  if (!(cost > 0) || !(owed > 0) || owed > cost) return { code: 409, error: "The share does not fit the charge" };

  const stamp = (id: number) => db.from("pending_shared_txns").update({ sw_expense_id: id }).eq("id", share.id);
  const known = await one(db.from("splitwise_expenses").select("expense_id").eq("owner", share.from_owner).eq("expense_txn_id", charge.id));
  if (known) { await stamp(known.expense_id); return { expense_id: known.expense_id, existing: true }; }

  const sw = await splitwiseFor(db, owner);
  if (!sw) return { code: 400, error: "Connect your Splitwise account first" };
  const payer = Number((await one(db.from("splitwise_accounts").select("sw_user_id").eq("owner", share.from_owner)))?.sw_user_id);
  const me = Number((await sw("get_current_user"))?.user?.id);
  if (!payer || !me || payer === me) return { code: 400, error: "Both of you need a connected Splitwise account" };

  // The group the payer last used with me, when the charge belongs to it (trip tag = group name).
  const map = await one(db.from("splitwise_friend_map").select("sw_group_id,sw_group_name").eq("owner", share.from_owner).eq("sw_user_id", me).not("sw_group_id", "is", null));
  const group = map && (charge.tags || []).includes(String(map.sw_group_name || "").toLowerCase()) ? Number(map.sw_group_id) : 0;

  // The mark in the notes finds an expense whose reply was lost, so a retry can't add it twice.
  const mark = `Disciplan #${charge.id}`;
  const near = await sw(`get_expenses?limit=200&dated_after=${dayAfter(charge.date, -2)}&dated_before=${dayAfter(charge.date, 2)}`);
  let expense = (near?.expenses || []).find((e: any) => !e.deleted_at && String(e.details || "").trim() === mark) || null;
  const existing = !!expense;
  if (!expense) {
    const form = new URLSearchParams({
      cost: money(cost), description: String(charge.description || "Expense").trim().slice(0, 250), date: charge.date,
      currency_code: "USD", group_id: String(group), details: mark,
      users__0__user_id: String(payer), users__0__paid_share: money(cost), users__0__owed_share: money(cost - owed),
      users__1__user_id: String(me), users__1__paid_share: "0.00", users__1__owed_share: money(owed),
    });
    const out = await sw("create_expense", form);
    if (out?.errors && Object.keys(out.errors).length) return { code: 502, error: "Splitwise rejected it: " + JSON.stringify(out.errors).slice(0, 200) };
    expense = out?.expenses?.[0];
    if (!expense?.id) return { code: 502, error: "Splitwise did not create it" };
  }

  const kids = charge.transaction_group_id
    ? (await db.from("transactions").select("id,description,amount_usd").eq("transaction_group_id", charge.transaction_group_id).eq("owner", share.from_owner).lt("amount_usd", 0)).data || [] : [];
  const reimb = kids.find((t: any) => /^Reimbursed - /i.test(t.description || "") && Math.abs(-cents(t.amount_usd) - owed) <= 1);
  const now = new Date().toISOString(), hash = contentHash(expense, payer);
  const { error } = await db.from("splitwise_expenses").upsert({
    expense_id: expense.id, owner: share.from_owner, household_id: share.household_id,
    sw_updated_at: expense.updated_at || now, sw_deleted_at: null, content_hash: hash, sync_status: "imported",
    raw: { expense, candidates: [payerCandidate(expense, payer)], current_user_id: payer, content_hash: hash, fetched_at: now },
    expense_txn_id: charge.id, reimburse_txn_id: reimb?.id ?? null, transaction_group_id: charge.transaction_group_id ?? null,
    first_imported_at: now, last_synced_at: now,
  }, { onConflict: "owner,expense_id" });
  await stamp(expense.id);
  return { expense_id: expense.id, ...(existing ? { existing } : {}), ...(error ? { warning: error.message } : {}) };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const uid = await signedInUser(req);
    if (!uid) return json({ error: "Not signed in" }, 401);
    const db = openDb();
    const { data } = await db.from("profiles").select("owner").eq("auth_uid", uid).limit(1);
    const owner = data?.[0]?.owner;
    if (!owner) return json({ error: "No household member for this sign-in" }, 403);
    const body = await req.json().catch(() => ({}));
    const id = Number(body?.share_id);
    if (!id) return json({ error: "Missing share_id" }, 400);
    const { code, ...out } = await pushShare(db, owner, id) as any;
    return code ? json(out, code) : json({ status: "ok", ...out });
  } catch (e) {
    console.error("splitwise-share:", e);
    return json({ error: String((e as Error).message || e) }, 502);
  }
});
