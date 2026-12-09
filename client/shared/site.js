// ---- Site screen: details and Update (spec 004) ----
// Keep is offered for a follow-up after today (spec 015, S15-4: one due today must be moved on).
function keepsDate(s) { return !!s.followUp && s.followUp > todayKey(); }
// Pre-picked: Keep a later date; nothing for today; Tomorrow for a late site or none.
function emptyUpdate(s) {
  return { stage: s.stage, value: s.value ? String(s.value) : '', terms: s.terms,
    lostReason: has(data.lostReasons, s.lostReason) ? s.lostReason : '',
    followUp: keepsDate(s) ? 'keep' : s.followUp === todayKey() ? '' : 'tomorrow', date: '', note: '', phone: '',
    saveId: newSaveId(), seen: confirmedFor(s), shown: snap(s) };
}
function renderSiteHead(s) {
  var head = $('siteHead'); head.textContent = '';
  if (ADMIN) head.put(el('div', 'Salesman: ' + s.rep + (s.region ? ' (' + s.region + ')' : ''), 'line who-line'));
  head.put(el('h2', s.name));
  var meta = [s.area, s.buyerType].filter(Boolean).join(' · ');
  if (meta) head.put(el('div', meta, 'line'));
  head.put(el('div', [s.contactName, showPhone(s.phone)].filter(Boolean).join(' · ') || ' ', 'line'));
  // no Snooze here: the Update form has the dates (spec 007)
  var buttons = buttonRow(s, false);
  if (buttons) head.put(buttons);
  if (!ADMIN) repHead(s);
  // Spec 011: earlier contacts, collapsed; each with Call, WhatsApp and Make main.
  var past = s.earlier || [];
  if (past.length) {
    var t = head.put(el('button', 'Earlier contacts (' + past.length + ') ' + (openEarlier ? '▴' : '▾'), 'plain more'));
    t.id = 'earlier';
    t.onclick = () => { openEarlier = !openEarlier; renderSiteHead(s); };
  }
  if (openEarlier) past.forEach((p) => {
    head.put(el('div', [p.name, showPhone(p.phone), p.till && 'till ' + dayLabel(p.till, todayKey())]
      .filter(Boolean).join(' · '), 'line ec'));
    var row = buttonRow(p) || el('div', undefined, 'btnrow');
    // A person without a number can't be main at a stage that needs one (P3-4).
    if (p.till && (p.phone || !has(rules().numberStages, s.stage))) {
      row.put(el('button', 'Make main')).onclick = () => {
        setContact({ name: p.name, phone: showPhone(p.phone), again: true });
        $('u-cBox').scrollIntoView();
      };
    }
    if (row.firstChild) head.put(row);
  });
  if (!s.phone) head.put(el('span', 'No number yet', 'tag nonum'));
  head.put(el('span', s.stage, 'tag' + stageClass(s.stage)));
  var cold = coldDays(s, todayKey());
  if (cold) head.put(coldTag(cold));
  if (s.value) head.put(el('div', 'Last value: ' + rs(s.value) + (s.terms ? ' · ' + s.terms : ''), 'line'));
  if (s.lostReason && s.stage === rules().lostStage) head.put(el('div', 'Lost: ' + s.lostReason, 'line'));
  if (s.followUp) head.put(el('div', 'Follow up: ' + shortDay(s.followUp), 'line'));
  if (s.note) head.put(el('div', (s.noteDay ? dayLabel(s.noteDay, todayKey()) + ': ' : '') + '“' + s.note + '”', 'said'));
}
// One pill per choice, the one picked pressed (spec 015: shared by the Update and details forms).
function pills(id, list, now, pick) {
  var box = $(id);
  box.textContent = '';
  list.forEach((x) => { box.put(pill(x, now === x, () => { pick(x); })); });
}
// Stage, its Rs. and Cash / Credit, the lost reason, the follow-up and the note of a form (px: 'u-' or 'f-').
function stagePart(px, o, ch, options) {
  var r = rules(), d = $(px + 'date');
  pills(px + 'stage', r.stages, o.stage, (x) => { o.stage = x; ch(); });
  $(px + 'valueBox').hidden = !has(r.valueStages, o.stage);
  $(px + 'value').value = o.value;
  pills(px + 'terms', r.paymentTerms, o.terms, (x) => { o.terms = x; ch(); });
  $(px + 'lostBox').hidden = o.stage !== r.lostStage;
  pills(px + 'lost', data.lostReasons, o.lostReason, (x) => { o.lostReason = x; ch(); });
  // The follow-up buttons show the real day: "Tomorrow · Mon 7 Dec".
  $(px + 'follow').textContent = '';
  options.forEach((f) => {
    $(px + 'follow').put(pill(f[1] + (/date|keep/.test(f[0]) ? '' : ' · ' + shortDay(followKey(f[0]))), o.followUp === f[0],
      () => { o.followUp = f[0]; ch(); }));
  });
  d.hidden = o.followUp !== 'date';
  d.min = todayKey();
  d.max = addDays(todayKey(), 365);
  d.value = o.date;
  $(px + 'note').value = o.note;
  noteFit(px + 'note');
  $(px + 'noteOpt').textContent = o.stage === r.lostStage && /^other$/i.test(o.lostReason || '') ? '(needed for Other)' : '(optional)';
}
function renderUpdate() {
  var s = siteById(openId);
  var r = rules();
  stagePart('u-', upd, updChanged, keepsDate(s) ? [['keep', 'Keep ' + shortDay(s.followUp)]].concat(FOLLOW) : FOLLOW);
  // Spec 011: + New contact person; while it is open his number does the "add the number" job.
  var c = upd.contact;
  $('u-addC').hidden = !!c;
  $('u-cBox').hidden = !c;
  if (c) { $('u-cName').value = c.name; $('u-cPhone').value = c.phone; }
  var needsNumber = has(r.numberStages, upd.stage) && !s.phone && !c;
  $('u-phoneBox').hidden = !needsNumber;
  $('u-phoneLabel').textContent = "Add the contact's number to move this site to " + upd.stage;
  $('u-phone').value = upd.phone;
  $('u-followBox').hidden = has(r.closedStages, upd.stage);
  renderSave();
}
// Any change makes it a new save: a corrected resend is saved, not taken for a repeat.
function updTouched() {
  upd.saveId = newSaveId(); clearProblem(); confirmNoNumber = false;
  if (retrying) { retrying.state = clone(upd); saveQueue(); } else store(updKey(openId), upd);
}
function updChanged() { updTouched(); renderUpdate(); }
// The same checks the server makes, so a save rarely comes back refused.
function stageProblem(st, value, terms, lostReason, note, followUp, date, hasNumber, numberWord) {
  var r = rules();
  if (has(r.valueStages, st)) {
    var digits = digitsOf(value);
    if (!/^\d+$/.test(digits) || Number(digits) < 1) return 'Type the total Rs. value.';
    if (!terms) return 'Tap Cash or Credit.';
  }
  if (st === r.lostStage) {
    if (!lostReason) return 'Tap a lost reason.';
    if (/^other$/i.test(lostReason) && !String(note).trim()) return 'Write a short note for Other.';
  }
  if (has(r.numberStages, st) && !hasNumber) return numberWord;
  if (!has(r.closedStages, st) && followUp === 'date' && !date) return 'Pick a follow-up date.';
  return '';
}
