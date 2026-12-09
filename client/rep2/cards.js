// ---- Cards: a site, a customer, an order (spec 017 M3, §4.1) ----
function stageClass(stage) {
  if (stage === rules().lostStage) return ' lost';
  return has(rules().closedStages, stage) ? ' won' : '';
}
// "Quoted Rs. 450,000 · Credit", then ONE follow-up line: "2 days late · was Mon 7 Dec" (red when late)
function dueLines(s, today) {
  var out = [];
  if (shownValue(s)) out.push(el('div', (s.stage === rules().stages[2] ? 'Quoted ' : '') + rs(s.value) + (s.terms ? ' · ' + s.terms : ''), 'meta value'));
  if (!isOpenSite(s)) return out;
  if (!s.followUp) out.push(el('div', 'No follow-up date', 'meta nodate'));
  else if (s.followUp < today) {
    var late = dayNumber(today) - dayNumber(s.followUp);
    out.push(el('div', late + (late === 1 ? ' day' : ' days') + ' late · was ' + shortDay(s.followUp), 'meta late'));
  } else out.push(el('div', 'Follow up: ' + (s.followUp === today ? 'Today' : shortDay(s.followUp)), 'meta'));
  return out;
}
// A site's card: Chase, Hot, a customer's profile and the summary's lists. Tapping it opens the site.
// A closed site (Won / Lost) is a short card: Won has + Order, Lost has nothing; no Log outcome.
function cardFor(s, today) {
  var entry = entryFor(s.id), open = isOpenSite(s), cold = coldDays(s, today);
  var late = open && !!s.followUp && s.followUp < today;
  var card = el('div', undefined, 'card sc' + (open ? '' : ' closed') + (entry && entry.status === 'failed' ? ' failed' : '') + (late ? ' late' : '') + (cold ? ' cold' : ''));
  card.setAttribute('role', 'button');
  card.onclick = () => {
    var e = entryFor(s.id);
    if (e && e.status === 'failed') return retry(e);
    if (e && e.fn === 'repAddSite') return toast('Still saving. One moment.');
    showSite(s.id);
  };
  var p = IX.p[s.party];
  card.put(el('div', s.name, 'name'));
  var meta = [p && p.name !== s.name ? p.name : '', s.buyerType, s.area].filter(Boolean).join(' · ');
  if (meta) card.put(el('div', meta, 'meta'));
  dueLines(s, today).forEach((d) => { card.put(d); });
  if (s.note) card.put(el('div', saidLine(s, today), 'said'));
  // No answer keeps the last note: "Tried Fri 4 Dec · no answer" under it.
  if (s.tried) card.put(el('div', 'Tried ' + shortDay(s.tried) + ' · no answer', 'tried'));
  if (s.tag && !s.note) card.put(el('div', s.tag, 'said'));
  var chips = card.put(el('div', undefined, 'chips'));
  chips.put(el('span', s.stage === rules().lostStage && s.lostReason ? 'Lost · ' + s.lostReason : s.stage, 'tag' + stageClass(s.stage)));
  if (!s.phone) chips.put(el('span', 'No number yet', 'tag nonum'));
  if (cold) chips.put(el('span', 'Going cold · ' + cold + ' days', 'tag cold'));
  if (s.pushes >= 3) chips.put(el('span', 'Pushed ' + s.pushes + '×', 'tag push'));
  if (entry && entry.status !== 'failed') chips.put(el('span', entry.slow ? 'Still sending…' : 'Saving…', 'tag saving'));
  if (entry && entry.status === 'failed') {
    chips.put(el('span', 'Not saved. Tap to try again.', 'tag failed'));
    card.put(el('div', entry.message, 'meta'));
  }
  var acts = actionRow(s, today, open);
  if (acts) card.put(acts);
  return card;
}
// ONE row: [Log outcome] [Call] [WhatsApp] [Snooze] (Snooze only on a site that is due). A Won site has + Order; a Lost one nothing.
function actionRow(s, today, open) {
  var row = el('div', undefined, 'btnrow acts'), saved = !/^new-/.test(s.id);
  if (!open) {
    if (s.stage !== rules().lostStage && s.party && !entryFor(s.id)) row.put(ownTap(el('button', '+ Order', 'log'), () => { openOrder(s.party); }));
    return row.firstChild ? row : null;
  }
  if (saved) row.put(ownTap(el('button', 'Log outcome', 'log'), () => { openOutcome(s.id); }));
  var contact = buttonRow(s, false);
  if (contact) while (contact.firstChild) row.put(contact.firstChild);
  if (canSnooze(s, today)) row.put(snoozeButton(s));
  return row.firstChild ? row : null;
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
// An order's row (the Orders tab, a customer's profile): "Rs. 85,000 · Cash" over "Sun 6 Dec · Tile Adhesives, Tile Grouts".
// `fix`: his own order on a profile has a small Fix button (Cancel is inside the Fix screen).
function orderCard(x, fix) {
  var p = IX.p[x.party], e = queue.filter((q) => q.id === String(x.id).replace(/^new-/, ''))[0];
  var card = el('div', undefined, 'card oc' + (e && e.status === 'failed' ? ' failed' : '')), body = card.put(el('div', undefined, 'ob'));
  if (!fix) {
    card.setAttribute('role', 'button');
    card.onclick = () => { if (p) openProfile(p.id); };
    body.put(el('div', p ? p.name : '', 'name'));
  }
  body.put(el('div', rs(x.value) + (x.terms ? ' · ' + x.terms : ''), fix ? 'name' : 'value'));
  body.put(el('div', [shortDay(x.day), (x.products || '').split(' | ').join(', ')].filter(Boolean).join(' · '), 'meta'));
  if (x.note) body.put(el('div', x.note, 'said'));
  if (x.mine === 0 || x.mine === false) body.put(el('div', '(before it was yours)', 'meta'));
  if (e) body.put(el('span', e.status === 'failed' ? 'Not saved. Tap to try again.' : 'Saving…', 'tag ' + (e.status === 'failed' ? 'failed' : 'saving')));
  if (e && e.status === 'failed') {
    card.onclick = () => { retry(e); };
    body.put(el('div', e.message, 'meta'));
  }
  if (fix && x.mine && !e) card.put(el('button', 'Fix', 'fixbtn')).onclick = () => { openFix(x.id); };
  return card;
}
