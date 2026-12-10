// ---- Screens (spec 017 M3, §4.1): the four tabs, a customer's profile, a site, History ----
// `cur` re-draws the screen he is on; each screen opened on top is one step on the phone's Back (fwd / back1, back.js) and
// one entry in `stack`: what to draw when he goes back to the one below.
var cur = null, stack = [];
var profId = '';
var TYPE_CHIPS = [['', 'All'], ['contractor', 'Contractors'], ['dealer', 'Dealers'], ['consultant', 'Consultants'], ['owner', 'Owners']];
var typePick = '', monthPick = 'this';
function pushScreen() { stack.push(cur); fwd(); }
// On-screen Back: one step back on the phone, and what was below is drawn again.
function goBack() { var f = stack.pop(); back1(); (f || showList)(); }
// The phone's own Back (back.js): its step is already taken; true if a screen of his took it.
function repBack() {
  if (!stack.length) return false;
  stack.pop()();
  return true;
}
function showOnly(name) {
  if (dead) return;
  if (screen === 'list' && name !== 'list') listScroll = scrollY || 0;
  if (screen === 'summary') sum.ly = scrollY;
  screen = name;
  $('tabs').hidden = name !== 'list';
  [].forEach.call(document.querySelectorAll('main'), (m) => { m.hidden = m.id !== (name === 'summary' ? 'sum' : name) + 'View'; });
  $('formActions').hidden = name !== 'form';
  $('addOrder').hidden = $('addSite').hidden = $('summary').hidden = name !== 'list';
  if (name === 'summary') cur = () => { showOnly('summary'); renderSum(); scrollTo(0, sum.ly || 0); };
  $('toast').style.display = 'none';
  scrollTo(0, 0);
}
function showList(back) {
  stack = [];
  navTo(0);
  cur = () => { showList(1); };
  showOnly('list');
  renderList();
  if (back) scrollTo(0, listScroll);
}
function pickTab(name) {
  if (banList) { banList = 0; back1(); }
  if (tab !== name) { tab = name; shownCount = PAGE_SIZE; query = ''; $('search').value = ''; }
  renderList();
  scrollTo(0, 0);
}
function setTab(name, count, late) {
  var b = $('tab-' + name), c = b.querySelector('.count');
  b.setAttribute('aria-selected', tab === name ? 'true' : 'false');
  c.textContent = String(count);
  c.className = 'count' + (late ? ' late' : '');
}
function monthOf(today, back) {
  var p = today.split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1 - back, 1));
  return d.toISOString().slice(0, 7);
}
// The orders of a month (or all): his own and his customers' from before it was his; an order of a Won site that was moved back
// since (`data.reopened`) still counts in a month that had already ended when it happened (S9-14), as Google's summary counts it.
function ordersShown(today, pick, words) {
  var from = pick === 'all' ? '' : monthOf(today, pick === 'last' ? 1 : 0), list = data.orders;
  if (from) {
    var p = from.split('-').map(Number), end = Date.UTC(p[0], p[1], 1) - PK_OFFSET_MS;
    list = list.concat((data.reopened || []).filter((x) => x.rc >= end)).filter((x) => x.day.slice(0, 7) === from);
    list.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  }
  return list.filter((x) => {
    if (!words.length) return true;
    var p = IX.p[x.party], s = x.site && siteById(x.site);
    return matches([p ? p.name : '', s ? s.name : '', x.products, x.note, x.terms].join(' '), words);
  });
}
// His own orders' count and Rs. (the header's and the summary's figure for the month); the others are only listed
function ordersTotal(list) {
  var n = 0, total = 0;
  list.forEach((x) => { if (x.mine) { n++; total += x.value; } });
  return { n: n, rs: total, other: list.length - n };
}
function leadLine(text, small) {
  var l = $('lead');
  l.textContent = '';
  l.hidden = !text;
  if (text) { l.put(el('b', text)); if (small) l.put(el('span', small)); }
}
function chipRow(list, now, pick) {
  var row = $('chips');
  row.textContent = '';
  list.forEach((c) => { row.put(pill(c[1], now === c[0], () => { pick(c[0]); })); });
  row.hidden = !list.length;
}
function section(text, cls) { return el('div', text, 'closed-h' + (cls ? ' ' + cls : '')); }
function renderList() {
  unsentBanner();
  if (!data.sites) return;
  if (banList) return renderBanList();
  reindex();
  var today = todayKey(), box = $('sites'), frag = document.createDocumentFragment(), words = searchWords(query), n;
  renderedDay = today;
  $('who').textContent = data.rep;
  repTop(today);
  var rows = data.sites.map((s, i) => ({ s: s, i: i })), chase = rows.filter((r) => inChase(r.s, today)).sort(byFollowUp);
  var late = chase.filter((r) => !r.s.followUp || r.s.followUp < today), hot = rows.filter((r) => isHot(r.s));
  var thisMonth = monthOf(today, 0);
  setTab('chase', chase.length, late.length > 0);
  setTab('hot', hot.length, false);
  setTab('parties', data.parties.length, false);
  setTab('orders', ordersTotal(ordersShown(today, 'this', [])).n, false);
  var searching = tab === 'parties' || tab === 'orders';
  $('searchBox').hidden = !searching;
  $('search').placeholder = tab === 'orders' ? 'Search party, site, product…' : 'Search name, phone, area, product…';
  $('clearSearch').hidden = !query;
  leadLine('');
  chipRow([], '', 0);
  box.textContent = '';
  if (tab === 'chase') {
    var overdue = late, due = chase.filter((r) => r.s.followUp === today);
    if (overdue.length) frag.put(section('Overdue · ' + overdue.length, 'late'));
    overdue.forEach((r) => { frag.put(cardFor(r.s, today)); });
    if (due.length) frag.put(section('Due today · ' + due.length));
    due.forEach((r) => { frag.put(cardFor(r.s, today)); });
    if (!chase.length) {
      var next = '', e = el('div', undefined, 'empty');
      data.sites.forEach((s) => { if (isOpenSite(s) && s.followUp > today && (!next || s.followUp < next)) next = s.followUp; });
      e.put(el('div', 'Nothing to chase today.'));
      if (next) e.put(el('div', 'Next follow-up: ' + shortDay(next) + '.'));
      frag.put(e);
    }
  } else if (tab === 'hot') {
    hot.sort((a, b) => shownValue(b.s) - shownValue(a.s) || byFollowUp(a, b));
    var quoted = 0;
    hot.forEach((r) => { quoted += shownValue(r.s); });
    leadLine(hot.length + (hot.length === 1 ? ' site' : ' sites') + ' · ' + rs(quoted) + ' quoted', 'Samples & quotes');
    hot.slice(0, shownCount).forEach((r) => { frag.put(cardFor(r.s, today)); });
    if (!hot.length) frag.put(el('div', 'No sample or quote at the moment.', 'empty'));
    n = hot.length;
  } else if (tab === 'parties') {
    chipRow(TYPE_CHIPS, typePick, (x) => { typePick = x; shownCount = PAGE_SIZE; renderList(); });
    var list = data.parties.slice().sort(byTouch).filter((p) => (!typePick || p.buyerType.toLowerCase().indexOf(typePick) >= 0) && (!words.length || matches(partyText(p), words)));
    list.slice(0, shownCount).forEach((p) => { frag.put(partyCard(p)); });
    if (!list.length) frag.put(el('div', words.length ? 'No party matches "' + query.trim() + '".' : data.parties.length ? 'No party here.' : 'No parties yet. Tap + Site to add the first one.', 'empty'));
    n = list.length;
  } else {
    chipRow([['this', 'This month'], ['last', 'Last month'], ['all', 'All']], monthPick, (x) => { monthPick = x; shownCount = PAGE_SIZE; renderList(); });
    var os = ordersShown(today, monthPick, words), tot = ordersTotal(os);
    leadLine(tot.n + (tot.n === 1 ? ' order' : ' orders') + ' · ' + rs(tot.rs), tot.other ? tot.other + ' more from before it was yours, not counted' : '');
    os.slice(0, shownCount).forEach((x) => { frag.put(orderCard(x, 0)); });
    if (!os.length) frag.put(el('div', words.length ? 'No order matches "' + query.trim() + '".' : 'No orders here yet.', 'empty'));
    n = os.length;
  }
  if (n > shownCount) {
    var more = el('button', 'Show more', 'plain more');
    more.id = 'showMore';
    more.onclick = () => { shownCount += PAGE_SIZE; renderList(); };
    frag.put(more);
  }
  box.put(frag);
  $('opening').hidden = true;
}
// The red banner's list: every save that didn't go through, tap one to open it.
function entryTitle(e) {
  var s = siteById(e.card.id), v = e.input || {};
  if (e.fn === 'repAddOrder') return 'Order · ' + rs(digitsOf(v.value));
  if (e.fn === 'repFixOrder') return 'Order fix';
  if (e.fn === 'repCancelOrder') return 'Cancel order';
  if (e.fn === 'repEditParty') return 'Customer details';
  return s ? s.name : e.card.name || 'A save';
}
function renderBanList() {
  var box = $('sites');
  if (!queue.some((e) => e.failed)) { banList = 0; back1(); return renderList(); }
  box.textContent = '';
  $('searchBox').hidden = $('chips').hidden = $('lead').hidden = true;
  box.put(el('button', '‹ Back', 'plain')).onclick = () => { banList = 0; back1(); renderList(); };
  queue.forEach((e) => {
    if (!e.failed) return;
    var c = box.put(el('div', undefined, 'card failed'));
    c.put(el('div', entryTitle(e), 'name'));
    c.put(el('span', e.refused ? 'Not saved. Tap to try again.' : 'Not sent yet.', 'tag failed'));
    c.put(el('div', e.message, 'meta'));
    c.onclick = () => { retry(e); };
  });
}
// ---- A site ----
function siteHead(s, today) {
  var head = el('div', undefined, 'site-head'), p = IX.p[s.party];
  head.put(el('h2', s.name));
  if (p) {
    var pl = head.put(el('button', p.name + ' ›', 'plain plink'));
    pl.onclick = () => { openProfile(p.id); };
  }
  var meta = [s.buyerType, s.area].filter(Boolean).join(' · ');
  if (meta) head.put(el('div', meta, 'line'));
  head.put(el('div', [s.contactName, showPhone(s.phone)].filter(Boolean).join(' · ') || ' ', 'line'));
  var buttons = buttonRow(s, false);
  if (buttons) head.put(buttons);
  head.put(el('span', s.stage, 'tag' + stageClass(s.stage)));
  if (!s.phone) head.put(el('span', 'No number yet', 'tag nonum'));
  var cold = coldDays(s, today);
  if (cold) head.put(coldTag(cold));
  if (s.pushes >= 3) head.put(el('span', 'Pushed ' + s.pushes + '×', 'tag push'));
  if (s.value) head.put(el('div', 'Last value: ' + rs(s.value) + (s.terms ? ' · ' + s.terms : ''), 'line'));
  if (s.lostReason && s.stage === rules().lostStage) head.put(el('div', 'Lost: ' + s.lostReason, 'line'));
  if (s.followUp) head.put(el('div', 'Follow up: ' + shortDay(s.followUp), 'line'));
  if (s.tag) head.put(el('div', s.tag, 'line'));
  if (s.note) head.put(el('div', (s.noteDay ? dayLabel(s.noteDay, today) + ': ' : '') + '“' + s.note + '”', 'said'));
  return head;
}
function showSite(id, same) {
  var s = siteById(id);
  if (!s) return showList();
  if (!same) pushScreen();
  reindex();
  openId = id;
  cur = () => { showSite(id, 1); };
  showOnly('site');
  var box = $('siteView'), today = todayKey();
  box.textContent = '';
  box.put(el('button', '‹ Back', 'plain')).onclick = goBack;
  box.put(siteHead(s, today));
  var row = box.put(el('div', undefined, 'btnrow stack'));
  if (!/^new-/.test(id)) {
    // a Won site is done: + Order for a repeat, no Log outcome
    if (has(rules().closedStages, s.stage) && s.stage !== rules().lostStage) row.put(el('button', '+ Order', 'big')).onclick = () => { openOrder(s.party); };
    else row.put(el('button', 'Log outcome', 'big')).onclick = () => { openOutcome(id); };
    var r2 = box.put(el('div', undefined, 'btnrow'));
    r2.put(el('button', 'Edit details')).onclick = () => { openEditDetails(id); };
    r2.put(el('button', 'History')).onclick = () => { openHist('site', id, s.name); };
  }
}
// ---- A customer's profile ----
function openProfile(pid, same, keep) {
  var p = IX.p[pid];
  if (!p) return showList();
  if (!same) pushScreen();
  reindex();
  profId = pid;
  cur = () => { openProfile(pid, 1); };
  var y = keep ? scrollY : 0;
  showOnly('prof');
  var box = $('profView'), today = todayKey(), st = statsOf(pid);
  box.textContent = '';
  box.put(el('button', '‹ Back', 'plain')).onclick = goBack;
  var head = box.put(el('div', undefined, 'site-head'));
  head.put(el('h2', p.name));
  head.put(el('div', [p.buyerType, p.area].filter(Boolean).join(' · '), 'line'));
  head.put(el('div', [p.contactName, showPhone(p.phone)].filter(Boolean).join(' · ') || ' ', 'line'));
  var buttons = buttonRow(p, false);
  if (buttons) head.put(buttons);
  if (st.n) head.put(el('div', st.n + (st.n === 1 ? ' order' : ' orders') + ' · ' + rsShort(st.rs), 'line'));
  var past = p.earlier || [];
  if (past.length) {
    head.put(el('button', 'Earlier contacts (' + past.length + ') ' + (openEarlier ? '▴' : '▾'), 'plain more')).onclick = () => { openEarlier = !openEarlier; openProfile(pid, 1, 1); };
  }
  if (openEarlier) past.forEach((e) => {
    head.put(el('div', [e.name, showPhone(e.phone), e.till && 'till ' + dayLabel(e.till, today)].filter(Boolean).join(' · '), 'line ec'));
    var r = buttonRow(e);
    if (r) head.put(r);
  });
  var acts = box.put(el('div', undefined, 'btnrow wrap'));
  acts.put(el('button', '+ Order', 'big')).onclick = () => { openOrder(pid); };
  acts.put(el('button', '+ Site', 'big')).onclick = () => { openSiteForm(pid); };
  var acts2 = box.put(el('div', undefined, 'btnrow'));
  acts2.put(el('button', 'Edit customer')).onclick = () => { openEditParty(pid); };
  acts2.put(el('button', 'History')).onclick = () => { openHist('party', pid, p.name); };
  var sites = sitesOfParty(pid), open = sites.filter(isOpenSite), closed = sites.filter((s) => !isOpenSite(s)), os = ordersOfParty(pid);
  box.put(el('div', 'Open sites (' + open.length + ')', 'section sm'));
  open.forEach((s) => { box.put(cardFor(s, today)); });
  if (!open.length) box.put(el('div', 'No open site.', 'empty'));
  box.put(el('div', 'Orders (' + os.length + ')', 'section sm'));
  os.forEach((x) => { box.put(orderCard(x, 1)); });
  if (!os.length) box.put(el('div', 'No order yet.', 'empty'));
  if (closed.length) {
    box.put(el('div', 'Closed sites (' + closed.length + ')', 'section sm'));
    closed.forEach((s) => { box.put(cardFor(s, today)); });
  }
  scrollTo(0, y);
}
// What is on screen again when a save changes something under it (queue.js `redraw`); true: this page handled it
function redrawOther() {
  if (screen === 'prof') { openProfile(profId, 1, 1); return true; }
  if (screen === 'site') { var y = scrollY; showSite(openId, 1); scrollTo(0, y); return true; }
  return screen === 'form' || screen === 'hist';
}
// ---- History: 10 lines at a time, newest first, fetched on tap (ADR-0015) ----
var HS = { n: 0 };
function openHist(kind, id, title) {
  pushScreen();
  cur = () => { showOnly('hist'); drawHist(); };
  HS = { kind: kind, id: id, n: HS.n + 1, rows: [], bad: /^(new-|p-)/.test(id) ? 'Not saved yet.' : '' };
  showOnly('hist');
  $('histTitle').textContent = title;
  if (HS.bad) drawHist(); else getHist();
}
function getHist() {
  var n = ++HS.n;
  function done(r, bad) { if (n === HS.n) { HS.busy = 0; HS.bad = bad; if (r) { HS.rows = HS.rows.concat(r.rows); HS.more = r.more; HS.next = r.next; } drawHist(); } }
  HS.busy = 1; HS.bad = '';
  drawHist();
  var call = gs((r) => { done(r && r.ok && r, r && r.ok ? '' : 'Something went wrong. Try again.'); },
    (e) => { e = readable(e); done(0, /no signal/.test(e) ? 'No signal. Try again.' : e); });
  if (HS.kind === 'party') call.repPartyHistory(k, HS.id, HS.next); else call.repSiteHistory(k, HS.id, HS.next);
}
function drawHist() {
  var box = $('histList'), retry = HS.bad && !/^Not saved/.test(HS.bad);
  box.textContent = '';
  HS.rows.forEach((x) => box.put(el('div', x.t)));
  $('histMsg').textContent = HS.busy ? 'Loading history…' : HS.bad || (HS.rows.length ? '' : 'Nothing yet.');
  $('histMore').textContent = retry ? 'Try again' : 'More';
  $('histMore').hidden = HS.busy || !(retry || HS.more);
}
// The temporary customer ("p-<save id>") an entry's card or input still points to, or '' (an Edit customer keeps its ID in `siteId`)
function tempPartyOf(q) {
  var c = q.card || {}, id = c.x ? (c.party || {}).id : c.party;
  id = /^p-/.test(id || '') ? id : /^p-/.test((q.input || {}).partyId || '') ? q.input.partyId : /^p-/.test(q.siteId || '') ? q.siteId : '';
  // (the save that makes the customer does not wait for itself)
  return id === 'p-' + originOf(q) ? '' : id;
}
// The temporary site ("new-<origin>") a save names (an order on a site just added), or ''; a new site's own save names itself, not this
function tempSiteOf(q) {
  var id = (q.input || {}).siteId || '';
  id = /^new-/.test(id) ? id : /^new-/.test(q.siteId || '') ? q.siteId : '';
  return id === 'new-' + originOf(q) ? '' : id;
}
// ---- A saved item that was tapped in the red banner (queue.js `retry`) ----
function retryEntry(entry, wasDead) {
  var fn = entry.fn, msg = entry.message, id = entry.siteId, v = entry.input || {};
  function again() { entry.status = 'saving'; entry.refused = 0; entry.message = ''; saveQueue(); sendNext(); redraw(); }
  function drop() { removeEntry(entry); saveQueue(); toast('Dropped'); refreshAll(); redraw(); }
  // Google began this save and then failed: it is never run again under its ID; he is shown the thing as the sheet has it
  if (wasDead) {
    removeEntry(entry);
    // what waits for the customer / site this save was making keeps waiting (`waitFor`, kept in the queue) until he saves it
    // again or 10 minutes pass: a customer made by an order counts too
    var origin = originOf(entry);
    queue.forEach((q) => { if (tempPartyOf(q) === 'p-' + origin || tempSiteOf(q) === 'new-' + origin) { q.waitFor = { id: origin, at: Date.now(), dead: entry.id }; q.wfDone = 0; } });
    // what he saw meanwhile goes: the temporary order and customer (so no list, total or kept copy still counts them); his
    // lists come again from Google. What he TYPED stays as a draft with a new save ID (never the Rs. of an order: it could count twice).
    var xo = entry.card.order && entry.card.order.id;
    if (xo) data.orders = data.orders.filter((x) => x.id !== xo);
    var tp = entry.card.x ? (entry.card.party || {}).id : entry.card.party;
    if (/^p-/.test(tp || '') && !queue.some((q) => tempPartyOf(q) === tp)) data.parties = data.parties.filter((p) => p.id !== tp);
    reindex();
    if (fn === 'repAddOrder' && entry.state) {
      var keepOrder = clone(entry.state);
      keepOrder.value = ''; keepOrder.saveId = newSaveId();
      if (!fetchStored(DRAFT_KEY + '.f.order')) store(DRAFT_KEY + '.f.order', keepOrder);
    }
    saveQueue();
    repKeep();
    refreshAll();
    if (fn === 'repAddSite') {
      data.sites = data.sites.filter((x) => x.id !== entry.card.id);
      repKeep();
      // he saves it again under a NEW save ID: what waits for its customer / site keeps the same temporary names (the origin) and waits
      // for that save (`waitFor`, kept in the queue), it is renamed only when he picks an existing customer instead (retargetLineage)
      var newId = newSaveId();
      entry.state.origin = originOf(entry);
      entry.state.saveId = newId;
      openSiteForm(0, null, entry.state);
      return fProblem('Not sure it was saved. Check your list, then save again if needed.');
    }
    toast('Not sure it was saved. Check it, then save again if needed.', true);
    if (entry.card.x) return showList();
    return showSite(id);
  }
  // an Update of the v18 page (adopted from its queue): there is no old form to open, so he sees the site and logs it again
  if (fn === 'repUpdateSite' && !v.outcome) {
    return ask((msg || 'Not saved.') + ' Open the site and log it again.', [['Open the site', () => { removeEntry(entry); saveQueue(); refreshAll(); showSite(id); }], ['Drop it', drop]]);
  }
  var note = msg + ' Check and tap Save again.';
  if (fn === 'repUpdateSite' && v.outcome) {
    // (the site as he saw it when he made it, so the same outcome is a real change again, and the win's temporary order goes)
    if (entry.before) { putSite(entry.before); data.orders = data.orders.filter((x) => x.id !== 'new-' + entry.id); reindex(); }
    openOutcome(id, '', entry);
    // (the "Still alive?" question is shown again, never hidden: it is the way forward)
    if (/Still alive/.test(msg)) { O.zshow = 1; O.alive = false; drawOut(); return; }
    $('snoozeProblem').textContent = note;
    $('snoozeProblem').hidden = false;
    return;
  }
  if (fn === 'repSnoozeSite' && /Still alive/.test(msg)) { removeEntry(entry); saveQueue(); return openOutcome(id, 'met'); }
  if (fn === 'repAddSite') { openSiteForm(0, entry); return fProblem(note); }
  if (fn === 'repEditSite') { openEditDetails(id, entry); return fProblem(note); }
  if (fn === 'repAddOrder') { openOrder(0, entry); return fProblem(note); }
  if (fn === 'repEditParty') { openEditParty(id, entry); return fProblem(note); }
  if (fn === 'repFixOrder') { openFix(id, entry); return fProblem(note); }
  // anything else (a snooze, a cancel, a save kept by the version before): send it again, or drop it
  ask(msg || 'Not saved.', [['Send again', again], ['Drop it', drop]]);
}
