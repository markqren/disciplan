// What a utility charge covers: real descriptions from the ledger. Run: node scripts/verify-utility-periods.mjs
import fs from "node:fs"; import path from "node:path"; import vm from "node:vm"; import assert from "node:assert/strict"; import { fileURLToPath } from "node:url";
const js = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "js");
const ctx = { console, document: { getElementById: () => null, querySelector: () => null }, localStorage: { getItem: () => null, setItem() {}, removeItem() {}, length: 0 }, setTimeout: () => 0, fetch: async () => ({ ok: false }) };
ctx.window = ctx; vm.createContext(ctx); vm.runInContext("let state={};let currentOwner='mark';", ctx);
for (const f of ["constants.js", "helpers.js", "import-engine.js", "bank-feed.js"]) vm.runInContext(fs.readFileSync(path.join(js, f), "utf8"), ctx, { filename: f });
const trip = { start: "2026-12-10", end: "2026-12-27" };
const per = (text, date = "2026-12-23", c = {}, cat = "utilities") => { const s = ctx.getDefStart(cat, date, text, c); return s + ".." + ctx.getDefEnd(cat, s, text, c); };
const day = "2026-12-23..2026-12-23", month = "2026-12-01..2026-12-31";
let n = 0; const is = (got, want, name) => { assert.equal(got, want, name); n++; };

// Just the day
for (const d of ["United Inflight Wifi", "UNITED | United Internet", "Starlink - Inflight Wi-Fi", "Panasonic Avionics - In-Flight Wifi", "Tap Air Wifi", "Austro Internet - Wi-Fi", "Global Wifi Tocumen", "Steamboat Lockers", "UPS", "USPS Change", "Keysmith", "Boingo 24 hour pass"]) is(per(d), day, d);
is(per("Starlink Internet Service", "2026-12-23", { amount: 2.5 }), day, "cheap Starlink is a flight");
is(per("AUSTRO INTERNET | Austro Internet", "2026-12-23", { trip }), day, "bought on a trip, not a bill");
is(per("Some Cafe Net", "2026-12-23", { days: 1 }), day, "the categorizer's reading");
// A stated or known span
is(per("Saily eSIM", "2026-12-14", { trip }), "2026-12-14..2026-12-27", "eSIM: rest of the trip");
is(per("Airalo - eSIM Data Plan", "2026-12-02", { trip }), "2026-12-10..2026-12-27", "eSIM bought early: the trip");
is(per("Airalo - Indonesia (Aug 5 - 14)", "2026-08-01"), "2026-08-05..2026-08-14", "dates in the text");
is(per("Airalo Dec 28 - Jan 3", "2026-12-27"), "2026-12-28..2027-01-03", "dates across new year");
is(per("Saily 7 days"), "2026-12-23..2026-12-29", "length in the text");
is(per("Visible Mobile (2026-2027)", "2026-09-15"), "2026-09-15..2027-09-14", "a year"); is(per("Cloudflare Annual", "2026-04-09"), "2026-04-09..2027-04-08", "annual");
// Nothing to go on, or a bill: the month
for (const d of ["PG&E Electric (Dec 2026)", "PGANDE WEB ONLINE", "Astound Internet - Dec 2026", "Xfinity Internet (Dec 2026)", "AT&T Mobile", "Claude AI Subscription (Dec 2026)", "Spotify Premium", "Furbo Pet Camera", "Lemonade Pet Insurance", "Gmail + iCloud", "Airalo - eSIM Data Plan", "House Cleaning", ""]) is(per(d), month, d || "no text");
is(per("PG&E Electric", "2026-12-15", { trip, days: 1 }), month, "a home bill stays a month even on a trip"); is(per("Starlink", "2026-12-23", { amount: 120 }), month, "home Starlink");
is(per("Coursera", "2026-12-23", { trip, sub: true }), month, "a subscription stays a month on a trip"); is(per("Wifi Extender Plan", "2026-12-23", { sub: true }), month, "subscription flag wins");
is(per("Visible Mobile", "2026-12-23", { trip: { start: "2024-08-01", end: "2027-08-12" } }), month, "long-running tags are not trips");
// Other categories are untouched
is(per("In-flight Wifi", "2026-12-23", {}, "rent"), month, "rent"); is(per("7 days", "2026-12-23", {}, "groceries"), "2026-12-23..2026-12-29", "groceries"); is(per("x", "2026-12-23", {}, "restaurant"), day, "restaurant");
// Through the import: the AI's reading, then a trip tag that arrives with a hint
const c = { date: "2026-12-23", amount_usd: 9.81, _rawDescription: "AUSTRO INTERNET", _status: "pending", tag: "" };
ctx.applyAIResults([c], [{ i: 0, cat: "utilities", conf: "high", desc: "Austro Internet" }], []); is(c.service_days, 31, "before the tag");
ctx.rememberTagWindows([{ name: "patagonia", start_date: trip.start, end_date: trip.end }]);
c._hints = { tag: "patagonia", confidence: "medium" }; ctx.applyBankFeedHints([c], new Set(["patagonia"]), {}); is(`${c.service_start} ${c.service_days} ${c.daily_cost}`, "2026-12-23 1 9.81", "after the tag");
const h = { ...c, tag: "", _hints: { category_id: "utilities", confidence: "high", service_period: { start: "2026-12-20", end: "2026-12-24" }, tag: "patagonia" } }; ctx.applyBankFeedHints([h], new Set(["patagonia"]), {}); is(h.service_start + h.service_end, "2026-12-202026-12-24", "a hint's own dates win");
const a = { date: "2026-12-23", amount_usd: 5, _rawDescription: "NETCAFE", _status: "pending", tag: "" }; ctx.applyAIResults([a], [{ i: 0, cat: "utilities", conf: "high", desc: "Net Cafe", days: 1 }], []); is(a.service_days, 1, "AI days");
is(ctx.autoPeriodLabel("utilities", "2026-12-23", "United Wifi", {}), "(Auto: 1 day)", "label"); is(ctx.autoPeriodLabel("utilities", "2026-12-01", "PG&E", {}), "(Auto: full month)", "label month");
console.log(`${n} checks passed`);
