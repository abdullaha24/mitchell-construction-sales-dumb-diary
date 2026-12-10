// ---- Summary (spec 009): built on the server, shown as text, fetched only when asked ----
// Spec 011: a tapped count shows its sites (l) instead; a site opened from the summary (o)
// comes back to it. c: cards the admin's summary brought (sites his page doesn't hold).
var sum = { p: '', got: {}, busy: {}, bad: {}, c: {} };
function sumView() { return ADMIN ? aSumView() : sum.got[sum.p]; }
function getSum(p) {
  function done(r, bad) {
    sum.busy[p] = 0; sum.bad[p] = bad;
    if (r) sum.got[p] = r;
    if (r && ADMIN) aSumCards(r);
    renderSum();
  }
  sum.p = p; sum.busy[p] = 1; sum.bad[p] = '';
  gs((r) => {
    if (r && r.ok) done(r, ''); else done(0, 'Something went wrong. Try again.');
  }, (e) => {
    e = readable(e);
    done(0, /no signal/.test(e) ? "Couldn't get the summary: no signal. Try again." : e);
  })[ADMIN ? 'adminPageSummary' : 'repSummary'](k, p, data.now);
  renderSum();
}
// also when the queue changes
function sumUnsent() {
  var n = queue.length;
  $('sumUnsent').textContent = n + (n > 1 ? ' saves not sent yet are' : ' save not sent yet is') + ' not in this summary.';
  $('sumUnsent').hidden = !n;
}
// Only on the Summary screen: a reply that comes after he left it is kept, not drawn.
function renderSum() {
  if (screen !== 'summary') return;
  var v = sumView(), bad = sum.bad[sum.p], box = $('sumBody'), m = $('sumMsg'), L = sum.l;
  [].forEach.call($('sumTabs').children, (b) => { b.setAttribute('aria-selected', b.value === sum.p); });
  m.textContent = sum.busy[sum.p] ? 'Getting your summary…' : bad;
  m.hidden = !m.textContent || L;
  $('sumRetry').hidden = !bad || sum.busy[sum.p] || L;
  $('sumTabs').hidden = L;
  if (ADMIN) aSumNav();
  sumUnsent();
  box.textContent = '';
  box.hidden = !v;
  $('sumShare').hidden = !v || L;
  $('sumHold').hidden = $('sumCopy').hidden = true;
  if (!v) return;
  if (L) return sumList(box, L);
  // Spec 010: heading, six tiles, target bar (months), tables, NOW. All text, never HTML.
  [['h2', v.title], ['div', v.sub], ['div', v.logged], ['div', bad && 'As of ' + sum.got[sum.p].at]].forEach((x) => {
    if (x[1]) box.put(el(x[0], x[1], x[0] === 'div' ? 'note' : ''));
  });
  var tiles = box.put(el('div', '', 'tiles')), g = v.target;
  v.tiles.forEach((t) => {
    var d = tiles.put(el('div', '', 'tile ' + (t.c || '')));
    d.put(el('b', t.n));
    d.put(el('div', t.l));
    if (t.rs) d.put(el('div', t.rs, 'rs'));
    if (t.ids && (t.ids.length || t.x || t.o)) tapOn(d, () => { sumOpen(t); });
  });
  if (g) {
    var c = box.put(el('div', '', 'goal'));
    if (g.none) c.put(el('div', g.none));
    else {
      sumTwo(c, g.h, g.pct + '%', 'b');
      c.put(el('div', '', 'meter')).put(el('i')).style.width = Math.min(g.pct, 100) + '%';
      sumTwo(c, g.won, g.of, 'span').className += ' note';
    }
    if (g.note) c.put(el('div', nb(g.note), 'note'));
  }
  v.tables.forEach((t) => sumTable(box, t));
  box.put(el('div', v.now.cap, 'nowcap'));
  [v.now].concat(v.now.tables || []).forEach((t) => sumTable(box, t));
  $('sumWa').href = 'https://wa.me/?text=' + encodeURIComponent(v.text);
}
// "Rs. 400,000" never splits
function nb(text) { return text.replace(/Rs\. /g, 'Rs.\u00a0'); }
function sumTwo(box, a, b, tag) {
  var d = box.put(el('div', '', 'two'));
  d.put(el(tag, a));
  d.put(el(tag, b));
  return d;
}
// A table: title and count on top, two columns (or the admin's five), numbers on the right.
function sumTable(box, t) {
  var c = box.put(el('div', '', 'sumt')), tb = el('table', undefined, t.cols ? 'cols' : '');
  if (t.h) c.put(el('h3', t.h)).put(el('small', t.n));
  if (t.cols) {
    var hr = tb.insertRow();
    t.cols.forEach((x, i) => { hr.put(el('th', x, i ? 'num' : '')); });
  }
  t.rows.forEach((r) => {
    var tr = tb.insertRow();
    tr.className = r.k || '';
    r.c.forEach((x, i) => {
      var td = tr.put(el('td', i ? nb(x) : x, i ? 'num' : ''));
      if (r.s && !i) td.put(el('small', ' ' + r.s, 'note'));
      if (r.c.length === 1 && t.cols) td.colSpan = t.cols.length;
    });
    if (r.lh && r.ids.length) tapOn(tr, () => { sumOpen(r); });
    if (r.id) tapOn(tr, () => { if (siteById(r.id)) { showSite(r.id); sum.o = 1; } });
    if (ADMIN && (r.rep || r.reg)) aSumTap(tr, r.rep || '@' + r.reg);
  });
  if (t.more) tb.insertRow().put(el('td', t.more, 'extra')).colSpan = 2;
  c.put(tb);
}
// Spec 011: anything that counts sites can be tapped (or reached with Enter / Space).
function tapOn(n, fn) {
  n.className += ' tap';
  n.setAttribute('role', 'button');
  n.tabIndex = 0;
  n.onclick = fn;
  n.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } };
}
function sumOpen(L) { sum.y = scrollY; sum.l = L; fwd(); renderSum(); scrollTo(0, 0); }
// The sites a count counted, as they are now; "+ N" for those not shown, so they add up. Spec 015:
// Won's repeat orders after them, each with its own line.
function sumList(box, L) {
  var today = todayKey(), x = L.x || 0, n = L.ids.length + x, o = L.o || [];
  box.put(el('h2', L.lh + ' · ' + n + (n === 1 ? ' site' : ' sites') +
    (o.length ? ' · ' + o.length + (o.length === 1 ? ' repeat order' : ' repeat orders') : '')));
  var list = box.put(el('div', '', 'list'));
  // a card opened its site
  list.onclick = () => { if (screen !== 'summary') sum.o = 1; };
  function line(id, p) {
    var s = siteById(id);
    if (!s) return 1;
    var c = list.put(cardFor(s, today));
    if (p) c.insertBefore(el('div', p, 'value pl'), c.querySelector('.name').nextSibling);
  }
  L.ids.forEach((id, i) => { if (line(id, L.p && L.p[i])) x++; });
  o.forEach((r) => line(r.id, r.p));
  if (x) box.put(el('div', '+ ' + x + (ADMIN ? ' not in the sheet any more' : ' no longer in your list'), 'note'));
}
// In Google's frame: the clipboard, else select-and-copy, else he copies it by hand.
function copySum() {
  var text = sumView().text, t = $('sumCopy'), ok;
  function byHand() {
    t.value = text; t.hidden = false; t.focus(); t.select();
    try { ok = document.execCommand('copy'); } catch (e) {}
    t.hidden = $('sumHold').hidden = ok;
    if (ok) toast('Copied'); else t.setSelectionRange(0, text.length);
  }
  try { navigator.clipboard.writeText(text).then(() => { toast('Copied'); }, byHand); } catch (e) { byHand(); }
}
['This week', 'Last week', 'This month', 'Last month'].forEach((name) => {
  var b = $('sumTabs').put(el('button', name, 'tab'));
  b.value = name.toLowerCase().replace(' ', '-');
  b.onclick = () => { getSum(b.value); };
});
$('summary').onclick = () => { if (!data.sites) return; sum.l = 0; fwd(); showOnly('summary'); getSum('this-week'); };
$('sumRetry').onclick = () => { getSum(sum.p); };
$('sumCopyBtn').onclick = copySum;
$('sumBack').onclick = () => {
  if (sum.l) { sum.l = 0; back1(); renderSum(); scrollTo(0, sum.y); } else if (!ADMIN || !aSumBack()) showList(true);
};

// A new day while the app was left open: redraw for today when he comes back to it.
function newDayCheck() { if (screen === 'list' && renderedDay && todayKey() !== renderedDay) renderList(); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) { newDayCheck(); resend(); } });
window.addEventListener('pageshow', newDayCheck);
// leaving: another tab (or this one opened again) may send at once
// (and its saves written once more: two tabs writing at once may each have kept only its own)
window.addEventListener('pagehide', () => { if (fresh) saveQueue(); if ((fetchStored(TAB_KEY) || {}).t === TAB) store(TAB_KEY, null); });
// Every minute (spec 015): a new day; the saves of his tabs merged and written; waiting saves go
// again; Google's data, if it couldn't come.
setInterval(() => { newDayCheck(); if (fresh) { saveQueue(); resend(); sendNext(); if (loadOwed) refreshAll(); } else if (!$('loadRetry').hidden) load(); }, RESEND_MS);
window.addEventListener('online', () => { if (fresh) { resend(1); if (loadOwed) refreshAll(); } else load(); });
$('loadRetry').onclick = load;
$('unsent').onclick = () => { if (!banList) { banList = 1; fwd(); renderList(); scrollTo(0, 0); } };

if (ADMIN) adminStart(); else repStart();
loadQueue();
showList();
load();
