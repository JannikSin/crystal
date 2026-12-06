// Offline shell cache, same strategy as the sibling PWAs (tally/finesse/brief):
// icons cache-first, shell network-first with cache fallback. Content JSON is
// NOT cached here: it is cross-origin (the Worker) and the app keeps its own
// last-known copies in localStorage.
// Cache name must stay crystal-prefixed: the PWAs share the janniksin.github.io
// origin and each SW deletes only its own prefix.
// v5: the caching rules themselves changed (ok + basic only), so the old cache
// is dropped rather than trusted.
// v7: round 2 shipped new CSS and four rewritten modules; a phone holding v6
// would render the new markup with the old stylesheet.
// WHEN TO BUMP: any deploy where files that must land TOGETHER changed, i.e.
// CSS plus the markup or module that assumes it. Editing one file alone does
// not need a bump, because the fetch handler is network-first and overwrites
// that entry in place. The bump is what forces a synchronised cutover so a
// client mid-update cannot serve new JS against an old stylesheet. When in
// doubt, bump: the cost is one extra download, the cost of not bumping is a
// phone rendering new markup with old CSS and no way to tell.
//
// v10: dead-nav fix in core.js, markets day routing, library folder chips.
// v11: tribunal round 2. New .matheq / .wiki-dead / .libchips rules in the CSS
//      land with the library.js and core.js changes that emit them, so this is
//      exactly the paired-change case above.
// v12: the Shop tab. New module (shopping.js), new tab button in index.html and
//      new .aislesec/.buyrow rules in the CSS, all three of which must land
//      together or the tab renders unstyled against a stale shell.
// v15: the Desk tab lands (built on the desk/capture branch as "v12" before the
//      Shop tab shipped). New desk.js module plus the index.html tab button and
//      the sync.js desk queue type must land together or the router 404s the tab.
// v16: news subscore captions (.subcap/.legend CSS pairs with news.js) and
//      history-day feedback pull in today.js.
// v17: the bubble (app.js + .bubble CSS), Career reps archive (career.js +
//      .repslist CSS), grades moved off the Today board. Paired changes.
// v18: the mic in the bubble (app.js + .mic CSS, sync.js deskaudio kind).
// v19: the Desk tab is gone (index.html + app.js + desk.js rewritten as
//      Today's foot board), Tell Crystal removed from today.js, timeline
//      groups (.tl-group/.tl-kids CSS pairs with today.js). Paired changes.
// v20: group counter counts direct children, nested groups get a cascading
//      checkbox (today.js), ticket cards reveal the raising prompt
//      (desk.js + .ticketnote CSS). Paired changes.
// v22: Career tab gains the outreach tracker (career.js + app.css), sitting
//      right below the work order and above interview reps (David, 2026-08-17).
// v23: all three halves of bolt land in the Shop tab (David, 2026-08-18).
//      shopping.js paintBolt rewritten, new .bsub/.find/.killed/.promo CSS,
//      and the Worker now MERGES /bolt posts. The CSS and the module must
//      land together or the scout block renders unstyled.
// v24: promo rows gained odds + a per-store heading (shopping.js + .pstore/
//      .odds/.code.stu CSS). Paired change.
// v25: the brand roster and the suggestions queue land in the Shop tab
//      (shopping.js + .rost/.brand CSS). David asked to see what bolt is
//      following and where a suggested brand shows up. Paired change.
// v28: the Library cache moves from localStorage to IndexedDB (core.js gains
//      idbGet/idbSet/idbDel, library.js uses them and migrates the old
//      localStorage copy). Paired change: new library.js against an old core.js
//      is an ImportError and a blank tab.
// v30: the front page (David's spec 2026-09-03). today.js gains dueSection()
//      and tabStrip() above everything and moves the 7-day chips to the foot;
//      app.css gains the .front-due/.front-tabs/.duelist/.tabstrip rules. The
//      module and the CSS must land together or the first screen renders
//      unstyled, so this is a paired change and the bump is mandatory.
// v31: THREE sessions' work, all riding one bump. today.js gains the interview
//      rep QUEUE and its NEXT QUESTION button (a sitting is one, three or none,
//      David 2026-09-07) plus the per-device answered map, and app.css gains the
//      .nextq/.qnext rules, so that pair must land together. career.js gains the
//      applications block (sophon, David 2026-09-10) and reuses the existing
//      .tracker/.trow rules, so it needs no CSS of its own and rides here rather
//      than forcing a v32. The "6:30 morning build" strings are corrected to
//      07:30 in both modules, which is when CrystalMorning actually runs.
//      NOT cached and NOT covered by this bump: worker/src/index.js gains
//      /seen and a seen:brief write, which is server side and needs a wrangler
//      deploy, not a cache version.
// v32: money.js position rows show the share price against basis per share
//      and the watchlist strip shows a price per name (Desk ticket
//      d-20260908, David 2026-09-08); app.css gains .spark .pxline, so the
//      pair lands together.
// v34: the Listen audio shelf (gopher, David 2026-10-05/06). New module
//      episode.js (precached below), listen.js mounts it above the queue,
//      app.css gains .episode/.erow/.eplayer/.erates/.echapters, and index.html's CSP
//      gains media-src blob: so the player can play the downloaded MP3. All
//      four land together. NOT covered by this bump: worker/src/index.js gains
//      /episode, which needs a wrangler deploy BEFORE this ships, or the shelf
//      just says there is no audio yet.
// v35: Files in the Library (standby, David 2026-10-10). New module files.js
//      (precached below), library.js mounts it above the folder chips, and it
//      reuses the .episode/.erow CSS, so no app.css change. NOT covered by this
//      bump: worker/src/index.js gains /file, which needs a wrangler deploy
//      BEFORE this ships, or the shelf just stays hidden (it hides on 404).
//      Same bump (curvature, 2026-10-13, one push): Today is a priority list.
//      New module order.js (precached below); today.js rewritten; Career off
//      the tab bar (it lives in Whiteboard), so career.js leaves the precache.
//      Reuses existing CSS (.front-due/.duelist/.tl/.boardfold), no app.css.
// v37: Listen's switch is podcasts | audio (music retired, never populated);
//      the audio shelf moves off the top of the queue into the audio mode, and
//      NEWS mounts today's news episode alone above the front page (chauncey,
//      David 2026-10-18, Desk d-20261018-516f81bb and -f5cc2200). episode.js,
//      listen.js, news.js change; no new module, no app.css, no Worker change.
//      v36 is skipped on purpose: sophon's unshipped heard-tracking bump sits
//      uncommitted in the main checkout under that number.
// v38: LIBRARY opens on "for you" (at most five new notes written for him, unread dots), session notes
//      go last and lead with what the session did, and the Library tab shows the count of new notes
//      (chauncey, David's yes 2026-10-18). library.js, app.js and app.css change together.
// v39: the Day clock (staircase, David 2026-11-09). New modules clock.js and
//      clockcore.js (precached below), a Clock tab, and the now-doing pill on
//      every tab. Deploy the Worker (/clock, /clockconfig) FIRST; the first
//      open of each day re-posts the last 7 days, so an early 404 heals.
// v40: Day clock fixes (sophon, 2026-11-09). A typed time means the latest such
//      time at or before now (11:00 pm typed at 7 am is last night), the
//      "started earlier" buttons count from the tap, a half-typed field
//      survives coming back to the app, hours keep one decimal, and an empty
//      phone can bring its log back from the Worker. clock.js, clockcore.js
//      and sync.js change together; the Worker does not change.
// v41: NEWS becomes The Crystal (teide, David's yes 2026-11-25: narrative,
//      replaces the news tab). Photos per story from the Worker (/newsimg,
//      blob URLs, so index.html CSP adds blob: to img-src), sections that
//      swipe, narrative stories, an Ask button riding the Desk queue, and a
//      finite "You're caught up" end. news.js, app.css and
//      index.html change together. Deploy the Worker (/newsimg) FIRST.
//      Same version: lighthouse's Update tab (update.js, Worker /update) rides along.
// v42: the four Leftover Friday fix branches landed together (10/30, 11/06,
//      11/13, 11/21): sync.js markRead and dead letter, app.js bubble Send,
//      today.js recorder and evening grant, order.js recruiter rows, core.js
//      Forget this phone. The Worker does not change.
// v45: prose.js (story body as paragraphs whatever its shape; 11/27 the paper
//      showed one letter per line). news.js reads bodies through it.
// v46: the Update tab's Morning report box and the "You asked, autofix did" card.
// v48: the use audit cuts (2026-11-30, revised 5:05 pm). The reward strip and
//      the interview recorder are gone; reward.js (and career.js) leave the
//      tree and the precache. Listen, the news audio episode and Library STAY
//      (David listens at the gym). Files also becomes its own tab (index.html,
//      app.js, files.js), so the bar has nine. The plan:/did: boxes leave the
//      Update tab (update.js). Paired change: the tab bar, the router and
//      files.js must land together. Deploy the Worker only AFTER
//      crystal-assistant stops calling the cut routes (/career /reps /answer
//      /feedback). v47 was the unlanded first cut; skipped so no phone can
//      hold a stale v47.
// v49: the Day clock is retired (2026-11-30, David: "retire the clock part of
//      crystal"). clock.js and clockcore.js leave the tree and the precache,
//      the Clock tab and the now-doing pill go (index.html, app.js, app.css),
//      sync.js loses queueClock, and app.js clears crystal.clock.* and any
//      queued clock snapshot on boot. Eight tabs. Deploy the Worker (no more
//      /clock, /clockconfig) only AFTER crystal-assistant stops reading /clock
//      and pushing /clockconfig.
// v50: usage.js (counts of opens, presses and screens; David 12/5 9:51 pm). New file, precached below.
const CACHE = "crystal-v52";

const PRECACHE = [
  "./",
  "./index.html",
  "./app.css",
  "./core.js",
  "./usage.js",
  "./sync.js",
  "./today.js",
  "./order.js",
  "./news.js",
  "./prose.js",
  "./update.js",
  "./money.js",
  "./shopping.js",
  "./listen.js",
  "./episode.js",
  "./files.js",
  "./library.js",
  "./desk.js",
  "./app.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
];

// addAll is all-or-nothing: one 404 in the list and NOTHING is cached, which on
// a phone with no signal is a white screen. Cache them one at a time, tolerate
// the misses, and activate either way; the fetch handler fills any gap later.
self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => Promise.all(PRECACHE.map((u) => c.add(u).catch(() => {}))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("crystal-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Only a real same-origin 200 is worth keeping. An opaque, redirected or 404
// response cached here would be served back as the shell forever.
const keep = (res) => !!res && res.ok && res.type === "basic";

function netThenCache(request) {
  return fetch(request).then((res) => {
    if (keep(res)) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(request, copy));
    }
    return res;
  });
}

function cacheFallback(request) {
  return caches.match(request).then((hit) => {
    if (hit) return hit;
    if (request.mode === "navigate") return caches.match("./index.html").then((s) => s || Response.error());
    return Response.error();
  });
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;

  if (url.pathname.includes("/icons/")) {
    e.respondWith(caches.match(e.request).then((hit) => hit || netThenCache(e.request)));
    return;
  }

  // Network first, but one bar of signal must not hold the shell hostage: at
  // 1.5s the cached copy wins the race and the fetch still fills the cache.
  const net = netThenCache(e.request).catch(() => null);
  const slow = new Promise((r) => setTimeout(r, 1500)).then(() => caches.match(e.request));
  e.respondWith(
    Promise.race([net, slow])
      .then((res) => res || net)
      .then((res) => res || cacheFallback(e.request)),
  );
});
