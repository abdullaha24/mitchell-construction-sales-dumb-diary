// ---- Cards: the salesman's card, plus whose it is, when it was won / lost, snoozes ----
function adminCardExtras(card, s) {
  if (screen === 'list' && A.drill && A.done && A.done[s.id]) card.put(el('span', '✓ Done today', 'tag won'));
  card.insertBefore(el('div', s.rep + (s.region ? ' · ' + s.region : ''), 'who-line'), card.firstChild);
  if (s.closed) {
    var lost = s.stage === rules().lostStage;
    card.put(el('div', (lost ? 'Lost ' : 'Won ') + shortDay(s.closed) + (lost && s.lostReason ? ' · ' + s.lostReason : ''), 'meta'));
  }
  if ((s.snoozes || 0) >= 2) card.put(el('span', 'Snoozed ' + s.snoozes + ' times this month', 'tag'));
}
