// ---- Forms (spec 017 M3, §4.3): + Order, + Site, Edit party, Edit details, Fix order ----
// One screen (#formView) drawn by the form's own function; every change is kept on the phone (a draft, until it is saved),
// and any change makes it a new save ID (a corrected resend is saved, not taken for a repeat).
// F: { kind, st (what he typed), retry (the failed save this form was opened over) }
var F = null;
var FORMS = {};
function fKey() { return DRAFT_KEY + '.f.' + F.kind; }
function fKeep() { if (F.retry) { F.retry.state = clone(F.st); saveQueue(); } else store(fKey(), F.st); }
function fTouched() { F.st.saveId = newSaveId(); $('formNote').hidden = true; F.noNum = 0; fKeep(); }
function fChanged() { fTouched(); drawForm(); }
function fProblem(text) { $('formNote').textContent = text; $('formNote').hidden = false; toast(text, true); }
// A text box bound to st[key] (obj: the object that holds it); `o`: { type, max, ph, opt, mode, on }
function fText(label, obj, key, o) {
  o = o || {};
  var box = $('formBody'), l = box.put(el('label', label)), i = box.put(el('input'));
  l.htmlFor = i.id = 'fx-' + key;
  if (o.opt) l.put(el('span', ' (optional)', 'opt'));
  i.type = o.type || 'text'; i.maxLength = o.max || 80; i.autocomplete = 'off'; i.value = obj[key] || '';
  if (o.ph) i.placeholder = o.ph;
  if (o.mode) i.inputMode = o.mode;
  i.oninput = () => { obj[key] = i.value; fTouched(); if (o.on) o.on(i.value); };
  return i;
}
// The duplicate-number check of the v18 page (repCheckPhone, ADR-0004): under a number box, once he pauses: "Someone in the team
// already works with this contact." (yes / no, never whose), and his own sites / customers with it. `skip`: the site that
// carries it already; `was`: the number it had (no note for that one).
var phoneMemo = {};
function phoneLines(r) {
  var lines = [];
  if (!r.valid) lines.push('Check the number.');
  if (r.team) lines.push('Someone in the team already works with this contact.');
  if (r.mine && r.mine.length) lines.push('You already have this number: ' + r.mine.join(', ') + '.');
  return lines.join(' ');
}
function fPhoneCheck(i, skip, was) {
  var note = el('div', '', 'note warn'), tm;
  note.hidden = true;
  i.parentNode.insertBefore(note, i.nextSibling);
  function run() {
    var typed = i.value.trim();
    if (!typed || (was && tidyPhone(typed) === was)) { note.hidden = true; return; }
    var memo = phoneMemo[typed + '|' + skip];
    function show(r) {
      if (i.value.trim() !== typed) return;
      note.textContent = phoneLines(r);
      note.className = 'note ' + (r.valid ? 'warn' : 'error');
      note.hidden = !note.textContent;
    }
    // (a form is drawn again at every tap: the same number is asked about once a minute, not every time)
    if (memo && Date.now() - memo.at < 6e4) return show(memo.r);
    gs((r) => { phoneMemo[typed + '|' + skip] = { r: r, at: Date.now() }; show(r); }, () => { /* no signal: the save answers it again */ }).repCheckPhone(k, typed, skip || undefined);
  }
  i.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(run, 400); });
  run();
}
function fPills(label, list, now, pick, opt) {
  var box = $('formBody'), l = box.put(el('div', label, 'label'));
  if (opt) l.put(el('span', ' ' + opt, 'opt'));
  var row = box.put(el('div', undefined, 'pills'));
  list.forEach((x) => { row.put(pill(x, now === x, () => { pick(x); })); });
  return row;
}
function fMulti(label, list, st, key) {
  var box = $('formBody'), l = box.put(el('div', label, 'label'));
  l.put(el('span', ' (tap all that apply)', 'opt'));
  var row = box.put(el('div', undefined, 'pills'));
  list.concat(st[key].filter((p) => !has(list, p))).forEach((c) => {
    row.put(pill(c, has(st[key], c), () => { st[key] = has(st[key], c) ? st[key].filter((p) => p !== c) : st[key].concat([c]); fChanged(); }));
  });
}
function fNote(st, label) {
  var box = $('formBody'), l = box.put(el('label', (label || 'Quick note') + ' '));
  l.htmlFor = 'f-note';
  l.put(el('span', '(optional)', 'opt'));
  var n = box.put(el('textarea'));
  n.id = 'f-note'; n.rows = 2; n.maxLength = 500; n.value = st.note || '';
  box.put(el('div', '', 'note')).id = 'f-noteN';
  noteBox('f-note', (v) => { st.note = v; fTouched(); });
  noteFit('f-note');
}
// A Rs. box: 450,000 as he types (the state keeps the digits only; the server gets digits)
function rsInput(v, start, set) {
  v.inputMode = 'numeric'; v.maxLength = 16;
  function show(d) { v.value = d.replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  show(digitsOf(start));
  v.oninput = () => {
    var at = v.selectionStart, before = v.value.slice(0, at).replace(/\D/g, '').length, d = digitsOf(v.value).replace(/\D/g, '').slice(0, 12), n = 0, i = 0;
    show(d);
    for (; i < v.value.length && n < before; i++) if (/\d/.test(v.value[i])) n++;
    try { v.setSelectionRange(i, i); } catch (e) { /* not a text box that takes a caret */ }
    set(d);
  };
}
function fMoney(st, label) {
  var box = $('formBody');
  box.put(el('label', label || 'Total Rs. value')).htmlFor = 'fx-value';
  var v = box.put(el('input'));
  v.id = 'fx-value'; v.type = 'text'; v.autocomplete = 'off'; v.placeholder = 'e.g. 450,000';
  rsInput(v, st.value, (d) => { st.value = d; fTouched(); });
  fPills('Cash or Credit', rules().paymentTerms, st.terms, (t) => { st.terms = t; fChanged(); });
}
function fFollow(st, s) {
  var opts = (s && keepsDate(s) ? [['keep', 'Keep ' + shortDay(s.followUp)]] : []).concat(FOLLOW), box = $('formBody');
  box.put(el('div', 'Next follow-up', 'label'));
  var row = box.put(el('div', undefined, 'pills'));
  opts.forEach((f) => {
    row.put(pill(f[1] + (/date|keep/.test(f[0]) ? '' : ' · ' + shortDay(followKey(f[0]))), st.follow === f[0], () => { st.follow = f[0]; fChanged(); }));
  });
  if (st.follow === 'date') {
    var d = box.put(el('input'));
    d.type = 'date'; d.min = todayKey(); d.max = addDays(todayKey(), 365); d.value = st.date; d.style.marginTop = '8px';
    // (Sunday is the day off: asked first, as on the v18 page)
    d.onchange = () => { sundayAsk(d, (v) => { st.date = v; fTouched(); }); };
  }
}
// The order day (S17-12): Today, Yesterday, or a day up to 7 days back
function fDay(st, keep) {
  var box = $('formBody'), back = rules().orderDaysBack || 7;
  box.put(el('div', 'Order day', 'label'));
  var row = box.put(el('div', undefined, 'pills'));
  (keep ? [['keep', keep]] : []).concat([['today', 'Today'], ['yesterday', 'Yesterday'], ['date', 'Pick day']]).forEach((f) => {
    row.put(pill(f[1], st.day === f[0], () => { st.day = f[0]; fChanged(); }));
  });
  if (st.day === 'date') {
    var d = box.put(el('input'));
    d.type = 'date'; d.min = addDays(todayKey(), -back); d.max = todayKey(); d.value = st.date; d.style.marginTop = '8px';
    d.onchange = () => { st.date = d.value; fTouched(); };
  }
}
function dayOf(st, was) { return st.day === 'keep' ? was : st.day === 'today' ? todayKey() : st.day === 'yesterday' ? addDays(todayKey(), -1) : st.date; }
// Areas: his 6 most used, or the matches of what he types; what he types is the area unless he taps one
function fAreas(st) {
  var box = $('formBody');
  box.put(el('div', 'Area', 'label')).put(el('span', ' (optional)', 'opt'));
  var row = box.put(el('div', undefined, 'pills'));
  var i = box.put(el('input'));
  i.type = 'search'; i.maxLength = 40; i.autocomplete = 'off'; i.placeholder = 'Search or add area'; i.value = st.newArea; i.style.marginTop = '8px';
  function pills() {
    var key = st.addingArea ? areaKey(st.newArea) : '';
    var list = key ? data.areas.filter((a) => areaKey(a).indexOf(key) >= 0).slice(0, 8) : areaGroups().slice(0, 6).map((g) => g.name);
    if (st.area && !st.addingArea && !has(list, st.area)) list.unshift(st.area);
    row.textContent = '';
    list.forEach((a) => { row.put(pill(a, !st.addingArea && st.area === a, () => { st.area = st.area === a && !st.addingArea ? '' : a; st.addingArea = false; st.newArea = ''; fChanged(); })); });
  }
  i.oninput = () => { st.newArea = i.value; st.addingArea = !!i.value.trim(); fTouched(); pills(); };
  pills();
}
function areaOf(st) { return st.addingArea ? st.newArea.trim() : st.area; }
// ---- Opening and closing a form ----
function openForm(kind, st, entry, same) {
  if (dead) return;
  if (!same) pushScreen();
  var f = F = { kind: kind, st: st, retry: entry || null };
  if (!f.st.saveId) f.st.saveId = newSaveId();
  cur = () => { openForm(kind, f.st, f.retry, 1); };
  showOnly('form');
  drawForm();
}
function drawForm() {
  var f = F, y = scrollY;
  $('formBody').textContent = '';
  $('formNote').hidden = true;
  FORMS[f.kind]();
  $('fSave').hidden = !f.save;
  $('fSave').textContent = f.noNum ? 'Save without a number?' : 'Save';
  $('fSave').className = 'big' + (f.noNum ? ' warn' : '');
  scrollTo(0, y);
}
// Back: the form closes; what he typed stays as a draft (a failed save stays in the queue, "Not saved")
function fBack() { goBack(); }
function formDone(tabName) {
  F = null;
  tab = tabName; shownCount = PAGE_SIZE; query = ''; $('search').value = '';
  showList();
}
// ---- Picking one of his customers (+ Order, + Site): search, his 5 latest, or a new one ----
function drawPicker(st, pick, makeNew) {
  var box = $('formBody'), list = data.parties.slice().sort(byTouch);
  box.put(el('label', 'Customer')).htmlFor = 'fx-q';
  var q = box.put(el('input'));
  q.id = 'fx-q'; q.type = 'search'; q.maxLength = 60; q.autocomplete = 'off'; q.placeholder = 'Search name, phone, area…'; q.value = st.q || '';
  box.put(el('button', '+ New party', 'plain wide')).onclick = makeNew;
  var res = box.put(el('div', undefined, 'picks'));
  function show() {
    var words = searchWords(q.value);
    res.textContent = '';
    if (!words.length) {
      if (list.length) res.put(el('div', 'Latest', 'label'));
      list.slice(0, 5).forEach((p) => { res.put(pickRow(p, pick)); });
      return;
    }
    var found = list.filter((p) => matches(partyText(p), words));
    found.slice(0, 8).forEach((p) => { res.put(pickRow(p, pick)); });
    if (!found.length) res.put(el('div', 'No customer matches "' + q.value.trim() + '".', 'empty'));
  }
  q.oninput = () => { st.q = q.value; show(); };
  show();
}
function pickRow(p, pick) {
  var c = el('div', undefined, 'card pk');
  c.setAttribute('role', 'button');
  c.put(el('div', p.name, 'name'));
  c.put(el('div', [p.contactName, showPhone(p.phone), p.area].filter(Boolean).join(' · '), 'meta'));
  c.onclick = () => { pick(p); };
  return c;
}
// A new customer's fields, with the number checked against his own customers at once: "Use existing: <name>"
function drawNewParty(st) {
  var np = st.np, box = $('formBody');
  fText('Customer name', np, 'name', { ph: 'e.g. Al-Noor Builders' });
  fPills('Buyer type', data.buyerTypes, np.buyerType, (x) => { np.buyerType = x; fChanged(); });
  fText('Contact name', np, 'contactName', { max: 60, opt: 1, ph: 'e.g. Asif (site engineer)' });
  fPhoneCheck(fText('Contact phone', np, 'phone', { type: 'tel', mode: 'tel', max: 24, ph: 'e.g. 0300 1234567', on: () => { useExisting(st, np.phone); } }), '', '');
  box.put(el('div', '', 'dupes')).id = 'fx-dup';
  useExisting(st, np.phone);
}
function partyWithPhone(phone, own) {
  var p = tidyPhone(phone);
  if (!p) return null;
  for (var i = 0; i < data.parties.length; i++) {
    var x = data.parties[i];
    // (never the form's own temporary customer: using it would name a customer that this very save makes)
    if (own && x.id === 'p-' + own) continue;
    if (x.phone === p || (x.earlier || []).some((e) => e.phone === p)) return x;
  }
  return null;
}
function useExisting(st, phone) {
  var box = $('fx-dup'), p = partyWithPhone(phone, st.origin);
  if (!box) return;
  box.textContent = '';
  if (p) {
    box.put(el('div', 'You already have this number.', 'note warn'));
    box.put(el('button', 'Use existing: ' + p.name, 'plain')).onclick = () => { st.partyId = p.id; st.np = null; F.pick(st, p); fChanged(); };
  }
}
// ---- + Order (spec 017 §4.3, S17-12) ----
function openOrder(pid, entry) {
  reindex();
  var st = entry ? clone(entry.state) : fetchStored(DRAFT_KEY + '.f.order') || newOrder();
  if (pid && !entry) {
    var known = pOf(pid);
    if (!known) return toast('One moment: your customer is still loading.');
    st = newOrder(); st.partyId = pid; pickOrderParty(st, known);
  }
  openForm('order', st, entry);
  F.pick = pickOrderParty;
}
function newOrder() { return { partyId: '', np: null, siteId: '', value: '', terms: '', products: [], day: 'today', date: '', note: '', q: '', saveId: newSaveId() }; }
function lastProducts(pid) { var o = ordersOfParty(pid)[0]; return o && o.products ? o.products.split(' | ') : []; }
// A customer chosen: a direct order when it has no open site; products from its last order
function pickOrderParty(st, p) {
  st.partyId = p.id; st.np = null;
  st.siteId = openSites(p.id).length ? '' : 'direct';
  st.products = lastProducts(p.id);
  var last = ordersOfParty(p.id)[0];
  if (last && !st.terms) st.terms = last.terms;
}
function pickOrderSite(st, id) {
  var s = id === 'direct' ? null : siteById(id);
  st.siteId = id;
  if (s) { if (s.value) st.value = String(s.value); st.terms = s.terms || st.terms; st.products = (s.products || []).slice(); } else st.products = lastProducts(st.partyId);
}
function drawOrderForm() {
  var st = F.st, p = pOf(st.partyId), box = $('formBody');
  F.save = !!(p || st.np);
  $('formTitle').textContent = 'New order';
  F.pick = pickOrderParty;
  if (!p && !st.np) return drawPicker(st, (x) => { pickOrderParty(st, x); fChanged(); }, () => { st.np = { name: '', buyerType: '', contactName: '', phone: '' }; st.siteId = 'direct'; st.products = []; fChanged(); });
  var head = box.put(el('div', undefined, 'phead'));
  head.put(el('b', p ? p.name : 'New customer'));
  if (p) head.put(el('div', [p.contactName, showPhone(p.phone)].filter(Boolean).join(' · '), 'meta'));
  head.put(el('button', 'Change', 'plain')).onclick = () => { st.partyId = ''; st.np = null; st.siteId = ''; fChanged(); };
  if (st.np) drawNewParty(st);
  var open = p ? openSites(p.id) : [];
  if (open.length) {
    box.put(el('div', 'Which site won?', 'label'));
    var list = box.put(el('div', undefined, 'sitepick'));
    open.forEach((s) => {
      var b = pill(s.name + ' · ' + s.stage, st.siteId === s.id, () => { pickOrderSite(st, s.id); fChanged(); });
      list.put(b);
    });
    list.put(pill('Direct / repeat order', st.siteId === 'direct', () => { pickOrderSite(st, 'direct'); fChanged(); }));
  }
  fMoney(st, 'Rs. of this order');
  fMulti('Products', data.categories, st, 'products');
  fDay(st);
  fNote(st);
}
function orderProblem(st, p) {
  if (!p) {
    if (!st.np.name.trim()) return 'Type the customer name.';
    if (!st.np.buyerType) return 'Tap a buyer type.';
    if (!tidyPhone(st.np.phone)) return st.np.phone.trim() ? 'Check the number.' : "Type the customer's number: an order needs one.";
  } else if (!st.siteId) return 'Tap which site won, or Direct / repeat order.';
  if (!/^\d+$/.test(digitsOf(st.value)) || Number(digitsOf(st.value)) < 1) return 'Type the Rs. of this order.';
  if (!st.terms) return 'Tap Cash or Credit.';
  if (st.day === 'date' && !st.date) return 'Pick the order day.';
  var s = p && st.siteId !== 'direct' ? siteById(st.siteId) : null;
  if (s && !s.phone) return "Add the contact's number to move this site to " + wonStage() + ': use Log outcome on it.';
  return '';
}
function saveOrderForm() {
  var st = F.st, p = pOf(st.partyId);
  if (!p && !st.np) return fProblem('One moment: your customer is still loading. Try again, or pick the customer again.');
  var trouble = orderProblem(st, p);
  if (trouble) return fProblem(trouble);
  var site = p && st.siteId !== 'direct' ? siteById(st.siteId) : null, today = todayKey(), day = dayOf(st);
  if (!p && !st.origin) st.origin = st.saveId;
  var input = { value: st.value, terms: st.terms, products: st.products, note: st.note, orderDay: day, saveId: st.saveId };
  if (st.origin) input.origin = st.origin;
  if (p) input.partyId = p.id; else input.party = { name: st.np.name, buyerType: st.np.buyerType, contactName: st.np.contactName, phone: st.np.phone, area: '' };
  if (site) input.siteId = site.id;
  // A new customer is named "p-<origin>" where origin is the FIRST save ID of this form: a re-save under a new save ID (an edit after a
  // refusal or "Not sure") keeps the same temporary customer, so what waits for it never loses it
  if (!p && !st.origin) st.origin = st.saveId;
  var pid = p ? p.id : 'p-' + st.origin;
  if (p && st.origin) retargetLineage(st.origin, p);
  var xc = { id: 'x-' + st.saveId, x: 1, order: { id: 'new-' + st.saveId, party: pid, site: site ? site.id : '', day: day, value: Number(digitsOf(st.value)),
    terms: st.terms, products: st.products.join(' | '), note: st.note.trim(), source: site ? 'pipeline' : ordersOfParty(pid).length ? 'repeat' : 'direct', status: 'ok', mine: 1 } };
  if (!p) tempCache[pid] = xc.party = { id: pid, name: st.np.name.trim(), buyerType: st.np.buyerType, contactName: st.np.contactName.trim(), phone: tidyPhone(st.np.phone), area: '', earlier: [] };
  if (site) {
    var c = clone(site);
    Object.assign(c, { stage: wonStage(), value: xc.order.value, terms: st.terms, followUp: '', lostReason: '', worked: today });
    delete c.pushes;
    xc.site = c;
  }
  var replaces = F.retry, saved = clone(st);
  store(fKey(), null);
  enqueue({ id: st.saveId, fn: 'repAddOrder', input: input, card: xc, state: saved, carries: [], quick: 1 }, replaces);
  toast('Order saved');
  formDone('orders');
}
FORMS.order = drawOrderForm;
// ---- + Site (spec 017 §4.3): a customer (his, or a new one), then the site ----
function openSiteForm(pid, entry, own) {
  reindex();
  var st = own || (entry ? clone(entry.state) : fetchStored(DRAFT_KEY + '.f.site') || newSiteState());
  if (pid && !entry && !own) { st = newSiteState(); st.partyId = pid; }
  openForm('site', st, entry);
  F.pick = (x, p) => { st.partyId = p.id; st.np = null; };
}
function newSiteState() {
  return { partyId: '', np: null, name: '', named: 0, stage: rules().stages[0], value: '', terms: '', lostReason: '', follow: 'tomorrow', date: '', products: [],
    area: '', newArea: '', addingArea: false, note: '', phone: '', q: '', saveId: newSaveId() };
}
function drawSiteForm() {
  var st = F.st, p = pOf(st.partyId), r = rules(), box = $('formBody');
  F.save = !!(p || st.np);
  $('formTitle').textContent = 'New site';
  if (!p && !st.np) {
    return drawPicker(st, (x) => { st.partyId = x.id; fChanged(); }, () => {
      st.np = { name: '', buyerType: '', contactName: '', phone: '' }; st.partyId = ''; fChanged();
    });
  }
  var head = box.put(el('div', undefined, 'phead'));
  head.put(el('b', p ? p.name : 'New customer'));
  if (p) head.put(el('div', [p.contactName, showPhone(p.phone)].filter(Boolean).join(' · '), 'meta'));
  head.put(el('button', 'Change', 'plain')).onclick = () => { st.partyId = ''; st.np = null; fChanged(); };
  if (st.np) drawNewParty(st);
  fText('Site name', st, 'name', { ph: 'e.g. F-11 Commercial Tower', on: () => { st.named = 1; } });
  fPills('Stage', r.stages, st.stage, (x) => { st.stage = x; fChanged(); });
  if (has(r.valueStages, st.stage)) fMoney(st);
  if (st.stage === r.lostStage) fPills('Why was it lost?', data.lostReasons, st.lostReason, (x) => { st.lostReason = x; fChanged(); });
  if (has(r.numberStages, st.stage) && !(p && p.phone) && !(st.np)) fPhoneCheck(fText("Contact's number", st, 'phone', { type: 'tel', mode: 'tel', max: 24, ph: 'e.g. 0300 1234567' }), '', '');
  if (!has(r.closedStages, st.stage)) fFollow(st);
  fAreas(st);
  if (p && !has(data.buyerTypes, p.buyerType)) fPills('Buyer type', data.buyerTypes, st.buyerType || '', (x) => { st.buyerType = x; fChanged(); });
  fMulti('Products', data.categories, st, 'products');
  fNote(st);
}
function siteProblem(st, p) {
  var r = rules();
  if (st.np) {
    if (!st.np.name.trim()) return 'Type the customer name.';
    if (!st.np.buyerType) return 'Tap a buyer type.';
    if (st.np.phone.trim() && !tidyPhone(st.np.phone)) return 'Check the number.';
  } else if (!has(data.buyerTypes, p.buyerType) && !st.buyerType) return 'Tap a buyer type.';
  if (!st.name.trim()) return 'Type the site name.';
  if (has(r.valueStages, st.stage)) {
    if (!/^\d+$/.test(digitsOf(st.value)) || Number(digitsOf(st.value)) < 1) return 'Type the total Rs. value.';
    if (!st.terms) return 'Tap Cash or Credit.';
  }
  if (st.stage === r.lostStage) {
    if (!st.lostReason) return 'Tap a lost reason.';
    if (/^other$/i.test(st.lostReason) && !st.note.trim()) return 'Write a short note for Other.';
  }
  var phone = p ? p.phone || tidyPhone(st.phone) : tidyPhone(st.np.phone);
  if (has(r.numberStages, st.stage) && !phone) return "Type the contact's number: a site at " + st.stage + ' needs one.';
  if (st.phone.trim() && !tidyPhone(st.phone)) return 'Check the number.';
  if (!has(r.closedStages, st.stage) && st.follow === 'date' && !st.date) return 'Pick a follow-up date.';
  return '';
}
function saveSiteForm() {
  var st = F.st, p = pOf(st.partyId), r = rules();
  if (!p && !st.np) return fProblem('One moment: your customer is still loading. Try again, or pick the customer again.');
  var trouble = siteProblem(st, p);
  if (trouble) return fProblem(trouble);
  var phone = p ? p.phone || tidyPhone(st.phone) : tidyPhone(st.np.phone), today = todayKey();
  // A site with no number (a Lead only): asked once (second tap)
  if (!phone && !F.noNum) { F.noNum = 1; return drawForm(); }
  var closed = has(r.closedStages, st.stage), area = areaOf(st), followUp = closed ? '' : followKey(st.follow, st.date, '');
  var who = p ? { buyerType: has(data.buyerTypes, p.buyerType) ? p.buyerType : st.buyerType, contactName: p.contactName, phone: showPhone(phone) }
    : { buyerType: st.np.buyerType, contactName: st.np.contactName, phone: st.np.phone };
  if (!st.origin) st.origin = st.saveId;
  var input = { name: st.name, buyerType: who.buyerType, contactName: who.contactName, phone: who.phone, products: st.products, area: area, followUp: followUp,
    stage: st.stage, value: st.value, terms: st.terms, lostReason: st.lostReason, note: st.note, saveId: st.saveId };
  input.origin = st.origin;
  if (p) input.partyId = p.id; else input.partyName = st.np.name;
  // (temporary customer and site are named by the form's FIRST save ID, so a re-save keeps them: see saveOrderForm)
  if (!st.origin) st.origin = st.saveId;
  var pid = p ? p.id : 'p-' + st.origin, money = has(r.valueStages, st.stage);
  if (p) retargetLineage(st.origin, p);
  var card = { id: 'new-' + st.origin, name: st.name.trim(), party: pid, area: area, buyerType: who.buyerType, stage: st.stage,
    value: money ? Number(digitsOf(st.value)) : null, terms: money ? st.terms : '', lostReason: st.stage === r.lostStage ? st.lostReason : '', followUp: followUp,
    phone: phone, contactName: (who.contactName || '').trim(), products: st.products.slice(), note: st.note.trim(), created: today, worked: today, noteDay: st.note.trim() ? today : '' };
  if (!p) tempCache[pid] = { id: pid, name: st.np.name.trim(), buyerType: st.np.buyerType, contactName: st.np.contactName.trim(), phone: tidyPhone(st.np.phone), area: '', earlier: [] };
  if (!p && !byId(data.parties, pid)) data.parties.push(clone(tempCache[pid]));
  var replaces = F.retry, saved = clone(st);
  store(fKey(), null);
  enqueue({ id: st.saveId, fn: 'repAddSite', input: input, card: card, state: saved, carries: [] }, replaces);
  formDone('chase');
}
FORMS.site = drawSiteForm;
// ---- Edit party (his customer) and Edit details (one site) ----
function openEditParty(pid, entry) {
  reindex();
  if (!IX.p[pid] && !entry) return toast('One moment: your customer is still loading.');
  var p = IX.p[pid], st = entry ? clone(entry.state) : { partyId: pid, name: p.name, buyerType: p.buyerType, contactName: p.contactName, phone: showPhone(p.phone),
    area: p.area, newArea: '', addingArea: false, keep: 'Yes', seen: partySeen(p), saveId: newSaveId() };
  openForm('party', st, entry);
}
function drawEditParty() {
  var st = F.st;
  F.save = 1;
  $('formTitle').textContent = 'Edit customer';
  fText('Customer name', st, 'name');
  fPills('Buyer type', data.buyerTypes, st.buyerType, (x) => { st.buyerType = x; fChanged(); });
  fText('Contact name', st, 'contactName', { max: 60, opt: 1 });
  fPhoneCheck(fText('Contact phone', st, 'phone', { type: 'tel', mode: 'tel', max: 24 }), '', (IX.p[st.partyId] || {}).phone);
  fPills('If the contact changes, keep the old one in Earlier contacts', ['Yes', 'No'], st.keep || 'Yes', (x) => { st.keep = x; fChanged(); });
  fAreas(st);
}
// What the form opened with (the server writes only what he changed from this, and refuses when the sheet moved under it)
// Products as a set: the order he ticked them in does not matter
function setKey(list) { return (list || []).slice().sort().join('|'); }
// What an Edit details form opened with
function detailsSeen(s) { return { name: s.name, buyerType: s.buyerType, area: s.area || '', products: (s.products || []).slice(), contact: { name: s.contactName || '', phone: s.phone || '' } }; }
function partySeen(p) { return { name: p.name, buyerType: p.buyerType, contactName: p.contactName, phone: p.phone, area: p.area }; }
function saveEditParty() {
  var st = F.st, p = IX.p[st.partyId], np = tidyPhone(st.phone);
  if (!p) return fProblem('One moment: your customer is still loading. Try again.');
  if (!st.name.trim()) return fProblem('Type the customer name.');
  if (!st.buyerType) return fProblem('Tap a buyer type.');
  if (st.phone.trim() && !np) return fProblem('Check the number.');
  if (p.phone && !st.phone.trim()) return fProblem("A customer's number can be changed, not removed.");
  var area = areaOf(st);
  var input = { name: st.name, buyerType: st.buyerType, contactName: st.contactName, phone: st.phone, area: area, keepOld: st.keep !== 'No', seen: st.seen, saveId: st.saveId };
  var patch = { name: st.name.trim(), buyerType: st.buyerType, contactName: st.contactName.trim(), phone: np || p.phone, area: area };
  var ids = p.phone ? sitesOfParty(p.id).filter((s) => s.phone === p.phone).map((s) => s.id) : [];
  var typed = patch.buyerType !== p.buyerType ? sitesOfParty(p.id).map((s) => s.id) : [];
  var xc = { id: 'x-' + st.saveId, x: 1, pedit: { id: p.id, patch: patch, sites: ids, typed: typed, buyerType: patch.buyerType, contact: { contactName: patch.contactName, phone: patch.phone } } };
  var replaces = F.retry, saved = clone(st);
  store(fKey(), null);
  enqueue({ id: st.saveId, fn: 'repEditParty', siteId: p.id, input: input, card: xc, state: saved, carries: [], quick: 1 }, replaces);
  toast('Saved');
  F = null;
  goBack();
}
// A name as Google compares it: capitals and spaces don't matter.
function loose(t) { return String(t || '').toLowerCase().replace(/\s+/g, ''); }
FORMS.party = drawEditParty;
function openEditDetails(id, entry) {
  var s = siteById(id), st = entry ? clone(entry.state) : { siteId: id, name: s.name, buyerType: s.buyerType, contactName: s.contactName, phone: showPhone(s.phone),
    products: s.products.slice(), area: s.area, newArea: '', addingArea: false, seen: detailsSeen(s), saveId: newSaveId() };
  openForm('details', st, entry);
}
function drawEditDetails() {
  var st = F.st;
  F.save = 1;
  $('formTitle').textContent = 'Edit details';
  fText('Site name', st, 'name');
  fText('Contact name', st, 'contactName', { max: 60, opt: 1 });
  fPhoneCheck(fText('Contact phone', st, 'phone', { type: 'tel', mode: 'tel', max: 24 }), st.siteId, (siteById(st.siteId) || {}).phone);
  fAreas(st);
  fPills('Buyer type', data.buyerTypes, st.buyerType, (x) => { st.buyerType = x; fChanged(); });
  fMulti('Products', data.categories, st, 'products');
}
function saveEditDetails() {
  var st = F.st, s = siteById(st.siteId), np = tidyPhone(st.phone);
  if (!s) { toast("That site isn't in your list any more."); return goBack(); }
  if (!st.name.trim()) return fProblem('Type the site name.');
  if (!st.buyerType) return fProblem('Tap a buyer type.');
  if (st.phone.trim() && !np) return fProblem('Check the number.');
  if (s.phone && !st.phone.trim()) return fProblem("A site's number can be changed, not removed.");
  if (st.newPerson == null && (s.phone ? np && np !== s.phone : s.contactName && loose(st.contactName) !== loose(s.contactName))) {
    return ask('Is this a new person?', [['Yes, keep the old one', () => { st.newPerson = true; saveEditDetails(); }], ['No, fix the number', () => { st.newPerson = false; saveEditDetails(); }]]);
  }
  var area = areaOf(st);
  var input = { name: st.name, buyerType: st.buyerType, contactName: st.contactName, phone: st.phone, products: st.products, area: area, saveId: st.saveId };
  // what he changed (`touched`) and what he saw (`seen`): the server writes only the touched fields, and refuses one that moved meanwhile
  if (st.seen) {
    var o = st.seen, touched = [];
    if (st.name.trim() !== o.name) touched.push('name');
    if ((st.buyerType || '').trim() !== o.buyerType) touched.push('buyerType');
    if (area.trim() !== o.area) touched.push('area');
    if (setKey(st.products) !== setKey(o.products)) touched.push('products');
    if (st.contactName.trim() !== o.contact.name || (np || '') !== o.contact.phone) touched.push('contact');
    input.seen = o;
    input.touched = touched;
  }
  if (st.newPerson) input.newPerson = true;
  var card = clone(s);
  Object.assign(card, { name: st.name.trim(), buyerType: st.buyerType, contactName: st.contactName.trim(), phone: np || s.phone, products: st.products.slice(), area: area });
  var replaces = F.retry, saved = clone(st);
  store(fKey(), null);
  enqueue({ id: st.saveId, fn: 'repEditSite', siteId: s.id, input: input, card: card, state: saved, carries: [], quick: 1 }, replaces);
  toast('Saved');
  F = null;
  goBack();
}
FORMS.details = drawEditDetails;
// ---- Fix or cancel an order (S17-10): his own, any time ----
function openFix(orderId, entry) {
  reindex();
  var o = byId(data.orders, orderId), st = entry ? clone(entry.state) : { orderId: orderId, value: String(o.value), terms: o.terms, products: o.products ? o.products.split(' | ') : [],
    day: 'keep', date: '', note: o.note, was: { value: o.value, terms: o.terms, products: o.products, note: o.note, day: o.day }, saveId: newSaveId() };
  openForm('fix', st, entry);
}
function drawFixForm() {
  var st = F.st;
  F.save = 1;
  $('formTitle').textContent = 'Fix order';
  fMoney(st, 'Rs. of this order');
  fMulti('Products', data.categories, st, 'products');
  fDay(st, 'Keep ' + shortDay(st.was.day));
  fNote(st);
  if (!F.retry) {
    var c = $('formBody').put(el('button', 'Cancel this order', 'plain wide cancel'));
    c.onclick = () => { askCancel(st.orderId, 1); };
  }
}
function saveFixForm() {
  var st = F.st, o = byId(data.orders, st.orderId), w = st.was, input = { saveId: st.saveId }, patch = {};
  if (!o) { toast("That order isn't in your list any more."); return goBack(); }
  if (!/^\d+$/.test(digitsOf(st.value)) || Number(digitsOf(st.value)) < 1) return fProblem('Type the Rs. of this order.');
  if (!st.terms) return fProblem('Tap Cash or Credit.');
  if (st.day === 'date' && !st.date) return fProblem('Pick the order day.');
  var value = Number(digitsOf(st.value)), prods = st.products.join(' | '), day = dayOf(st, w.day);
  if (value !== w.value) { input.value = st.value; patch.value = value; }
  if (st.terms !== w.terms) { input.terms = st.terms; patch.terms = st.terms; }
  if (prods !== w.products) { input.products = st.products; patch.products = prods; }
  if (st.note.trim() !== w.note) { input.note = st.note; patch.note = st.note.trim(); }
  if (day !== w.day) { input.orderDay = day; patch.day = day; }
  if (Object.keys(patch).length === 0) return fProblem('Nothing to change.');
  var xc = { id: 'x-' + st.saveId, x: 1, fix: { id: o.id, patch: patch } };
  var replaces = F.retry, saved = clone(st);
  store(fKey(), null);
  enqueue({ id: st.saveId, fn: 'repFixOrder', siteId: o.id, input: input, card: xc, state: saved, carries: [], quick: 1 }, replaces);
  toast('Saved');
  F = null;
  goBack();
}
FORMS.fix = drawFixForm;
function askCancel(orderId, fromFix) {
  var o = byId(data.orders, orderId);
  if (!o) return;
  ask('Cancel this order? ' + rs(o.value) + ' · ' + shortDay(o.day), [['Yes, cancel it', () => {
    var saveId = newSaveId();
    enqueue({ id: saveId, fn: 'repCancelOrder', siteId: o.id, input: { saveId: saveId }, card: { id: 'x-' + saveId, x: 1, cancel: o.id }, state: { orderId: o.id }, carries: [], quick: 1 });
    toast('Order cancelled');
    if (fromFix) { store(fKey(), null); F = null; return goBack(); }
    redraw();
  }], ['No, keep it', () => {}]]);
}
