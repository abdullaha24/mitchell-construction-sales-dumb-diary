// ---- The Admin's v2 screen (spec 017 M4). Called from the shared modules when data.admin is set. ----
// Tabs: Today, Search, Red flags, Team, Summary. Screens on top of a tab: a customer (party), a site (the shared
// one), History (ahist), a form (aform), the Daily message, the Summary. A.nav keeps where each screen on top came from.
var A = { tab: 'today', drill: null, todayRep: '', flag: 'late', flagRep: '', lostReason: '', loadedAt: Date.now(), tabScroll: 0,
  nav: [], idx: null, idxBusy: 0, idxBad: '', idxOld: 0, idxAfter: [], sf: {}, words: [], show: {}, party: '', ver: 0, v: '', u: '' };
var A_TABS = [['today', 'Today'], ['search', 'Search'], ['flags', 'Red flags'], ['team', 'Team'], ['sum', 'Summary']];
// coming back after 10 minutes refreshes by itself
var A_REFRESH_MS = 10 * 60 * 1000;

function aOpenStages() { var r = rules(); return r.stages.filter((s) => !has(r.closedStages, s)); }
function aMonthName() { return MONTH_NAMES[Number(String(data.month).slice(5)) - 1]; }
// Won / lost this month: its day is this month's (a card a summary brought can be older, spec 011).
function aThisMonth(s) { return String(s.closed).slice(0, 7) === data.month; }
function aWonMonth(s) { return aThisMonth(s) && has(rules().closedStages, s.stage) && s.stage !== rules().lostStage; }
function aLostMonth(s) { return aThisMonth(s) && s.stage === rules().lostStage; }
function aNoNumber(s) { return isOpenSite(s) && !s.phone; }
function aLate(s, today) { return isOpenSite(s) && (!s.followUp || s.followUp < today); }
function aRegions() { return Object.keys(data.regionTargets || {}).filter((k) => k !== data.houseRegion); }
function aPct(won, target) { return target ? Math.floor(won * 100 / target) + '%' : ''; }
function aClock() { return new Date(Date.now() + clockGap + PK_OFFSET_MS).toISOString().slice(11, 16); }
function aDayName(key) { var p = key.split('-').map(Number); return DAYS[new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()]; }
function aPlural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
// Oldest follow-up first (none first); biggest Rs. first, then that.
function aByDay(a, b) { var x = a.followUp || '', y = b.followUp || ''; return x < y ? -1 : x > y ? 1 : 0; }
function aByRs(a, b) { return shownValue(b) - shownValue(a) || aByDay(a, b); }
// This month's orders no site card carries (repeat orders, orders of a customer with no site), by the salesman who won them.
function aOrders(rep) { return (data.orders || []).filter((o) => !rep || o.rep === rep); }
function aOrdersRs(rep) { var n = 0; aOrders(rep).forEach((o) => { n += o.value; }); return n; }

// The phone's Back on the Admin's own screens: a tapped list, the Daily message, a customer, History, a form.
function aBack() {
  if (screen === 'list' && A.drill) { $('drillBack').click(); return true; }
  if (screen === 'daily') { showList(true); return true; }
  if (/^(party|ahist|aform)$/.test(screen)) { $(screen + 'Back').click(); return true; }
  // the laptop Review (M5): its drawer closes first, then the Review itself
  if (screen === 'review') { if (!(A.rv && A.rv.back())) showList(true); return true; }
  return false;
}
// Where a screen on top came from, and showing it again.
function aPush() { A.nav.push(screen === 'party' ? { s: 'party', id: A.party } : screen === 'site' ? { s: 'site', id: openId } : { s: screen }); }
function aShowPoint(p) {
  if (p.s === 'party') aShowParty(p.id);
  else if (p.s === 'site') showSite(p.id, null, 1);
  else if (p.s === 'ahist') { showOnly('ahist'); aHistDraw(); }
  else if (p.s === 'review') { showOnly('review'); A.rv.restore(); }
  else { showOnly('list'); renderList(); scrollTo(0, listScroll); }
}
// What a reply says about the pages' version (spec 017 §8.2.7): an old page shows a reload bar once its queue is empty.
function aSeen(r) {
  if (r && r.appVersion && r.appVersion !== A.v) A.ver = 1;
  aVerBar();
}
function aVerBar() {
  var b = $('newVer');
  b.hidden = !(A.ver && !queue.length);
  b.href = (A.u || '') + '?k=' + k;
}
function aRedrawScreen() {
  if (screen === 'list') renderList(); else if (screen === 'party') aPartyDraw(); else if (screen === 'review' && A.rv) A.rv.refresh();
}

function adminStart() {
  $('who').textContent = 'Admin';
  A.v = data.v;
  A.u = data.u;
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
  $('search').placeholder = 'Search name, phone, area…';
  $('search').setAttribute('aria-label', 'Search customers, sites and orders');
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
  // Copy / Share of a "so far" text after midnight: ask again first (before the summary's own handler).
  ['sumCopyBtn', 'sumWa'].forEach((id) => {
    $(id).addEventListener('click', (e) => { if (aDailyStale()) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  });
  // The site screen's own buttons for the Admin: its customer, History, Edit details.
  var party = el('button', '', 'plain');
  party.id = 'aParty';
  party.type = 'button';
  party.onclick = () => { var s = siteById(openId); if (s && s.party) aOpenParty(s.party); };
  $('history').parentNode.insertBefore(party, $('history'));
  $('history').onclick = () => { aOpenHist('site', openId); };
  $('editDetails').onclick = () => { aEditSite(openId); };
  $('partyBack').onclick = $('ahistBack').onclick = () => { showList(true); };
  $('aformBack').onclick = () => { aFormGone(); showList(true); };
  $('aformSave').onclick = aFormSave;
  $('ahistMore').onclick = $('ahistRetry').onclick = () => { aHistGet(H.next); };
  // Hooks into the shared screens: every reply says the page's version; Back returns to the screen a customer / History /
  // form was opened from; a site opened from one of them comes back to it.
  var run = gs;
  gs = (ok, fail) => run((r) => { aSeen(r); ok(r); }, fail);
  var list = showList;
  showList = (back) => {
    if (back && A.nav.length) { var p = A.nav.pop(); back1(); return aShowPoint(p); }
    if (!back) A.nav = [];
    list(back);
  };
  var site = showSite;
  showSite = (id, entry, same) => {
    if (!same && /^(party|ahist|review)$/.test(screen)) aPush();
    site(id, entry, same);
  };
}

function adminShowOnly(name) {
  // Summary opens on the team (not back from a site)
  if (name === 'summary' && !sum.o) A_SUM.rep = '';
  var onList = name === 'list', s = name === 'site' && siteById(openId);
  // (the laptop Review keeps the tabs, with Summary the one picked)
  $('adminTabs').hidden = !(onList || name === 'review');
  if (name === 'review') A_TABS.forEach((t) => { $('atab-' + t[0]).setAttribute('aria-selected', t[0] === 'sum' ? 'true' : 'false'); });
  $('refresh').hidden = !onList;
  $('summary').hidden = $('newSite').hidden = $('tabs').hidden = true;
  $('editDetails').hidden = $('history').hidden = name !== 'site';
  var p = $('aParty');
  p.hidden = !(s && s.party);
  if (s && s.party) {
    var c = A.idx && aPartyOf(s.party);
    p.textContent = c ? 'Customer: ' + c.name + ' ›' : 'Customer and orders ›';
  }
  var box = $(name === 'daily' ? 'dailyView' : 'sumView');
  ['sumShare', 'sumHold', 'sumCopy'].forEach((id) => box.put($(id)));
}
function adminRefresh(quiet) {
  // The Daily message (spec 012): the button clears its kept days and asks again for the day shown;
  // the automatic one asks again only for today "(so far)" (a past day's text stays as it is).
  var r = DM.shown;
  if (!quiet) { DM.got = {}; DM.def = {}; A.idxOld = 1; }
  if (screen === 'daily' && r && !DM.busy && (!quiet || !r.next)) aDailyGet(r.day);
  var b = $('refresh');
  b.disabled = true;
  b.textContent = 'Refreshing…';
  refreshAll(() => {
    b.disabled = false;
    b.textContent = 'Refresh';
    if (!quiet) toast("Couldn't refresh: no signal.", true);
  });
}
function adminLoaded() {
  A.loadedAt = Date.now();
  $('refresh').disabled = false;
  $('refresh').textContent = 'Refresh';
  if (A.idx && data.now - A.idx.at > 5 * 60 * 1000) A.idxOld = 1;
  aVerBar();
  aRedrawScreen();
}
// (leaving a tapped list: its step back goes too, so Back on a tab leaves as on his list)
function adminPickTab(name) {
  if (screen === 'review') {
    if (name === 'sum') return;
    if (A.rv) A.rv.hide();
    showList(true);
  }
  if (name === 'sum') {
    if (A.drill) back1();
    A.drill = null;
    // a wide screen: the Review (its code comes when it is first wanted); a phone: the Summary screen
    return matchMedia('(min-width: 900px) and (hover: hover) and (pointer: fine)').matches ? aReviewOpen() : $('summary').onclick();
  }
  if (A.drill) back1();
  A.tab = name; A.drill = null; shownCount = PAGE_SIZE; A.show = {};
  renderList();
  scrollTo(0, 0);
}
function adminDrill(title, test) {
  fwd();
  A.tabScroll = scrollY || 0;
  A.drill = { title: title, test: test };
  shownCount = PAGE_SIZE;
  renderList();
  scrollTo(0, 0);
}
// A reply's card keeps this month's facts the page already had (snoozes; the day it was won or
// lost; its customer and pushes if the reply has none), and gets today as that day if this save moved it to Won or Lost.
function adminMerge(site) {
  var old = siteById(site.id);
  var merged = clone(site);
  merged.snoozes = old ? old.snoozes || 0 : 0;
  merged.closed = old && old.stage === site.stage ? old.closed || '' : has(rules().closedStages, site.stage) ? todayKey() : '';
  if (old) ['rep', 'region', 'party', 'push'].forEach((f) => { if (merged[f] === undefined) merged[f] = old[f]; });
  return merged;
}
// His own save shows at once on Today as "You" (it never counts as a salesman's work, P7-2).
// Rs. shows on a stage change, and on an Update only when he changed it (spec 009, S9-13), as
// the history row says.
function adminSaved(entry, r) {
  if (entry.fn !== 'adminPageUpdateSite' || !r.site) return;
  var s = r.site;
  var note = String(entry.input.note || '').trim();
  var moved = entry.fromStage !== s.stage;
  var was = entry.state && entry.state.shown;
  var changed = entry.input.touched ? has(entry.input.touched, 'money')
    : !was || was.value !== (s.value || null) || was.terms !== (s.terms || '');
  var money = has(rules().valueStages, s.stage) && (moved || changed);
  if (!r.only) {
    data.feed.unshift({ time: aClock(), by: 'admin', site: s.id, name: s.name,
      action: moved ? 'stage_change' : 'update', from: entry.fromStage, to: s.stage,
      value: money ? s.value : null, terms: money ? s.terms : '',
      lostReason: s.lostReason, note: note ? 'Admin: ' + note : '', followUp: s.followUp });
  }
  if (r.contact) data.feed.unshift({ time: aClock(), by: 'admin', site: s.id, name: s.name, action: 'contact', note: r.contact });
  aIdxSite(s);
}
// ---- The laptop Review (spec 017 M5): its code comes only on a wide screen, on first use, and works through window.AX ----
function aReviewOpen() {
  if (!data.sites) return;
  fwd();
  showOnly('review');
  if (A.rv) return A.rv.show();
  var root = $('rvRoot');
  function bad(text) {
    root.textContent = '';
    root.className = 'empty';
    root.put(el('div', text));
    var again = root.put(el('button', 'Try again', 'plain'));
    again.id = 'rvLoadRetry';
    again.onclick = () => { root.textContent = 'Getting the review…'; aReviewLoad(root, bad); };
  }
  root.className = 'empty';
  root.textContent = 'Getting the review…';
  aReviewLoad(root, bad);
}
function aReviewLoad(root, bad) {
  gs((r) => {
    if (!(r && r.ok && r.js)) return bad((r && r.message) || 'Something went wrong. Try again.');
    window.AX = { A: A, k: k, el: el, $: $, rs: rs, gs: gs, readable: readable, toast: toast, shortDay: shortDay, showPhone: showPhone, todayKey: todayKey,
      isOpenSite: isOpenSite, coldDays: coldDays, siteById: siteById, getSum: getSum, sum: sum, pill: pill,
      fwd: () => { fwd(); }, back1: () => { back1(); }, screen: () => screen, aIndexLoad: (f) => { aIndexLoad(f); }, aPartyOf: aPartyOf,
      aEditSite: (id) => { aEditSite(id); }, aEditParty: (id) => { aEditParty(id); }, showSite: (id) => { showSite(id); } };
    var s = document.createElement('script');
    s.textContent = r.js;
    document.head.appendChild(s);
    if (A.rv && screen === 'review') A.rv.show(); else bad('Something went wrong. Try again.');
  }, (e) => { e = readable(e); bad(/no signal/.test(e) ? "Couldn't get the review: no signal." : e); }).adminPageReviewCode(k);
}
