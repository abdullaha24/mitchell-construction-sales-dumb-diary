// ---- Instant saves: a queue sent one at a time, in order (spec 005) ----
// Each entry keeps its own copy of what he typed (entry.state), so retrying never depends
// on phone storage and entries can't overwrite each other. Statuses: 'saving' (waiting or
// being sent), 'checking' (kept from last time: to be asked about and sent again), 'failed'.
// Spec 015 (ADR-0014): a save that failed without a refusal from Google is sent again by itself
// (signal back, the app opened, every 60 s), one at a time, oldest first, from one tab only.
// (A browser check may shorten these through window.__timing; nothing else sets it.)
// then "Still sending…"
var SLOW_MS = (window.__timing && window.__timing.slow) || 30000;
// then "not saved" and the next goes
var GIVE_UP_MS = (window.__timing && window.__timing.giveUp) || 120000;
// how often waiting saves are tried again by themselves
var RESEND_MS = (window.__timing && window.__timing.resend) || 60000;
// a save older than this is asked about in Google's history first (spec 015: 5 hours)
var LONG_MS = 5 * 60 * 60 * 1000;
// the failed entry the open form / update is bound to
var retrying = null;
// this tab, and the storage that says which open tab sends by itself
// (one claim per queue key: a v18 tab and a v2 tab of the same man never hold each other's resend back)
var TAB = newSaveId(), TAB_KEY = QUEUE_KEY.replace('.queue', '.tab');
var asking = 0, lastAsk = 0;
// Saves gone from the queue (sent, or dropped), so another open tab's copy never brings them back.
var gone = {}, GONE_KEY = 'salesdiary.gone.' + KEY;
// The stored queue is the truth his open tabs share (spec 015): merged by save on every write.
function saveQueue() { syncQueue(); keep(); sumUnsent(); sumRedraw(); unsentBanner(); if (hooks.queue) hooks.queue(); }
// (stamped: a write the same as this tab last saw still reaches the others, whose copy may differ)
function keep() {
  gone._ = Date.now();
  if (queue[0]) queue[0].w = gone._;
  store(QUEUE_KEY, queue); store(GONE_KEY, gone);
}
// 1: saves of this tab went (another sent them); 2: the stored copy lacked some of this tab's, or
// still had some that went.
function syncQueue() {
  var g = fetchStored(GONE_KEY) || {}, t = Date.now(), i, m = 0, ids = {};
  for (i in gone) { if (!g[i]) m = 2; g[i] = gone[i]; }
  for (i in g) if (t - g[i] > 864e5) delete g[i];
  gone = g;
  for (i = queue.length - 1; i >= 0; i--) if (gone[queue[i].id]) { if (hooks.removed) hooks.removed(queue[i]); queue.splice(i, m |= 1); }
  var stored = fetchStored(QUEUE_KEY);
  if (Array.isArray(stored)) stored.forEach((e) => { if (e && !gone[e.id]) addStored(ids[e.id] = e); else m |= 2; });
  queue.forEach((e) => { if (!ids[e.id]) m |= 2; });
  return m;
}
// Another tab of his saved or sent: its saves join this one's (any tab may send them); what its
// write missed of this one's (both wrote at once) is written back.
addEventListener('storage', (e) => {
  if (isDead() || !fresh || (e.key !== QUEUE_KEY && e.key !== GONE_KEY)) return;
  var m = syncQueue();
  if (m & 2) keep();
  if (m & 1) refreshAll();
  sumUnsent(); unsentBanner(); redraw(); resend();
});
// What is on screen again: the list, or a summary's site list (spec 011) where he is in it.
function redraw() { if (screen === 'list') renderList(); else if (!(hooks.redraw && hooks.redraw())) sumRedraw(); }
function sumRedraw() {
  if (sum.l && screen === 'summary') { var y = scrollY; renderSum(); scrollTo(0, y); }
}
function readable(error) {
  var message = (error && error.message) || String(error || '');
  if ((typeof navigator !== 'undefined' && navigator.onLine === false) ||
      /network|connection|HTTP 0|failed to fetch|timed? ?out/i.test(message)) {
    return 'Not saved: no signal.';
  }
  return message.replace(/^(Exception|Error):\s*/, '') || 'Something went wrong.';
}
// ---- BEGIN queue rules (spec 015; loaded as they are by tests/interleave.test.js) ----
// the minute a save waits (1, 5, then 15 of them) after "Something went wrong" (a browser check may shorten it: window.__timing.wait)
var WAIT_MS = 6e4;
// Google refused it (an error with one of the app's own refusals): it says why. Busy, Google's
// passing errors and no answer at all are "not sent", and go again by themselves.
function refusedError(message) { return /doesn't work|isn't in your list|isn't in the diary/.test(message); }
// A save that didn't go through: refused (Google answered why: never sent again by itself) or not
// sent. Stored on the save as a flag, never worked out again from its text. "Something went
// wrong" goes again at most 3 times, then counts as refused. 'failed': it failed at least once.
function failSave(e, message, refused) {
  // (it waits 1, 5, then 15 minutes before going again, so a short hiccup never turns it orange for good)
  if (!refused && /^Something went wrong/.test(message)) e.wait = Date.now() + clockGap + [0, 1, 5, 15][e.tries = (e.tries || 0) + 1] * WAIT_MS;
  if (e.tries > 3) refused = 1;
  e.status = 'failed';
  e.message = message;
  e.refused = refused ? 1 : 0;
  e.failed = 1;
}
// A save kept on the phone by the version before spec 015 (no flag): sorted the same way, once,
// from what it said (the only time its text is read). One that may have reached Google (on its way
// when the app closed, "not sure", or a new site whose reply never came) is "Not sure it was saved"
// unless Google's 6-hour memory says it landed (old saves have no save_id to look for); the rest go again.
function oldEntry(e, now) {
  if (e.v) return;
  var m = e.message || '';
  e.v = 2;
  e.at = now;
  e.old = e.status !== 'failed' || /app was closed|Not sure/.test(m) || (e.fn === 'repAddSite' && /no signal/.test(m)) ? 1 : 0;
  if (e.status !== 'failed') return;
  e.failed = 1;
  e.refused = /no signal|app was closed|Not sure|Busy|^Something went wrong/.test(m) ? 0 : 1;
}
// Waiting to go again by itself (once its wait is over: after "Something went wrong", or, for one
// another tab had on its way, until that tab would have given up). Fix round 3: all in Google's
// time, known by then (a phone clock hours off never holds a save back).
function due(e) {
  var now = Date.now() + clockGap;
  return !(e.wait > now) && !(e.h && e.at + GIVE_UP_MS > now) && (e.status === 'checking' || (e.status === 'failed' && !e.refused));
}
// ---- END queue rules ----
if (window.__timing && window.__timing.wait) WAIT_MS = window.__timing.wait;
// When this save ID was first sent (a re-save with the same ID moves `at`, not this).
function firstOf(e) { return e.first || e.at; }
function warned(r) { var w = r.warning || {}; return !!(w.team || (w.mine && w.mine.length)); }
function savedToast(r) {
  var w = r.warning || {}, warn = '';
  if (ADMIN && (w.team || (w.mine && w.mine.length))) warn = 'Another site already has this number.';
  else if (w.team) warn = 'Someone in the team already works with this contact.';
  else if (w.mine && w.mine.length) warn = 'You already have this number: ' + w.mine.join(', ') + '.';
  if (r.notice) toast(warn ? r.notice + ' ' + warn : r.notice);
  else toast(warn ? 'Saved. ' + warn : 'Saved');
}
function removeEntry(entry) {
  if (hooks.removed) hooks.removed(entry);
  var at = queue.indexOf(entry);
  if (at >= 0) queue.splice(at, 1);
  gone[entry.id] = Date.now();
}
// Puts a save in the queue (replacing the failed one it retries) and shows it at once.
function enqueue(entry, replaces) {
  if (dead) return;
  // The time of the FIRST send of this save ID survives a re-save by hand (same ID): lateRetry and the
  // history question go by it, never by the re-save's own time (fix round 1).
  var first = replaces && replaces.id === entry.id ? firstOf(replaces) : 0;
  if (replaces) removeEntry(replaces);
  // Spec 011: its site only the admin's summary brought (kept with the save, for a reload).
  if (sum.c[entry.card.id]) entry.sumOnly = 1;
  entry.status = 'saving';
  entry.message = '';
  entry.v = 2;
  entry.at = Date.now() + clockGap;
  entry.first = first || entry.first || entry.at;
  delete gone[entry.id];
  queue.push(entry);
  saveQueue();
  showCard(entry.card);
  sendNext();
}
function showCard(card) {
  if (!data.sites) return;
  applied++;
  // (spec 017 M3: a save with no site of its own, an order or a customer: its page puts it on screen)
  if (card.x) return hooks.x && hooks.x(card);
  var at = -1;
  for (var i = 0; i < data.sites.length; i++) if (data.sites[i].id === card.id) at = i;
  if (at >= 0) data.sites[at] = clone(card);
  // A site only the admin's summary brought (spec 011) stays out of his page's sites.
  else if (sum.c[card.id] || (entryFor(card.id) || {}).sumOnly) sum.c[card.id] = clone(card);
  else data.sites.unshift(clone(card));
}
function entryFor(siteId) {
  for (var i = queue.length - 1; i >= 0; i--) if (queue[i].card.id === siteId) return queue[i];
  return null;
}
function laterPending(entry) {
  var after = queue.indexOf(entry);
  for (var i = after + 1; i < queue.length; i++) {
    if (queue[i].card.id === entry.card.id && queue[i].status !== 'failed') return true;
  }
  return false;
}
// Google confirmed a save (possibly late, after it was shown as not saved).
function applySuccess(entry, r) {
  removeEntry(entry);
  // A late reply of a save that a later, confirmed save already carried says nothing new.
  if (superseded[entry.id]) { saveQueue(); redraw(); return; }
  (entry.carries || []).forEach((id) => { superseded[id] = true; });
  // what Google has now (spec 008)
  if (r.site) confirmed[r.site.id] = snap(r.site);
  if (ADMIN && r.site) r.site = adminMerge(r.site);
  // Older failed saves of the same site are replaced by this newer one. An Update also
  // replaces a failed snooze: it set the follow-up itself (spec 007). An Update replaces only
  // the saves its form was opened over ('carries': their changes went with it, spec 008).
  for (var i = queue.length - 1; i >= 0; i--) {
    var q = queue[i];
    var replaced = q.fn === entry.fn || (entry.fn === 'repUpdateSite' && q.fn === 'repSnoozeSite');
    if (entry.carries && entry.carries.indexOf(q.id) < 0) replaced = false;
    if (q.status === 'failed' && replaced && q.card.id === entry.card.id) removeEntry(q);
  }
  if (entry.card.x) {
    // (no site card to put in his list: repSaved below puts the reply on screen)
  } else if (!r.site) {
    // a reply from before this version: just reload his list
    refreshAll();
  } else if (!laterPending(entry)) {
    // The server's card replaces what he saw (a new site gets its real ID), unless a later
    // change of the same site is still on its way.
    // It keeps its place in the list (newest first stays true); only a site not shown yet goes on top.
    var at = -1, real = -1;
    for (var j = 0; j < data.sites.length; j++) {
      if (data.sites[j].id === entry.card.id) at = j;
      else if (data.sites[j].id === r.site.id) real = j;
    }
    // already reloaded under its real ID
    if (at >= 0 && real >= 0) data.sites.splice(at, 1);
    if (at >= 0 && real < 0) data.sites[at] = clone(r.site); else showCard(r.site);
  }
  if (r.areas) data.areas = r.areas;
  // (v2: the reply is kept while a load is in flight: that load's older reply is put right by it)
  if (owesLoads && loadBusy) appliedLog.push({ entry: entry, r: r });
  applied++;
  saveQueue();
  // A snooze (or Met / No answer) already said so when he tapped it; only a notice is worth a word.
  if ((entry.fn !== 'repSnoozeSite' && !entry.quick) || r.notice || warned(r)) savedToast(r);
  if (ADMIN) adminSaved(entry, r); else repSaved(entry, r);
  redraw();
  // a save went through: there is signal, so the others waiting can go too
  resend();
}
// Reloads the page's data (onFail: no signal or refused; the list stays as it is). Only the
// latest ask counts. Spec 015: the first one is the page's data (the page comes without it).
