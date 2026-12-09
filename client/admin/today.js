// ---- Today: who worked today (P7-2: any save counts; the admin's never) ----
var A_KINDS = [['created', 'new site', 'new sites'], ['update', 'update', 'updates'], ['order', 'order', 'orders'],
  ['details', 'details change', 'details changes'], ['snooze', 'snooze', 'snoozes'], ['contact', 'contact change', 'contact changes']];
function aKind(action) { return action === 'stage_change' ? 'update' : action; }
function aFeedWhat(f) {
  var money = f.value ? ' · ' + rs(f.value) + (f.terms ? ' ' + f.terms : '') : '';
  var lost = f.lostReason ? ' · ' + f.lostReason : '';
  if (f.action === 'created') return 'New site · ' + f.to + money + lost;
  if (f.action === 'stage_change') return f.from + ' → ' + f.to + money + lost;
  if (f.action === 'details') return 'Details changed: ' + f.note;
  if (f.action === 'snooze') return 'Snoozed to ' + shortDay(f.followUp);
  if (f.action === 'contact') return f.note; // "New contact: …" (spec 011)
  if (f.action === 'order') return 'Order' + money.slice(2); // "Order Rs. 15,000 Cash" (spec 015)
  return 'Update' + money + (f.followUp ? ' · follow up ' + shortDay(f.followUp) : '');
}
function aToday(frag, today) {
  var top = frag.put(el('div', '', 'a-top'));
  top.put(el('div', 'Today, ' + shortDay(data.today), 'a-h'));
  var daily = top.put(el('button', 'Daily message', 'plain'));
  daily.type = 'button';
  daily.id = 'dailyOpen';
  daily.onclick = aDailyOpen;
  if (today !== data.today) frag.put(el('div', 'This is ' + shortDay(data.today) + '. Tap Refresh.', 'banner'));
  var counts = {};
  data.feed.forEach((f, i) => {
    if (f.by === 'admin') return;
    var c = counts[f.by] || (counts[f.by] = { total: 0 });
    // An Update (or Edit details) and its contact row are one save of its kind, "(new contact)"
    // (spec 011): the contact row is 'paired' and just above it (the feed is newest first).
    if (f.paired) return;
    var k = aKind(f.action);
    c.total++;
    c[k] = (c[k] || 0) + 1;
    if (i && data.feed[i - 1].paired) c[k + '+'] = (c[k + '+'] || 0) + 1;
  });
  var idle = data.salesmen.filter((s) => !counts[s.rep])
    .map((s) => s.rep + (s.linked ? '' : ' (no link)'));
  frag.put(idle.length ? el('div', 'Nothing logged today: ' + idle.join(' · '), 'banner')
    : el('div', 'Everyone has logged something today.', 'banner ok'));
  data.salesmen.forEach((s) => {
    var c = counts[s.rep];
    var row = el('button', undefined, 'card rep-row' + (c ? '' : ' idle'));
    row.type = 'button';
    row.setAttribute('aria-pressed', A.todayRep === s.rep ? 'true' : 'false');
    row.put(el('span', s.rep, 'code'));
    var what = c ? aPlural(c.total, 'save', 'saves') + ': ' + A_KINDS.filter((k) => c[k[0]])
      .map((k) => {
        var n = c[k[0]], p = c[k[0] + '+'];
        return aPlural(n, k[1], k[2]) + (p ? ' (' + (p < n ? p + ' ' : '') + 'new contact' + (p > 1 ? 's)' : ')') : '');
      }).join(', ') : 'nothing yet';
    row.put(el('span', what, 'what'));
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
    if (f.note && f.action !== 'details' && f.action !== 'contact') card.put(el('div', f.note, 'said'));
    card.addEventListener('click', () => {
      if (siteById(f.site)) showSite(f.site); else toast("This site isn't on this screen.");
    });
    frag.put(card);
  });
}
