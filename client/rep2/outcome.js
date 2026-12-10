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
function isSunday(day) { return !!day && !new Date(day + 'T00:00:00Z').getUTCDay(); }
function keepsDate(s) { return !!s.followUp && s.followUp > todayKey(); }
function followDefault(s, o) { return o === 'noanswer' ? 'tomorrow' : has(rules().closedStages, outStage(o)) ? '' : keepsDate(s) ? 'keep' : ''; }
function followDay(s) { return O.follow ? followKey(O.follow, O.date, s.followUp) : ''; }
// ✓ Met on a site pushed 3 times asks at once; any other empty push asks when he taps Save (O.zshow)
function zombie(s) { return (s.pushes || 0) >= (rules().zombiePushes || 3) && !O.alive && (O.outcome === 'met' || !!O.zshow); }
// THE honest-work rule (client/shared/work-rule.js; the server's twin runs again when it saves): what saving this would be
// the number he types only counts when its box is shown (a site at a stage that needs one and has none)
function outPhone(s, st) { return has(rules().numberStages, st) && !s.phone ? tidyPhone(O.phone) : ''; }
function outVerdict(s) {
  var r = rules(), o = O.outcome, st = outStage(o) || s.stage, money = o === 'quote' || o === 'won', digits = digitsOf(O.value);
  var day = has(r.closedStages, st) ? '' : followDay(s);
  return workVerdict(r, { stage: s.stage, value: Number(s.value) || null, terms: s.terms || '', followUp: s.followUp || '', pushes: s.pushes || 0 }, {
    outcome: o, stage: st, value: money && digits !== '' ? Number(digits) : null, terms: money ? O.terms : '', followUp: day, tag: O.tag, note: O.note.trim(),
    phone: outPhone(s, st), alive: !!O.alive });
}
function openOutcome(id, outcome, entry) {
  var s = siteById(id);
  if (!s || dead) return;
  outRetry = entry || null;
  var st = entry ? clone(entry.state) : {};
  O = Object.assign({ outcome: outcome || '', tag: '', value: '', terms: '', lostReason: '', follow: '', date: '', note: '', phone: '', products: [],
    alive: false, day: 'today', odate: '', saveId: newSaveId() }, st);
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
    v.type = 'text'; v.placeholder = 'e.g. 450,000';
    rsInput(v, O.value, (d) => { O.value = d; O.saveId = newSaveId(); });
    outPills('Cash or Credit', r.paymentTerms, O.terms, (t) => { O.terms = t; outChanged(); });
  }
  if (o === 'won') {
    box.put(el('div', 'Products (tap all that apply)', 'label'));
    var pr = box.put(el('div', undefined, 'pills'));
    data.categories.forEach((c) => {
      pr.put(pill(c, has(O.products, c), () => { O.products = has(O.products, c) ? O.products.filter((x) => x !== c) : O.products.concat([c]); outChanged(); }));
    });
  }
  if (o === 'won') {
    box.put(el('div', 'Order day', 'label'));
    var dr = box.put(el('div', undefined, 'pills'));
    [['today', 'Today'], ['yesterday', 'Yesterday'], ['date', 'Pick day']].forEach((f) => {
      dr.put(pill(f[1], O.day === f[0], () => { O.day = f[0]; outChanged(); }));
    });
    if (O.day === 'date') {
      var od = box.put(el('input'));
      od.type = 'date'; od.min = addDays(todayKey(), -(r.orderDaysBack || 7)); od.max = todayKey(); od.value = O.odate; od.style.marginTop = '8px';
      od.onchange = () => { O.odate = od.value; O.saveId = newSaveId(); };
    }
  }
  if (o === 'lost') outPills('Why was it lost?', data.lostReasons, O.lostReason, (x) => { O.lostReason = x; outChanged(); });
  if (has(r.numberStages, st) && !s.phone) {
    box.put(el('div', "Add the contact's number to move this site to " + st, 'label'));
    var ph = box.put(el('input'));
    ph.type = 'tel'; ph.inputMode = 'tel'; ph.maxLength = 24; ph.placeholder = 'e.g. 0300 1234567'; ph.value = O.phone;
    ph.oninput = () => { O.phone = ph.value; O.saveId = newSaveId(); };
    fPhoneCheck(ph, s.id, '');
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
      d.onchange = () => { O.date = d.value; O.sunOk = 0; O.saveId = newSaveId(); drawOut(); };
      // Sunday is the day off: asked first, as on the v18 page (in the sheet itself: a question would replace it)
      if (isSunday(O.date)) {
        box.put(el('div', 'Sunday is the day off. Pick it anyway?', 'note warn'));
        var sr = box.put(el('div', undefined, 'pills'));
        sr.put(pill('Yes, Sunday', !!O.sunOk, () => { O.sunOk = 1; outChanged(); }));
        sr.put(pill('Pick another', false, () => { O.date = ''; O.sunOk = 0; outChanged(); }));
      }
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
  if (!has(r.closedStages, st) && O.follow === 'date' && isSunday(O.date) && !O.sunOk) return 'Sunday is the day off. Tap Yes to keep it, or pick another day.';
  if (o === 'won' && O.day === 'date' && !O.odate) return 'Pick the order day.';
  if (O.alive && !O.tag) return 'Tap a tag to show it is still alive.';
  return '';
}
// The site as it will be, until Google's own card comes back
function outCard(s, st, day) {
  var c = clone(s), r = rules(), today = todayKey(), real = outVerdict(s).real;
  c.followUp = has(r.closedStages, st) ? '' : day;
  if (!real) { c.pushes = (s.pushes || 0) + 1; return c; }
  c.stage = st;
  if (has(r.valueStages, st)) { c.value = Number(digitsOf(O.value)) || s.value; c.terms = O.terms || s.terms; }
  c.lostReason = st === r.lostStage ? O.lostReason : '';
  if (O.note.trim()) { c.note = O.note.trim(); c.noteDay = today; }
  if (O.tag) c.tag = O.tag;
  if (O.outcome === 'noanswer') c.tried = today; else delete c.tried;
  if (outPhone(s, st)) c.phone = outPhone(s, st);
  if (O.outcome === 'won' && O.products.length) c.products = O.products.slice();
  c.worked = today;
  if (outVerdict(s).push) c.pushes = (s.pushes || 0) + 1; else delete c.pushes;
  return c;
}
function saveOut() {
  var s = siteById(O.id);
  if (!s) return closeSnooze();
  var trouble = outProblem(s);
  if (trouble) return outWarn(trouble);
  var verdict = outVerdict(s);
  // the same answers as Google's: ask "Still alive?" on a 3rd empty push, say "nothing to save" for a push that keeps its date
  if (verdict.zombie) { O.zshow = 1; return drawOut(); }
  if (verdict.nothing) return outWarn('Nothing to save. Add a note or tag, or pick a new date.');
  var o = O.outcome, r = rules(), st = outStage(o) || s.stage, day = has(r.closedStages, st) ? '' : followDay(s);
  var input = { outcome: o, tag: O.tag, followUp: day, note: O.note, phone: outPhone(s, st) ? O.phone : '', alive: O.alive, fromStage: s.stage, saveId: O.saveId };
  if (o === 'quote' || o === 'won') { input.value = O.value; input.terms = O.terms; }
  if (o === 'won') { input.products = O.products; input.orderDay = O.day === 'date' ? O.odate : O.day === 'yesterday' ? addDays(todayKey(), -1) : todayKey(); }
  if (o === 'lost') input.lostReason = O.lostReason;
  var demoted = !verdict.real, card = outCard(s, st, day), state = clone(O), replaces = outRetry;
  outRetry = null;
  closeSnooze();
  // A win is an order on his page at once (Orders, his totals), like every order he saves: the temporary one ("new-<save id>") is
  // replaced by the real one when Google answers (repSaved) or the load that follows comes.
  if (o === 'won' && !demoted && s.stage !== st) {
    data.orders.unshift({ id: 'new-' + state.saveId, party: s.party, site: s.id, day: input.orderDay, value: Number(digitsOf(state.value)) || 0, terms: state.terms,
      products: state.products.join(' | '), note: (state.note || '').trim(), source: 'pipeline', status: 'ok', mine: 1 });
    reindex();
  }
  var before = clone(s);
  enqueue({ id: state.saveId, fn: 'repUpdateSite', before: before, siteId: s.id, input: input, card: card, state: state, fromStage: s.stage, carries: [], quick: 1 }, replaces);
  toast(demoted ? SNOOZED_TOAST : o === 'noanswer' ? 'No answer · next ' + shortDay(day) : 'Saved');
  redraw();
}
