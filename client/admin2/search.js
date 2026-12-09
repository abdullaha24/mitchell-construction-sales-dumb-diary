// ---- Search (spec 017 §5.1): every customer, site and order, company-wide, from one index loaded when he first needs it ----
// A.idx: { parties, sites, orders, at }, kept (a reply of Google's, plus what his own saves changed). A.idxOld: ask again.
function aIndexLoad(after) {
  if (after) A.idxAfter.push(after);
  if (A.idxBusy) return;
  A.idxBusy = 1; A.idxBad = '';
  gs((r) => {
    A.idxBusy = 0;
    if (r && r.ok) {
      A.idx = r; A.idxOld = 0;
      var todo = A.idxAfter; A.idxAfter = [];
      todo.forEach((f) => { f(); });
    } else A.idxBad = (r && r.message) || 'Something went wrong. Try again.';
    aRedrawScreen();
  }, (e) => {
    A.idxBusy = 0; A.idxAfter = [];
    e = readable(e);
    A.idxBad = /no signal/.test(e) ? "Couldn't get the list: no signal." : e;
    aRedrawScreen();
  }).adminPageSearchIndex(k);
  aRedrawScreen();
}
function aPartyOf(id) { return A.idx && A.idx.parties.filter((p) => p.id === id)[0]; }
// His own save changed a site / an order / a customer: the kept index follows.
function aIdxPut(list, rec) {
  if (!A.idx) return;
  var l = A.idx[list], at = -1;
  l.forEach((x, i) => { if (x.id === rec.id) at = i; });
  if (at >= 0) { l[at] = Object.assign({}, l[at], rec); delete l[at]._t; } else l.push(rec);
}
function aIdxSite(site) { if (A.idx) aIdxPut('sites', clone(site)); }
// The sites of the index, as the page has them now (a save's reply is newer than the index); one the page doesn't hold
// is kept with the summary's cards, so its screen opens.
function aLive(x) {
  var s = siteById(x.id);
  if (!s) s = sum.c[x.id] = x;
  return s;
}
function aFilterRow() {
  var row = $('areaRow');
  if (row.firstChild) return;
  var c = data.choices || {};
  [['rep', 'Salesman', data.salesmen.map((s) => s.rep)], ['region', 'Region', aRegions()], ['stage', 'Stage', rules().stages],
    ['buyer', 'Buyer type', c.buyerTypes || []], ['product', 'Product', c.categories || []]].forEach((f) => {
    var sel = el('select', undefined, 'flt');
    sel.id = 'flt-' + f[0];
    sel.setAttribute('aria-label', f[1]);
    sel.put(el('option', f[1])).value = '';
    f[2].forEach((v) => { sel.put(el('option', v)).value = v; });
    sel.onchange = () => { A.sf[f[0]] = sel.value; A.show = {}; renderList(); };
    row.put(sel);
  });
}
function aText(o, make) { return o._t || (o._t = make(o)); }
function aPartyText(p) {
  return aText(p, () => [p.name, p.contactName, p.phone, showPhone(p.phone), p.area, p.buyerType].concat(p.earlier.map((e) => e.name + e.phone + showPhone(e.phone)))
    .map(squash).join('|'));
}
function aOrderText(o, p, s) { return aText(o, () => [p && p.name, s && s.name, o.products, o.note, o.rep, o.value, o.terms, o.source].map(squash).join('|')); }
function aHits(text, words) {
  for (var w = 0; w < words.length; w++) if (text.indexOf(words[w]) < 0) return false;
  return true;
}
// What the words and the pills find: customers, sites and orders, each a list.
function aSearchRun() {
  var f = A.sf, words = searchWords(query), idx = A.idx, out = { parties: [], sites: [], orders: [] };
  var sites = idx.sites.map(aLive), pm = {}, ps = {}, ss = {};
  idx.parties.forEach((p) => { pm[p.id] = p; });
  sites.forEach((s) => { ss[s.id] = s; (ps[s.party] = ps[s.party] || []).push(s); });
  var orders = {}, oc = {};
  idx.orders.forEach((o) => { (orders[o.party] = orders[o.party] || []).push(o); });
  function keep(rep, region, buyer, stages, products) {
    return (!f.rep || rep === f.rep) && (!f.region || region === f.region) && (!f.buyer || buyer === f.buyer) &&
      (!f.stage || has(stages, f.stage)) && (!f.product || products.some((p) => has(p, f.product)));
  }
  var any = words.length || f.rep || f.region || f.stage || f.buyer || f.product;
  if (!any) return out;
  idx.parties.forEach((p) => {
    var mine = ps[p.id] || [], its = orders[p.id] || [];
    if (aHits(aPartyText(p), words) && keep(p.rep, p.region, p.buyerType, mine.map((s) => s.stage),
      mine.map((s) => s.products || []).concat(its.map((o) => o.products ? o.products.split(' | ') : [])))) out.parties.push(p);
  });
  sites.forEach((s) => {
    if (aHits(searchText(s), words) && keep(s.rep, s.region, s.buyerType, [s.stage], [s.products || []])) out.sites.push(s);
  });
  idx.orders.forEach((o) => {
    var p = pm[o.party], s = ss[o.site];
    if (aHits(aOrderText(o, p, s), words) && keep(o.rep, p ? p.region : '', p ? p.buyerType : '', s ? [s.stage] : [], [o.products ? o.products.split(' | ') : []])) out.orders.push(o);
  });
  out.parties.sort((a, b) => a.name.localeCompare(b.name));
  out.sites.sort((a, b) => (isOpenSite(a) ? 0 : 1) - (isOpenSite(b) ? 0 : 1) || (b.worked || '').localeCompare(a.worked || '') || a.name.localeCompare(b.name));
  out.orders.sort((a, b) => b.day < a.day ? -1 : b.day > a.day ? 1 : 0);
  return out;
}
function aPartyTotals(id) {
  var n = 0, total = 0, sites = 0;
  A.idx.orders.forEach((o) => { if (o.party === id && o.status === 'ok') { n++; total += o.value; } });
  A.idx.sites.forEach((s) => { if (s.party === id) sites++; });
  return { orders: n, rs: total, sites: sites };
}
function aPartyCard(p) {
  var card = el('div', undefined, 'card sc party');
  card.setAttribute('role', 'button');
  card.dataset.party = p.id;
  card.addEventListener('click', () => { aOpenParty(p.id); });
  card.put(el('div', p.rep + (p.region ? ' · ' + p.region : ''), 'who-line'));
  card.put(el('div', p.name, 'name'));
  var meta = [p.buyerType, p.area].filter(Boolean).join(' · ');
  if (meta) card.put(el('div', meta, 'meta'));
  card.put(el('div', [p.contactName, showPhone(p.phone)].filter(Boolean).join(' · ') || 'No number yet', 'meta'));
  var t = aPartyTotals(p.id);
  card.put(el('div', aPlural(t.sites, 'site', 'sites') + ' · ' + aPlural(t.orders, 'order', 'orders') + (t.rs ? ' · ' + rs(t.rs) : ''), 'value'));
  var buttons = buttonRow(p, false);
  if (buttons) card.put(buttons);
  return card;
}
var A_SOURCE = { pipeline: 'after a sample or quote', direct: 'straight to Won', repeat: 'repeat order' };
// An order: its Rs., day and where it came from; a cancelled or undone one says so (it counts nowhere).
function aOrderLines(card, o) {
  card.put(el('div', rs(o.value) + (o.terms ? ' ' + o.terms : '') + ' · ' + shortDay(o.day), 'value'));
  card.put(el('div', [A_SOURCE[o.source] || o.source, o.products].filter(Boolean).join(' · '), 'meta'));
  if (o.note) card.put(el('div', o.note, 'said'));
  if (o.status !== 'ok') card.put(el('span', o.status === 'cancelled' ? 'Cancelled' : 'Undone: its site went back', 'tag lost'));
}
function aOrderCard(o) {
  var p = aPartyOf(o.party), s = o.site && siteById(o.site), card = el('div', undefined, 'card sc order' + (o.status !== 'ok' ? ' off' : ''));
  card.setAttribute('role', 'button');
  card.dataset.order = o.id;
  card.addEventListener('click', () => { aOpenParty(o.party); });
  card.put(el('div', o.rep, 'who-line'));
  card.put(el('div', (p ? p.name : 'Customer') + (s ? ' · ' + s.name : ''), 'name'));
  aOrderLines(card, o);
  return card;
}
function aGroup(frag, key, title, list, make) {
  if (!list.length) return;
  frag.put(el('div', title + ' · ' + list.length, 'a-sub'));
  var cap = A.show[key] ? PAGE_SIZE : 6;
  list.slice(0, cap).forEach((x) => frag.put(make(x)));
  if (list.length > cap) {
    var more = el('button', A.show[key] ? 'Showing ' + cap + ' of ' + list.length + '. Narrow the search.' : 'Show all ' + list.length, 'plain more');
    more.type = 'button';
    more.id = 'all-' + key;
    more.disabled = !!A.show[key];
    more.onclick = () => { A.show[key] = 1; renderList(); };
    frag.put(more);
  }
}
function aSearch(frag, today) {
  aFilterRow();
  $('search').value = query;
  $('clearSearch').hidden = !query;
  if (A.idxOld && !A.idxBusy && !A.idxBad) aIndexLoad();
  if (!A.idx) {
    if (!A.idxBusy && !A.idxBad) aIndexLoad();
    frag.put(el('div', A.idxBad || "Getting everyone's sites…", 'empty'));
    if (A.idxBad) {
      var again = el('button', 'Try again', 'plain more');
      again.type = 'button';
      again.id = 'idxRetry';
      again.onclick = () => { aIndexLoad(); };
      frag.put(again);
    }
    return;
  }
  if (A.idxBad) frag.put(el('div', A.idxBad, 'banner'));
  var r = aSearchRun(), n = r.parties.length + r.sites.length + r.orders.length;
  if (!n) {
    var asked = searchWords(query).length || A.sf.rep || A.sf.region || A.sf.stage || A.sf.buyer || A.sf.product;
    frag.put(el('div', asked ? 'Nothing found.' : 'Type a name, phone or area, or pick a salesman, region, stage, buyer type or product.\n' +
      aPlural(A.idx.parties.length, 'customer', 'customers') + ' · ' + aPlural(A.idx.sites.length, 'site', 'sites') + ' · ' +
      aPlural(A.idx.orders.length, 'order', 'orders') + ' in the diary.', 'empty')).style.whiteSpace = 'pre-line';
    return;
  }
  aGroup(frag, 'parties', 'Customers', r.parties, aPartyCard);
  aGroup(frag, 'sites', 'Sites', r.sites, (s) => cardFor(s, today));
  aGroup(frag, 'orders', 'Orders', r.orders, aOrderCard);
}
