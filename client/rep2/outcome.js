// ---- Log outcome (spec 017 M3, §4.2, S17-3): what happened on a site, in a few taps ----
// One bottom sheet: the outcome (6 big chips), one tap of context, Rs. and Cash / Credit for a quote or a win (a win's
// products too), a lost reason, the next follow-up, a note. Offline-first: it is a save in the queue like any other.
// The honest-work rules are the server's (src/outcome.js): a date-only push is saved as a Snooze, a site pushed 3 times
// asks "Still alive?". The page shows the same things first so a save rarely comes back refused.
var O = null;
// the failed save this sheet was opened over (it is replaced when he saves again)
var outRetry = null;
var OUTS = [['met', '✓ Met / Progress'], ['sample', 'Sample sent'], ['quote', 'Rate quoted'], ['won', '★ Won order'],
  ['noanswer', 'No answer'], ['lost', '✕ Lost']];
var SNOOZED_TOAST = 'Saved as Snooze — add a note or tag to count it as work.';
function outStage(o) { var st = rules().stages; return { sample: st[1], quote: st[2], won: st[3], lost: st[4] }[o] || ''; }
function keepsDate(s) { return !!s.followUp && s.followUp > todayKey(); }
function followDefault(s, o) { return o === 'noanswer' ? 'tomorrow' : has(rules().closedStages, outStage(o)) ? '' : keepsDate(s) ? 'keep' : ''; }
function followDay(s) { return O.follow ? followKey(O.follow, O.date, s.followUp) : ''; }
function zombie(s) { return s.pushes >= (rules().zombiePushes || 3) && O.outcome === 'met' && !O.alive; }
// his own copy of the empty-push rule: a push with none of these is saved as a Snooze (the server decides again)
function outReal(s, st) {
  var money = has(rules().valueStages, st) && (Number(digitsOf(O.value)) !== s.value || O.terms !== s.terms);
  return st !== s.stage || has(rules().closedStages, st) || money || !!O.tag || !!O.note.trim() || O.outcome === 'noanswer' || !!tidyPhone(O.phone);
}
function openOutcome(id, outcome, entry) {
  var s = siteById(id);
  if (!s || dead) return;
  outRetry = entry || null;
  var st = entry ? clone(entry.state) : {};
  O = Object.assign({ outcome: outcome || '', tag: '', value: '', terms: '', lostReason: '', follow: '', date: '', note: '', phone: '', products: [],
    alive: false, saveId: newSaveId() }, st);
  O.id = id;
  if (!entry) {
    if (outcome) pickOut(outcome, 1);
  }
  sheetShow('');
  drawOut();
}
function pickOut(o, quiet) {
  var s = siteById(O.id);
  O.outcome = o;
  if (o === 'quote' || o === 'won') {
    if (!O.value && s.value) O.value = String(s.value);
    if (!O.terms) O.terms = s.terms || '';
  }
  if (o === 'won' && !O.products.length) O.products = (s.products || []).slice();
  if (!O.fchosen) O.follow = followDefault(s, o);
  O.saveId = newSaveId();
  if (!quiet) drawOut();
}
function outChanged() { O.saveId = newSaveId(); $('snoozeProblem').hidden = true; drawOut(); }
function outPills(label, list, now, pick, cls) {
  $('sheetBody').put(el('div', label, 'label'));
  var box = $('sheetBody').put(el('div', undefined, 'pills' + (cls ? ' ' + cls : '')));
  list.forEach((x) => {
    var v = typeof x === 'string' ? x : x[0], t = typeof x === 'string' ? x : x[1];
    box.put(pill(t, now === v, () => { pick(v); }));
  });
}
function drawOut() {
  var s = siteById(O.id);
  if (!s) return closeSnooze();
  var box = $('sheetBody'), o = O.outcome, r = rules(), st = outStage(o) || s.stage, p = IX.p[s.party];
  box.textContent = '';
  $('snoozeTitle').textContent = s.name + (p && p.name !== s.name ? ' · ' + p.name : '');
  var closedNow = has(r.closedStages, s.stage);
  box.put(el('div', 'What happened?', 'label'));
  var grid = box.put(el('div', undefined, 'outs'));
  OUTS.forEach((c) => {
    if (closedNow && (c[0] === 'met' || c[0] === 'noanswer')) return;
    var b = pill(c[1], o === c[0], () => { pickOut(c[0]); });
    b.setAttribute('data-o', c[0]);
    grid.put(b);
  });
  if (zombie(s)) {
    var z = box.put(el('div', undefined, 'zomb'));
    z.put(el('b', 'Pushed ' + s.pushes + ' times with no progress.'));
    z.put(el('div', 'Still alive?'));
    var zr = z.put(el('div', undefined, 'btnrow'));
    zr.put(el('button', 'Still alive — pick tag & date')).onclick = () => { O.alive = true; outChanged(); };
    zr.put(el('button', 'Mark Lost')).onclick = () => { pickOut('lost'); };
    return;
  }
  if (!o) return outSave(false);
  if (O.alive) box.put(el('div', 'Still alive: tap a tag and pick a date.', 'note warn'));
  if (o !== 'lost') {
    var tags = (data.outcomeTags || []).filter((t) => t !== 'No answer');
    if (tags.length) outPills('Quick context' + (O.alive ? '' : ' (optional)'), tags, O.tag, (t) => { O.tag = O.tag === t ? '' : t; outChanged(); }, 'tags');
  }
  if (o === 'quote' || o === 'won') {
    box.put(el('div', 'Total Rs. value', 'label'));
    var v = box.put(el('input'));
    v.type = 'text'; v.inputMode = 'numeric'; v.maxLength = 16; v.placeholder = 'e.g. 450,000'; v.value = O.value;
    v.oninput = () => { O.value = v.value; O.saveId = newSaveId(); };
    outPills('Cash or Credit', r.paymentTerms, O.terms, (t) => { O.terms = t; outChanged(); });
  }
  if (o === 'won') {
    box.put(el('div', 'Products (tap all that apply)', 'label'));
    var pr = box.put(el('div', undefined, 'pills'));
    data.categories.forEach((c) => {
      pr.put(pill(c, has(O.products, c), () => { O.products = has(O.products, c) ? O.products.filter((x) => x !== c) : O.products.concat([c]); outChanged(); }));
    });
  }
  if (o === 'lost') outPills('Why was it lost?', data.lostReasons, O.lostReason, (x) => { O.lostReason = x; outChanged(); });
  if (has(r.numberStages, st) && !s.phone) {
    box.put(el('div', "Add the contact's number to move this site to " + st, 'label'));
    var ph = box.put(el('input'));
    ph.type = 'tel'; ph.inputMode = 'tel'; ph.maxLength = 24; ph.placeholder = 'e.g. 0300 1234567'; ph.value = O.phone;
    ph.oninput = () => { O.phone = ph.value; O.saveId = newSaveId(); };
  }
  if (!has(r.closedStages, st)) {
    var opts = (keepsDate(s) ? [['keep', 'Keep ' + shortDay(s.followUp)]] : []).concat(FOLLOW);
    box.put(el('div', 'Next follow-up', 'label'));
    var fr = box.put(el('div', undefined, 'pills'));
    opts.forEach((f) => {
      fr.put(pill(f[1] + (/date|keep/.test(f[0]) ? '' : ' · ' + shortDay(followKey(f[0]))), O.follow === f[0], () => { O.follow = f[0]; O.fchosen = 1; outChanged(); }));
    });
    if (O.follow === 'date') {
      var d = box.put(el('input'));
      d.type = 'date'; d.min = todayKey(); d.max = addDays(todayKey(), 365); d.value = O.date; d.style.marginTop = '8px';
      d.onchange = () => { O.date = d.value; O.saveId = newSaveId(); drawOut(); };
      if (O.date && !new Date(O.date + 'T00:00:00Z').getUTCDay()) box.put(el('div', 'Sunday is the day off.', 'note warn'));
    }
  }
  box.put(el('div', 'Note ' + (o === 'lost' && /^other$/i.test(O.lostReason) ? '(needed for Other)' : '(optional)'), 'label'));
  var n = box.put(el('textarea'));
  n.id = 'o-note'; n.rows = 2; n.maxLength = 500; n.placeholder = 'e.g. Met the engineer, rate shared';
  n.value = O.note;
  box.put(el('div', '', 'note')).id = 'o-noteN';
  noteBox('o-note', (x) => { O.note = x; O.saveId = newSaveId(); });
  noteFit('o-note');
  outSave(true);
}
function outSave(show) {
  var box = $('sheetBody');
  var pr = box.put(el('div', '', 'note error'));
  pr.id = 'outProblem';
  pr.hidden = true;
  if (!show) return;
  var bar = box.put(el('div', undefined, 'savebar'));
  bar.put(el('button', 'Save', 'big')).id = 'outSave';
  $('outSave').onclick = saveOut;
}
function outWarn(text) { $('outProblem').textContent = text; $('outProblem').hidden = false; toast(text, true); }
function outProblem(s) {
  var o = O.outcome, r = rules(), st = outStage(o) || s.stage;
  if (!o) return 'Tap what happened.';
  if (o === 'quote' || o === 'won') {
    if (!/^\d+$/.test(digitsOf(O.value)) || Number(digitsOf(O.value)) < 1) return 'Type the total Rs. value.';
    if (!O.terms) return 'Tap Cash or Credit.';
  }
  if (o === 'lost') {
    if (!O.lostReason) return 'Tap a lost reason.';
    if (/^other$/i.test(O.lostReason) && !O.note.trim()) return 'Write a short note for Other.';
  }
  if (has(r.numberStages, st) && !s.phone && !tidyPhone(O.phone)) return "Add the contact's number to move this site to " + st + '.';
  if (!has(r.closedStages, st)) {
    if (!O.follow) return 'Pick when to follow up.';
    if (O.follow === 'date' && !O.date) return 'Pick a follow-up date.';
  }
  if (O.alive && !O.tag) return 'Tap a tag to show it is still alive.';
  return '';
}
// The site as it will be, until Google's own card comes back
function outCard(s, st, day) {
  var c = clone(s), r = rules(), today = todayKey(), real = outReal(s, st);
  c.followUp = has(r.closedStages, st) ? '' : day;
  if (!real) { c.pushes = (s.pushes || 0) + 1; return c; }
  c.stage = st;
  if (has(r.valueStages, st)) { c.value = Number(digitsOf(O.value)) || s.value; c.terms = O.terms || s.terms; }
  c.lostReason = st === r.lostStage ? O.lostReason : '';
  if (O.note.trim()) { c.note = O.note.trim(); c.noteDay = today; }
  if (O.tag) c.tag = O.tag;
  if (O.outcome === 'noanswer') c.tried = today; else delete c.tried;
  if (tidyPhone(O.phone)) c.phone = tidyPhone(O.phone);
  if (O.outcome === 'won' && O.products.length) c.products = O.products.slice();
  c.worked = today;
  delete c.pushes;
  return c;
}
function saveOut() {
  var s = siteById(O.id);
  if (!s) return closeSnooze();
  var trouble = outProblem(s);
  if (trouble) return outWarn(trouble);
  var o = O.outcome, r = rules(), st = outStage(o) || s.stage, day = has(r.closedStages, st) ? '' : followDay(s);
  var input = { outcome: o, tag: O.tag, followUp: day, note: O.note, phone: O.phone, alive: O.alive, fromStage: s.stage, saveId: O.saveId };
  if (o === 'quote' || o === 'won') { input.value = O.value; input.terms = O.terms; }
  if (o === 'won') input.products = O.products;
  if (o === 'lost') input.lostReason = O.lostReason;
  var demoted = !outReal(s, st), card = outCard(s, st, day), state = clone(O), replaces = outRetry;
  outRetry = null;
  closeSnooze();
  enqueue({ id: state.saveId, fn: 'repUpdateSite', siteId: s.id, input: input, card: card, state: state, fromStage: s.stage, carries: [], quick: 1 }, replaces);
  toast(demoted ? SNOOZED_TOAST : o === 'noanswer' ? 'No answer · next ' + shortDay(day) : 'Saved');
  redraw();
}
