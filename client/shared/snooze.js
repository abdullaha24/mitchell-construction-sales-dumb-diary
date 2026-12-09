// ---- Snooze panel (owner P6-1: Snooze, then Tomorrow / 3 days / 1 week) ----
var SNOOZE = [['tomorrow', 'Tomorrow'], ['3days', '3 days'], ['1week', '1 week']];
function openSnooze(id, retryEntry) {
  var s = siteById(id);
  if (!s || dead) return;
  snoozing = { id: id, entry: retryEntry || null };
  $('snoozeTitle').textContent = 'Snooze ' + s.name + ' to:';
  $('snoozeProblem').hidden = true;
  // A snooze that didn't go through can also be dropped, or he can open the site instead.
  $('snoozeCancel').hidden = !!retryEntry;
  $('snoozeRetry').hidden = !retryEntry;
  var box = $('snoozeChoices'); box.textContent = '';
  SNOOZE.forEach((c) => {
    var b = el('button', c[1], 'big');
    b.put(el('small', shortDay(followKey(c[0]))));
    b.onclick = () => { pickSnooze(c[0]); };
    box.put(b);
  });
  $('snoozeBack').hidden = false;
  $('snoozeSheet').hidden = false;
  fwd();
}
// keep: what comes next takes its place on the phone's Back (no step back)
function closeSnooze(keep) {
  snoozing = null;
  if ($('snoozeSheet').hidden) return;
  $('snoozeBack').hidden = true;
  $('snoozeSheet').hidden = true;
  if (keep !== 1) back1();
}
// A question on the same sheet (specs 011, 015): [text, what it does, 1 = it opens a screen in its place].
function ask(title, choices) {
  if (dead) return;
  snoozing = null;
  $('snoozeTitle').textContent = title;
  $('snoozeProblem').hidden = $('snoozeRetry').hidden = true;
  $('snoozeCancel').hidden = false;
  var box = $('snoozeChoices'); box.textContent = '';
  choices.forEach((c) => {
    box.put(el('button', c[0], 'big')).onclick = () => { closeSnooze(c[2]); c[1](); };
  });
  $('snoozeBack').hidden = $('snoozeSheet').hidden = false;
  fwd();
}
// A save like any other (spec 005): shown at once, sent in the queue with a one-time ID.
// The site leaves Today's Chase at once; going cold keeps counting (P6-2).
function pickSnooze(choice) {
  if (dead) return;
  var s = siteById(snoozing.id);
  var replaces = snoozing.entry;
  closeSnooze();
  if (!s) return;
  var saveId = newSaveId();
  var card = clone(s);
  card.followUp = followKey(choice);
  // 'before': the site as it was, so a snooze he drops can be undone on the phone.
  enqueue({ id: saveId, fn: 'repSnoozeSite', siteId: s.id, input: { followUp: card.followUp, saveId: saveId }, card: card,
    state: { followUp: choice }, before: replaces && replaces.before ? replaces.before : clone(s) }, replaces);
  toast('Snoozed to ' + shortDay(card.followUp));
  redraw();
}

// Don't snooze: a failed snooze leaves the queue (it is cheap to redo). The site gets its old
// follow-up back, then his list as Google has it, when there is signal.
function dropSnooze() {
  var entry = snoozing && snoozing.entry;
  closeSnooze();
  if (!entry) return;
  removeEntry(entry);
  saveQueue();
  var s = siteById(entry.siteId);
  if (s && entry.before && s.followUp === entry.card.followUp) s.followUp = entry.before.followUp;
  toast('Not snoozed');
  redraw();
  refreshAll();
}
// Open site: the site screen, as for any card; the failed snooze stays until he decides.
function openSnoozedSite() {
  var id = snoozing && snoozing.id;
  closeSnooze(1);
  if (id) showSite(id, null, 1);
}
