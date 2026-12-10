// ---- His list kept on the phone (spec 015, ADR-0014), for the v2 page ----
// Kept under the scramble of his code (never the code), with Google's clock gap, so the next open shows it greyed at
// once. Upgrade path (spec 017 §8.2.7): what the v18 page kept under the same `kh` is read here too: its waiting saves
// (the v17 shapes: the server still takes them) go on in the queue; its list has no customers, so it is not shown (the
// v2 page waits for its own data); its drafts are left where they are.
function listKey() { return 'salesdiary.list.' + KEY; }
function repKeep() {
  var d = {};
  for (var x in data) if (x !== 'k') d[x] = data[x];
  store(listKey(), { d: d, g: clockGap });
}
function repStart() {
  verStart();
  var kept = fetchStored(listKey());
  if (kept && kept.d && kept.d.v2 && kept.d.sites) { data = kept.d; data.k = k; clockGap = kept.g || 0; }
  adoptOld();
  wire();
}
// Google's data came: keep it, take his scoreboard; the first time, move here, once, what was kept under an earlier link
// of his (a link the admin made again: its kept list is his): waiting saves and drafts.
function repFresh(first) {
  // The sheet went back to v17 (the migration was rolled back): this page cannot show it. The bar says so; saves wait on the phone.
  if (!data.v2) return rolledBack();
  sweepSoon();
  restoreTemps();
  if (data.scoreboard) { SB = data.scoreboard; sbN++; } else getScore();
  reindex();
  repKeep();
  if (!first) return;
  adopt(data.rep);
  carryDraft();
  eachKey((x, p) => { if (p[1] === 'list' && !(data.links || [KEY]).includes(p[2]) && ((fetchStored(x) || {}).d || {}).rep === data.rep) adopt(p[2], 1); });
  saveQueue();
}
// The v18 page's waiting saves (kept under 'queue.<kh>', the v17 shapes the server still takes) join this page's queue
// ('queue2.<kh>') and its key is emptied. A v18 tab left open keeps its saves in memory and writes them back under the old key
// whenever its queue changes, so this runs again whenever that key gets entries (the storage event): a save already adopted (or
// already gone) is skipped by its ID, and the server never runs a save ID twice anyway.
var ADOPTED_KEY = 'salesdiary.adopted.' + KEY;
function adoptOld() {
  var old = 'salesdiary.queue.' + KEY, list = fetchStored(old), g = fetchStored(GONE_KEY) || {}, n = 0;
  if (!Array.isArray(list)) return;
  // (IDs adopted once are remembered for 30 days: `gone` forgets after one, and a dropped save must not come back from a v18 tab's copy)
  var done = fetchStored(ADOPTED_KEY) || {}, now = Date.now();
  Object.keys(done).forEach((i) => { if (now - done[i] > 30 * 864e5) delete done[i]; });
  list.forEach((e) => {
    if (!e || g[e.id] || gone[e.id] || done[e.id] || queue.some((q) => q.id === e.id)) return;
    done[e.id] = now;
    if (/doesn't work/.test(e.message)) Object.assign(e, { status: 'checking', refused: 0, failed: 0 });
    addStored(e);
    n++;
  });
  // (emptied only when something NEW was adopted: a v18 tab writes its copy back, and emptying again for what is already here would
  // be answered by another write-back, for ever. The copy that stays is harmless: its IDs are in this queue or in `gone`.)
  store(ADOPTED_KEY, done);
  if (n) { keep(); store(old, null); }
  return n;
}
addEventListener('storage', (e) => {
  if (e.key === 'salesdiary.queue.' + KEY && !dead && adoptOld()) { sumUnsent(); unsentBanner(); redraw(); if (fresh) { resend(1); sendNext(); } }
});
// The v18 page's half-typed new site (its draft, under DRAFT_KEY itself) becomes this page's + Site draft: a new customer named
// like the site, with what was typed, kept once (the v18 draft goes). The v18 Update / order drafts have no form here.
function carryDraft() {
  var d = fetchStored(DRAFT_KEY);
  if (!d || !(d.name || d.contactName || d.phone) || fetchStored(DRAFT_KEY + '.f.site')) return;
  var st = newSiteState();
  Object.assign(st, { np: { name: d.name || '', buyerType: d.buyerType || '', contactName: d.contactName || '', phone: d.phone || '' }, name: d.name || '', named: 1,
    products: d.products || [], area: d.area || '', note: d.note || '' });
  store(DRAFT_KEY + '.f.site', st);
  store(DRAFT_KEY, null);
}
function eachKey(f) { try { Object.keys(localStorage).forEach((x) => f(x, x.split('.'))); } catch (e) {} }
function adopt(from, link) {
  (fetchStored('salesdiary.queue.' + from) || []).forEach((e) => {
    if (/doesn't work/.test(e.message)) Object.assign(e, { status: 'checking', refused: 0, failed: 0 });
    addStored(e);
  });
  eachKey((x, p) => {
    if (p[0] !== 'salesdiary' || p[2] !== from) return;
    var to = DRAFT_KEY + x.slice(17 + from.length);
    if (p[1] === 'draft' && localStorage.getItem(to) === null) localStorage.setItem(to, localStorage.getItem(x));
    localStorage.removeItem(x);
  });
  if (link) store('salesdiary.dead.' + from, { m: "This link doesn't work. Ask the admin for a new one." });
}
// This code no longer works: forget everything kept for it, and say so.
function repGone(message) {
  if ($('gone')) return;
  store(DEAD_KEY, { m: message });
  eachKey((x, p) => {
    if ((p[2] === KEY && p[1] !== 'dead') || (/^(queue|draft)$/.test(p[1]) && p[2] === data.rep)) localStorage.removeItem(x);
  });
  queue = []; fresh = false; dead = 1;
  closeSnooze(1);
  $('toast').style.display = 'none';
  clearTimeout(load.t); load = () => {};
  [].forEach.call(document.querySelectorAll('main,.top,.actions'), (n) => { n.hidden = true; });
  document.body.put(el('main', message, 'empty')).id = 'gone';
}
function wonStage() { return rules().closedStages.filter((st) => st !== rules().lostStage)[0]; }
// A save went through: keep the list; put the reply on screen; his scoreboard after a win, an order, or his first work of the day.
function repSaved(entry, r) {
  if (entry.card.x) xDone(entry, r);
  if (r.party && entry.fn !== 'repEditParty') realParty(entry, r.party);
  // A save Google had already done answers without the customer it made (a repeat: the reply of the first was lost). Its temporary
  // customer must not stay in his list as a ghost: what named it names the real one (it is renamed in place: it does not disappear),
  // and his list is asked for again.
  else if (entry.fn !== 'repEditParty' && !r.party) {
    var tmp = entry.card.x ? (entry.card.party || {}).id : entry.card.party, real = (r.order && r.order.party) || (r.site && r.site.party);
    if (/^p-/.test(tmp || '') && real) { becameReal(tmp, real); refreshAll(); }
  }
  // a site added offline got its real ID: the saves waiting for it (an order on it) name the real one
  if (entry.fn === 'repAddSite' && r.site && r.site.id !== entry.card.id) realSite(entry.card.id, r.site.id);
  // (a win made an order on Google's side that his page doesn't hold: his orders come again)
  var won = !!r.site && r.site.stage === wonStage() && /^rep(UpdateSite|AddSite)$/.test(entry.fn);
  // (the temporary order of a win is replaced by the real one the reply carries; without it, it stays until the load that follows)
  if (!entry.card.x && r.order && r.order.status === 'ok') {
    data.orders = data.orders.filter((x) => x.id !== 'new-' + entry.id && x.id !== r.order.id);
    data.orders.unshift(Object.assign({ mine: 1 }, r.order));
  }
  if (won) refreshAll();
  repKeep();
  if (won || r.order || (SB && !SB.today && !r.demoted && entry.fn !== 'repSnoozeSite' && entry.fn !== 'repEditSite' && entry.fn !== 'repEditParty')) getScore();
}

function rolledBack() {
  fresh = false;
  // (nothing may hide the bar again: a later reply or queue change would have)
  hooks.reply = hooks.queue = null;
  newer = known || newer;
  var b = $('newVer');
  b.hidden = !newer;
  if (newer) b.href = newer + '?k=' + encodeURIComponent(k);
  [].forEach.call(document.querySelectorAll('main,.top,.actions'), (n) => { n.hidden = true; });
  if (!$('rolled')) document.body.put(el('main', newer ? 'The diary was changed. Tap the bar above to open it again.' : 'The diary was changed. Close this page and open your link again.', 'empty')).id = 'rolled';
  return 'stop';
}
