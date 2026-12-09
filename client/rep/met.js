// ---- ✓ Met and No answer (spec 015, S15-5, S15-19, S15-20) on Today's Chase, beside Snooze ----
function repQuick(s) {
  var row = el('div', undefined, 'btnrow quick');
  row.put(ownTap(el('button', '✓ Met', 'met'), () => { quickSave(s, 1); }));
  row.put(ownTap(el('button', 'No answer', 'noans'), () => { quickSave(s, 0); }));
  row.put(snoozeButton(s));
  return row;
}
// One tap saves an Update with the exact date shown (Met: 3 days; No answer: tomorrow; never a Sunday).
function quickSave(s, met) {
  var today = todayKey(), u = emptyUpdate(s), card = clone(s);
  u.followUp = 'date'; u.date = card.followUp = workDay(addDays(today, met ? 3 : 1)); u.note = met ? 'Met' : 'No answer';
  var input = { stage: u.stage, value: u.value, terms: u.terms, lostReason: u.lostReason, followUp: u.date, note: u.note,
    phone: '', saveId: u.saveId, seen: clone(u.seen), touched: touchedOf(u, today) };
  card.worked = today;
  if (met) { card.note = 'Met'; card.noteDay = today; delete card.tried; } else { card.tried = today; u.noAnswer = input.noAnswer = true; }
  enqueue({ id: u.saveId, fn: 'repUpdateSite', siteId: s.id, input: input, card: card, state: u, fromStage: s.stage, carries: [], quick: 1 });
  toast(u.note + ' · next ' + shortDay(u.date));
  redraw();
}

// The phone's Back on his own screens (spec 015). The site screen: + New order on a Won site.
function repBack() {
  var mine = /^(hist|area)$/.test(screen);
  if (mine) $(screen + 'Back').click();
  return mine;
}
function repHead(s) { $('newOrder').hidden = $('orderHint').hidden = s.stage !== wonStage(); }
