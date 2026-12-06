// today.js: TODAY, a priority list, not slots.
//
// David, 2026-10-13: "Priority list, not slots, I agree." (and 10/7: "i live by
// priority order of what needs to get done ... only time blocks are classes").
// Top to bottom: Fixed today (calendar classes, meetings, exams and lights out,
// the only clocks on the screen), Next up (one ordered list, order.js), the
// day's news episode, the daily floor, the rest of today folded, then the board.
// The five slot bands and the now-line that ran here from 2026-08 are gone. The
// payload still carries each item's slot `t` (the Worker requires it); its one
// reader left is isScanItem below (floor + "night" = the handwritten list).

import {
  root, api, el, md, blockMd, lsGet, lsSet, todayIso, shiftIso, fmtBuilt,
  appFooter, renderDays, pruneDated, WORKER, key, isTab, go,
} from "./core.js";
import {
  localTicks, isDone, setTick, tickControl, flush, uploadEnqueue,
} from "./sync.js";
import { boardSection } from "./desk.js";
import { nextList, anchorsFor, todaysNews, frontAge, clock, inWords, STALE_MS } from "./order.js";

// The scanned handwritten list arrives as ordinary timeline items under this
// section. The pen glyph is the only thing that separates his own writing from
// what the pipeline generated.
const PEN_SECTION = "Your list";

let brief = null;
let viewDate = "";       // "" = latest; else a YYYY-MM-DD picked in the switcher
let doneMap = {};

export function open() { loadToday(false); }

// ---------- fetch ----------
function cacheBrief(data) {
  if (!data || !data.date) return;
  lsSet("brief.day." + data.date, data);
  pruneDated();
}

function loadToday(force) {
  viewDate = "";
  brief = lsGet("brief.last", null);
  if (brief && !force) render("");
  api("/brief")
    .then((data) => {
      brief = data;
      lsSet("brief.last", data);
      cacheBrief(data);
      render("");
    })
    .catch((e) => {
      if (e === "auth") return;
      if (e === "empty") {
        // force=true skipped the cached paint, so returning here left the
        // PREVIOUS day still on screen and the tap on "today" looked dead.
        // Always paint: the cached brief is what "latest" means right now.
        render("", brief ? "" : "No brief has been pushed yet. It lands with the morning build.");
        return;
      }
      if (brief) render("Offline. Showing the last cached brief.");
      else render("");
    });
}

function pickDay(date, force) {
  viewDate = date || "";
  if (!viewDate) { loadToday(true); return; }
  const cached = lsGet("brief.day." + viewDate, null);
  if (cached && !force) { brief = cached; render(""); return; }
  api("/brief?date=" + viewDate)
    .then((data) => { brief = data; cacheBrief(data); render(""); })
    .catch((e) => {
      if (e === "auth") return;
      if (e === "empty") { brief = null; render("", "No brief was pushed on this day."); return; }
      if (cached) { brief = cached; render("Offline. Showing the cached copy."); }
      else { brief = null; render("", "Needs signal to fetch this day."); }
    });
}

// ---------- render ----------
function render(offlineNote, emptyDayNote) {
  if (!isTab("today")) return;
  root.innerHTML = "";
  const isToday = !viewDate && !!brief && brief.date === todayIso();
  // RL3: the latest brief can be yesterday's if the morning build has not run.
  // It still renders, but its ticks belong to today, never backdated onto it.
  const stale = !viewDate && !!brief && brief.date !== todayIso();

  root.appendChild(header());

  // The 7-day chips used to sit here, directly under the masthead. David,
  // 2026-09-03: "Right now the first tab that opens is like this timeline thing
  // with a bunch of checklists... That should not be the first thing I see. For
  // timelines, what I use is Google Calendar." So the day picker moves to the
  // BOTTOM rather than being deleted: it is still the only way to open an
  // earlier day and tick it, and removing it would cost that outright, which he
  // did not ask for. It just stops being the first thing on the screen.
  const latestDate = (lsGet("brief.last", null) || {}).date || todayIso();

  if (offlineNote) root.appendChild(el("div", { class: "banner" }, offlineNote));
  if (brief && viewDate && viewDate !== todayIso()) {
    const b = el("div", { class: "banner" }, "Reading " + md(brief.day) + ". Ticks still count for that day. ");
    const back = el("button", { type: "button", "data-usage": "back-to-today" }, "Back to today");
    back.addEventListener("click", () => pickDay(""));
    b.appendChild(back);
    root.appendChild(b);
  } else if (stale) {
    // "Open with signal to refresh" was not true and cost him a morning:
    // refreshing cannot conjure a brief that was never built. The brief is
    // generated ON THE LAPTOP (CrystalMorning, 07:30 daily plus a catch-up at
    // logon) and pushed here. A laptop that was OFF, not merely asleep, at
    // 07:30 builds nothing, and the Worker keeps serving the last day it has.
    // David, 2026-08-17: "why is this not updating for today, I'm on the
    // Sunday copy when it's Monday, it's Monday at 11 AM." Say the real cause,
    // so the next move is opening the laptop rather than pulling to refresh.
    root.appendChild(el("div", { class: "banner" },
      "This brief is from " + md(brief.day) + ", not today. Anything you tick still counts for today. " +
      "Today's has not been built yet: that happens on the laptop at 07:30, or whenever it next wakes."));
  }

  if (!brief) {
    root.appendChild(el("p", { class: "empty" },
      emptyDayNote || "No brief cached yet. Open with signal once."));
    root.appendChild(boardSection());
    root.appendChild(appFooter(() => pickDay(viewDate, true)));
    return;
  }

  // B4: anything that is not a v2 timeline renders through the old card board.
  // Cached history days from before the cutover come back this way.
  if (brief.v !== 2) {
    doneMap = {};
    root.appendChild(legacyBoard());
    root.appendChild(boardSection());
    root.appendChild(appFooter(() => pickDay(viewDate, true)));
    paintMeter();
    flush();
    return;
  }

  const date = stale ? todayIso() : brief.date;
  const local = localTicks(date);
  doneMap = {};
  flatItems(brief.timeline).forEach((it) => { doneMap[it.id] = isDone(it, local, brief.built); });

  // ---- the front page, above everything else ----
  // Only on today. An earlier day's front page would be a dashboard of what is
  // true NOW pretending to belong to a past date, which is the exact confusion
  // the stale-brief banner already exists to prevent.
  // David, 2026-10-13: "Priority list, not slots." Top to bottom: what is
  // fixed today (the only clocks on the screen), ONE ordered list of what to
  // do next, the day's news episode, the daily floor, then everything else the
  // day owes folded away. The five slot bands this replaced are gone.
  const placed = new Set();
  if (isToday || stale) {
    const fp = brief.front || {};
    root.appendChild(fixedSection(fp));
    // only the action cards the list actually shows count as placed; one cut
    // by the cap falls through to "Rest of today", so every tick still renders
    root.appendChild(nextSection(fp, date, actionItems(), placed));
    root.appendChild(listenLine());
  }
  root.appendChild(floorSection(date, placed));
  const rest = restSection(date, placed);
  if (rest) root.appendChild(rest);

  if (isToday || stale) {
    const fp = brief.front;
    if (fp && fp.health) root.appendChild(healthSection(fp.health));
    if (fp && Array.isArray(fp.board) && fp.board.length) root.appendChild(taskBoard(fp.board));
    if (fp && Array.isArray(fp.tabs)) root.appendChild(tabStrip(fp.tabs));
  }

  if (brief.scoreboard && brief.scoreboard.length) root.appendChild(scoreboard(brief.scoreboard));

  if (brief.scanThumb) root.appendChild(scanCard(brief.scanThumb));
  renderCards(root, brief.cards || [], date, local);

  root.appendChild(boardSection());
  root.appendChild(renderDays(viewDate || latestDate, (dateOrEmpty) => pickDay(dateOrEmpty)));
  root.appendChild(appFooter(() => pickDay(viewDate, true)));
  paintMeter();
  flush();
}

// Markets merged into the Money tab, and Shop's route is #/shopping. Kept here
// rather than in the payload because a route is the app's business, not the
// laptop's: a renamed tab must not require a laptop push to fix the links.
// Career was cut (2026-11-30); a payload row for it is skipped by tabStrip.
const TAB_ROUTE = {
  news: "news", markets: "money", money: "money",
  listen: "listen", shop: "shopping", library: "library",
};

// ---- the task board: tick it here, it closes in the vault ----
// David, 2026-09-23: "i want to be able to check things off on there but i cant
// it is just a read only and once i do finish a task how do i even tell it???"
// Every Tasks.md row now arrives with a stable id (crystal-assistant/board.py,
// hash of the row's bold title). A tick rides the ordinary tick pipe with kind
// "board"; the hourly laptop sweep flips the row to [x] in Tasks.md and pushes
// the board again, so the row is gone from every surface within the hour.
// The due strip and the board share ids, so ticking either closes the row.
//
// Ticks are stored under the day they were TAKEN, and a row counts as done if
// any of the last four days holds a done tick for it. A row ticked last night
// that the laptop has not closed yet (lid shut) must not come back unticked
// just because the date rolled over.
const BOARD_DAYS = 4;
function boardDone(id) {
  for (let back = 0; back < BOARD_DAYS; back++) {
    const t = localTicks(shiftIso(-back))[id];
    if (t) return !!t.done;
  }
  return false;
}
function paintBoardRow(id, on) {
  document.querySelectorAll("[data-tk]").forEach((n) => {
    if (n.getAttribute("data-tk") !== id) return;
    n.classList.toggle("done", on);
    const box = n.querySelector("input");
    if (box && box.checked !== on) box.checked = on;
  });
}
function boardTick(r, section) {
  const extra = { kind: "board", section: String(section || "Tasks").slice(0, 120),
    label: String(r.text || "").slice(0, 200), target: r.id };
  return tickControl(todayIso(), r.id, boardDone(r.id), extra, (on) => {
    // An untick must also clear a done tick taken on an earlier day, or the
    // laptop would still close the row from that older record.
    if (!on) {
      for (let back = 1; back < BOARD_DAYS; back++) {
        const d = shiftIso(-back);
        if (localTicks(d)[r.id]) setTick(d, r.id, false, extra);
      }
    }
    paintBoardRow(r.id, on);
  });
}
// Days until a row is due, counted against the PHONE's today, not the laptop's
// build day, so the board agrees with Next up on a brief from yesterday
// (tribunal Realist). An unreadable date falls back to the laptop's figure.
function dueDays(r) {
  const n = Math.round((Date.parse(r.due + "T12:00:00") - Date.parse(todayIso() + "T12:00:00")) / 86400000);
  return isNaN(n) ? Number(r.days || 0) : n;
}
function whenText(r) {
  if (!r.due) return "";
  const n = dueDays(r);
  // "14 days over" is a fact he can act on; a bare red dot is not.
  if (n < 0) return Math.abs(n) + (Math.abs(n) === 1 ? " day over" : " days over");
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  return "in " + n + " days";
}
function taskRow(r, section) {
  const over = r.due && dueDays(r) < 0;
  const li = el("li", { class: "due tickrow" + (over ? " over" : "") });
  li.setAttribute("data-tk", r.id);
  if (boardDone(r.id)) li.classList.add("done");
  li.appendChild(boardTick(r, section));
  const col = el("div", { class: "duecol" });
  col.appendChild(el("span", { class: "duetext" }, md(String(r.text || ""))));
  const meta = el("span", { class: "duemeta" });
  const w = whenText(r);
  if (w) meta.appendChild(el("span", { class: "duewhen" }, w));
  if (r.owner) meta.appendChild(el("span", { class: "dueowner" }, String(r.owner)));
  if (meta.childNodes.length) col.appendChild(meta);
  li.appendChild(col);
  return li;
}

// ---- fixed today: the only clocks on the screen ----
// Classes, meetings and exams from his calendar (front.anchors, built on the
// laptop and refreshed hourly) and lights out on a school night. Titles come
// from anyone who can send him an invite, so they are set as TEXT, never
// through md() (tribunal Red Team: a hostile invite must not plant a link).
function fixedSection(fp) {
  const now = new Date();
  const { list, current, next, loaded } = anchorsFor(fp, todayIso(), now);
  const sec = el("section", { class: "front-due" });
  sec.appendChild(el("h2", {}, "Fixed today"));
  const lead = el("p", { class: "front-clear", style: "font-style:normal" });
  if (current) lead.textContent = "Now: " + current.title + ", until " + clock(current.end);
  else if (next && loaded) lead.textContent = "Next: " + next.title + " at " + clock(next.at) + ", " + inWords(next.at - now);
  else if (!loaded) lead.textContent = "Your calendar has not reached the phone today. The laptop adds it when it next wakes.";
  else lead.textContent = list.length ? "Nothing fixed left today." : "Nothing fixed today.";
  sec.appendChild(lead);
  // the Mac's night-shift line (front.night, darkhold via push_brief), only
  // when it was written today; laptop-made text, still set as text
  const night = fp && fp.night;
  if (night && night.line && String(night.asof || "").slice(0, 10) === todayIso()) {
    sec.appendChild(el("p", { class: "boardnote" })).textContent = String(night.line).slice(0, 200);
  }
  if (!list.length) return sec;
  const item = (a, past) => {
    const li = el("li", { class: "due" + (past ? " done" : ""), style: "flex-direction:row;gap:11px" });
    li.appendChild(el("span", { class: "duewhen", style: "flex:0 0 auto" })).textContent = clock(a.at);
    li.appendChild(el("span", { class: "duetext" })).textContent = a.title;
    return li;
  };
  // what already ended folds away, so the list below is on the first screen
  // (tribunal Usability)
  const done = list.filter((a) => (a.end || a.at) <= now && a !== current);
  const ahead = list.filter((a) => !done.includes(a));
  const ul = el("ul", { class: "duelist" });
  ahead.forEach((a) => ul.appendChild(item(a, false)));
  sec.appendChild(ul);
  if (done.length) {
    const det = el("details", {});
    det.appendChild(el("summary", { class: "boardnote" }, done.length + " earlier today"));
    const pu = el("ul", { class: "duelist" });
    done.forEach((a) => pu.appendChild(item(a, true)));
    det.appendChild(pu);
    sec.appendChild(det);
  }
  return sec;
}

// ---- the day's news episode, one line that opens Listen ----
// The index only (a few hundred bytes), once a day; never the audio, which is
// Listen's to fetch (tribunal Red Team, Ledger).
const NEWS_KEY = "crystal.today.news";
function listenLine() {
  const sec = el("section", { class: "front-tabs" });
  const paint = (meta) => {
    sec.innerHTML = "";
    if (!meta) { sec.hidden = true; return; }
    sec.hidden = false;
    const btn = el("button", { type: "button", "data-usage": "tablink", class: "tablink" });
    btn.appendChild(el("span", { class: "tabname" }, "Listen"));
    const mins = meta.seconds ? ", " + Math.round(meta.seconds / 60) + " min" : "";
    btn.appendChild(el("span", { class: "tabtop" })).textContent = "▶ " + String(meta.title || "Today's news") + mins;
    btn.addEventListener("click", () => go("#/listen"));
    const ul = el("ul", { class: "tabstrip" });
    ul.appendChild(el("li", { class: "tabline" })).appendChild(btn);
    sec.appendChild(ul);
  };
  const today = todayIso();
  const cached = lsGet(NEWS_KEY, null);
  if (cached && cached.date === today && cached.meta) { paint(cached.meta); return sec; }
  paint(null);
  api("/episode").then((d) => {
    const meta = todaysNews((d && d.items) || [], today);
    // a miss is not cached: the episode may land later in the morning
    if (meta) lsSet(NEWS_KEY, { date: today, meta });
    paint(meta);
  }).catch(() => {});
  return sec;
}

// ---- next up: one ordered list ----
// Today's action cards: top-level work items from the morning build (paper,
// interview rep, outreach block). Floor items and groups stay where they are.
const ACTION_KINDS = new Set(["action", "outreach", "answer", "listen"]);
function actionItems() {
  return (brief.timeline || []).filter((it) => it.kind !== "group" && it.floor !== true && ACTION_KINDS.has(it.kind));
}

function nextRow(x, date) {
  if (x.kind === "action") return row(date, x.item, { reason: x.reason });
  const r = x.row;
  let li;
  if (/^tk-/.test(String(r.id || ""))) {
    li = taskRow(r, x.section);
  } else {
    // a due row from another note: shown, read-only, nowhere to write it back
    li = el("li", { class: (r.days || 0) < 0 ? "due over" : "due" });
    li.appendChild(el("span", { class: "duetext" }, md(String(r.text || ""))));
  }
  // the reason replaces the bare date: "2 days over", "recruiter", "due Fri"
  let meta = li.querySelector(".duemeta");
  if (!meta) {
    meta = el("span", { class: "duemeta" });
    (li.querySelector(".duecol") || li).appendChild(meta);
  }
  const when = meta.querySelector(".duewhen") || meta.insertBefore(el("span", { class: "duewhen" }), meta.firstChild);
  when.textContent = x.reason;
  return li;
}

function nextSection(fp, date, acts, placed) {
  const sec = el("section", { class: "front-due" });
  const head = el("h2", {}, "Next up");
  sec.appendChild(head);
  const age = frontAge(fp, new Date());
  // yesterday's "updated 9:05 pm" must not read as today's (tribunal Engineer)
  const at = age === null ? null : new Date(Date.parse(fp.asof));
  const day = !at || String(fp.asof).slice(0, 10) === todayIso() ? "" : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][at.getDay()] + " ";
  if (age !== null) {
    head.appendChild(el("span", { class: "foldn", style: "margin-left:8px" })).textContent = "updated " + day + clock(at);
  }
  const ul = el("ul", { class: "duelist" });
  if (age !== null && age > STALE_MS) {
    // a list that looks live but is hours old is how he stops trusting it
    ul.style.opacity = ".55";
    sec.appendChild(el("p", { class: "front-clear" },
      "This list is from " + day + clock(at) + ". The laptop refreshes it every hour while it is awake."));
  }
  const { rows, more } = nextList(fp, acts, todayIso());
  if (!rows.length) {
    sec.appendChild(el("p", { class: "front-clear" }, "Nothing is due and nothing is next. The board is clear."));
    return sec;
  }
  rows.forEach((x) => {
    if (x.kind === "action") placed.add(x.item.id);
    if (x.kind !== "overdue") { ul.appendChild(nextRow(x, date)); return; }
    // more than three overdue: one row, opened on a tap, so the pile does not
    // take every slot of the list
    const li = el("li", { class: "due over", style: "display:block" });
    const det = el("details", {});
    const sum = el("summary", {});
    sum.appendChild(el("span", { class: "duetext" })).textContent = x.reason + ", oldest first";
    det.appendChild(sum);
    const inner = el("ul", { class: "duelist" });
    x.rows.forEach((y) => inner.appendChild(nextRow(y, date)));
    det.appendChild(inner);
    li.appendChild(det);
    ul.appendChild(li);
  });
  sec.appendChild(ul);
  if (more) sec.appendChild(el("p", { class: "boardnote" }, "And " + more + " more on the task board below."));
  return sec;
}

// ---- the daily floor and the rest of today ----
// The floor is whatever the payload marks floor:true (lights out, wake, write
// tomorrow's list), never a hand list.
function floorSection(date, placed) {
  const items = (brief.timeline || []).filter((it) => it.floor === true && !placed.has(it.id));
  const wrap = el("div", { class: "tl" });
  if (!items.length) return wrap;
  wrap.appendChild(el("div", { class: "tl-mark" }, "daily floor"));
  items.forEach((it) => { placed.add(it.id); wrap.appendChild(row(date, it)); });
  return wrap;
}

// Every other thing the day owes (morning routine, email people, the scanned
// list, the fun tick) still renders as a tick, because the meter and the
// "full day" pick count every leaf. Folded, so the day reads on one screen
// (8/17); on an earlier day there is no list above, so it starts open.
function restSection(date, placed) {
  const items = (brief.timeline || []).filter((it) => !placed.has(it.id));
  if (!items.length) return null;
  const leaves = flatItems(items);
  const det = el("details", { class: "boardfold" });
  det.open = !!viewDate && viewDate !== todayIso();
  const sum = el("summary", {});
  sum.appendChild(el("span", { class: "foldtitle" }, "Rest of today"));
  const n = el("span", { class: "foldn", style: "margin-left:8px" });
  // how many are still open, never "0 of 18": a fraction reads as behind
  const count = () => { n.textContent = String(leaves.filter((x) => !doneMap[x.id]).length); };
  count();
  sum.appendChild(n);
  det.appendChild(sum);
  const wrap = el("div", { class: "tl", style: "margin-top:6px" });
  items.forEach((it) => wrap.appendChild(it.kind === "group" ? groupRow(date, it) : row(date, it)));
  wrap.addEventListener("change", count);
  det.appendChild(wrap);
  const sec = el("section", { class: "front-due" });
  sec.appendChild(det);
  return sec;
}

// The whole open board, one fold per Tasks.md section. The first fold (NOW)
// starts open; after that each fold remembers how he left it, by title.
function taskBoard(sections) {
  const sec = el("section", { class: "front-due front-board" });
  const total = sections.reduce((n, s) => n + (s.rows || []).length, 0);
  sec.appendChild(el("h2", {}, "Task board · " + total + " open"));
  const saved = lsGet("crystal.boardOpen", null) || {};
  sections.forEach((s, i) => {
    const det = el("details", { class: "boardfold" });
    det.open = s.title in saved ? !!saved[s.title] : i === 0;
    const sum = el("summary", {});
    sum.appendChild(el("span", { class: "foldtitle" }, md(String(s.title || "Tasks"))));
    sum.appendChild(el("span", { class: "foldn" }, String((s.rows || []).length)));
    det.appendChild(sum);
    det.addEventListener("toggle", () => {
      const cur = lsGet("crystal.boardOpen", null) || {};
      cur[s.title] = det.open;
      lsSet("crystal.boardOpen", cur);
    });
    const ul = el("ul", { class: "duelist" });
    (s.rows || []).forEach((r) => ul.appendChild(taskRow(r, s.title)));
    det.appendChild(ul);
    sec.appendChild(det);
  });
  sec.appendChild(el("p", { class: "boardnote" },
    "Tick a row when it is done. The laptop closes it in Tasks.md within the hour."));
  return sec;
}

// The daily audit's verdict (crystal-assistant/crystal_audit.py): one line,
// the findings one tap away, so a stale tab is said out loud instead of simply
// looking abandoned.
function healthSection(h) {
  const sec = el("section", { class: "front-health" });
  const det = el("details", {});
  const sum = el("summary", {});
  sum.appendChild(el("span", { class: "hl" }, md(String(h.line || ""))));
  det.appendChild(sum);
  if (Array.isArray(h.items) && h.items.length) {
    const ul = el("ul", {});
    h.items.forEach((t) => ul.appendChild(el("li", {}, md(String(t)))));
    det.appendChild(ul);
  }
  sec.appendChild(det);
  return sec;
}

function tabStrip(tabs) {
  const sec = el("section", { class: "front-tabs" });
  sec.appendChild(el("h2", {}, "Everything else"));
  const ul = el("ul", { class: "tabstrip" });
  tabs.forEach((t) => {
    const route = TAB_ROUTE[t.tab];
    if (!route) return;                       // a tab this build does not have
    const li = el("li", { class: t.empty ? "tabline empty" : "tabline" });
    const btn = el("button", { type: "button", "data-usage": "tablink", class: "tablink" });
    btn.appendChild(el("span", { class: "tabname" }, String(t.label || t.tab)));
    btn.appendChild(el("span", { class: "tabtop" }, md(String(t.line || ""))));
    btn.addEventListener("click", () => go("#/" + route));
    li.appendChild(btn);
    ul.appendChild(li);
  });
  sec.appendChild(ul);
  return sec;
}

function header() {
  const head = el("header", {});
  const stamp = brief ? fmtBuilt(brief.built) : "";
  head.appendChild(el("div", { class: "eyebrow" }, "🔮 crystal · today" + (stamp ? " · " + stamp : "")));
  if (brief) {
    const day = String(brief.day || "").replace(/,\s*\d{4}\s*$/, "").replace(/ 0(\d)/, " $1");
    head.appendChild(el("h1", {}, md(day)));
    if (brief.strap) head.appendChild(el("div", { class: "strap" }, md(brief.strap)));
  } else {
    head.appendChild(el("h1", {}, "Today"));
  }
  const row = el("div", { class: "headrow" });
  row.appendChild(el("div", { class: "meter" },
    '<span><b id="ndone">0</b> of <b id="ntot">0</b> closed</span><span id="sync"></span>'));
  row.appendChild(wakeButton());
  head.appendChild(row);
  return head;
}

function paintMeter() {
  const ids = Object.keys(doneMap);
  const nd = document.getElementById("ndone"), nt = document.getElementById("ntot");
  if (nd && nt) {
    nd.textContent = ids.filter((i) => doneMap[i]).length;
    nt.textContent = ids.length;
  }
}

// ---------- the timeline ----------
// A group (kind "group") is one row holding child ticks, possibly nested one
// level deeper (Morning routine > Supplements). The leaves are what the day
// owes: the meter and the done map count leaves, never the group rows
// themselves.
export function flatItems(items) {
  const out = [];
  (items || []).forEach((it) => {
    if (it.kind === "group") out.push(...flatItems(it.children));
    else out.push(it);
  });
  return out;
}

function tierClass(it) {
  const t = String(it.tier || "work");
  return "t-" + (t === "flex" || t === "fun" ? "flex" : t);
}

// the scan belongs to the night floor item (the handwritten list). Derived from
// metadata, never from a slug: floor:true + night is that item by construction.
const isScanItem = (it) => it.kind === "scan" || (it.floor === true && it.t === "night");

// `flat` ({reason}) draws the same row as an item of the Next list: same tick,
// same doneMap, so the meter still counts it, in the list's look.
function row(date, it, flat) {
  const r = flat
    ? el("li", { class: "due tickrow" + (doneMap[it.id] ? " done" : ""), style: "flex-wrap:wrap" })
    : el("div", { class: "tl-row " + tierClass(it) + (doneMap[it.id] ? " done" : "") });
  // B1: the tick carries the item's full metadata; outreach retirement and the
  // vault merge both key off target.
  const extra = {
    kind: it.kind || "task",
    section: it.section || "",
    label: it.ticklabel || it.label,
    target: it.target || "",
  };
  const ctl = tickControl(date, it.id, doneMap[it.id], extra, (on) => {
    doneMap[it.id] = on;
    r.classList.toggle("done", on);
    paintMeter();
  });
  // RL16: reading an old day is fine, claiming an evening on it is not. The
  // fun ledger only moves forward.
  if (it.kind === "fun" && viewDate && viewDate !== todayIso()) {
    ctl.querySelector("input").disabled = true;
    ctl.title = "Not back-fillable. The ledger only moves forward.";
  }
  r.appendChild(ctl);

  const hasDetail = !!it.detail || isScanItem(it);
  // the glyph is ours, not the payload's, so it is concatenated OUTSIDE md()
  const pen = it.section === PEN_SECTION ? '<span class="pen">✎ </span>' : "";
  const lab = el("button", { type: "button", "data-usage": "task-detail", class: "tl-lab", "data-more": hasDetail ? "1" : "0" },
    pen + md(it.label));
  r.appendChild(lab);
  if (flat && flat.reason) {
    const meta = el("span", { class: "duemeta" });
    meta.appendChild(el("span", { class: "duewhen" })).textContent = flat.reason;
    r.appendChild(meta);
  }

  if (!hasDetail) return r;

  const det = el("div", { class: "tl-detail" });
  det.hidden = true;
  det.style.flex = "1 0 100%";
  if (it.detail) {
    const dm = el("div", { class: "tl-dm" });
    blockMd(dm, it.detail);
    det.appendChild(dm);
  }
  if (isScanItem(it)) scanControl(det);
  r.appendChild(det);
  lab.addEventListener("click", () => {
    det.hidden = !det.hidden;
    r.classList.toggle("open", !det.hidden);
  });
  return r;
}

// One row, children hidden behind it, collapsed on arrival: closed means ALL
// subcategories hidden, so the day reads on one screen (David, 2026-08-17).
// The counter counts DIRECT children only, a nested group counting as one of
// them (done when every leaf inside it is done); the nested group carries its
// own "n of m". A NESTED group also gets a real checkbox: derived when its
// leaves are ticked one by one, and ticking IT cascades to every leaf ("end
// of the day, I know I took all of my supplements", one tap). The top-level
// group row stays checkbox-free; a stray tap there would claim the whole
// morning.
function groupRow(date, it, nested) {
  const r = el("div", { class: "tl-row tl-group " + tierClass(it) });
  const kids = it.children || [];
  const leaves = flatItems([it]);
  const lab = el("button", { type: "button", "data-usage": "task-detail", class: "tl-lab", "data-more": "1" }, md(it.label));
  const count = el("span", { class: "gcount" }, "");
  const kidsBox = el("div", { class: "tl-kids" });
  kidsBox.hidden = true;
  let box = null;

  const childDone = (k) =>
    k.kind === "group" ? flatItems([k]).every((x) => !!doneMap[x.id]) : !!doneMap[k.id];
  const paintKids = () => {
    kidsBox.innerHTML = "";
    kids.forEach((k) => kidsBox.appendChild(k.kind === "group" ? groupRow(date, k, true) : row(date, k)));
  };
  const paintCount = () => {
    const n = kids.filter(childDone).length;
    count.textContent = n + " of " + kids.length;
    const all = kids.length > 0 && n === kids.length;
    r.classList.toggle("done", all);
    if (box) box.checked = all;
  };

  if (nested) {
    const tick = el("label", { class: "tk" });
    box = document.createElement("input");
    box.type = "checkbox";
    box.setAttribute("aria-label", it.label + ", all of them");
    box.addEventListener("change", () => {
      const on = box.checked;
      leaves.forEach((k) => {
        if (!!doneMap[k.id] === on) return;
        setTick(date, k.id, on, {
          kind: k.kind || "task", section: k.section || "",
          label: k.ticklabel || k.label, target: k.target || "",
        });
        doneMap[k.id] = on;
      });
      paintKids();
      paintCount();
      paintMeter();
    });
    tick.appendChild(box);
    tick.appendChild(el("span", { class: "box" },
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.5l5 5 10-11"/></svg>'));
    r.appendChild(tick);
  }

  // any tick anywhere below bubbles a change event up through this container
  kidsBox.addEventListener("change", paintCount);
  lab.addEventListener("click", () => {
    kidsBox.hidden = !kidsBox.hidden;
    r.classList.toggle("open", !kidsBox.hidden);
  });
  r.appendChild(lab);
  r.appendChild(count);
  r.appendChild(kidsBox);
  paintKids();
  paintCount();
  return r;
}

// ---------- the scan ----------
function scanControl(det) {
  const btn = el("button", { type: "button", "data-usage": "scan-list", class: "scanbtn" }, "Photograph the list");
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.setAttribute("capture", "environment");
  input.style.display = "none";
  const stat = el("div", { class: "live" }, "");
  btn.addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    stat.textContent = "Shrinking…";
    try {
      const blob = await downscale(file, 1400);
      await uploadEnqueue({ kind: "scan", date: brief.date, blob });
      stat.textContent = "Saved on the phone. It goes up on the next signal.";
    } catch (e) {
      stat.textContent = "That image would not open. Try the photo again.";
    }
    input.value = "";
  });
  det.appendChild(btn);
  det.appendChild(input);
  det.appendChild(stat);
}

// Decode through createImageBitmap, falling back to a data: URL. Never a
// blob: URL: the page's img-src is 'self' data: and a blob URL would be blocked.
async function downscale(file, max) {
  const src = window.createImageBitmap ? await createImageBitmap(file) : await imgFromDataUrl(file);
  const w = src.width, h = src.height;
  const scale = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  if (src.close) src.close();
  return new Promise((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), "image/jpeg", 0.8));
}

function imgFromDataUrl(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => rej(new Error("decode failed"));
      img.src = fr.result;
    };
    fr.onerror = () => rej(new Error("read failed"));
    fr.readAsDataURL(file);
  });
}

// yesterday's list, as a thumbnail the pipeline embedded. Tap pulls the full
// JPEG through the key-gated route and swaps it in as a data URL: the image is
// never built by concatenating anything into HTML.
function scanCard(thumb) {
  const date = shiftIso(-1);
  const card = el("button", { type: "button", "data-usage": "scan-row", class: "scanrow" });
  const img = new Image();
  img.alt = "Yesterday's handwritten list";
  img.src = thumb;
  const meta = el("div", {});
  meta.appendChild(el("div", { class: "t" }, "Yesterday's list"));
  meta.appendChild(el("div", { class: "s" }, "tap for the full page"));
  card.appendChild(img);
  card.appendChild(meta);
  const holder = el("div", {});
  holder.appendChild(card);
  card.addEventListener("click", () => {
    if (holder.querySelector(".scanfull")) { holder.querySelector(".scanfull").remove(); return; }
    meta.querySelector(".s").textContent = "opening…";
    fetch(WORKER + "/scan?date=" + date, { headers: { "x-brief-key": key() } })
      .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
      .then((b) => new Promise((res) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.readAsDataURL(b);
      }))
      .then((dataUrl) => {
        const full = new Image();
        full.className = "scanfull";
        full.alt = "Yesterday's handwritten list, full page";
        full.src = dataUrl;
        holder.appendChild(full);
        meta.querySelector(".s").textContent = "tap to close";
      })
      .catch(() => { meta.querySelector(".s").textContent = "not on the Worker any more"; });
  });
  return holder;
}

// ---------- wake lock ----------
// WebKit kept Wake Lock broken in home-screen standalone apps until iOS 18.4,
// so the request is wrapped and a rejection is a real state on the button. The
// toggle reflects the SENTINEL, never the tap.
let wantWake = false;
let sentinel = null;
let wakeState = "off"; // off | on | na

// Exported 2026-08-22 so the Listen tab can carry the same toggle: he listens
// on the gym floor with the phone down, which is the other place a dark screen
// costs him something. One implementation, one sentinel, two screens.
export function wakeButton() {
  const b = el("button", { type: "button", "data-usage": "keep-awake", class: "wake", "data-state": wakeState, "aria-label": "Keep the screen awake" }, "🌙");
  b.title = "Keep the screen awake";
  b.addEventListener("click", async () => {
    if (sentinel) {
      wantWake = false;
      try { await sentinel.release(); } catch (e) {}
      sentinel = null;
      wakeState = "off";
    } else {
      wantWake = true;
      await acquireWake();
    }
    paintWake();
  });
  return b;
}

function paintWake() {
  document.querySelectorAll(".wake").forEach((b) => {
    b.setAttribute("data-state", wakeState);
    b.title = wakeState === "na"
      ? "This browser refused to keep the screen awake"
      : "Keep the screen awake";
  });
}

// A rejection is two different facts wearing one error. No API at all, or an
// old iOS that never grants it, is "na" and the button should say so. A
// rejection while the page is not the active document is transient, worth one
// retry, and must not brand the feature dead for the rest of the session.
async function acquireWake(retried) {
  if (!navigator.wakeLock) { wakeState = "na"; return; }
  try {
    sentinel = await navigator.wakeLock.request("screen");
    wakeState = "on";
    sentinel.addEventListener("release", () => { sentinel = null; wakeState = "off"; paintWake(); });
  } catch (e) {
    sentinel = null;
    if (document.visibilityState !== "visible") { wakeState = "off"; return; }
    if (!retried) { await acquireWake(true); return; }
    wakeState = "na";
  }
}

// RL15: the screen going dark is the commonest way a recording dies. Held for
// the length of the take, and only released if the recorder is what took it.
//
// EXPORTED 2026-08-22 for the DESK BUBBLE (app.js), the recorder David
// actually uses, on every tab. He reported the symptom twice as "a timeout
// thing, it goes for like 30 seconds and it stops", and then named the cause
// himself: "add the whole Netflix like thing so that the screen won't go dark.
// You've implemented that for me before, so just do the same thing." He was
// right. The phone's auto-lock suspends the page and MediaRecorder dies with
// it; nothing in our code was stopping at 30 seconds, the SCREEN was. Same
// lock, same guards, now held for the bubble too (app.js).
let recHeldWake = false;

export async function holdWakeForRec() {
  if (sentinel) return; // the toggle already holds one, leave it alone
  wantWake = true;
  await acquireWake();
  recHeldWake = !!sentinel;
  paintWake();
}

export async function dropWakeForRec() {
  if (!recHeldWake) return;
  recHeldWake = false;
  wantWake = false;
  if (sentinel) { try { await sentinel.release(); } catch (e) {} sentinel = null; }
  wakeState = "off";
  paintWake();
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (wantWake && !sentinel) acquireWake().then(paintWake);
  // RL9: the phone was in a pocket over midnight. The board on screen is
  // yesterday's, so go get today's before he ticks anything against it.
  if (isTab("today") && !viewDate && brief && brief.date !== todayIso()) loadToday(true);
});

// ---------- scoreboard, cards, capture ----------
function scoreboard(rows) {
  const t = el("section", { class: "score" });
  t.appendChild(el("div", { class: "eyebrow" }, "scoreboard · this week"));
  rows.forEach((r) => {
    const row = el("div", { class: "row" });
    row.appendChild(el("span", { class: "num" }, md(r.week)));
    row.appendChild(el("span", { class: "lbl" }, md(r.label)));
    if (r.goal) row.appendChild(el("span", { class: "goal" }, md(r.goal)));
    t.appendChild(row);
  });
  return t;
}

const foldKey = (title) => String(title).replace(/\(.*$/, "").trim();

// v2 cards are {title, md}; v1 cards are {title, blocks[], tick}. One renderer
// handles both, because cached history days still arrive in the old shape.
function renderCards(into, cards, date, local) {
  cards.forEach((card) => {
    const fk = foldKey(card.title);
    const d = el("details", { class: "card" });
    // Every card is collapsed on arrival, v1 and v2 alike: they are reference,
    // not surface, and a wall of open v1 cards buried the timeline. The
    // remembered fold state still applies once he opens one.
    d.addEventListener("toggle", () => {
      const f = lsGet("brief.fold", {});
      if (d.open) delete f[fk]; else f[fk] = true;
      lsSet("brief.fold", f);
    });
    const sum = el("summary", {});
    sum.appendChild(el("span", { class: "t" }, md(card.title)));
    sum.appendChild(el("span", { class: "n" }, ""));
    d.appendChild(sum);
    const body = el("div", { class: "cardbody" });

    if (card.tick) {
      const checked = isDone({ id: card.tick.id, state: card.tick.checked }, local, brief.built);
      body.appendChild(legacyTick(date, card.tick.id, md(card.tick.label), checked, {
        kind: card.kind || "action", section: card.title,
        label: card.tick.label, target: card.tick.target || "",
      }, "cardtick"));
    }
    if (card.md) blockMd(body, card.md);
    let ul = null;
    (card.blocks || []).forEach((b) => {
      if (b.t === "li") {
        if (!ul) { ul = el("ul", {}); body.appendChild(ul); }
        ul.appendChild(el("li", {}, md(b.md)));
        return;
      }
      ul = null;
      if (b.t === "tick") {
        const checked = isDone({ id: b.id, state: b.checked }, local, brief.built);
        body.appendChild(legacyTick(date, b.id, md(b.md), checked, {
          kind: "task", section: card.title, label: String(b.md).slice(0, 120),
        }));
      } else {
        body.appendChild(el("p", b.t === "num" ? { class: "num" } : {}, md(b.md)));
      }
    });
    d.appendChild(body);
    into.appendChild(d);
  });
}

function legacyTick(date, id, textHtml, checked, extra, cls) {
  const lab = el("label", { class: "tick" + (cls ? " " + cls : "") + (checked ? " done" : "") });
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = checked;
  box.addEventListener("change", () => {
    setTick(date, id, box.checked, extra);
    lab.classList.toggle("done", box.checked);
    // only ids the meter is already counting, so a v2 card tick never inflates
    // the timeline total
    if (id in doneMap) { doneMap[id] = box.checked; paintMeter(); }
  });
  lab.appendChild(box);
  lab.appendChild(el("span", { class: "box" },
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.5l5 5 10-11"/></svg>'));
  lab.appendChild(el("span", { class: "txt" }, textHtml));
  return lab;
}

// The old board has no timeline, so its ticks ARE the day: the meter counts
// them, merged by the same rule the timeline uses.
function legacyBoard() {
  const app = el("div", { id: "app" });
  const local = localTicks(brief.date);
  (brief.cards || []).forEach((c) => {
    if (c.tick) doneMap[c.tick.id] = isDone({ id: c.tick.id, state: c.tick.checked }, local, brief.built);
    (c.blocks || []).forEach((b) => {
      if (b.t === "tick") doneMap[b.id] = isDone({ id: b.id, state: b.checked }, local, brief.built);
    });
  });
  renderCards(app, brief.cards || [], brief.date, local);
  return app;
}

// "Tell Crystal" used to live here; the floating bubble on every tab is the
// write side now, and the Desk board (desk.js boardSection) took this spot.
