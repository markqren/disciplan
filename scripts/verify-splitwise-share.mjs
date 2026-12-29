// Runs the real splitwise-share function against an in-memory database and a fake
// Splitwise. Run: node --experimental-strip-types --no-warnings scripts/verify-splitwise-share.mjs
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "supabase/functions");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sw-share-"));
fs.copyFileSync(path.join(root, "splitwise-share/index.ts"), path.join(tmp, "index.ts"));
fs.writeFileSync(path.join(tmp, "net.ts"), `const g: any = globalThis; export const openDb = () => g.__db; export const signedInUser = async (r: Request) => r.headers.get("Authorization"); export const splitwiseFor = async (_: any, o: string) => g.__sw(o);`);
const sync = fs.readFileSync(path.join(root, "splitwise-sync/index.ts"), "utf8");
const cut = (a, b) => sync.slice(sync.indexOf(a), sync.indexOf(b));
fs.writeFileSync(path.join(tmp, "sync.ts"), `type SWExpense = any; type SWUserShare = any;\n` + cut("function shareFor(", "function rawSnapshot(") + `\nexport { contentHash, mapExpenseToCandidates };`);
let handler; globalThis.Deno = { serve: f => { handler = f; } };
const fn = await import(pathToFileURL(path.join(tmp, "index.ts")).href), old = await import(pathToFileURL(path.join(tmp, "sync.ts")).href);

let db, sw;
function reset(o = {}) {
  db = { pending_shared_txns: [{ id: 86, household_id: 1, from_owner: "shilpa", to_owner: "mark", status: "pending", source_txn_id: 17576, sw_expense_id: null, proposed_txn: { amount_usd: 5.6 } }],
    transactions: [{ id: 17576, owner: "shilpa", date: "2026-12-14", description: "Restaurant - Barra", amount_usd: 11.2, tags: ["patagonia"], transaction_group_id: 17576 }, { id: 17634, owner: "shilpa", description: "Reimbursed - Restaurant - Barra - Mark", amount_usd: -5.6, transaction_group_id: 17576 }],
    splitwise_accounts: [{ owner: "shilpa", sw_user_id: 58 }], splitwise_friend_map: [{ owner: "shilpa", sw_user_id: 46, sw_group_id: 992, sw_group_name: "patagonia" }, { owner: "shilpa", sw_user_id: 58, sw_group_id: null }],
    splitwise_expenses: [], profiles: [{ auth_uid: "u-mark", owner: "mark" }, { auth_uid: "u-shilpa", owner: "shilpa" }] };
  sw = { made: [], lose: false, ...o };
}
globalThis.__db = { from: t => {
  const f = []; let patch = null, up = null, lim = 1e9;
  const run = () => { if (up) { db[t].push(up); return { data: null, error: null }; } const hit = db[t].filter(r => f.every(x => x(r))); if (patch) hit.forEach(r => Object.assign(r, patch)); return { data: hit.slice(0, lim).map(r => ({ ...r })), error: null }; };
  const q = { select: () => q, limit: n => (lim = n, q), update: p => (patch = p, q), upsert: r => (up = r, q), eq: (k, v) => (f.push(r => r[k] === v), q), lt: (k, v) => (f.push(r => r[k] < v), q), not: (k) => (f.push(r => r[k] != null), q), then: (a, b) => Promise.resolve(run()).then(a, b) };
  return q; } };
globalThis.__sw = owner => owner !== "mark" ? null : async (p, form) => {
  if (p === "get_current_user") return { user: { id: 46 } };
  if (p.startsWith("get_expenses")) return { expenses: sw.made };
  if (sw.reject) return { errors: { base: ["nope"] } };
  const b = Object.fromEntries(form), e = { id: 7000 + sw.made.length, cost: b.cost, date: b.date + "T08:00:00Z", description: b.description, details: b.details, currency_code: b.currency_code, group_id: Number(b.group_id), users: [0, 1].map(i => ({ user_id: Number(b[`users__${i}__user_id`]), paid_share: b[`users__${i}__paid_share`], owed_share: b[`users__${i}__owed_share`] })) };
  sw.made.push(e); if (sw.lose) { sw.lose = false; throw new Error("connection lost"); } return { expenses: [e] };
};
const post = async (id, who = "u-mark") => { const r = await handler(new Request("http://x", { method: "POST", headers: who ? { Authorization: who } : {}, body: JSON.stringify({ share_id: id }) })); return [r.status, await r.json()]; };
const quiet = console.error; console.error = () => {};
let n = 0; const test = async (name, f) => { reset(); await f(); n++; console.log("  ok  " + name); };

await test("adds the expense with the sender as payer, in the trip group, and marks it imported for them", async () => {
  const [st, b] = await post(86); assert.equal(st, 200); const e = sw.made[0];
  assert.deepEqual(e.users, [{ user_id: 58, paid_share: "11.20", owed_share: "5.60" }, { user_id: 46, paid_share: "0.00", owed_share: "5.60" }]);
  assert.equal(e.group_id, 992); assert.equal(e.date.slice(0, 10), "2026-12-14"); assert.equal(db.pending_shared_txns[0].sw_expense_id, b.expense_id);
  const r = db.splitwise_expenses[0]; assert.deepEqual([r.owner, r.sync_status, r.expense_txn_id, r.reimburse_txn_id, r.transaction_group_id], ["shilpa", "imported", 17576, 17634, 17576]);
});
await test("its bookkeeping matches splitwise-sync exactly, so her next sync sees no change", async () => {
  await post(86); const e = sw.made[0], r = db.splitwise_expenses[0];
  assert.equal(r.content_hash, old.contentHash(e, 58)); assert.deepEqual(r.raw.candidates, old.mapExpenseToCandidates(e, 58));
});
await test("odd cents: the shares always add up to the cost", async () => {
  db.transactions[0].amount_usd = 6.99; db.pending_shared_txns[0].proposed_txn.amount_usd = 3.5; await post(86);
  assert.deepEqual(sw.made[0].users.map(u => u.owed_share), ["3.49", "3.50"]);
});
await test("repeating it, or retrying after a lost reply, never adds a second expense", async () => {
  sw.lose = true; assert.equal((await post(86))[0], 502); const [, b] = await post(86); assert.equal(b.existing, true); await post(86);
  assert.equal(sw.made.length, 1); assert.equal(db.splitwise_expenses.length, 1);
  db.pending_shared_txns[0].sw_expense_id = null; await post(86); assert.equal(sw.made.length, 1);
});
await test("a charge outside the trip is added without the group", async () => { db.transactions[0].tags = []; await post(86); assert.equal(sw.made[0].group_id, 0); });
await test("refuses strangers, the sender, rejected shares, bad amounts and Splitwise errors", async () => {
  assert.equal((await post(86, null))[0], 401); assert.equal((await post(86, "u-x"))[0], 403); assert.equal((await post(86, "u-shilpa"))[0], 404); assert.equal((await post(1))[0], 404);
  db.pending_shared_txns[0].proposed_txn.amount_usd = 99; assert.equal((await post(86))[0], 409);
  reset(); db.pending_shared_txns[0].status = "rejected"; assert.equal((await post(86))[0], 409);
  reset({ reject: true }); assert.equal((await post(86))[0], 502); assert.equal(sw.made.length + db.splitwise_expenses.length, 0); assert.equal(db.pending_shared_txns[0].sw_expense_id, null);
});
console.error = quiet; fs.rmSync(tmp, { recursive: true }); console.log(`\n${n} checks passed`);
