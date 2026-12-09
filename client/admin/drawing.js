// ---- Drawing ----
function aTop(today) {
  var t = $('target');
  t.hidden = false;
  t.textContent = '';
  t.put(el('div', 'Updated ' + new Date(data.now + PK_OFFSET_MS).toISOString().slice(11, 16), 'upd'));
  var won = aOrdersRs('');
  data.sites.forEach((s) => { if (aWonMonth(s)) won += Number(s.value) || 0; });
  t.put(el('div', aMonthName() + ': Won ' + rs(won) + ' logged, not invoiced'));
  var lateOrCold = 0;
  data.sites.forEach((s) => { if (aLate(s, today) || coldDays(s, today)) lateOrCold++; });
  A_TABS.forEach((tab) => {
    var b = $('atab-' + tab[0]);
    b.setAttribute('aria-selected', A.tab === tab[0] ? 'true' : 'false');
    var c = b.querySelector('.count');
    c.textContent = tab[0] === 'late' ? String(lateOrCold) : '';
    c.className = 'count' + (tab[0] === 'late' && lateOrCold ? ' late' : '');
  });
}
function adminRender() {
  if (!data.sites) return;
  var today = todayKey();
  renderedDay = today;
  aTop(today);
  $('draftBanner').hidden = true;
  $('noStorage').hidden = storageWorks;
  $('searchBox').hidden = true;
  $('areaRow').hidden = true;
  var box = $('sites');
  box.textContent = '';
  var frag = document.createDocumentFragment();
  // A save that didn't go through is never hidden: at the top of every tab.
  data.sites.forEach((s) => { if (isFailed(s)) frag.put(cardFor(s, today)); });
  if (A.drill) aDrillView(frag, today);
  else if (A.tab === 'today') aToday(frag, today);
  else if (A.tab === 'plan') aPlan(frag, today);
  else if (A.tab === 'team') aTeam(frag);
  else if (A.tab === 'late') aLateCold(frag, today);
  else aMonth(frag, today);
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
  var p = A.drill.plan && aPlanOf(A.drill.plan[0], A.drill.plan[1]);
  A.done = p && p.ids;
  var list = p ? p.done.concat(p.due, p.late) : data.sites.filter(A.drill.test).sort(aByRs);
  frag.put(el('div', A.drill.title + ' · ' + aPlural(list.length, 'site', 'sites'), 'a-h'));
  aCards(frag, list, today, 'No sites.');
}
