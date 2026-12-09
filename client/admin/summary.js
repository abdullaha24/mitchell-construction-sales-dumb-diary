// ---- Summary (spec 009): his reply holds the team and each salesman's own; tapping a salesman's
// line shows that one (no trip), Back returns to the team where he was. Spec 011: a region's
// line shows the region's ('@North'), and ‹ Prev / Next › step to the next one in the table. ----
var A_SUM = { rep: '', y: 0 };
function aSumKey(x) { return x.rep || '@' + x.reg; }
function aSumView() {
  // Copy on the Daily message
  if (screen === 'daily') return aDailyView();
  var r = sum.got[sum.p];
  return r && A_SUM.rep ? r.salesmen.concat(r.regions || []).filter((x) => aSumKey(x) === A_SUM.rep)[0] : r;
}
// The cards his summary brought (sites his page doesn't hold): a period that didn't read a site's
// move to Won / Lost keeps the day another one found.
function aSumCards(r) {
  (r.cards || []).forEach((c) => {
    // A site with his own save still on its way keeps the newer card he has (spec 011 review).
    if (entryFor(c.id)) return;
    var o = sum.c[c.id];
    if (o && o.stage === c.stage && !c.closed) c.closed = o.closed;
    sum.c[c.id] = c;
  });
}
function aSumGo(key) { A_SUM.rep = key; renderSum(); scrollTo(0, 0); }
function aSumTap(row, key) { tapOn(row, () => { A_SUM.y = scrollY; fwd(); aSumGo(key); }); }
function aSumNav() {
  var r = sum.got[sum.p], nav = $('aNav'), key = A_SUM.rep;
  nav.textContent = '';
  nav.hidden = !r || !key || !!sum.l;
  if (nav.hidden) return;
  var keys = (key[0] === '@' ? r.regions || [] : r.salesmen).map(aSumKey), at = keys.indexOf(key);
  [[keys[at - 1], 'aPrev'], [keys[at + 1], 'aNext']].forEach((x) => {
    if (!x[0] || at < 0) return nav.put(el('span'));
    var name = x[0].replace('@', ''), b = el('button', x[1] === 'aPrev' ? '‹ ' + name : name + ' ›');
    b.id = x[1];
    b.onclick = () => { aSumGo(x[0]); };
    nav.put(b);
  });
}
function aSumBack() {
  if (!A_SUM.rep) return false;
  back1();
  A_SUM.rep = '';
  renderSum();
  scrollTo(0, A_SUM.y);
  return true;
}
function adminShowOnly(name) {
  // Summary opens on the team (not back from a site)
  if (name === 'summary' && !sum.o) A_SUM.rep = '';
  $('adminTabs').hidden = name !== 'list';
  $('refresh').hidden = name !== 'list';
  // (History and + New order are the salesman's own: spec 015)
  $('editDetails').hidden = $('history').hidden = true;
  $('newSite').hidden = true;
  $('tabs').hidden = true;
  var box = $(name === 'daily' ? 'dailyView' : 'sumView');
  ['sumShare', 'sumHold', 'sumCopy'].forEach((id) => box.put($(id)));
}
function adminRefresh(quiet) {
  // The Daily message (spec 012): the button clears its kept days and asks again for the day shown;
  // the automatic one asks again only for today "(so far)" (a past day's text stays as it is).
  var r = DM.shown;
  if (!quiet) { DM.got = {}; DM.def = {}; }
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
}
// (leaving a tapped list: its step back goes too, so Back on a tab leaves as on his list)
function adminPickTab(name) {
  if (A.drill) back1();
  A.tab = name; A.drill = null; shownCount = PAGE_SIZE;
  renderList();
  scrollTo(0, 0);
}
function adminDrill(title, test, plan) {
  fwd();
  A.tabScroll = scrollY || 0;
  A.drill = { title: title, test: test, plan: plan };
  shownCount = PAGE_SIZE;
  renderList();
  scrollTo(0, 0);
}

// A reply's card keeps this month's facts the page already had (snoozes; the day it was won or
// lost), and gets today as that day if this save moved it to Won or Lost.
function adminMerge(site) {
  var old = siteById(site.id);
  var merged = clone(site);
  merged.snoozes = old ? old.snoozes || 0 : 0;
  merged.closed = old && old.stage === site.stage ? old.closed || '' : has(rules().closedStages, site.stage) ? todayKey() : '';
  return merged;
}
// His own save shows at once on Today as "You" (it never counts as a salesman's work, P7-2).
// Rs. shows on a stage change, and on an Update only when he changed it (spec 009, S9-13), as
// the history row says.
// Spec 011: a contact-only Update writes no update row (r.only); a new contact writes its own row (r.contact).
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
}

// Oldest follow-up first (none first); biggest Rs. first, then that.
function aByDay(a, b) { var x = a.followUp || '', y = b.followUp || ''; return x < y ? -1 : x > y ? 1 : 0; }
function aByRs(a, b) { return shownValue(b) - shownValue(a) || aByDay(a, b); }
