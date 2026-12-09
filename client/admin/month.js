// ---- This month: won and lost, and why ----
function aMonth(frag, today) {
  var month = aMonthName();
  var won = data.sites.filter(aWonMonth).sort((a, b) => (Number(b.value) || 0) - (Number(a.value) || 0));
  var wonRs = aOrdersRs(''), orders = aOrders('');
  won.forEach((s) => { wonRs += Number(s.value) || 0; });
  frag.put(el('div', month + ': ' + won.length + ' won · ' + rs(wonRs) + ' · logged, not invoiced', 'a-h'));
  aCards(frag, won, today, orders.length ? 'No new site won yet this month.' : 'Nothing won yet this month.');
  // Spec 015: repeat orders, each with its Rs. and day.
  if (orders.length) frag.put(el('div', 'Repeat orders · ' + orders.length + ' · ' + rs(aOrdersRs('')), 'a-sub'));
  orders.slice().sort((a, b) => b.value - a.value).forEach((o) => {
    var s = siteById(o.site);
    if (s) frag.put(cardFor(s, today)).put(el('div', 'Repeat order ' + rs(o.value) + ' · ' + shortDay(o.day), 'value pl'));
  });
  var lost = data.sites.filter(aLostMonth).sort((a, b) => a.closed < b.closed ? 1 : a.closed > b.closed ? -1 : 0);
  var lostRs = 0;
  var reasons = {};
  lost.forEach((s) => { lostRs += Number(s.value) || 0; reasons[s.lostReason || 'Other'] = (reasons[s.lostReason || 'Other'] || 0) + 1; });
  var head = el('div', month + ': ' + lost.length + ' lost' + (lostRs ? ' · ' + rs(lostRs) + ' quoted' : ''), 'a-h');
  head.id = 'lostHead';
  head.style.marginTop = '20px';
  frag.put(head);
  if (A.lostReason && !reasons[A.lostReason]) A.lostReason = '';
  var names = Object.keys(reasons).sort((a, b) => reasons[b] - reasons[a] || a.localeCompare(b));
  if (names.length) {
    var row = el('div', undefined, 'pills');
    row.id = 'reasons';
    row.style.marginBottom = '10px';
    names.forEach((reason) => {
      var b = pill(reason + ' ' + reasons[reason], A.lostReason === reason, () => {
        A.lostReason = A.lostReason === reason ? '' : reason; renderList();
      });
      row.put(b);
    });
    frag.put(row);
  }
  var shown = lost.filter((s) => !A.lostReason || (s.lostReason || 'Other') === A.lostReason);
  var keep = shownCount;
  // the lost list sits under the won list: no second Show more
  shownCount = PAGE_SIZE * 4;
  aCards(frag, shown, today, 'Nothing lost this month.');
  shownCount = keep;
}
