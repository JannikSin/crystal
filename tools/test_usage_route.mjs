// Self-check for the /usage route (zephyr, 2026-12-05): the apps post one day's counts keyless,
// the Worker rebuilds the row from numbers and cleaned labels only, a resend overwrites, and
// only the laptop reads it back. An in-memory KV stands in for STORE.
//
//     node tools/test_usage_route.mjs
import assert from "node:assert/strict";

const { default: worker } = await import("../worker/src/index.js");
const { cleanLabel } = await import("../worker/src/usage.js");

const kv = new Map();
const STORE = {
  async get(k) { const v = kv.get(k); return v === undefined ? null : v; },
  async put(k, v) { kv.set(k, v); },
  async delete(k) { kv.delete(k); },
  async list({ prefix }) { return { keys: [...kv.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }; },
};
const env = { STORE, BRIEF_KEY: "laptop-test-key", PHONE_KEY: "phone-test-key" };
const W = "https://crystal-brief.example";
const OPEN = { origin: "https://janniksin.github.io", "content-type": "text/plain" };
const today = new Date().toISOString().slice(0, 10);

async function call(method, path, body, headers) {
  const r = await worker.fetch(new Request(W + path, { method, headers, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) }), env);
  return { status: r.status, body: await r.json() };
}
const day = (over = {}) => ({ v: 1, app: "anvil", date: today, dev: "abc123def456", opens: 3, secs: 640, pos: 2,
  h: { 6: 2, 19: 1, 99: 4 }, b: { log: [5, 2, 2], "tab:gym": [2, 2, 1] }, e: { "set-logged": 5 }, r: { gym: 2 }, seen: ["log", "file", "clock"], ...over });

// ---------- a keyless post from the apps' origin is stored, rebuilt field by field ----------
let r = await call("POST", "/usage", day(), OPEN);
assert.deepEqual([r.status, r.body.ok], [200, true]);
let row = JSON.parse(kv.get(`usage:${today}:anvil:abc123def456`));
assert.equal(row.opens, 3);
assert.deepEqual(row.b.log, [5, 2, 2]);
assert.deepEqual(row.e, { "set-logged": 5 });
assert.deepEqual(row.h, { 6: 2, 19: 1 }, "hour 99 is not an hour");
assert.equal(row.via, "open");

// ---------- v2: seconds per screen, sized opens, time to the first record; cleaned the same way ----------
r = await call("POST", "/usage", day({ dev: "vvvvvv222222", v: 2, ft: 95, sa: 2, d: { gym: 500, "Notes for Sam 42": 30, bad: "x" },
  sl: { glance: 1, few: 2, "my secret": 9, long: "no" } }), OPEN);
row = JSON.parse(kv.get(`usage:${today}:anvil:vvvvvv222222`));
assert.deepEqual(row.d, { gym: 500, "notes for sam #": 30 });
assert.deepEqual(row.sl, { glance: 1, few: 2 }, "only the five size names survive");
assert.deepEqual([row.ft, row.sa, row.v], [95, 2, 2]);
r = await call("POST", "/usage", day({ dev: "vvvvvv222222", r: { "recipe/chana-masala?from=plan": 2 }, d: { "recipe/chana-masala?from=plan": 40 } }), OPEN);
row = JSON.parse(kv.get(`usage:${today}:anvil:vvvvvv222222`));
assert.deepEqual([row.r, row.d], [{ "recipe/chana-masala": 2 }, { "recipe/chana-masala": 40 }], "a query string is stripped from a route");
kv.delete(`usage:${today}:anvil:vvvvvv222222`);

// ---------- the same day again overwrites: cumulative and idempotent, one key ----------
r = await call("POST", "/usage", day({ opens: 4 }), OPEN);
assert.equal([...kv.keys()].filter((k) => k.startsWith("usage:")).length, 1);
assert.equal(JSON.parse(kv.get(`usage:${today}:anvil:abc123def456`)).opens, 4);

// ---------- nothing personal survives: extra fields, long text, digits, markup ----------
r = await call("POST", "/usage", day({ dev: "zzzzzz111111", note: "my weight is 192", key: "secret", name: "Someone",
  b: { "Bench 225 lb x 5 <b>": [1, 1, 0], ["x".repeat(300)]: [1, 1, 0], "": [9, 9, 9] }, seen: ["Call 5551234567"] }), OPEN);
row = JSON.parse(kv.get(`usage:${today}:anvil:zzzzzz111111`));
assert.equal(row.note, undefined);
assert.equal(row.key, undefined);
assert.equal(row.name, undefined);
for (const l of [...Object.keys(row.b), ...row.seen]) {
  assert.ok(l.length <= 40, l);
  assert.doesNotMatch(l, /\d|[<>A-Z]/, l);
}
assert.equal(cleanLabel("Bench 225 lb x 5 <b>"), "bench # lb x # b");

// ---------- junk never earns a 4xx (a retrying client must not loop), and stores nothing ----------
const before = kv.size;
for (const bad of ["not json", day({ app: "../../etc" }), day({ app: "nosuchapp" }), day({ date: "2020-01-01" }), day({ date: "tomorrow" }), day({ dev: "A B" }), "x".repeat(60000)]) {
  r = await call("POST", "/usage", bad, OPEN);
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, false);
}
assert.equal(kv.size, before);

// ---------- no key and no trusted origin: 401 ----------
r = await call("POST", "/usage", day(), { "content-type": "text/plain" });
assert.equal(r.status, 401);
r = await call("POST", "/usage", day(), { origin: "https://evil.example", "content-type": "text/plain" });
assert.equal(r.status, 401);

// ---------- reading back is the laptop's alone ----------
r = await call("GET", `/usage?date=${today}`, undefined, { "x-brief-key": "laptop-test-key" });
assert.equal(r.status, 200);
assert.equal(r.body.rows.length, 2);
r = await call("GET", `/usage?date=${today}`, undefined, { "x-brief-key": "phone-test-key" });
assert.equal(r.status, 403);
r = await call("GET", `/usage?date=${today}`, undefined, OPEN);
assert.equal(r.status, 401);
r = await call("GET", "/usage", undefined, { "x-brief-key": "laptop-test-key" });
assert.equal(r.status, 400);

// ---------- the desk door is untouched ----------
r = await call("POST", "/desk", { app: "tally", text: "still works" }, { origin: "https://janniksin.github.io", "content-type": "application/json" });
assert.equal(r.status, 200);
assert.ok(r.body.id);

console.log("usage route: ok");
