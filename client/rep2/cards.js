// ---- Cards: a site, a customer, an order (spec 017 M3, §4.1) ----
function stageClass(stage) {
  if (stage === rules().lostStage) return ' lost';
  return has(rules().closedStages, stage) ? ' won' : '';
}
function followLine(s, today) {
  if (!isOpenSite(s)) return null;
  if (!s.followUp) return el('div', 'No follow-up date', 'meta nodate');
  if (s.followUp < today) {
    var late = dayNumber(today) - dayNumber(s.followUp);
    return el('div', late + (late === 1 ? ' day' : ' days') + ' late · was ' + shortDay(s.followUp), 'meta late');
  }
  return el('div', 'Follow up: ' + (s.followUp === today ? 'Today' : shortDay(s.followUp)), 'meta');
}
function moneyLine(s) { return (s.stage === rules().stages[2] ? 'Quoted ' : '') + rs(s.value) + (s.terms ? ' · ' + s.terms : ''); }
// A site's card: Chase, Hot, a customer's profile and the summary's lists. Tapping it opens the site.
function cardFor(s, today) {
  var entry = entryFor(s.id), open = isOpenSite(s), cold = coldDays(s, today);
  var late = open && !!s.followUp && s.followUp < today;
  var card = el('div', undefined, 'card sc' + (entry && entry.status === 'failed' ? ' failed' : '') + (late ? ' late' : '') + (cold ? ' cold' : ''));
  card.setAttribute('role', 'button');
  card.onclick = () => {
    var e = entryFor(s.id);
    if (e && e.status === 'failed') return retry(e);
    if (e && e.fn === 'repAddSite') return toast('Still saving. One moment.');
    showSite(s.id);
  };
  var p = IX.p[s.party];
  card.put(el('div', s.name, 'name'));
  if (p && p.name !== s.name) card.put(el('div', p.name, 'party'));
  var meta = [s.buyerType, s.area].filter(Boolean).join(' · ');
  if (meta) card.put(el('div', meta, 'meta'));
  if (shownValue(s)) card.put(el('div', moneyLine(s), 'value'));
  var follow = followLine(s, today);
  if (follow) card.put(follow);
  if (s.note) card.put(el('div', saidLine(s, today), 'said'));
  // No answer keeps the last note: "Tried Fri 4 Dec · no answer" under it.
  if (s.tried) card.put(el('div', 'Tried ' + shortDay(s.tried) + ' · no answer', 'tried'));
  if (s.tag && !s.note) card.put(el('div', s.tag, 'said'));
  card.put(el('span', s.stage === rules().lostStage && s.lostReason ? 'Lost · ' + s.lostReason : s.stage, 'tag' + stageClass(s.stage)));
  if (!s.phone) card.put(el('span', 'No number yet', 'tag nonum'));
  if (cold) card.put(coldTag(cold));
  if (s.pushes >= 3) card.put(el('span', 'Pushed ' + s.pushes + '×', 'tag push'));
  if (entry && entry.status !== 'failed') card.put(el('span', entry.slow ? 'Still sending…' : 'Saving…', 'tag saving'));
  if (entry && entry.status === 'failed') {
    card.put(el('span', 'Not saved. Tap to try again.', 'tag failed'));
    card.put(el('div', entry.message, 'meta'));
  }
  card.put(actionRow(s, today));
  return card;
}
// [Log outcome] [Snooze] over [Call] [WhatsApp] (the main action first; Snooze only on a site that is due)
function actionRow(s, today) {
  var box = el('div', undefined, 'acts');
  if (!/^new-/.test(s.id)) {
    var row = box.put(el('div', undefined, 'btnrow'));
    row.put(ownTap(el('button', 'Log outcome', 'log'), () => { openOutcome(s.id); }));
    if (canSnooze(s, today)) row.put(snoozeButton(s));
  }
  var contact = buttonRow(s, false);
  if (contact) box.put(contact);
  return box;
}
// A customer's card in Parties: tap for its profile.
function partyCard(p) {
  var st = statsOf(p.id), open = openSites(p.id).length, card = el('div', undefined, 'card pc');
  card.setAttribute('role', 'button');
  card.onclick = () => { openProfile(p.id); };
  card.put(el('div', p.name, 'name'));
  card.put(el('div', [p.buyerType, [p.contactName, showPhone(p.phone)].filter(Boolean).join(' ')].filter(Boolean).join(' · '), 'meta'));
  var line = [open ? open + (open === 1 ? ' open site' : ' open sites') : '', st.n ? st.n + (st.n === 1 ? ' order' : ' orders') + ' · ' + rsShort(st.rs) : ''].filter(Boolean).join(' · ');
  if (line) card.put(el('div', line, 'value'));
  var row = buttonRow(p, false) || el('div', undefined, 'btnrow');
  row.put(ownTap(el('button', '+ Order', 'log'), () => { openOrder(p.id); }));
  card.put(row);
  return card;
}
// An order's row (the Orders tab, a customer's profile): who, Rs., day, products, note. `fix`: Fix / Cancel under it.
function orderCard(x, fix) {
  var p = IX.p[x.party], e = queue.filter((q) => q.id === String(x.id).replace(/^new-/, ''))[0];
  var card = el('div', undefined, 'card oc' + (e && e.status === 'failed' ? ' failed' : ''));
  if (!fix) {
    card.setAttribute('role', 'button');
    card.onclick = () => { if (p) openProfile(p.id); };
    card.put(el('div', p ? p.name : '', 'name'));
  }
  card.put(el('div', rs(x.value) + (x.terms ? ' · ' + x.terms : ''), fix ? 'name' : 'value'));
  card.put(el('div', [shortDay(x.day), (x.products || '').split(' | ').join(', ')].filter(Boolean).join(' · '), 'meta'));
  if (x.note) card.put(el('div', x.note, 'said'));
  if (e) card.put(el('span', e.status === 'failed' ? 'Not saved. Tap to try again.' : 'Saving…', 'tag ' + (e.status === 'failed' ? 'failed' : 'saving')));
  if (e && e.status === 'failed') {
    card.onclick = () => { retry(e); };
    card.put(el('div', e.message, 'meta'));
  }
  if (fix && x.mine && !e) {
    var row = el('div', undefined, 'btnrow');
    row.put(el('button', 'Fix')).onclick = () => { openFix(x.id); };
    row.put(el('button', 'Cancel order')).onclick = () => { askCancel(x.id); };
    card.put(row);
  }
  return card;
}
