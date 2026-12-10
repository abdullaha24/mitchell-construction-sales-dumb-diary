// ---- His customers, sites and orders on the page (spec 017 M3) ----
// data.parties, data.sites, data.orders come from repLoad (Google's own copy: his own only, ADR-0004). Saves show on
// screen at once ("Saving…") and Google's reply puts the real thing in its place.
// IX: by customer (p), his sites of a customer (ps), his orders of a customer (o: newest first); rebuilt by reindex().
var IX = { p: {}, ps: {}, o: {} };
function reindex() {
  var p = {}, ps = {}, o = {};
  (data.parties || []).forEach((x) => { p[x.id] = x; });
  (data.sites || []).forEach((s) => { (ps[s.party] || (ps[s.party] = [])).push(s); });
  (data.orders || []).forEach((x) => { (o[x.party] || (o[x.party] = [])).push(x); });
  IX = { p: p, ps: ps, o: o };
}
function byId(list, id) {
  for (var i = 0; i < (list || []).length; i++) if (list[i].id === id) return list[i];
  return null;
}
function sitesOfParty(pid) { return IX.ps[pid] || []; }
function ordersOfParty(pid) { return IX.o[pid] || []; }
function openSites(pid) { return sitesOfParty(pid).filter(isOpenSite); }
// A customer's orders in numbers: how many, Rs., the day of the last.
function statsOf(pid) {
  var n = 0, total = 0, last = '';
  ordersOfParty(pid).forEach((x) => { n++; total += x.value; if (x.day > last) last = x.day; });
  return { n: n, rs: total, last: last };
}
// "Rs. 1.25M" from a million, whole Rs. below it
function rsShort(n) {
  return n >= 1e6 ? 'Rs. ' + String(Math.round(n / 1e4) / 100) + 'M' : rs(n);
}
// A customer's last touch (an order, or a site worked or added), to put the live ones first
function touchOf(p) {
  var t = statsOf(p.id).last;
  sitesOfParty(p.id).forEach((s) => { var d = s.worked || s.created || ''; if (d > t) t = d; });
  return t;
}
function byTouch(a, b) {
  var x = touchOf(a), y = touchOf(b);
  return x !== y ? (x < y ? 1 : -1) : a.name.localeCompare(b.name);
}
// ---- Search: capitals, spaces and dashes don't matter; every word must be found; a number however he types it ----
function squash(text) { return String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); }
function searchWords(q) {
  var raw = String(q || '').trim(), digits = raw.replace(/\D/g, '');
  if (/^[\d\s+().-]+$/.test(raw) && digits.length >= 7) return [digits];
  return raw.split(/\s+/).map(squash).filter(Boolean);
}
function matches(text, words) {
  var t = squash(text);
  for (var i = 0; i < words.length; i++) if (t.indexOf(words[i]) < 0) return false;
  return true;
}
function phones(c) { return [c.phone, showPhone(c.phone)]; }
// A customer's search text: its own details, its earlier contacts, its sites' names, areas, products and notes
function partyText(p) {
  var t = [p.name, p.contactName, p.buyerType, p.area].concat(phones(p));
  (p.earlier || []).forEach((e) => { t.push(e.name); t = t.concat(phones(e)); });
  sitesOfParty(p.id).forEach((s) => { t.push(s.name, s.area, (s.products || []).join(' ')); });
  return t.join(' ');
}
function areaKey(s) { return String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); }
// His areas, the most used first (his sites'), as the spelling most of them use
function areaGroups() {
  var g = {};
  data.sites.forEach((s) => {
    var key = areaKey(s.area || '');
    if (!key) return;
    var x = g[key] || (g[key] = { key: key, count: 0, names: {} });
    x.count++;
    x.names[s.area] = (x.names[s.area] || 0) + 1;
  });
  return Object.keys(g).map((key) => {
    var x = g[key];
    x.name = Object.keys(x.names).sort((a, b) => x.names[b] - x.names[a] || a.localeCompare(b))[0];
    return x;
  }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
// ---- Saves that have no site card of their own (orders, customers) ----
// The queue keeps them as an entry whose card is { id: 'x-<save id>', x: 1, ... }: what to show meanwhile.
function putSite(card) {
  var at = -1;
  for (var i = 0; i < data.sites.length; i++) if (data.sites[i].id === card.id) at = i;
  if (at >= 0) data.sites[at] = clone(card); else data.sites.unshift(clone(card));
}
function putParty(p) {
  var old = byId(data.parties, p.id);
  if (old) Object.assign(old, p); else data.parties.push(p);
}
// His orders of an optimistic customer move to its real ID
function moveParty(from, to) {
  data.orders.forEach((x) => { if (x.party === from) x.party = to; });
  data.sites.forEach((s) => { if (s.party === from) s.party = to; });
  data.parties = data.parties.filter((p) => p.id !== from);
}
function applyX(c) {
  if (!data.parties) return;
  if (c.party && !byId(data.parties, c.party.id)) data.parties.push(clone(c.party));
  if (c.order && !byId(data.orders, c.order.id)) data.orders.unshift(clone(c.order));
  if (c.site) putSite(c.site);
  if (c.fix) { var o = byId(data.orders, c.fix.id); if (o) Object.assign(o, c.fix.patch); }
  if (c.cancel) data.orders = data.orders.filter((x) => x.id !== c.cancel);
  if (c.pedit) {
    var p = byId(data.parties, c.pedit.id);
    if (p) Object.assign(p, c.pedit.patch);
    (c.pedit.sites || []).forEach((id) => { var s = byId(data.sites, id); if (s) Object.assign(s, c.pedit.contact); });
    (c.pedit.typed || []).forEach((id) => { var s = byId(data.sites, id); if (s) s.buyerType = c.pedit.buyerType; });
  }
  reindex();
}
// Google answered an order or customer save: its real rows take the place of what he saw.
function xDone(entry, r) {
  var c = entry.card;
  if (r.order) {
    var oid = c.order ? c.order.id : '';
    data.orders = data.orders.filter((x) => x.id !== oid);
    var have = byId(data.orders, r.order.id);
    if (r.order.status !== 'ok') data.orders = data.orders.filter((x) => x.id !== r.order.id);
    else if (have) Object.assign(have, r.order);
    else data.orders.unshift(Object.assign({ mine: 1 }, r.order));
  }
  if (r.site) putSite(r.site);
  (r.sites || []).forEach(putSite);
  if (r.party && entry.fn === 'repEditParty') putParty(r.party);
  reindex();
}
// A temporary customer became a real one: what named it (waiting saves, an open form, the open profile, orders and sites on the page)
// names the real one. With the real customer in hand it takes the temporary one's place; without it (a reply that did not carry it)
// the temporary one is renamed in place, so the customer never disappears from his list before the load that brings the real one.
function becameReal(from, to, p) {
  if (!from || from === to) return;
  var tmp = byId(data.parties, from);
  if (p) { if (tmp) moveParty(from, to); }
  else if (tmp && byId(data.parties, to)) moveParty(from, to); // (the real one is already here: its orders and sites follow, two customers never share an ID)
  else if (tmp) {
    tmp.id = to;
    data.orders.forEach((x) => { if (x.party === from) x.party = to; });
    data.sites.forEach((s) => { if (s.party === from) s.party = to; });
  }
  queue.forEach((q) => { retargetParty(q, from, to); });
  if (F && F.st && F.st.partyId === from) F.st.partyId = to;
  if (profId === from) profId = to;
  saveQueue();
}
// A save that made (or found) a customer: the real one takes the place of the one he saw ("p-<save id>").
function realParty(entry, p) {
  becameReal(entry.card.x ? (entry.card.party || {}).id : entry.card.party, p.id, p);
  putParty(p);
  reindex();
}
// "Saved earlier" (the save began writing, then failed; the site is as the sheet has it): what it made is named by its real IDs
function landedEntry(entry, r) {
  var tmp = entry.card.x ? (entry.card.party || {}).id : entry.card.party;
  if (/^p-/.test(tmp || '') && r.site && r.site.party) becameReal(tmp, r.site.party);
  if (r.site && r.site.id !== entry.card.id) realSite(entry.card.id, r.site.id);
}
function retargetParty(q, from, to) {
  var c = q.card || {};
  if (q.input && q.input.partyId === from) q.input.partyId = to;
  if (q.siteId === from) q.siteId = to;
  if (q.state && q.state.partyId === from) q.state.partyId = to;
  if (c.party === from) c.party = to;
  if (c.order && c.order.party === from) c.order.party = to;
  if (c.site && c.site.party === from) c.site.party = to;
  if (c.pedit && c.pedit.id === from) c.pedit.id = to;
}
// A save that names a customer ("p-<origin>") or a site ("new-<origin>") still being saved waits for the save that makes it
// (hooks.wait, sendNext). <origin> is the first save ID of the form that makes it, so the names survive a re-save. If its save is
// gone ("Not sure", dropped) and he has not saved it again yet, what waited carries `waitFor` (kept in the queue, so a reload and
// the other tabs see it): it waits 10 minutes at most, then goes on and is refused if nothing was made.
function originOf(q) { return (q.state && q.state.origin) || q.id; }
function waitsFor(e, tp, from) {
  var id = tp.slice(from);
  if (queue.some((q) => q !== e && originOf(q) === id)) { if (e.waitFor) { e.wfDone = e.waitFor.at; delete e.waitFor; } return true; }
  // (`wfDone` is the START time of the wait that ended: only a wait that began after it, e.g. a second "Not sure", stands)
  return !!e.waitFor && e.waitFor.at > (e.wfDone || 0) && e.waitFor.id === id && Date.now() - e.waitFor.at < 6e5;
}
function waitsForParty(e) {
  var tp = tempPartyOf(e), ts = tempSiteOf(e);
  return (!!tp && waitsFor(e, tp, 2)) || (!!ts && waitsFor(e, ts, 4));
}
// A save left the queue (sent, found landed, sent by another tab, refused and dropped): what waited for the customer / site it was
// making no longer waits for a re-save. (A "Not sure" save is removed BEFORE its dependents get `waitFor`: see screens.js retryEntry.)
function creatorGone(e) {
  var o = originOf(e);
  queue.forEach((q) => { if (q.waitFor && q.waitFor.id === o && q.waitFor.dead !== e.id) { q.wfDone = q.waitFor.at; delete q.waitFor; } });
}
// He saved the form again with an EXISTING customer chosen instead of the new one: what waited for the temporary one names it
function retargetLineage(origin, p) {
  if (p.id === 'p-' + origin) return;
  queue.forEach((q) => { retargetParty(q, 'p-' + origin, p.id); if (q.waitFor && q.waitFor.id === origin && !tempSiteOf(q)) delete q.waitFor; });
  data.parties = data.parties.filter((x) => x.id !== 'p-' + origin);
}
// His site added offline got its real ID: the saves waiting for it (an order on it) and what he sees name the real one
function retargetSite(q, from, to) {
  var c = q.card || {};
  if (q.input && q.input.siteId === from) q.input.siteId = to;
  if (q.siteId === from) q.siteId = to;
  if (q.state && q.state.siteId === from) q.state.siteId = to;
  if (c.order && c.order.site === from) c.order.site = to;
  if (c.site && c.site.id === from) c.site.id = to;
}
function realSite(from, to) {
  queue.forEach((q) => { retargetSite(q, from, to); });
  data.orders.forEach((x) => { if (x.site === from) x.site = to; });
  if (openId === from) openId = to;
  saveQueue();
}
// "This customer was changed a moment ago": the customer as the sheet has it now is shown. His typing stays only for the fields HE
// changed: a field he left as it was (equal to what the form had seen) takes the sheet's value now, so saving again never writes the
// other person's change back; then `seen` is what the sheet has (the server checks again).
function changedParty(entry, p) {
  putParty(p);
  var st = entry.state, o = st && st.seen;
  if (o) {
    ['name', 'buyerType', 'contactName'].forEach((f) => { if ((st[f] || '').trim() === (o[f] || '')) st[f] = p[f] || ''; });
    if (!st.addingArea && (st.area || '') === (o.area || '')) st.area = p.area || '';
    if ((tidyPhone(st.phone) || '') === (o.phone || '')) st.phone = showPhone(p.phone);
    st.seen = partySeen(p);
  }
  reindex();
  refreshAll();
}
// The same for an Edit details form (a site changed since it opened)
function changedSite(entry, s) {
  var st = entry.state, o = st && st.seen;
  if (!o) return;
  if (st.name.trim() === o.name) st.name = s.name;
  if (st.buyerType === o.buyerType) st.buyerType = s.buyerType;
  if (!st.addingArea && (st.area || '') === o.area) st.area = s.area || '';
  if (setKey(st.products) === setKey(o.products)) st.products = (s.products || []).slice();
  if (st.contactName.trim() === o.contact.name && (tidyPhone(st.phone) || '') === o.contact.phone) { st.contactName = s.contactName || ''; st.phone = showPhone(s.phone); }
  st.seen = detailsSeen(s);
  st.newPerson = null;
}

// Ghosts: a temporary customer ("p-…"), site ("new-…") or order ("new-…") exists only while a save in the queue names it. When the
// last such save has gone (found landed, answered as a repeat, sent by another tab, dropped) and a list loaded meanwhile put the
// optimistic copy back, it would stay in his list for good. The sweep NEVER deletes it (the real one may not have arrived: his order
// would vanish and he would type it again): it asks for a load, and the load's data replaces the temporary copy. A load that fails stays
// owed (`loadOwed`): the minute timer and 'online' ask again until one comes.
function sweepGhosts() {
  if (!data.parties) return;
  var refs = {};
  queue.forEach((q) => {
    var c = q.card || {};
    [tempPartyOf(q), tempSiteOf(q), c.x ? (c.party || {}).id : c.party, c.id, (c.order || {}).id, 'p-' + originOf(q), 'new-' + originOf(q)].forEach((id) => { if (id) refs[id] = 1; });
  });
  var ghost = data.parties.some((p) => /^p-/.test(p.id) && !refs[p.id]) || data.sites.some((s) => /^new-/.test(s.id) && !refs[s.id]) ||
    data.orders.some((o) => /^new-/.test(o.id) && !refs[o.id]);
  if (ghost && fresh) refreshAll();
}
function sweepSoon() { clearTimeout(sweepSoon.t); sweepSoon.t = setTimeout(sweepGhosts, 60); }

// The temporary customers of this session (id -> the customer as he saw it): an open form keeps its customer even after a load replaced
// the page's list (the save names "p-<origin>" and Google resolves it by the origin the creating save noted).
var tempCache = {};
function pOf(id) { return id ? IX.p[id] || tempCache[id] || null : null; }
// A load puts back the optimistic copies of the saves still waiting (their cards), but a waiting + Site for a NEW customer needs its
// customer on the page too, and an order that Google already made must not be there twice (the temporary one and the real one).
function restoreTemps() {
  queue.forEach((e) => {
    var id = e.fn === 'repAddSite' ? e.card.party : '';
    var i = e.input || {};
    var real = i.phone && data.parties.filter((x) => x.phone && x.phone === tidyPhone(i.phone))[0];
    // (the real customer of that number is already here: what waits names it, and the customer is never shown twice)
    if (/^p-/.test(id || '') && !byId(data.parties, id) && real) becameReal(id, real.id);
    else if (/^p-/.test(id || '') && !byId(data.parties, id)) {
      data.parties.push(tempCache[id] || { id: id, name: i.partyName || e.card.name || '', buyerType: i.buyerType || '', contactName: i.contactName || '', phone: tidyPhone(i.phone) || '', area: '', earlier: [] });
    }
  });
  dedupeOrders();
  reindex();
}
function dedupeOrders() {
  var real = {};
  data.orders.forEach((o) => { if (o.sid) real[o.sid] = 1; });
  data.orders = data.orders.filter((o) => !/^new-/.test(o.id) || !real[o.id.slice(4)]);
}
// What was applied while a load was on its way (its reply is older than that) is applied again over the load's data
function reapplyLogged(l) {
  var r = l.r, entry = l.entry;
  if (entry.card.x) xDone(entry, r);
  if (r.site) putSite(r.site);
  (r.sites || []).forEach(putSite);
  if (r.party && entry.fn !== 'repEditParty') putParty(r.party);
  if (!entry.card.x && r.order && r.order.status === 'ok' && !byId(data.orders, r.order.id)) data.orders.unshift(Object.assign({ mine: 1 }, r.order));
  data.orders = data.orders.filter((x) => x.id !== 'new-' + entry.id);
  reindex();
}
