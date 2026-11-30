# Crystal

**Governing document: [`DOCTRINE.md`](DOCTRINE.md).** It outranks this file where they
disagree, and holds what is true regardless of the code: the job, the prohibitions, the
settled decisions and their reasons, the armed failure modes, and the kill conditions.

A small installable web app (PWA): a personal command center in nine tabs on a
phone. Today (a priority list: the day's fixed anchors, then one ordered list
of what to do next, with checkboxes, and a line to the day's news episode),
Update (the Daily Update page), Clock, News (the paper, with the news episode
shelf), Money (a portfolio and account ledger, with the market digest), Shop,
Library (the vault, with the Files shelf on top), Listen (the daily news
episode, a podcast and audiobook queue) and Files (PDFs and images pushed by
`push_file.py`). Career, the interview recorder and the reward strip were cut
on 2026-11-30 (use audit, Crystal `System/Use-Audit`), along with the Update
tab's plan: and did: boxes.

This repo is only the app shell: HTML, CSS, JS, icons. It contains no content
and no personal data. At runtime the app fetches everything as JSON from a
private Cloudflare Worker, authenticated with a key the user pastes once
(stored in localStorage on the device). Checkbox state, story read-state, and
free-text capture notes are posted back to the same Worker through one
offline-safe queue; photos and voice recordings go through a separate
IndexedDB-backed uploader so a large media file can never block a checkbox.

## v4 (2026-08-08)

v4 replaced the single 1,350-line `app.js` with ES modules, no build step, and
gave each tab its own layout language:

- `index.html`: shell, tab bar, and the meta Content-Security-Policy. No inline
  script (the service worker registers from `app.js`).
- `app.css`: one commented section per tab.
- `core.js`: storage, markdown, dates, `api()`, the key screen, shared furniture.
- `sync.js`: the outbound JSON queue plus the IndexedDB `uploads` blob store and
  its own upload pump.
- `today.js` `update.js` `news.js` `money.js` `shopping.js` `library.js` `listen.js` `files.js`: one tab each.
- `episode.js`: the news audio episode player, shared by Listen and News.
- `clock.js` + `clockcore.js`: the Day clock tab and the now-doing pill on every tab (staircase,
  2026-11-09). A switch log in localStorage; each changed day posts whole to `/clock` through the
  JSON queue (replaces, never merges). Course tags come from `/clockconfig` (laptop-written).
  Arithmetic is pure, see `tools/test_clock.mjs`; routes in `tools/test_clock_route.mjs`. The
  laptop reads it with `crystal-assistant\crystal_clock.py` (archive `_clock\`, week report).
- `order.js`: Today's priority order, fixed anchors and staleness, pure (see `tools/test_order.mjs`).
  The order rules live there and nowhere else.
- `app.js`: the router table and boot.
- `sw.js`: offline shell cache, precaching every file above. The cache name carries the version; sw.js itself documents when to bump it. Do not quote a number here, it goes stale the moment someone deploys.

Brief payloads carry `v: 2` (a timeline of tickable items; each item's slot
`t` is legacy since 2026-10-13 and only isScanItem reads it). `front.anchors`
and `front.asof` (laptop, refreshed hourly) feed Fixed today and the "updated"
stamp. Anything without `v: 2` renders through the old card board, so cached
history days keep working. Local render check: `crystal-assistant\crystal_app_smoke\todaycheck.mjs`.

### Key split

The Worker takes two roles on the `x-brief-key` header, and only that header
(there is no `?key=` path):

- `BRIEF_KEY` / `BRIEF_KEYS`: the laptop. Every route, including pushing
  payloads and reading or deleting recorded audio.
- `PHONE_KEY` / `PHONE_KEYS`: this app. GET on payload routes, POST on
  `/ticks`, `/capture`, `/newsread`, `/scan`, `/desk*`, `/clock`. Nothing else.

Both accept a comma separated set so a key can rotate without a window of 401s.
Put the phone key in the app, never the laptop key.

### Purge runbook

Media carries a 14 day TTL, so it expires on its own. To wipe it now:

```
wrangler kv key list --binding STORE | jq -r '.[].name | select(startswith("scan:") or startswith("deskaudio:") or startswith("episode:"))' > purge.json
wrangler kv bulk delete --binding STORE purge.json
```

Single key: `wrangler kv key delete --binding STORE "scan:2026-08-08"`.
On the phone, the footer's "Forget this phone" wipes the key, every cached
payload, the upload store and the shell caches in one tap.

## Files

- `worker/`: the Cloudflare Worker (KV-backed, key-gated). Deploy with
  wrangler; keys live only as Worker secrets. Serves the brief, news, markets,
  holdings, moves, shopping, bolt, update, clock, listen and library payloads,
  the Desk, the scan, deskaudio, episode and file blob routes, and quotes relayed from a public price
  provider (Yahoo chart API with Stooq CSV fallback, KV-cached, stale-served on
  provider failure).
- `worker/src/validate.js`: payload contracts, enforced on POST.
- `tools/test_schemas.mjs`: contract self-check (`node tools/test_schemas.mjs`).
- `tools/make-icons.mjs`: zero-dependency icon generator.

## Hard rule

No personal data in this repo, ever: no names, no schedules, no holdings, no
keys. Content exists only in the Worker's KV at runtime.
