// Runs the real split code (js/split-queue.js, reimburse-form.js, linking.js and
// commitImport) against an in-memory database, and cuts the connection after every
// possible request to prove an interrupted import can be finished without losing or
// repeating a split. Run: node scripts/verify-split-queue.mjs
import fs from "node:fs"; import path from "node:path"; import vm from "node:vm"; import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = f => fs.readFileSync(path.join(root, "js", f), "utf8");
class Closed extends Error {}

function world() {
  const db = { transactions: [], pending_shared_txns: [], splitwise_expenses: [], splitwise_friend_map: [], bank_feed_txns: [], tags: [], cashback_redemptions: [] };
  const w = { db, calls: 0, cutAt: Infinity, cutAfter: false, dead: false, swDown: false, swCreated: [], store: {}, seq: 100 };
  const gate = async fn => { // cutAfter: the server did the work, the page never heard back
    if (w.dead) return new Promise(() => {});
    if (++w.calls === w.cutAt) { w.dead = true; if (w.cutAfter) fn(); w.onDead(); return new Promise(() => {}); }
    return fn();
  };
  const match = (row, k, v) => {
    const i = v.indexOf("."), op = v.slice(0, i), x = decodeURIComponent(v.slice(i + 1)), c = row[k];
    if (op === "eq") return String(c) === x; if (op === "is") return c == null; if (op === "lt") return Number(c) < Number(x);
    if (op === "gt") return Number(c) > Number(x); if (op === "in") return x.slice(1, -1).split(",").includes(String(c));
    if (op === "gte" || op === "lte" || op === "ilike") return false;
    throw new Error("op " + v);
  };
  const sb = (p, o = {}) => gate(() => {
    const [t, qs = ""] = p.split("?"), table = db[t]; if (!table) throw new Error("table " + t);
    const f = qs.split("&").filter(Boolean).map(x => { const i = x.indexOf("="); return [x.slice(0, i), x.slice(i + 1)]; }).filter(([k]) => !["select", "limit", "order"].includes(k));
    const m = (o.method || "GET");
    if (m === "POST") { const b = JSON.parse(o.body), out = [].concat(b).map(r => { const n = { id: ++w.seq, transaction_group_id: null, owner: "shilpa", ...r }; if (t === "pending_shared_txns") n.sw_expense_id = null; table.push(n); return { ...n }; }); return out; }
    const hits = table.filter(r => f.every(([k, v]) => match(r, k, v)));
    if (m === "PATCH") { hits.forEach(r => Object.assign(r, JSON.parse(o.body))); return hits.map(r => ({ ...r })); }
    if (m === "DELETE") { db[t] = table.filter(r => !hits.includes(r)); return []; }
    return hits.map(r => ({ ...r }));
  });
  const el = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => "" : k in t ? t[k] : el(), set: (t, k, v) => (t[k] = v, true), apply: () => undefined });
  const ls = { getItem: k => k in w.store ? w.store[k] : null, setItem: (k, v) => { w.store[k] = String(v); }, removeItem: k => { delete w.store[k]; }, key: i => Object.keys(w.store)[i], get length() { return Object.keys(w.store).length; } };
  w.boot = () => {
    const ctx = { console: { log() {}, warn() {}, error() {} }, localStorage: ls, setTimeout: () => 0, clearTimeout() {}, Promise, JSON, Math, Date, Map, Set, Object, Array, String, Number, Error, encodeURIComponent, parseFloat, parseInt, isNaN, RegExp, navigator: {}, alert() {},
      document: { getElementById: () => null, querySelector: () => null, createElement: el, body: el() }, SB_URL: "", SB_KEY: "", CACHE_PREFIX: "dc_v2_" };
    ctx.window = ctx; vm.createContext(ctx);
    vm.runInContext(`let state={txnCount:0};let currentOwner="shilpa",currentHousehold=1,currentSession=null;let householdMembers=[{owner:"mark",display_name:"Mark"},{owner:"shilpa",display_name:"Shilpa"}];`, ctx);
    for (const f of ["helpers.js", "linking.js", "reimburse-form.js", "split-queue.js", "import-engine.js", "import-review.js"]) vm.runInContext(src(f), ctx, { filename: f });
    ctx.__sb = sb;
    ctx.__sw = p => gate(() => { if (w.swDown) throw new Error("Splitwise is down"); const id = 9000 + w.swCreated.length; w.swCreated.push(p); db.splitwise_expenses.push({ expense_id: id, expense_txn_id: p.expense_txn_id, reimburse_txn_id: p.reimburse_txn_id, owner: "shilpa" }); return { expense_id: id }; });
    vm.runInContext(`sb=__sb;swCreateExpense=__sw;getSwFriendMap=async()=>({sw_user_id:1,sw_group_id:2});ensureTagExists=async()=>{};checkUnfinishedSplits=async()=>{};document.getElementById=()=>({});writeOwnerQS=()=>"";ownerQS=()=>"";normalizeCandidateServicePeriod=()=>{};showUndo=()=>{};importSubFields=()=>({});`.replace(/(^|;)(\w+)=/g, "$1globalThis.$2=").replace("globalThis.document", "document"), ctx);
    return ctx;
  };
  // Run fn until it ends or the page "closes".
  w.run = fn => new Promise((res, rej) => { w.onDead = () => setImmediate(() => res("closed")); fn().then(r => res(r), rej); });
  w.reopen = () => { w.dead = false; w.cutAt = Infinity; return w.boot(); };
  return w;
}
const cand = (d, a, o = {}) => ({ _status: "approved", date: "2026-12-14", service_start: "2026-12-14", service_end: "2026-12-14", description: d, category_id: "restaurant", original_amount: a, currency: "USD", fx_rate: 1, amount_usd: a, payment_type: "Card", tag: "patagonia", _reimburse: { person: "Mark", ratio: 0.5, paymentType: "Splitwise", note: "", credit: "", pushSw: true }, ...o });
const batch = () => [cand("Uber", 4.4), cand("Uber", 4.4), cand("Don Julio", 180.94), cand("Not shared", 584.83, { _reimburse: null })];

function check(w, label) {
  const t = w.db.transactions, charges = t.filter(r => r.amount_usd > 0 && r.description !== "Not shared");
  assert.equal(t.filter(r => r.amount_usd > 0).length, 4, label + ": charges");
  assert.equal(t.filter(r => r.amount_usd < 0).length, 3, label + ": one reimbursement per split");
  assert.equal(w.swCreated.length, 3, label + ": one Splitwise expense per split");
  assert.equal(w.db.pending_shared_txns.length, 3, label + ": one share per split");
  for (const c of charges) {
    const re = t.filter(r => r.amount_usd < 0 && r.transaction_group_id && r.transaction_group_id === t.find(x => x.id === c.id).transaction_group_id);
    assert.equal(re.length, 1, label + ": reimbursement grouped with its charge");
    assert.equal(re[0].import_batch, c.import_batch, label + ": undo covers it");
    const sh = w.db.pending_shared_txns.filter(s => s.source_txn_id === c.id);
    assert.equal(sh.length, 1, label); assert.ok(sh[0].sw_expense_id, label + ": share carries the Splitwise id");
  }
  assert.equal(w.store.dc_split_queue, undefined, label + ": queue empty");
}
let n = 0; const test = async (name, fn) => { await fn(); n++; console.log("  ok  " + name); };

await test("an uninterrupted import splits everything and leaves no queue", async () => {
  const w = world(), c = w.boot(), seen = [];
  const s = await w.run(() => c.commitImport(batch(), { onProgress: (i, m) => seen.push(i + "/" + m) }));
  check(w, "clean"); assert.equal(s.swResults.length, 3); assert.equal(s.swFails.length, 0); assert.equal(s.count, 7); assert.deepEqual(seen, ["1/3", "2/3", "3/3"]);
});
await test("closing the page after any request, then finishing, gives the same result", async () => {
  const probe = world(); await probe.run(() => probe.boot().commitImport(batch(), {}));
  let cuts = 0;
  for (const cutAfter of [false, true]) for (let k = 1; k <= probe.calls; k++) {
    const w = world(); w.cutAt = k; w.cutAfter = cutAfter;
    await w.run(() => w.boot().commitImport(batch(), {}));
    if (!w.db.transactions.length) continue; // closed before the charges were saved
    const c = w.reopen(), label = `cut ${cutAfter ? "after" : "before"} request ${k}`;
    if (!w.store.dc_split_queue && w.swCreated.length < 3) { assert.ok(cutAfter && k === 1, label + " lost the queue"); continue; }
    await w.run(() => c.runQueuedSplits(c.mySplitQueue(), { resumed: true }));
    check(w, label); cuts++;
  }
  assert.ok(cuts > 20); console.log(`        (${cuts} cut points)`);
});
await test("a Splitwise failure keeps the split for a retry, and the retry only pushes", async () => {
  const w = world(), c = w.boot(); w.swDown = true;
  const s = await w.run(() => c.commitImport(batch(), {}));
  assert.equal(s.swFails.length, 3); assert.equal(c.mySplitQueue().length, 3); assert.match(c.mySplitQueue()[0].error, /down/);
  w.swDown = false; await w.run(() => c.runQueuedSplits(c.mySplitQueue(), { resumed: true })); check(w, "retry");
});
await test("bank rows are marked right after the charges, before the first split", async () => {
  const w = world(), c = w.boot(); let at = null;
  await w.run(() => c.commitImport(batch(), { onInserted: async s => { at = { sw: w.swCreated.length, n: s.inserted.length, st: s.imported.map(x => x._status).join() }; } }));
  assert.deepEqual(at, { sw: 0, n: 4, st: "committed,committed,committed,committed" });
});
await test("splitting saved rows again leaves finished ones alone and completes a half-done one", async () => {
  const w = world(), c = w.boot(); await w.run(() => c.commitImport(batch(), {}));
  w.db.splitwise_expenses.pop(); w.swCreated.pop(); w.db.pending_shared_txns[2].sw_expense_id = null; // like Barra Pre Embarque on Dec 25
  const spec = { person: "Mark", ratio: 0.5, paymentType: "Splitwise", pushSw: true };
  const items = w.db.transactions.filter(r => r.amount_usd > 0 && r.description !== "Not shared").map(t => c.splitQueueItem({ ...t }, spec, null));
  c.queueSplits(items); const r = await w.run(() => c.runQueuedSplits(items, { resumed: true }));
  assert.deepEqual(Array.from(r, x => !!x.already), [true, true, false]); check(w, "again");
});
await test("a deleted charge is dropped from the queue; undo and other members' splits are respected", async () => {
  const w = world(), c = w.boot(); w.swDown = true; await w.run(() => c.commitImport(batch(), {}));
  const q = JSON.parse(w.store.dc_split_queue); q.push({ ...q[0], id: "1", owner: "mark", batchId: "other" }); w.store.dc_split_queue = JSON.stringify(q);
  const gone = c.mySplitQueue()[0]; w.db.transactions = w.db.transactions.filter(t => String(t.id) !== gone.id);
  const r = await w.run(() => c.runQueuedSplits([gone], { resumed: true })); assert.equal(r[0].gone, true); assert.equal(c.mySplitQueue().length, 2);
  await w.run(() => c.undoImportBatchTxns(gone.batchId)); assert.equal(c.mySplitQueue().length, 0); assert.equal(c.loadSplitQueue().length, 1);
});
// Dec 14: Mark imported Shilpa's bank feed from his own login. Her splits with "Mark" matched
// the login, so no share reached him, and Splitwise recorded him as the payer.
await test("splits made in another member's ledger go to the right person, with no push from the wrong payer", async () => {
  const w = world(), c = w.boot(); let refreshed = 0;
  vm.runInContext('currentOwner="mark";function writeOwner(){return "shilpa"}function canWriteOwner(){return true}', c);
  c.checkPendingSharedTxns = async () => { refreshed++; };
  assert.equal(c.defaultSplitPerson(), "Mark");
  await w.run(() => c.commitImport(batch(), {}));
  const sh = w.db.pending_shared_txns; assert.equal(sh.length, 3);
  for (const s of sh) { assert.equal(s.from_owner, "shilpa"); assert.equal(s.to_owner, "mark"); assert.equal(s.proposed_txn.owner, "mark"); assert.ok(s.sw_expense_id == null); }
  assert.ok(w.db.transactions.filter(t => t.amount_usd < 0).every(t => t.owner === "shilpa"));
  assert.equal(w.swCreated.length, 0); assert.equal(refreshed, 1); assert.equal(w.store.dc_split_queue, undefined);
});
await test("a row opened in the combined view is split for its owner; an outside friend is refused, not misrecorded", async () => {
  const w = world(), c = w.boot(); vm.runInContext('currentOwner="mark";function writeOwner(){return "mark"}function canWriteOwner(){return true}', c); c.checkPendingSharedTxns = async () => {};
  const mk = (id, owner) => { const t = { id, owner, date: "2026-12-14", description: "Dinner " + id, category_id: "restaurant", amount_usd: 40, tags: [], transaction_group_id: null }; w.db.transactions.push({ ...t }); return t; };
  const go = (t, person) => w.run(() => c.applyStagedReimbursement(t, { person, ratio: 0.5, paymentType: "Splitwise", pushSw: true }, null));
  const a = await go(mk(1, "shilpa"), "Mark"); assert.equal(a.handoff, true); assert.equal(w.db.pending_shared_txns[0].from_owner, "shilpa"); assert.equal(w.db.pending_shared_txns[0].to_owner, "mark");
  const b = await go(mk(2, "shilpa"), "Cleona"); assert.match(b.swError, /Shil.*paid this/); assert.equal(w.swCreated.length, 0);
  const d = await go(mk(3, "mark"), "Shilpa"); assert.ok(d.swExpenseId); assert.equal(w.db.pending_shared_txns[1].to_owner, "shilpa"); assert.equal(w.swCreated.length, 1);
});
console.log(`\n${n} checks passed`);
