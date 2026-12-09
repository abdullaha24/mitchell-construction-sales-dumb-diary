// ---- Plan (spec 011): each salesman's day from the page's data (no trip). done = sites his own
// new site / Update saves touched today; due = his open sites with a follow-up that day; late =
// before it or none (Today only); neither counts a done site. ----
function aPlanOf(rep, tmr) {
  var day = tmr ? addDays(data.today, 1) : data.today, p = { done: [], due: [], late: [], ids: {} };
  if (!tmr) data.feed.forEach((f) => {
    var s = f.by === rep && !p.ids[f.site] && has(['created', 'stage_change', 'update', 'order'], f.action) && siteById(f.site);
    if (s) { p.ids[s.id] = 1; p.done.push(s); }
  });
  data.sites.forEach((s) => {
    if (s.rep !== rep || !isOpenSite(s) || p.ids[s.id]) return;
    if (s.followUp === day) p.due.push(s);
    else if (!tmr && aLate(s, day)) p.late.push(s);
  });
  p.due.sort(aByRs);
  p.late.sort(aByDay);
  return p;
}
function aPlan(frag, today) {
  var tmr = A.plan === 'tomorrow', row = el('div', '', 'pills');
  row.style.marginBottom = '10px';
  [['today', 'Today'], ['tomorrow', 'Tomorrow']].forEach((k) => {
    var b = pill(k[1], (A.plan || 'today') === k[0], () => { A.plan = k[0]; renderList(); });
    b.id = 'plan-' + k[0];
    row.put(b);
  });
  frag.put(row);
  if (today !== data.today) frag.put(el('div', 'This is ' + shortDay(data.today) + '. Tap Refresh.', 'banner'));
  aRegions().forEach((region) => {
    data.salesmen.forEach((s) => {
      if (s.region !== region) return;
      var p = aPlanOf(s.rep, tmr), n = p.due.length + p.late.length + p.done.length;
      var what = !n ? 'nothing planned' : 'Due ' + p.due.length + (tmr ? '' : ' · late ' + p.late.length + ' · done ' + p.done.length);
      if (!tmr && !data.feed.some((f) => f.by === s.rep)) {
        what += ' · ' + (s.last ? 'last saved ' + aPlural(dayNumber(data.today) - dayNumber(s.last), 'day', 'days') + ' ago'
          : 'no saves yet this month');
      }
      var b = el('button', undefined, 'card rep-row');
      b.type = 'button';
      b.setAttribute('data-rep', s.rep);
      b.put(el('span', s.rep, 'code'));
      b.put(el('span', what, 'what'));
      b.addEventListener('click', () => { adminDrill(s.rep + ' · Plan · ' + (tmr ? 'Tomorrow' : 'Today'), null, [s.rep, tmr]); });
      frag.put(b);
    });
  });
}
