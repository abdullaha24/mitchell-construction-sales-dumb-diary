// ---- A customer (party) for the Admin: its people, sites and orders, History, Edit, Fix / Cancel an order ----
function aOpenParty(id) {
  if (!A.idx) { toast('Getting the customer…'); return aIndexLoad(() => { aOpenParty(id); }); }
  if (!aPartyOf(id)) return toast("This customer isn't in the list. Tap Refresh.", true);
  aPush();
  fwd();
  aShowParty(id);
}
function aShowParty(id) {
  A.party = id;
  showOnly('party');
  aPartyDraw();
}
function aPartyOrders(id) {
  return A.idx.orders.filter((o) => o.party === id).sort((a, b) => (b.day < a.day ? -1 : b.day > a.day ? 1 : 0) || (b.id < a.id ? -1 : 1));
}
function aPartyDraw() {
  var p = A.idx && aPartyOf(A.party), head = $('partyHead'), body = $('partyBody'), today = todayKey();
  head.textContent = body.textContent = '';
  if (!p) return head.put(el('div', "This customer isn't in the list any more.", 'empty'));
  head.put(el('div', 'Salesman: ' + p.rep + (p.region ? ' (' + p.region + ')' : ''), 'line who-line'));
  head.put(el('h2', p.name));
  var meta = [p.buyerType, p.area].filter(Boolean).join(' · ');
  if (meta) head.put(el('div', meta, 'line'));
  head.put(el('div', [p.contactName, showPhone(p.phone)].filter(Boolean).join(' · ') || 'No number yet', 'line'));
  var buttons = buttonRow(p, false);
  if (buttons) head.put(buttons);
  if (p.earlier.length) {
    var t = head.put(el('button', 'Earlier contacts (' + p.earlier.length + ') ' + (A.earlier ? '▴' : '▾'), 'plain more'));
    t.id = 'earlier';
    t.onclick = () => { A.earlier = !A.earlier; aPartyDraw(); };
  }
  if (A.earlier) p.earlier.forEach((e) => {
    head.put(el('div', [e.name, showPhone(e.phone), e.till && 'till ' + dayLabel(e.till, today)].filter(Boolean).join(' · '), 'line ec'));
    var row = buttonRow(e);
    if (row) head.put(row);
  });
  var row2 = head.put(el('div', undefined, 'btnrow'));
  row2.put(el('button', 'Edit customer')).onclick = () => { aEditParty(p.id); };
  row2.put(el('button', 'History')).onclick = () => { aOpenHist('party', p.id); };
  row2.firstChild.id = 'editParty';
  row2.lastChild.id = 'partyHist';
  var sites = A.idx.sites.filter((s) => s.party === p.id).map(aLive);
  var open = sites.filter(isOpenSite), closed = sites.filter((s) => !isOpenSite(s)), orders = aPartyOrders(p.id), total = 0, n = 0;
  orders.forEach((o) => { if (o.status === 'ok') { n++; total += o.value; } });
  body.put(el('div', 'Open sites · ' + open.length, 'a-sub'));
  open.forEach((s) => body.put(cardFor(s, today)));
  if (!open.length) body.put(el('div', 'No open site.', 'empty'));
  body.put(el('div', 'Orders · ' + n + (total ? ' · ' + rs(total) : ''), 'a-sub'));
  orders.forEach((o) => body.put(aOrderRow(o)));
  if (!orders.length) body.put(el('div', 'No order yet.', 'empty'));
  if (closed.length) {
    body.put(el('div', 'Closed sites · ' + closed.length, 'a-sub'));
    closed.forEach((s) => body.put(cardFor(s, today)));
  }
}
function aOrderRow(o) {
  var s = o.site && siteById(o.site), card = el('div', undefined, 'card order' + (o.status !== 'ok' ? ' off' : ''));
  card.dataset.order = o.id;
  if (s) card.put(el('div', s.name, 'name'));
  aOrderLines(card, o);
  if (o.status === 'ok') {
    var row = card.put(el('div', undefined, 'btnrow'));
    row.put(el('button', 'Fix')).onclick = () => { aFixOrder(o); };
    row.put(el('button', 'Cancel order', 'snooze')).onclick = () => { aCancelOrder(o); };
  }
  return card;
}

// ---- History: a site's or a customer's, everyone's rows, newest first ----
var H = null;
function aOpenHist(kind, id) {
  aPush();
  fwd();
  H = { kind: kind, id: id, rows: [], more: false, next: '', n: 0, busy: 0, bad: '' };
  showOnly('ahist');
  aHistGet('');
}
function aHistGet(next) {
  var h = H, n = ++h.n;
  h.busy = 1; h.bad = '';
  aHistDraw();
  gs((r) => {
    if (n !== h.n) return;
    h.busy = 0;
    if (r && r.ok) { h.rows = h.rows.concat(r.rows); h.more = r.more; h.next = r.next || ''; } else h.bad = (r && r.message) || 'Something went wrong. Try again.';
    aHistDraw();
  }, (e) => {
    if (n !== h.n) return;
    h.busy = 0; h.bad = readable(e);
    aHistDraw();
  })[h.kind === 'site' ? 'adminPageSiteHistory' : 'adminPagePartyHistory'](k, h.id, next || undefined);
}
function aHistDraw() {
  if (screen !== 'ahist' || !H) return;
  var s = H.kind === 'site' ? siteById(H.id) : aPartyOf(H.id), box = $('ahistBody'), m = $('ahistMsg');
  $('ahistTitle').textContent = 'History' + (s ? ' · ' + s.name : '');
  box.textContent = '';
  H.rows.forEach((r) => box.put(el('div', r.t, 'card hist')));
  m.textContent = H.busy ? 'Getting the history…' : H.bad || (H.rows.length ? '' : 'Nothing yet.');
  m.hidden = !m.textContent;
  $('ahistMore').hidden = !H.more || H.busy;
  $('ahistRetry').hidden = !H.bad || H.busy;
}

// ---- Forms (Edit details, Edit customer, Fix an order): one screen, a few fields, a direct save under one save ID ----
// A change makes it a new save; a failed or unanswered one is sent again under the same ID. Google refusing, "changed a
// moment ago" and "not sure" each say so under the button.
var F = null;
function aFormOpen(spec) {
  F = Object.assign({ saveId: newSaveId(), busy: 0, tch: {} }, spec);
  aPush();
  fwd();
  showOnly('aform');
  aFormDraw();
}
function aFormGone() { F = null; }
function aFormNote(text) {
  var n = $('aformNote');
  n.textContent = text;
  n.hidden = !text;
}
function aFormTouched(key) { F.saveId = newSaveId(); if (key) F.tch[key] = 1; aFormNote(''); }
// 1250000 → 1,250,000 (as he types)
function aThousands(v) { var d = String(v).replace(/\D/g, '').slice(0, 12); return d.replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function aFormDraw() {
  var box = $('aformBody'), v = F.vals;
  $('aformTitle').textContent = F.title;
  box.textContent = '';
  F.fields.forEach((f) => {
    var id = 'aff-' + f.k;
    if (f.t === 'info') return void box.put(el('div', f.label, 'note'));
    if (f.t === 'pills' || f.t === 'multi') {
      box.put(el('div', f.label, 'label'));
      var row = box.put(el('div', undefined, 'pills'));
      f.list.forEach((x) => {
        var on = f.t === 'multi' ? has(v[f.k], x) : v[f.k] === x;
        row.put(pill(x, on, () => {
          if (f.t === 'multi') v[f.k] = has(v[f.k], x) ? v[f.k].filter((y) => y !== x) : v[f.k].concat([x]); else v[f.k] = x;
          aFormTouched(f.k);
          aFormDraw();
        }));
      });
      return;
    }
    var lab = box.put(el('label', f.label));
    lab.htmlFor = id;
    var inp = box.put(el(f.t === 'note' ? 'textarea' : 'input'));
    inp.id = id;
    if (f.t !== 'note') inp.type = f.t === 'tel' ? 'tel' : f.t === 'date' ? 'date' : 'text';
    if (f.t === 'rs') inp.setAttribute('inputmode', 'numeric');
    else inp.rows = 2;
    if (f.max) inp.maxLength = f.max;
    if (f.min) inp.min = f.min;
    if (f.limit) inp.max = f.limit;
    inp.autocomplete = 'off';
    inp.value = v[f.k];
    if (f.t === 'area') {
      inp.setAttribute('list', 'aff-list');
      var dl = box.put(el('datalist'));
      dl.id = 'aff-list';
      f.list.forEach((x) => { dl.put(el('option')).value = x; });
    }
    inp.oninput = (e) => {
      if (f.t === 'rs') e.target.value = aThousands(e.target.value);
      v[f.k] = e.target.value;
      aFormTouched(f.k);
    };
  });
  var b = $('aformSave');
  b.disabled = !!F.busy;
  b.textContent = F.busy ? 'Saving…' : 'Save';
}
function aFormSave() {
  var spec = F;
  if (!spec || spec.busy) return;
  var bad = spec.check ? spec.check(spec.vals) : '';
  if (bad) return aFormNote(bad);
  spec.busy = 1;
  aFormNote('');
  aFormDraw();
  var args = spec.call(spec.vals, spec.saveId), run;
  function end() { spec.busy = 0; if (F === spec) aFormDraw(); }
  run = gs((r) => {
    end();
    if (r && r.ok) {
      spec.done(r);
      toast(r.notice || 'Saved');
      if (F === spec) { F = null; showList(true); }
      aAfter();
    } else if (r && r.unsure) {
      // Google began this save and failed: it never runs again under this ID; the record as the sheet has it is shown.
      if (spec.fresh) spec.fresh(r);
      spec.saveId = newSaveId();
      if (F === spec) aFormNote((r.message || 'Not sure it was saved.') + ' Check it, then save again if needed.');
      aAfter();
    } else if (r && r.changed) {
      if (spec.fresh) spec.fresh(r);
      if (F === spec) { spec.vals = spec.reset(); spec.tch = {}; spec.saveId = newSaveId(); aFormDraw(); aFormNote(r.message); }
    } else if (F === spec) aFormNote((r && r.message) || 'Something went wrong. Try again.');
  }, (e) => {
    end();
    if (F === spec) aFormNote(readable(e));
  });
  run[args[0]].apply(run, [k].concat(args.slice(1)));
}
// A save of his own went through: the lists are asked for again, quietly (Team and Today follow the sheet).
function aAfter() { refreshAll(() => {}); }
// A site's card after a save of his own: the page's copy and the index's.
function aApplySite(site) {
  var m = adminMerge(site);
  aIdxSite(m);
  if (!siteById(m.id)) return;
  confirmed[m.id] = snap(m);
  showCard(m);
}

function aEditSite(id) {
  var s = siteById(id);
  if (!s) return;
  if (entryFor(id)) return toast('This site has a save on its way. Try again in a moment.');
  var c = data.choices || {}, saw;
  function sawOf(x) { return { name: x.name, buyerType: x.buyerType, area: x.area, products: (x.products || []).slice(), contact: { name: x.contactName, phone: x.phone } }; }
  saw = sawOf(s);
  function vals() {
    var x = siteById(id) || s;
    saw = sawOf(x);
    return { name: x.name, contactName: x.contactName, phone: showPhone(x.phone), area: x.area, buyerType: x.buyerType, products: (x.products || []).slice(), keep: 'Yes' };
  }
  aFormOpen({
    title: 'Edit details · ' + s.name, vals: vals(),
    fields: [{ k: 'name', t: 'text', label: 'Site name', max: 80 }, { k: 'contactName', t: 'text', label: 'Contact name', max: 60 },
      { k: 'phone', t: 'tel', label: 'Contact phone', max: 24 },
      { k: 'keep', t: 'pills', label: 'If the contact changes, keep the old one in Earlier contacts', list: ['Yes', 'No'] },
      { k: 'area', t: 'area', label: 'Area', max: 40, list: (c.areas || {})[s.region] || [] },
      { k: 'buyerType', t: 'pills', label: 'Buyer type', list: c.buyerTypes || [] }, { k: 'products', t: 'multi', label: 'Products', list: c.categories || [] }],
    check: (v) => (!v.name.trim() ? 'Type the site name.' : !v.buyerType ? 'Tap a buyer type.' : ''),
    // only what he touched is sent as a change; what he saw lets the server refuse when someone changed it meanwhile
    call: (v, sid) => {
      var t = Object.keys(F.tch).map((k2) => (k2 === 'contactName' || k2 === 'phone' ? 'contact' : k2)).filter((x, i, l) => x !== 'keep' && l.indexOf(x) === i);
      return ['adminPageEditSite', id, { name: v.name, buyerType: v.buyerType, contactName: v.contactName, phone: v.phone, products: v.products,
        area: v.area, touched: t, newPerson: has(t, 'contact') && v.keep !== 'No', seen: saw, saveId: sid }];
    },
    done: (r) => { aApplySite(r.site); if (r.areas && data.choices) data.choices.areas[s.region] = r.areas; },
    fresh: (r) => { if (r.site) { aApplySite(r.site); saw = sawOf(r.site); } },
    reset: vals,
  });
}
function aEditParty(id) {
  var p = aPartyOf(id), c = data.choices || {};
  if (!p) return;
  var saw = { name: p.name, buyerType: p.buyerType, contactName: p.contactName, phone: p.phone, area: p.area };
  function vals() {
    var x = aPartyOf(id) || p;
    saw = { name: x.name, buyerType: x.buyerType, contactName: x.contactName, phone: x.phone, area: x.area };
    return { name: x.name, buyerType: x.buyerType, contactName: x.contactName, phone: showPhone(x.phone), area: x.area, keep: 'Yes' };
  }
  aFormOpen({
    title: 'Edit customer · ' + p.name, vals: vals(),
    fields: [{ k: 'name', t: 'text', label: 'Name', max: 80 }, { k: 'buyerType', t: 'pills', label: 'Buyer type', list: c.buyerTypes || [] },
      { k: 'contactName', t: 'text', label: 'Contact name', max: 60 }, { k: 'phone', t: 'tel', label: 'Contact phone', max: 24 },
      { k: 'area', t: 'area', label: 'Area', max: 40, list: (c.areas || {})[p.region] || [] },
      { k: 'keep', t: 'pills', label: 'If the contact changes, keep the old one in Earlier contacts', list: ['Yes', 'No'] }]
      .concat(A.idx && A.idx.sites.filter((x) => x.party === id).length > 1 ? [{ k: 'info', t: 'info', label: 'A new number goes to every site that has the old one; a new buyer type to all its sites.' }]
        : [{ k: 'info', t: 'info', label: "This customer's one site gets the new number and buyer type too." }]),
    check: (v) => (!v.name.trim() ? 'Type the name.' : !v.buyerType ? 'Tap a buyer type.' : ''),
    call: (v, sid) => ['adminPageEditParty', id, { name: v.name, buyerType: v.buyerType, contactName: v.contactName, phone: v.phone, area: v.area,
      keepOld: v.keep !== 'No', seen: saw, saveId: sid }],
    // (the sites the save changed: their numbers and buyer types, in his search index and on the cards)
    done: (r) => { aIdxPut('parties', r.party); (r.sites || []).forEach(aApplySite); },
    fresh: (r) => { if (r.party) aIdxPut('parties', r.party); },
    reset: vals,
  });
}
function aFixOrder(o) {
  var c = data.choices || {};
  var saw = {};
  function vals() {
    var x = A.idx.orders.filter((y) => y.id === o.id)[0] || o;
    saw = { value: String(x.value), terms: x.terms, products: x.products || '', note: x.note || '', day: x.day };
    return { value: aThousands(x.value), terms: x.terms, products: x.products ? x.products.split(' | ') : [], note: x.note, day: x.day };
  }
  aFormOpen({
    title: 'Fix order · ' + rs(o.value) + ' · ' + shortDay(o.day), vals: vals(),
    fields: [{ k: 'value', t: 'rs', label: 'Total Rs. value', max: 16 }, { k: 'terms', t: 'pills', label: 'Cash or Credit', list: rules().paymentTerms },
      { k: 'products', t: 'multi', label: 'Products', list: c.categories || [] }, { k: 'note', t: 'note', label: 'Note', max: 500 },
      { k: 'day', t: 'date', label: 'Order day (up to 7 days back)', min: addDays(todayKey(), -7), limit: todayKey() }],
    check: (v) => (!/^\d+$/.test(digitsOf(v.value)) || Number(digitsOf(v.value)) < 1 ? 'Type the total Rs. value.' : !v.terms ? 'Tap Cash or Credit.' : ''),
    // only what he changed is sent (a field he left alone is never written back over someone else's fix)
    call: (v, sid) => {
      var input = { saveId: sid };
      if (digitsOf(v.value) !== saw.value) input.value = digitsOf(v.value);
      if (v.terms !== saw.terms) input.terms = v.terms;
      if (v.products.join(' | ') !== saw.products) input.products = v.products;
      if ((v.note || '') !== saw.note) input.note = v.note;
      if (v.day !== saw.day) input.orderDay = v.day;
      return ['adminPageFixOrder', o.id, input];
    },
    done: (r) => { aIdxPut('orders', r.order); if (r.site) aApplySite(r.site); },
    fresh: (r) => { if (r.order) aIdxPut('orders', r.order); },
    reset: vals,
  });
}
// Cancel an order: it counts nowhere from then on. One save ID per order until it goes through.
function aCancelOrder(o) {
  ask('Cancel this order? ' + rs(o.value) + ' · ' + shortDay(o.day) + '. It will count nowhere.', [['Yes, cancel the order', () => { aCancelGo(o); }]]);
}
function aCancelGo(o) {
  A.cs = A.cs || {};
  var sid = A.cs[o.id] || (A.cs[o.id] = newSaveId());
  toast('Cancelling…');
  gs((r) => {
    if (r && (r.ok || r.unsure)) delete A.cs[o.id];
    if (r && r.order) aIdxPut('orders', r.order);
    if (r && r.site) aApplySite(r.site);
    toast(r && r.ok ? r.notice || 'Order cancelled' : (r && r.message) || 'Something went wrong.', !(r && r.ok));
    aRedrawScreen();
    aAfter();
  }, (e) => { toast(readable(e), true); }).adminPageCancelOrder(k, o.id, { saveId: sid });
}
