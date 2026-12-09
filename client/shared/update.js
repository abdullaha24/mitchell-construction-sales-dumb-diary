var confirmed = {};
// saves whose changes a later confirmed save carried (their late replies are ignored)
var superseded = {};
// A save a later, confirmed save already carried that then fails anyway (e.g. a retry sent
// just before) is not shown as not saved: what it changed is saved.
function dropIfCarried(entry) { if (superseded[entry.id]) removeEntry(entry); }
function confirmAll(sites) {
  confirmed = {};
  sites.forEach((c) => confirmed[c.id] = snap(c));
}
function confirmedFor(s) { return confirmed[s.id] ? clone(confirmed[s.id]) : snap(s); }
// The form on a newer state of the site: what he changed stays; what he left takes the site's
// value now, so he sees it before saving.
function rebased(u, s) {
  var d = emptyUpdate(s);
  var t = u.seen ? touchedOf(u, todayKey()) : [];
  var out = clone(u);
  if (!has(t, 'stage')) out.stage = d.stage;
  if (!has(t, 'money')) { out.value = d.value; out.terms = d.terms; }
  if (!has(t, 'lostReason')) out.lostReason = d.lostReason;
  if (!has(t, 'followUp') || !choseFollowUp(u, todayKey())) { out.followUp = d.followUp; out.date = ''; }
  out.seen = d.seen;
  out.shown = d.shown;
  out.saveId = newSaveId();
  return out;
}
var CHANGED_TEXT = 'This site was changed a moment ago. Check and tap Save again.';
// The open form shows an older state of its site than the page now has (it refreshed, or a
// draft kept on the phone): bring it up to date and say so.
function rebaseOpenForm() {
  if (screen !== 'site' || !upd || !upd.seen || !upd.shown) return;
  var s = siteById(openId);
  if (!s || sameSnap(upd.shown, snap(s))) return;
  upd = rebased(upd, s);
  if (retrying) { retrying.state = clone(upd); saveQueue(); } else store(updKey(openId), upd);
  renderSiteHead(s);
  renderUpdate();
  problemHere(CHANGED_TEXT);
}
function saveUpdate() {
  var s = siteById(openId);
  if (!s) { toast("That site isn't in your list any more."); return showList(); }
  var r = rules();
  var box = $('u-problem');
  function problem(text) { box.textContent = text; box.hidden = false; toast(text, true); }
  var mine = upd.contact;
  // An empty + New contact person box is no new contact (spec 011).
  if (mine && !mine.name.trim() && !mine.phone.trim()) { upd.contact = mine = null; renderUpdate(); }
  // Due today (spec 015): he picks the next follow-up, unless this only changes the contact person.
  if (!upd.followUp && !has(r.closedStages, upd.stage)) {
    var kept = clone(upd); kept.followUp = 'keep';
    if (!mine || upd.note.trim() || !upd.seen || touchedOf(kept, todayKey()).length) return problem('Pick when to follow up');
    upd.followUp = 'keep';
  }
  var trouble = stageProblem(upd.stage, upd.value, upd.terms, upd.lostReason, upd.note, upd.followUp, upd.date,
    !!mine || !!s.phone || !!upd.phone.trim(), "Add the contact's number to move this site to " + upd.stage + '.');
  if (trouble) return problem(trouble);
  var only = mine && !upd.note.trim();
  if (mine && mine.phone.trim() && !tidyPhone(mine.phone)) return problem('Check the number.');
  if (mine && !mine.phone.trim()) {
    if (has(r.numberStages, upd.stage)) return problem("Type the new contact's number: a site at " + upd.stage + ' needs one.');
    if (!confirmNoNumber) { confirmNoNumber = true; clearProblem(); return renderSave(); }
  }
  clearProblem();
  var followUp = has(r.closedStages, upd.stage) ? '' : followKey(upd.followUp, upd.date, s.followUp);
  var input = {
    stage: upd.stage, value: upd.value, terms: upd.terms, lostReason: upd.lostReason,
    followUp: followUp,
    note: upd.note, phone: upd.phone, saveId: upd.saveId,
  };
  // His earlier Updates and snoozes of this site still in the queue: this form was opened over
  // them, so it carries their changes (spec 008). Not Edit details: those are their own saves.
  // A retry is its own form again: it carries what it was first opened over, and itself. What those
  // carried goes too, so a late reply of a save carried twice over never counts (spec 011 review).
  var earlier = retrying ? (retrying.carries || []).concat([retrying.id]) : carriedBy(queue.filter((q) => {
    return q.card.id === s.id && !q.input.order && (q.fn === 'repUpdateSite' || q.fn === 'adminPageUpdateSite' || q.fn === 'repSnoozeSite');
  }));
  // Spec 011: only the new contact the form shows (one carried from a queued save is in the box).
  if (mine) input.contact = { name: mine.name.trim(), phone: mine.phone.trim(), again: !!mine.again };
  // No answer (spec 015) opened again: still a No answer while its note says so.
  var noAnswer = upd.noAnswer && upd.note.trim() === 'No answer';
  if (noAnswer) input.noAnswer = true;
  // What Google had when the form opened, and what he changes: Google writes only that.
  if (upd.seen) {
    input.seen = clone(upd.seen);
    input.seen.via = upd.via;
    input.touched = touchedOf(upd, todayKey());
    // Only a new contact: a follow-up he didn't pick stays as it is (spec 011: not work).
    if (only && input.touched.join() === 'followUp' && !choseFollowUp(upd, todayKey())) {
      input.touched = []; input.followUp = followUp = s.followUp;
    }
  }
  var card = clone(s);
  card.stage = upd.stage;
  if (has(r.valueStages, upd.stage)) { card.value = Number(digitsOf(upd.value)); card.terms = upd.terms; }
  card.lostReason = upd.stage === r.lostStage ? upd.lostReason : '';
  card.followUp = followUp;
  if (noAnswer) card.tried = todayKey();
  else if (upd.note.trim()) { card.note = (ADMIN ? 'Admin: ' : '') + upd.note.trim(); card.noteDay = todayKey(); }
  if (!ADMIN && !noAnswer && !(only && input.touched && !input.touched.length)) delete card.tried;
  if (mine) moveMain(card, mine);
  else if (tidyPhone(upd.phone)) { card.phone = tidyPhone(upd.phone); dropEarlier(card); }
  // A salesman's Update is real work: no longer going cold (P6-2). The admin's never is (P7-5).
  // A contact-only one isn't (spec 011).
  if (!ADMIN && !(only && input.touched && !input.touched.length)) card.worked = todayKey();
  if (ADMIN && card.stage !== s.stage) card.closed = has(r.closedStages, card.stage) ? todayKey() : '';
  clearTimeout(checkUpdPhone.timer);
  var replaces = retrying;
  enqueue({ id: upd.saveId, fn: ADMIN ? 'adminPageUpdateSite' : 'repUpdateSite', siteId: openId, input: input, card: card,
    state: clone(upd), fromStage: upd.shown ? upd.shown.stage : s.stage, carries: earlier }, replaces);
  // the queue carries it now
  store(updKey(openId), null);
  retrying = null;
  showList(true);
}
// c: the new contact person's number (spec 011), else the "add the number" box. This site never matches itself.
function checkUpdPhone(c) {
  // The admin's save checks the number itself (no salesman's check here).
  if (ADMIN) return;
  function now() { return String((c ? upd.contact || {} : upd).phone || '').trim(); }
  var typed = now();
  var note = $(c ? 'u-cNote' : 'u-phoneNote');
  if (!typed) { note.hidden = true; return; }
  gs((r) => { showPhoneNote(note, r, typed === now()); }, () => {}).repCheckPhone(k, typed, openId);
}
// A name as Google compares it (siterules.js looseName_): capitals and spaces don't matter.
function loose(t) { return String(t || '').toLowerCase().replace(/\s+/g, ''); }
// The new main contact; the old one on top of Earlier contacts, exactly as Google will do it
// (siterules.js earlierAfter_): Make main without a number takes out only the first match;
// at most 20 people, a line typed by hand always stays.
function moveMain(card, c) {
  var p = tidyPhone(c.phone), n = loose(c.name), cut = !c.again, k = 0;
  // The same person: nothing moves.
  if (p ? p === card.phone : !card.phone && n === loose(card.contactName)) return;
  var list = (card.earlier || []).filter((e) => {
    return p ? e.phone !== p : cut || !e.till || e.phone || loose(e.name) !== n || !(cut = 1);
  });
  if (card.contactName || card.phone) list.unshift({ name: card.contactName, phone: card.phone, till: todayKey() });
  card.earlier = list.filter((e) => !e.till || ++k <= 20);
  card.contactName = c.name.trim();
  card.phone = p;
}
// Spec 011: 'via' = the main contacts his saves of this site still on their way set (an Edit
// details' contact too), what those knew (a retry keeps what the save it replaced set) and the one
// Google last confirmed: newest first, each person once, at most 20. Google having one of them is
// no change under him. A new form shows the newest Update's new contact in the box (× drops it,
// then it is never sent) unless it already has its own; a retry keeps its own.
// The saves a form carries: each queued one and what it carried, each once (never doubling along a chain).
function carriedBy(list) {
  return list.reduce((a, q) => {
    (q.carries || []).concat(q.id).forEach((x) => { if (a.indexOf(x) < 0) a.push(x); });
    return a;
  }, []);
}
function carryContact(u, id, list, known, retry) {
  var last, seen = {};
  u.via = [];
  // Google's last confirmed main contact always has a place
  add(known);
  function add(c) {
    var key = c && tidyPhone(c.phone) + '|' + loose(c.name);
    if (key && !seen[key] && u.via.length < 20) { seen[key] = 1; u.via.push({ name: c.name, phone: c.phone }); }
  }
  list.slice().reverse().forEach((q) => {
    var st = q.state, ed = q.fn === 'repEditSite';
    if (q.card.id !== id || !(ed || 'contact' in st)) return;
    if (!ed && last === undefined) last = st.contact;
    [ed ? { name: st.contactName, phone: st.phone } : st.contact].concat(st.via).forEach(add);
  });
  if (!retry && u.contact === undefined && last !== undefined) u.contact = clone(last);
}
// The main number is never also an earlier one (spec 011), whatever changed it.
function dropEarlier(card) {
  if (card.earlier) card.earlier = card.earlier.filter((e) => !card.phone || e.phone !== card.phone);
}
function setContact(c) { upd.contact = c; upd.phone = ''; $('u-cNote').hidden = true; updChanged(); }
function showPhoneNote(note, r, current) {
  // he typed more meanwhile
  if (!current) return;
  var lines = [];
  var cls = 'note warn';
  if (!r.valid) { lines.push('Check the number.'); cls = 'note error'; }
  if (r.team) lines.push('Someone in the team already works with this contact.');
  if (r.mine && r.mine.length) lines.push('You already have this number: ' + r.mine.join(', ') + '.');
  note.textContent = lines.join(' ');
  note.className = cls;
  note.hidden = !lines.length;
}
