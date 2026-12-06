// usage.js, the shared usage counter (zephyr, 2026-12-05). The same file ships in every app, and
// this same test ships beside it. Pure logic only: labels, the day aggregate, sessions, pruning,
// and that the page and the service worker both carry the file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const src = read("usage.js");
const mod = { exports: {} };
new Function("module", "self", src)(mod, undefined);
const U = mod.exports;

// a stand-in element: only what labelOf reads
const el = (o = {}) => ({ tagName: o.tag || "BUTTON", id: o.id || "", className: o.cls || "", textContent: o.text || "",
  getAttribute: (n) => (o.attrs || {})[n] ?? null, closest: (sel) => (sel === "[data-usage-private]" && o.priv ? {} : null) });

test("usage: a label is data-usage, then the configured attributes, then id, then a short caption, then tag.class", () => {
  const opts = { attrs: ["data-act", "data-tab"], text: true };
  assert.equal(U.labelOf(el({ attrs: { "data-usage": "Log Set", "data-act": "log" }, id: "x" }), opts), "log set");
  assert.equal(U.labelOf(el({ attrs: { "data-act": "tab", "data-tab": "gym" } }), opts), "tab:gym");
  assert.equal(U.labelOf(el({ attrs: { "data-act": "log" }, text: "LOG 225 x 5" }), opts), "log");
  assert.equal(U.labelOf(el({ id: "save-btn" }), opts), "id:save-btn");
  assert.equal(U.labelOf(el({ text: "  Start the clock " }), opts), "start the clock");
  assert.equal(U.labelOf(el({ cls: "knob clockgo" }), opts), "button.knob");
  assert.equal(U.labelOf(el({}), opts), "button");
});

test("usage: nothing typed, long, numeric or marked private becomes a label", () => {
  const opts = { attrs: [], text: true };
  // a long caption is content, not a button name
  assert.equal(U.labelOf(el({ text: "Remember to call the dentist about Tuesday", cls: "card" }), opts), "button.card");
  // digits never survive: a weight, a score, a phone number
  assert.equal(U.labelOf(el({ text: "225 x 5" }), opts), "button");
  assert.doesNotMatch(U.labelOf(el({ text: "Table 12 wins" }), opts), /\d/);
  assert.doesNotMatch(U.labelOf(el({ id: "row-48213-edit" }), opts), /\d/);
  // an input is named by id or name, never by its value or text
  const input = { ...el({ tag: "INPUT", text: "secret typed text", attrs: { type: "checkbox", name: "done" } }), value: "secret typed value" };
  assert.equal(U.labelOf(input, opts), "name:done");
  assert.doesNotMatch(src.replace(/^\s*\/\/.*$/gm, ""), /\.value\b/, "usage.js never reads an input value");
  // data-usage-private and data-text=off both turn captions off
  assert.equal(U.labelOf(el({ text: "Alex", cls: "seat", priv: true }), opts), "button.seat");
  assert.equal(U.labelOf(el({ text: "Alex", cls: "seat" }), { attrs: [], text: false }), "button.seat");
  for (const l of ["<b>Hi</b>", "a".repeat(200), "ÀÉ日本"]) assert.ok(U.clean(l).length <= 40 && !/[<>]/.test(U.clean(l)));
});

test("usage: one day is one running aggregate; a session with a good event marks the buttons pressed in it", () => {
  const t0 = new Date(2026, 11, 5, 6, 30).getTime();
  const day = U.newDay("anvil", "2026-12-05", "abcdefabcdef");
  let s = U.openSession(day, t0);
  U.view(day, s, "#/gym/123", t0);
  U.click(day, s, "tab:gym", t0 + 1000);
  U.click(day, s, "log", t0 + 60000);
  U.click(day, s, "log", t0 + 120000);
  U.event(day, s, "set-logged", t0 + 120000);
  U.see(day, ["log", "file", "clock", "log"]);
  U.closeSession(day, s, t0 + 300000);
  // a second open that only looks around
  s = U.openSession(day, t0 + 3600000);
  U.click(day, s, "tab:gym", t0 + 3601000);
  U.closeSession(day, s, t0 + 3610000);
  assert.equal(day.opens, 2);
  assert.equal(day.secs, 310);
  assert.equal(day.pos, 1, "one of the two opens held a good event");
  assert.deepEqual(day.h, { 6: 1, 7: 1 });
  assert.deepEqual(day.b.log, [2, 1, 1]);
  assert.deepEqual(day.b["tab:gym"], [2, 2, 1], "pressed in both opens, one of which logged a set");
  assert.deepEqual(day.e, { "set-logged": 1 });
  assert.deepEqual(day.r, { "gym/#": 1 });
  assert.deepEqual(day.d, { "gym/#": 300 }, "the seconds on a screen go to that screen");
  assert.deepEqual(day.sl, { long: 1, short: 1 }, "each open is sized, never timed");
  assert.equal(day.ft, 120, "two minutes from opening to the first set");
  assert.deepEqual(day.seen, ["log", "file", "clock"]);
  const sent = U.payload(day);
  assert.deepEqual(Object.keys(sent).sort(), ["app", "b", "d", "date", "dev", "e", "ft", "h", "opens", "pos", "r", "sa", "secs", "seen", "sl", "v"]);
  assert.ok(JSON.stringify(sent).length < 4000);
});

test("usage: a page killed without warning is closed at its last touch, and a clock left open is capped", () => {
  const t0 = Date.UTC(2026, 11, 5, 12);
  const day = U.newDay("anvil", "2026-12-05", "abcdefabcdef");
  const s = U.openSession(day, t0);
  U.click(day, s, "log", t0 + 90000);
  U.closeSession(day, JSON.parse(JSON.stringify(s)), 0);   // restored from storage on the next open
  assert.equal(day.secs, 90);
  const long = U.openSession(day, t0);
  U.closeSession(day, long, t0 + 9 * 3600000);
  assert.equal(day.secs, 90 + 4 * 3600);
});

test("usage: screens are counted and timed, by hash route or by the name the app gives; a v1 day upgrades in place", () => {
  const t0 = new Date(2026, 11, 5, 20, 0).getTime();
  const day = U.newDay("tally", "2026-12-05", "abcdefabcdef");
  const s = U.openSession(day, t0, true);
  U.view(day, s, "home", t0);
  U.view(day, s, "scorepad", t0 + 20000);
  U.view(day, s, "scorepad", t0 + 30000);          // the same screen again is not a new view
  U.view(day, s, "#/settings?x=secret", t0 + 620000);
  U.closeSession(day, s, t0 + 650000);
  assert.deepEqual(day.r, { home: 1, scorepad: 1, settings: 1 });
  assert.deepEqual(day.d, { home: 20, scorepad: 600, settings: 30 });
  assert.equal(day.sa, 1, "opened from the home screen icon");
  assert.deepEqual(day.sl, { long: 1 });
  assert.equal(day.ft, 0, "no good event, so no time to first record");
  assert.equal(U.route("#/library/money-notes-2026"), "library/money-notes-#");
  assert.equal(U.route("#/recipe/chana-masala?from=plan"), "recipe/chana-masala", "a query string is never part of a route");
  assert.equal(U.route("#/recipe?from=plan"), "recipe");
  assert.match(src, /cfg\.routeDepth \|\| cfg\.depth/, "data-route-depth picks one segment");
  assert.equal(U.route("#/library/money-notes-2026", 1), "library", "depth 1 drops the segment that can name a thing");
  assert.deepEqual(["glance", "short", "few", "long", "hour"], [3, 30, 200, 900, 4000].map(U.bucket));
  // a day written by v1 has none of the new fields
  const old = { v: 1, app: "tally", date: "2026-12-05", dev: "abcdefabcdef", opens: 1, secs: 5, pos: 0, h: {}, b: {}, e: {}, r: {}, seen: [], n: 1, sent: 1 };
  const s2 = U.openSession(old, t0);
  U.view(old, s2, "home", t0);
  U.closeSession(old, s2, t0 + 5000);
  assert.equal(old.v, 2);
  assert.deepEqual(old.d, { home: 5 });
  // a page killed mid-screen: the screen is timed to the last touch
  const k = U.newDay("tally", "2026-12-05", "abcdefabcdef"), s3 = U.openSession(k, t0);
  U.view(k, s3, "scorepad", t0);
  U.click(k, s3, "plus", t0 + 40000);
  U.closeSession(k, JSON.parse(JSON.stringify(s3)), 0);
  assert.deepEqual(k.d, { scorepad: 40 });
});

test("usage: label and event tables are bounded, so a runaway page cannot grow the day without limit", () => {
  const day = U.newDay("anvil", "2026-12-05", "abcdefabcdef"), s = U.openSession(day, 0);
  const word = (i) => "k" + String.fromCharCode(97 + (i % 26), 97 + Math.floor(i / 26) % 26, 97 + Math.floor(i / 676));
  for (let i = 0; i < 400; i++) { U.click(day, s, word(i), i); U.event(day, s, word(i), i); }
  U.see(day, Array.from({ length: 900 }, (_, i) => word(i)));
  assert.ok(Object.keys(day.b).length <= 151);
  assert.ok(Object.keys(day.e).length <= 41);
  assert.ok(day.seen.length <= 250);
  assert.ok(day.b.other[0] > 0);
});

test("usage: sent days are dropped, unsent days wait up to two weeks, today always stays", () => {
  const mk = (d, n, sent) => ({ ...U.newDay("anvil", d, "abcdefabcdef"), n, sent });
  const days = { "2026-12-05": mk("2026-12-05", 3, 3), "2026-12-04": mk("2026-12-04", 5, 5), "2026-12-03": mk("2026-12-03", 5, 2), "2026-11-01": mk("2026-11-01", 5, 0) };
  assert.deepEqual(Object.keys(U.prune(days, "2026-12-05")).sort(), ["2026-12-03", "2026-12-05"]);
});

test("usage: keys are namespaced per app, the worker is the only address, and the page and shell carry the file", () => {
  assert.match(src, /var K = APP \+ "\.usage\.";/);
  const urls = src.replace(/^\s*\/\/.*$/gm, "").match(/https?:\/\/[^"' )]+/g) || [];
  assert.deepEqual([...new Set(urls)], ["https://crystal-brief.janniksin.workers.dev"]);
  assert.match(read("index.html"), /<script src="\.\/usage\.js"/);
  assert.match(read("sw.js"), /usage\.js/);
});

// The browser half, driven end to end against stand-ins for the page, storage and the network.
function fakePage({ host = "janniksin.github.io", path = "/anvil/", stored = {}, dataset = { attrs: "data-act,data-tab" } } = {}) {
  const ls = new Map(Object.entries(stored)), handlers = {}, sent = [];
  const on = (type, fn) => { (handlers[type] = handlers[type] || []).push(fn); };
  const fire = (type, ev) => (handlers[type] || []).forEach((fn) => fn(ev || {}));
  const buttons = [];
  const document = { visibilityState: "visible", currentScript: { dataset }, addEventListener: on, querySelector: () => null, querySelectorAll: () => buttons };
  const root = {
    document, addEventListener: on, setTimeout: (fn) => fn(), navigator: { onLine: true },
    location: { hostname: host, pathname: path, hash: "#/gym" },
    localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)) },
    fetch: (url, init) => { sent.push({ url, init, body: JSON.parse(init.body) }); return Promise.resolve({ ok: true, status: 200 }); },
  };
  new Function("self", "module", src)(root, undefined);
  return { root, ls, sent, fire, buttons, document };
}

test("usage: in the page it counts an open, presses and good events, keeps them under <app>.usage.*, and posts the day when the app hides", async () => {
  const p = fakePage();
  const log = el({ attrs: { "data-act": "log" } });
  log.closest = () => log;
  p.buttons.push(log, el({ attrs: { "data-act": "file" } }));
  p.fire("click", { target: log });
  p.root.Usage.event("set-logged");
  p.document.visibilityState = "hidden";
  p.fire("visibilitychange");
  await new Promise((r) => setTimeout(r, 0));
  assert.ok([...p.ls.keys()].every((k) => k.startsWith("anvil.usage.")), "every key is anvil.usage.*: " + [...p.ls.keys()]);
  const last = p.sent[p.sent.length - 1];
  assert.equal(last.url, "https://crystal-brief.janniksin.workers.dev/usage");
  assert.equal(last.init.headers["content-type"], "text/plain", "a simple request: no preflight");
  assert.equal(last.init.headers["x-brief-key"], undefined, "no key rides along");
  assert.equal(last.body.app, "anvil");
  assert.equal(last.body.opens, 1);
  assert.deepEqual(last.body.b.log, [1, 1, 1]);
  assert.deepEqual(last.body.e, { "set-logged": 1 });
  assert.deepEqual(last.body.seen, ["log", "file"], "the unpressed button is still known to exist");
  assert.equal(last.body.pos, 1);
  // sent and acknowledged: nothing is re-posted until something new happens
  const n = p.sent.length;
  p.fire("online");
  assert.equal(p.sent.length, n);
  // coming back is a second open of the same day
  p.document.visibilityState = "visible";
  p.fire("visibilitychange");
  p.document.visibilityState = "hidden";
  p.fire("pagehide");
  assert.equal(p.sent[p.sent.length - 1].body.opens, 2);
});

test("usage: an app served from the laptop (data-sink=local) posts to its own server and never to the Worker", async () => {
  const p = fakePage({ host: "192.168.1.20", path: "/", dataset: { sink: "local", app: "karaoke", text: "off" } });
  p.root.Usage.view("stage");
  p.root.Usage.event("song-sung");
  p.document.visibilityState = "hidden";
  p.fire("visibilitychange");
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(p.sent.length > 0);
  assert.ok(p.sent.every((x) => x.url === "./usage"), "only the same-origin sink: " + p.sent.map((x) => x.url));
  assert.equal(p.sent[p.sent.length - 1].body.app, "karaoke");
  assert.ok("stage" in p.sent[p.sent.length - 1].body.r);
  assert.ok([...p.ls.keys()].every((k) => k.startsWith("karaoke.usage.")));
});

test("usage: off on a laptop preview, off when silenced, and Usage.event is always safe to call", () => {
  for (const p of [fakePage({ host: "localhost" }), fakePage({ stored: { "usage.off": "1" } })]) {
    p.root.Usage.event("set-logged");
    p.root.Usage.view("gym");
    p.fire("click", { target: null });
    assert.equal(p.sent.length, 0);
    assert.equal([...p.ls.keys()].filter((k) => k.includes(".usage.")).length, 0);
  }
});
