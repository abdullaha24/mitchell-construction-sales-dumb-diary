// ---- His list kept on the phone (spec 015, ADR-0014): shown greyed at once on the next open ----
// Kept under the scramble of his code (never the code), with Google's clock gap, so an overnight
// list shows today's Chase. Wiped only when repLoad says this same code no longer works.
function listKey() { return 'salesdiary.list.' + KEY; }
function repStart() {
  verStart();
  var kept = fetchStored(listKey());
  if (kept && kept.d && kept.d.sites) { data = kept.d; data.k = k; clockGap = kept.g || 0; confirmAll(data.sites); }
  $('history').onclick = openHistory;
  $('newOrder').onclick = () => { repOrder(); };
  $('histBack').onclick = () => { back1(); showOnly('site'); };
  $('histMore').onclick = getHist;
  $('areaBack').onclick = () => { back1(); showOnly('form'); };
  $('clearForm').onclick = () => {
    ask('Clear everything you typed?', [['Yes, clear it', () => {
      store(DRAFT_KEY, null); form = emptyForm(); phoneCheck = { valid: true }; confirmNoNumber = false;
      $('phoneNote').hidden = true; renderForm(); repDupeButtons();
    }], ['No', () => {}]]);
  };
  $('o-value').oninput = () => { OF.value = $('o-value').value; orderKeep(); };
  noteBox('o-note', (v) => { OF.note = v; orderKeep(); });
}
function repKeep() {
  var d = {};
  for (var x in data) if (x !== 'k') d[x] = data[x];
  store(listKey(), { d: d, g: clockGap });
}
// Google's data came: keep it, get his scoreboard; the first time, move here, once, what was kept
// under his salesman code by the version before, and under an earlier link of his (a link the admin
// made again: its kept list is his) — drafts and waiting saves; the rest of theirs is forgotten.
function repFresh(first) {
  // (his scoreboard comes with his list: one trip; a reply to an older ask is ignored from here on)
  // (a reply without it, e.g. from a server that can't work it out, is asked once more, as before spec 017)
  if (data.scoreboard) { SB = data.scoreboard; sbN++; } else getScore();
  repKeep();
  if (!first) return;
  adopt(data.rep);
  // (fix round 3: never another working link of his: Google names them)
  eachKey((x, p) => { if (p[1] === 'list' && !(data.links || [KEY]).includes(p[2]) && ((fetchStored(x) || {}).d || {}).rep === data.rep) adopt(p[2], 1); });
  saveQueue();
}
function eachKey(f) { try { Object.keys(localStorage).forEach((x) => f(x, x.split('.'))); } catch (e) {} }
// A link made again: its saves refused as a dead link go normally here; its open tabs stop.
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
// This code no longer works: forget everything kept for it (never another code's), and what the
// version before kept under his salesman code if his list says whose (a mistyped link never wipes
// anything), and say so. First the mark that tells his other open tabs of this link.
function repGone(message) {
  if ($('gone')) return;
  store(DEAD_KEY, { m: message });
  eachKey((x, p) => {
    if ((p[2] === KEY && p[1] !== 'dead') || (/^(queue|draft)$/.test(p[1]) && p[2] === data.rep)) localStorage.removeItem(x);
  });
  // (his data stays in the page, hidden: whatever was running when the mark was seen ends quietly)
  queue = []; fresh = false; dead = 1; snoozing = null;
  // (an open Snooze sheet or question, and a toast, go too)
  $('snoozeBack').hidden = $('snoozeSheet').hidden = true;
  $('toast').style.display = 'none';
  // (nothing asks Google again: the link is dead)
  clearTimeout(load.t); load = () => {};
  [].forEach.call(document.querySelectorAll('main,.top,.actions'), (n) => { n.hidden = true; });
  document.body.put(el('main', message, 'empty')).id = 'gone';
}
// His scoreboard after a win or an order, or his first work of the day.
function repSaved(entry, r) {
  repKeep();
  if (r.site && (r.site.stage === wonStage() || entry.input.order ||
    (SB && !SB.today && (entry.fn === 'repAddSite' || (entry.fn === 'repUpdateSite' && !r.only))))) getScore();
}
function wonStage() { return rules().closedStages.filter((st) => st !== rules().lostStage)[0]; }
