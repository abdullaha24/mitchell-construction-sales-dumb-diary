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
// 0092 3001234567 is +92 3001234567: the words as the search makes them, with the international 00 dropped
function aWords(q) {
  var w = searchWords(q);
  return w.length === 1 && /^0092\d{7,}$/.test(w[0]) ? [w[0].slice(2)] : w;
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
  var f = A.sf, words = aWords(query), idx = A.idx, out = { parties: [], sites: [], orders: [] };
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
// ---- Results are compact scan rows (two lines, no buttons: Call / WhatsApp are on the customer and site screens). The words found
// are marked. ----
// text into node, the letters the words matched in <mark> (the same squashing the search does: "0300 123" finds 03001234567)
function aMark(node, text, words) {
  text = String(text || '');
  if (!words.length || !text) { node.appendChild(document.createTextNode(text)); return node; }
  var sq = '', map = [], hit = [], i, w, at, c, j;
  for (i = 0; i < text.length; i++) { c = squash(text[i]); for (j = 0; j < c.length; j++) { sq += c[j]; map.push(i); } }
  words.forEach((w) => { for (at = sq.indexOf(w); w && at >= 0; at = sq.indexOf(w, at + w.length)) for (j = at; j < at + w.length; j++) hit[map[j]] = 1; });
  // a space or dash between two marked letters is marked too
  for (i = 1; i < text.length - 1; i++) if (!hit[i] && hit[i - 1] && !squash(text[i]) && hit[i + 1]) hit[i] = 2;
  for (i = 0; i < text.length;) {
    for (j = i; j < text.length && !!hit[j] === !!hit[i]; j++);
    var part = text.slice(i, j);
    node.appendChild(hit[i] ? el('mark', part) : document.createTextNode(part));
    i = j;
  }
  return node;
}
function aSpan(cls, text) { return aMark(el('span', undefined, cls), text, A.words); }
function aRow(tap, attr) {
  var r = el('div', undefined, 'srow');
  r.setAttribute('role', 'button');
  r.tabIndex = 0;
  r.onclick = tap;
  r.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(); } };
  for (var a in attr) r.dataset[a] = attr[a];
  return r;
}
function aLine(row, cls, parts) {
  var d = row.put(el('div', undefined, cls));
  parts.forEach((p, i) => { if (p) { if (i && d.childNodes.length) d.put(document.createTextNode(' · ')); d.put(typeof p === 'string' ? aSpan('', p) : p); } });
  return d;
}
// 0300 1234567 → 0300 …4567
function aMask(phone) {
  var t = showPhone(phone);
  return t ? (/^\d{4} \d{7}$/.test(t) ? t.slice(0, 4) + ' …' + t.slice(-4) : '…' + t.slice(-4)) : '';
}
function aPartyRow(p) {
  var row = aRow(() => { aOpenParty(p.id); }, { party: p.id }), t = aPartyTotals(p.id);
  var name = aSpan('nm', p.name), top = row.put(el('div', undefined, 'l1'));
  top.put(name);
  if (p.buyerType) top.put(aSpan('ty', ' · ' + p.buyerType));
  aLine(row, 'l2', [el('span', [p.rep, p.region].filter(Boolean).join(' · ')), aMask(p.phone) ? aSpan('', aMask(p.phone)) : el('span', 'no number'),
    el('span', aPlural(t.orders, 'order', 'orders') + (t.rs ? ' · ' + rs(t.rs) : ''))]);
  return row;
}
// A site: its stage, and its follow-up (red when it is late).
function aSiteRow(s, today) {
  var row = aRow(() => { showSite(s.id); }, { site: s.id }), top = row.put(el('div', undefined, 'l1'));
  top.put(aSpan('nm', s.name));
  top.put(el('span', s.stage, 'stg' + (s.stage === rules().lostStage ? ' lost' : has(rules().closedStages, s.stage) ? ' won' : '')));
  if (isOpenSite(s)) {
    var late = !s.followUp || s.followUp < today;
    top.put(el('span', !s.followUp ? 'no follow-up date' : (late ? 'Late · ' : '') + shortDay(s.followUp), 'fu' + (late ? ' late' : '')));
  }
  var p = s.party && aPartyOf(s.party);
  aLine(row, 'l2', [s.rep, p && p.name, s.area].filter(Boolean).map((x, i) => (i ? aSpan('', x) : el('span', x))));
  return row;
}
var A_SOURCE = { pipeline: 'after a sample or quote', direct: 'straight to Won', repeat: 'repeat order' };
// An order: its Rs., day and where it came from; a cancelled or undone one says so (it counts nowhere).
function aOrderLines(card, o) {
  card.put(el('div', rs(o.value) + (o.terms ? ' ' + o.terms : '') + ' · ' + shortDay(o.day), 'value'));
  card.put(el('div', [A_SOURCE[o.source] || o.source, o.products].filter(Boolean).join(' · '), 'meta'));
  if (o.note) card.put(el('div', o.note, 'said'));
  if (o.status !== 'ok') card.put(el('span', o.status === 'cancelled' ? 'Cancelled' : 'Undone: its site went back', 'tag lost'));
}
function aOrderScan(o) {
  var p = aPartyOf(o.party), s = o.site && siteById(o.site), row = aRow(() => { aOpenParty(o.party); }, { order: o.id });
  if (o.status !== 'ok') row.className += ' off';
  var top = row.put(el('div', undefined, 'l1'));
  top.put(el('span', rs(o.value) + (o.terms ? ' ' + o.terms : ''), 'nm'));
  top.put(el('span', ' · ' + shortDay(o.day), 'ty'));
  if (o.status !== 'ok') top.put(el('span', o.status === 'cancelled' ? 'Cancelled' : 'Undone', 'stg lost'));
  aLine(row, 'l2', [el('span', o.rep), p && p.name, s && s.name, o.products].filter(Boolean).map((x, i) => (i ? aSpan('', x) : x)));
  return row;
}
function aGroup(frag, key, title, list, make) {
  if (!list.length) return;
  frag.put(el('div', title + ' · ' + list.length, 'a-sub'));
  var cap = A.show[key] ? PAGE_SIZE : 10, box = frag.put(el('div', undefined, 'slist'));
  list.slice(0, cap).forEach((x) => box.put(make(x)));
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
  A.words = aWords(query);
  var r = aSearchRun(), n = r.parties.length + r.sites.length + r.orders.length;
  if (!n) {
    var asked = searchWords(query).length || A.sf.rep || A.sf.region || A.sf.stage || A.sf.buyer || A.sf.product;
    frag.put(el('div', asked ? 'Nothing found.' : 'Type a name, phone or area, or pick a salesman, region, stage, buyer type or product.\n' +
      aPlural(A.idx.parties.length, 'customer', 'customers') + ' · ' + aPlural(A.idx.sites.length, 'site', 'sites') + ' · ' +
      aPlural(A.idx.orders.length, 'order', 'orders') + ' in the diary.', 'empty')).style.whiteSpace = 'pre-line';
    return;
  }
  aGroup(frag, 'parties', 'Customers', r.parties, aPartyRow);
  aGroup(frag, 'sites', 'Sites', r.sites, (s) => aSiteRow(s, today));
  aGroup(frag, 'orders', 'Orders', r.orders, aOrderScan);
}
