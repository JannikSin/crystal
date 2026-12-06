// /usage: how the apps get used, as counts (zephyr, 2026-12-05).
//
// David, 12/5: "it definitely needs to be able to record my button presses and whenever I open and
// interact with the app." Every PWA on janniksin.github.io loads usage.js, which keeps ONE running
// aggregate per app, per local day, per device, and posts the whole aggregate each time the app goes
// to the background. So:
//
//   POST /usage        keyless from the apps' origin (same gate as the ✎ button), or keyed.
//                      Body is one day's aggregate. Stored at usage:<date>:<app>:<dev>, overwriting
//                      the previous copy of the same day: a retry or a resend is idempotent, there is
//                      no read-modify-write and no lost update. Never 4xx except 401, same contract
//                      and reason as POST /desk (a client that retries on failure must not loop).
//   GET  /usage?date=  laptop only. {date, rows:[aggregate]} for every app and device that day.
//
// Privacy is enforced HERE, not trusted from the client: the stored row is rebuilt field by field
// from numbers and short cleaned labels. No free text, no values, no names of people, no key.
// Rows carry a 200 day TTL so nothing accumulates forever.

export const USAGE_APPS = ["anvil", "mise", "bonmot", "tally", "finesse", "crystal", "grandstand", "aimap", "oberth", "santa-circle", "karaoke", "partygames", "drinkgames"];
const USAGE_TTL = 200 * 24 * 3600;
const USAGE_CAP = 48 * 1024;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DEV_RE = /^[a-z0-9]{6,20}$/;
const SIZES = ["glance", "short", "few", "long", "hour"];
const MAX_LABELS = 150, MAX_SEEN = 250, MAX_EVENTS = 40, MAX_ROUTES = 40;

const int = (v, max) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0; };
// a label is a short machine-ish name: lower case, digit runs folded to # so an id or a count
// cannot smuggle a number through, nothing outside a small alphabet
export const cleanLabel = (v) => String(v ?? "").toLowerCase().replace(/\d+/g, "#").replace(/[^a-z#:._ -]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);

export function cleanDay(body, now = Date.now()) {
  if (!body || typeof body !== "object") return { drop: "not an object" };
  const app = String(body.app ?? "").toLowerCase();
  if (!USAGE_APPS.includes(app)) return { drop: "unknown app" };
  const date = String(body.date ?? "");
  if (!DATE_RE.test(date)) return { drop: "bad date" };
  const age = (now - Date.parse(date + "T12:00:00Z")) / 86400000;
  if (!(age > -2 && age < 21)) return { drop: "date out of window" };
  const dev = String(body.dev ?? "");
  if (!DEV_RE.test(dev)) return { drop: "bad device id" };
  // v2 (12/5 9:51 pm, "track as much use as you can"): seconds per screen (d), each open sized into
  // one of five buckets (sl), seconds from open to the first good event (ft), opens from the
  // installed app (sa). Still numbers and cleaned labels only.
  const row = { v: 2, app, date, dev, opens: int(body.opens, 5000), secs: int(body.secs, 86400), pos: int(body.pos, 5000),
    ft: int(body.ft, 86400), sa: int(body.sa, 5000), h: {}, b: {}, e: {}, r: {}, d: {}, sl: {}, seen: [] };
  for (const k of SIZES) if (int(body.sl && typeof body.sl === "object" ? body.sl[k] : 0, 5000)) row.sl[k] = int(body.sl[k], 5000);
  for (const [k, v] of Object.entries(body.h && typeof body.h === "object" ? body.h : {})) {
    const hr = Number(k);
    if (Number.isInteger(hr) && hr >= 0 && hr < 24 && int(v, 5000)) row.h[hr] = int(v, 5000);
  }
  const maps = [["b", MAX_LABELS], ["e", MAX_EVENTS], ["r", MAX_ROUTES], ["d", MAX_ROUTES + 1]];
  for (const [f, max] of maps) {
    let n = 0;
    for (const [k, v] of Object.entries(body[f] && typeof body[f] === "object" ? body[f] : {})) {
      // a route never carries its ?query, whatever the client sent
      const l = f === "r" || f === "d" ? String(k).split("?")[0].split("/").slice(0, 2).map(cleanLabel).filter(Boolean).join("/").slice(0, 40) : cleanLabel(k);
      if (!l || n >= max) continue;
      if (f === "b") {
        const a = Array.isArray(v) ? v : [v];
        if (!int(a[0], 100000)) continue;
        row.b[l] = [int(a[0], 100000), int(a[1], 5000), int(a[2], 5000)];
      } else {
        if (!int(v, 100000)) continue;
        row[f][l] = int(v, 100000);
      }
      n++;
    }
  }
  for (const s of Array.isArray(body.seen) ? body.seen : []) {
    const l = cleanLabel(s);
    if (l && row.seen.length < MAX_SEEN && !row.seen.includes(l)) row.seen.push(l);
  }
  return { row };
}

export async function handleUsage(request, env, who, method, url, { json }) {
  if (method === "POST") {
    const n = Number(request.headers.get("content-length") || 0);
    if (n > USAGE_CAP) return json(200, { ok: false, dropped: "too large" });
    let body = null;
    try {
      const raw = await request.text();
      if (raw.length > USAGE_CAP) return json(200, { ok: false, dropped: "too large" });
      body = JSON.parse(raw);
    } catch {
      return json(200, { ok: false, dropped: "not JSON" });
    }
    const { row, drop } = cleanDay(body);
    if (!row) return json(200, { ok: false, dropped: drop });
    row.via = who;
    row.at = new Date().toISOString();
    await env.STORE.put(`usage:${row.date}:${row.app}:${row.dev}`, JSON.stringify(row), { expirationTtl: USAGE_TTL });
    return json(200, { ok: true });
  }
  if (method === "GET") {
    if (who !== "laptop") return json(403, { error: "laptop key required for this route" });
    const date = url.searchParams.get("date") || "";
    if (!DATE_RE.test(date)) return json(400, { error: "date required" });
    const list = await env.STORE.list({ prefix: `usage:${date}:`, limit: 40 });
    const rows = [];
    for (const k of list.keys) {
      try {
        const raw = await env.STORE.get(k.name);
        if (raw) rows.push(JSON.parse(raw));
      } catch {}
    }
    return json(200, { date, rows });
  }
  return null;
}
