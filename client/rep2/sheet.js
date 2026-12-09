// ---- The bottom sheet: a question, Snooze, and Log outcome (spec 017 M3) ----
// One sheet (#snoozeSheet: the phone's Back closes it, back.js). `snoozing`: the site a Snooze is open for.
// A question: [text, what it does, 1 = it opens a screen in its place].
var SNOOZE = [['tomorrow', 'Tomorrow'], ['3days', '3 days'], ['1week', '1 week']];
function sheetShow(title) {
  $('snoozeTitle').textContent = title;
  $('snoozeProblem').hidden = true;
  $('sheetBody').textContent = '';
  $('snoozeChoices').textContent = '';
  $('snoozeCancel').hidden = false;
  $('snoozeBack').hidden = $('snoozeSheet').hidden = false;
  $('snoozeSheet').scrollTop = 0;
  fwd();
}
function ask(title, choices) {
  if (dead) return;
  snoozing = null; O = null;
  sheetShow(title);
  choices.forEach((c) => {
    $('snoozeChoices').put(el('button', c[0], 'big')).onclick = () => { closeSnooze(c[2]); c[1](); };
  });
}
// keep: what comes next takes its place on the phone's Back (no step back)
function closeSnooze(keep) {
  snoozing = null; O = null;
  if ($('snoozeSheet').hidden) return;
  $('snoozeBack').hidden = $('snoozeSheet').hidden = true;
  if (keep !== 1) back1();
}
// Snooze (owner P6-1): Tomorrow, 3 days, 1 week. A site pushed 3 times with no progress is asked about first (S17-3).
function openSnooze(id) {
  var s = siteById(id);
  if (!s || dead) return;
  if (s.pushes >= (rules().zombiePushes || 3)) return openOutcome(id, 'met');
  snoozing = { id: id };
  sheetShow('Snooze ' + s.name + ' to:');
  var box = $('snoozeChoices');
  box.className = 'sheet-choices';
  SNOOZE.forEach((c) => {
    var b = el('button', c[1], 'big');
    b.put(el('small', shortDay(followKey(c[0]))));
    b.onclick = () => { pickSnooze(c[0]); };
    box.put(b);
  });
}
// A save like any other: shown at once, sent in the queue with a one-time ID. One more empty push (the server counts it).
function pickSnooze(choice) {
  var s = snoozing && siteById(snoozing.id);
  closeSnooze();
  if (!s || dead) return;
  var saveId = newSaveId(), card = clone(s);
  card.followUp = followKey(choice);
  card.pushes = (s.pushes || 0) + 1;
  enqueue({ id: saveId, fn: 'repSnoozeSite', siteId: s.id, input: { followUp: card.followUp, saveId: saveId, v2: true }, card: card,
    state: { followUp: choice }, carries: [] });
  toast('Snoozed to ' + shortDay(card.followUp));
  redraw();
}
