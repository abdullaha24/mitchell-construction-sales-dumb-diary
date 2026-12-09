// ---- Today: who did real work today and who only snoozed (P7-2: the admin's saves never count) ----
var A_KINDS = [['created', 'new site', 'new sites'], ['update', 'update', 'updates'], ['order', 'order', 'orders']];
function aKind(action) { return action === 'stage_change' ? 'update' : action; }
function aFeedWhat(f) {
  var money = f.value ? ' · ' + rs(f.value) + (f.terms ? ' ' + f.terms : '') : '';
  var lost = f.lostReason ? ' · ' + f.lostReason : '';
  var a = f.action;
  if (a === 'created') return 'New site · ' + f.to + money + lost;
  if (a === 'stage_change') return f.from + ' → ' + f.to + money + lost;
  if (a === 'details') return 'Details changed: ' + f.note;
  if (a === 'snooze') return 'Snoozed to ' + shortDay(f.followUp);
  if (a === 'contact') return f.note; // "New contact: …" (spec 011)
  if (a === 'order') return 'Order' + money.slice(2); // "Order Rs. 15,000 Cash"
  if (a === 'order_edited') return 'Order fixed: ' + f.note;
  if (a === 'order_cancelled') return 'Order cancelled' + (f.note ? ': ' + f.note : '');
  if (a === 'party_created') return 'New customer: ' + f.note;
  if (a === 'party_edited') return 'Customer details changed: ' + f.note;
  if (a === 'handover') return 'Handed over: ' + f.note;
  return 'Update' + money + (f.followUp ? ' · follow up ' + shortDay(f.followUp) : '');
}
// Per salesman today: real work (a new site, an Update or stage move, an order), snoozes (never work), and other edits.
function aDayCounts() {
  var by = {};
  data.feed.forEach((f) => {
    if (f.by === 'admin' || f.paired) return;
    var c = by[f.by] || (by[f.by] = { real: 0, snooze: 0, edit: 0, kinds: {} }), k = aKind(f.action);
    if (k === 'snooze') c.snooze++;
    else if (k === 'created' || k === 'update' || k === 'order') { c.real++; c.kinds[k] = (c.kinds[k] || 0) + 1; }
    else c.edit++;
  });
  return by;
}
function aToday(frag, today) {
  var top = frag.put(el('div', '', 'a-top'));
  top.put(el('div', 'Today, ' + shortDay(data.today), 'a-h'));
  var daily = top.put(el('button', 'Daily message', 'plain'));
  daily.type = 'button';
  daily.id = 'dailyOpen';
  daily.onclick = aDailyOpen;
  if (today !== data.today) frag.put(el('div', 'This is ' + shortDay(data.today) + '. Tap Refresh.', 'banner'));
  var counts = aDayCounts();
  var idle = data.salesmen.filter((s) => !(counts[s.rep] && counts[s.rep].real))
    .map((s) => s.rep + (s.linked ? '' : ' (no link)') + (counts[s.rep] && counts[s.rep].snooze ? ' (only snoozes)' : ''));
  frag.put(idle.length ? el('div', 'No real work logged today: ' + idle.join(' · '), 'banner')
    : el('div', 'Everyone has logged real work today.', 'banner ok')).id = 'idleBanner';
  data.salesmen.forEach((s) => {
    var c = counts[s.rep], none = !c || !(c.real || c.snooze || c.edit);
    var row = el('button', undefined, 'card rep-row' + (c && c.real ? '' : ' idle'));
    row.type = 'button';
    row.setAttribute('data-rep', s.rep);
    row.setAttribute('aria-pressed', A.todayRep === s.rep ? 'true' : 'false');
    row.put(el('span', s.rep, 'code'));
    var what = [];
    if (c && c.real) what.push(aPlural(c.real, 'real save', 'real saves') + ' (' + A_KINDS.filter((x) => c.kinds[x[0]])
      .map((x) => aPlural(c.kinds[x[0]], x[1], x[2])).join(', ') + ')');
    if (c && c.snooze) what.push(aPlural(c.snooze, 'snooze', 'snoozes'));
    if (c && c.edit) what.push(aPlural(c.edit, 'edit', 'edits'));
    row.put(el('span', none ? 'nothing yet' : what.join(' · '), 'what'));
    row.addEventListener('click', () => { A.todayRep = A.todayRep === s.rep ? '' : s.rep; renderList(); });
    frag.put(row);
  });
  frag.put(el('div', "Today's saves", 'a-sub'));
  if (A.todayRep) {
    var all = pill('Everyone', false, () => { A.todayRep = ''; renderList(); });
    all.id = 'everyone';
    frag.put(all);
  }
  var feed = data.feed.filter((f) => !A.todayRep || f.by === A.todayRep);
  if (!feed.length) frag.put(el('div', A.todayRep ? 'No saves from ' + A.todayRep + ' yet today.' : 'No saves yet today.', 'empty'));
  feed.forEach((f) => {
    var card = el('div', undefined, 'card feed');
    card.setAttribute('role', 'button');
    card.put(el('div', f.time + ' · ' + (f.by === 'admin' ? 'You' : f.by) + ' · ' + f.name, 'when'));
    card.put(el('div', aFeedWhat(f), 'what'));
    if (f.note && !/^(details|contact|order_edited|order_cancelled|party_created|party_edited|handover)$/.test(f.action)) card.put(el('div', f.note, 'said'));
    card.addEventListener('click', () => {
      if (siteById(f.site)) showSite(f.site);
      else if (f.party) aOpenParty(f.party);
      else toast("This site isn't on this screen. Search for it.");
    });
    frag.put(card);
  });
}
// ---- Cards: the salesman's card, plus whose it is, when it was won / lost, snoozes, pushes ----
function adminCardExtras(card, s) {
  if (screen === 'list' && A.drill && A.done && A.done[s.id]) card.put(el('span', '✓ Done today', 'tag won'));
  card.insertBefore(el('div', s.rep + (s.region ? ' · ' + s.region : ''), 'who-line'), card.firstChild);
  if (s.closed) {
    var lost = s.stage === rules().lostStage;
    card.put(el('div', (lost ? 'Lost ' : 'Won ') + shortDay(s.closed) + (lost && s.lostReason ? ' · ' + s.lostReason : ''), 'meta'));
  }
  if ((s.snoozes || 0) >= 2) card.put(el('span', 'Snoozed ' + s.snoozes + ' times this month', 'tag'));
  if (isOpenSite(s) && (s.push || 0) >= 3) card.put(el('span', 'Pushed ' + s.push + ' times', 'tag nonum'));
}
// ---- Drawing ----
function aTop(today) {
  var t = $('target');
  t.hidden = false;
  t.textContent = '';
  t.put(el('div', 'Updated ' + new Date(data.now + PK_OFFSET_MS).toISOString().slice(11, 16), 'upd'));
  var won = aOrdersRs('');
  data.sites.forEach((s) => { if (aWonMonth(s)) won += Number(s.value) || 0; });
  t.put(el('div', aMonthName() + ': Won ' + rs(won) + ' logged, not invoiced'));
  var flagged = aFlagCount(today);
  A_TABS.forEach((tab) => {
    var b = $('atab-' + tab[0]);
    b.setAttribute('aria-selected', A.tab === tab[0] ? 'true' : 'false');
    var c = b.querySelector('.count');
    c.textContent = tab[0] === 'flags' ? String(flagged) : '';
    c.className = 'count' + (tab[0] === 'flags' && flagged ? ' late' : '');
  });
}
function adminRender() {
  if (!data.sites) return;
  var today = todayKey();
  renderedDay = today;
  aTop(today);
  aVerBar();
  $('draftBanner').hidden = true;
  $('noStorage').hidden = storageWorks;
  var search = A.tab === 'search' && !A.drill;
  $('searchBox').hidden = !search;
  $('areaRow').hidden = !search;
  var box = $('sites');
  box.textContent = '';
  var frag = document.createDocumentFragment();
  // A save that didn't go through is never hidden: at the top of every tab.
  data.sites.forEach((s) => { if (isFailed(s)) frag.put(cardFor(s, today)); });
  if (A.drill) aDrillView(frag, today);
  else if (A.tab === 'today') aToday(frag, today);
  else if (A.tab === 'search') aSearch(frag, today);
  else if (A.tab === 'flags') aFlags(frag, today);
  else aTeam(frag);
  box.put(frag);
}
// Up to shownCount cards, then Show more.
function aCards(frag, list, today, empty) {
  var rows = list.filter((s) => !isFailed(s));
  if (!rows.length) { frag.put(el('div', empty, 'empty')); return; }
  rows.slice(0, shownCount).forEach((s) => frag.put(cardFor(s, today)));
  if (rows.length > shownCount) {
    var more = el('button', 'Show more', 'plain more');
    more.type = 'button';
    more.id = 'showMore';
    more.addEventListener('click', () => { shownCount += PAGE_SIZE; renderList(); });
    frag.put(more);
  }
}
function aDrillView(frag, today) {
  var back = el('button', '‹ Back', 'plain back');
  back.type = 'button';
  back.id = 'drillBack';
  back.addEventListener('click', () => {
    A.drill = null; back1(); shownCount = PAGE_SIZE; renderList(); scrollTo(0, A.tabScroll);
  });
  frag.put(back);
  var list = data.sites.filter(A.drill.test).sort(aByRs);
  frag.put(el('div', A.drill.title + ' · ' + aPlural(list.length, 'site', 'sites'), 'a-h'));
  aCards(frag, list, today, 'No sites.');
}
