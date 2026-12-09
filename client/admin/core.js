// ---- The admin's screen (spec 008). Called from App.html when data.admin is set. ----
var A = { tab: 'today', drill: null, todayRep: '', lateKind: 'late', lateRep: '', lostReason: '', loadedAt: Date.now(),
  tabScroll: 0 };
var A_TABS = [['today', 'Today'], ['plan', 'Plan'], ['team', 'Team'], ['late', 'Late & cold'], ['month', 'This month']];
// coming back after 10 minutes refreshes by itself
var A_REFRESH_MS = 10 * 60 * 1000;

function aWon() { var r = rules(); return r.closedStages.filter((s) => s !== r.lostStage)[0]; }
function aOpenStages() { var r = rules(); return r.stages.filter((s) => !has(r.closedStages, s)); }
function aMonthName() { return MONTH_NAMES[Number(String(data.month).slice(5)) - 1]; }
// Won / lost this month: its day is this month's (a card a summary brought can be older, spec 011).
function aThisMonth(s) { return String(s.closed).slice(0, 7) === data.month; }
function aWonMonth(s) { return aThisMonth(s) && s.stage === aWon(); }
function aLostMonth(s) { return aThisMonth(s) && s.stage === rules().lostStage; }
function aNoNumber(s) { return isOpenSite(s) && !s.phone; }
function aLate(s, today) { return isOpenSite(s) && (!s.followUp || s.followUp < today); }
function aRegions() { return Object.keys(data.regionTargets || {}).filter((k) => k !== data.houseRegion); }
function aPct(won, target) { return target ? Math.floor(won * 100 / target) + '%' : ''; }
function aClock() { return new Date(Date.now() + clockGap + PK_OFFSET_MS).toISOString().slice(11, 16); }
function aDayName(key) { var p = key.split('-').map(Number); return DAYS[new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()]; }
// Spec 015 (ADR-0016): this month's repeat orders (by the site's salesman now), and their Rs.
function aOrders(rep) { return (data.orders || []).filter((o) => !rep || o.rep === rep); }
function aOrdersRs(rep) { var n = 0; aOrders(rep).forEach((o) => { n += o.value; }); return n; }
// The phone's Back (spec 015) on the admin's own screens: a tapped list, the Daily message.
function aBack() {
  if (screen === 'list' && A.drill) { $('drillBack').click(); return true; }
  if (screen === 'daily') { showList(true); return true; }
  return false;
}
function aPlural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

function adminStart() {
  verStart();
  $('who').textContent = 'Admin';
  var refresh = el('button', 'Refresh', 'plain');
  refresh.id = 'refresh';
  refresh.type = 'button';
  refresh.addEventListener('click', () => { adminRefresh(false); });
  document.querySelector('header').put(refresh);
  var nav = el('nav', undefined, 'tabs');
  nav.id = 'adminTabs';
  nav.setAttribute('role', 'tablist');
  A_TABS.forEach((t) => {
    var b = el('button', t[1], 'tab');
    b.type = 'button';
    b.id = 'atab-' + t[0];
    b.setAttribute('role', 'tab');
    b.put(el('span', '', 'count'));
    b.addEventListener('click', () => { adminPickTab(t[0]); });
    nav.put(b);
  });
  $('tabs').parentNode.insertBefore(nav, $('tabs').nextSibling);
  // ‹ Prev / Next › on a salesman's or region's summary (spec 011)
  var step = el('div', '', 'btnrow');
  step.id = 'aNav';
  $('sumView').insertBefore(step, $('sumTabs'));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - A.loadedAt >= A_REFRESH_MS) adminRefresh(true);
    if (!document.hidden) aDailyStale();
  });
  $('dailyBack').onclick = () => { showList(true); };
  $('dailyRetry').onclick = () => { aDailyGet(DM.ask); };
  // Copy / Share of a "so far" text after midnight: ask again first (before App.html's own handler).
  ['sumCopyBtn', 'sumWa'].forEach((id) => {
    $(id).addEventListener('click', (e) => { if (aDailyStale()) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  });
}
