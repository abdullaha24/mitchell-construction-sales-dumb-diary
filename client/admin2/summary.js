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
