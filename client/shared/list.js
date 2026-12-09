var searchCache = typeof WeakMap === 'function' ? new WeakMap() : null;
function squash(text) { return String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); }
function searchText(s) {
  var t = searchCache ? searchCache.get(s) : undefined;
  if (t === undefined) {
    t = [s.name, s.contactName, s.phone, showPhone(s.phone), s.area, s.buyerType,
      (s.products || []).join(' '), s.stage, s.note].concat((s.earlier || []).map((e) => {
      return e.name + e.phone + showPhone(e.phone);
    })).map(squash).join('|');
    if (searchCache) searchCache.set(s, t);
  }
  return t;
}
// The words that must all be found. A search of only digits with 7 or more of them is one
// phone number however it's spaced (0300 123 4567); fewer are separate numbers ("66 71").
function searchWords(q) {
  var raw = String(q || '').trim();
  var digits = raw.replace(/\D/g, '');
  if (/^[\d\s+().-]+$/.test(raw) && digits.length >= 7) return [digits];
  return raw.split(/\s+/).map(squash).filter(Boolean);
}

// The sites of a tab, in its order, as { s, i } (i = place in data.sites).
function tabRows(which, today) {
  var rows = data.sites.map((s, i) => ({ s: s, i: i }));
  if (which === 'chase') return rows.filter((r) => inChase(r.s, today)).sort(byFollowUp);
  if (which === 'hot') {
    // Biggest Rs. first (owner, P5-1); then the rest, soonest follow-up first.
    return rows.filter((r) => isHot(r.s))
      .sort((a, b) => shownValue(b.s) - shownValue(a.s) || byFollowUp(a, b));
  }
  var words = searchWords(query);
  if (areaPick) rows = rows.filter((r) => areaKey(r.s.area || '') === areaPick);
  // Spec 015: open sites first, the most recently worked on top (ties: newest added); then Won and Lost.
  rows.sort((a, b) => {
    var x = isOpenSite(a.s), y = isOpenSite(b.s), wa = a.s.worked || a.s.created || '', wb = b.s.worked || b.s.created || '';
    return x !== y ? (x ? -1 : 1) : wa < wb ? 1 : wa > wb ? -1 : a.i - b.i;
  });
  if (!words.length) return rows;
  return rows.filter((r) => {
    var text = searchText(r.s);
    for (var w = 0; w < words.length; w++) if (text.indexOf(words[w]) < 0) return false;
    return true;
  });
}
function setTab(name, count, late) {
  var b = $('tab-' + name);
  b.setAttribute('aria-selected', tab === name ? 'true' : 'false');
  var c = b.querySelector('.count');
  c.textContent = String(count);
  c.className = 'count' + (late ? ' late' : '');
}
function followLine(s, today) {
  if (!isOpenSite(s)) return null;
  if (!s.followUp) return el('div', 'No follow-up date', 'meta nodate');
  if (s.followUp < today) {
    var late = dayNumber(today) - dayNumber(s.followUp);
    return el('div', 'Follow up: ' + shortDay(s.followUp) + ' · ' + late + (late === 1 ? ' day' : ' days') + ' late', 'meta late');
  }
  return el('div', 'Follow up: ' + (s.followUp === today ? 'Today' : shortDay(s.followUp)), 'meta');
}
// Won with repeat orders (spec 015): "2 orders · Rs. 50,000".
function moneyLine(s) {
  if (s.orders) return (1 + s.orders) + ' orders · ' + rs((Number(s.value) || 0) + (s.ordersRs || 0));
  return rs(s.value) + (s.terms ? ' · ' + s.terms : '');
}
function cardFor(s, today) {
  var entry = entryFor(s.id);
  var late = isOpenSite(s) && !!s.followUp && s.followUp < today;
  var cold = coldDays(s, today);
  var card = el('div', undefined, 'card sc' + (entry && entry.status === 'failed' ? ' failed' : '') + (late ? ' late' : '') +
    (cold ? ' cold' : ''));
  card.setAttribute('role', 'button');
  card.addEventListener('click', () => {
    var e = entryFor(s.id);
    if (e && e.status === 'failed') return retry(e);
    if (e && e.fn === 'repAddSite') return toast('Still saving. One moment.');
    showSite(s.id);
  });
  card.put(el('div', s.name, 'name'));
  var meta = [s.area, s.buyerType].filter(Boolean).join(' · ');
  if (meta) card.put(el('div', meta, 'meta'));
  if (shownValue(s)) card.put(el('div', moneyLine(s), 'value'));
  var follow = followLine(s, today);
  if (follow) card.put(follow);
  if (s.note) card.put(el('div', saidLine(s, today), 'said'));
  // No answer keeps the last note (S15-20): "Tried Fri 4 Dec · no answer" under it.
  if (s.tried) card.put(el('div', 'Tried ' + shortDay(s.tried) + ' · no answer', 'tried'));
  card.put(el('span', s.stage === rules().lostStage && s.lostReason ? 'Lost · ' + s.lostReason : s.stage, 'tag' + stageClass(s.stage)));
  if (!s.phone) card.put(el('span', 'No number yet', 'tag nonum'));
  if (cold) card.put(coldTag(cold));
  // (one kept from last time, being asked about before it goes again, is on its way too: spec 015)
  if (entry && entry.status !== 'failed') card.put(el('span', entry.slow ? 'Still sending…' : 'Saving…', 'tag saving'));
  if (entry && entry.status === 'failed') {
    card.put(el('span', 'Not saved. Tap to try again.', 'tag failed'));
    card.put(el('div', entry.message, 'meta'));
  }
  if (ADMIN) adminCardExtras(card, s);
  var buttons = buttonRow(s, false);
  if (buttons) card.put(buttons);
  // Today's Chase (spec 015): ✓ Met, No answer and Snooze, on a saved site with no save of its own on the way.
  if (!ADMIN && canSnooze(s, today)) card.put(repQuick(s));
  return card;
}
function emptyFor(which, today) {
  var box = el('div', undefined, 'empty');
  if (which === 'chase') {
    box.put(el('div', 'Nothing to chase today.'));
    var next = '';
    data.sites.forEach((s) => {
      if (isOpenSite(s) && s.followUp > today && (!next || s.followUp < next)) next = s.followUp;
    });
    if (next) box.put(el('div', 'Next follow-up: ' + shortDay(next) + '.'));
  } else if (which === 'hot') {
    box.textContent = 'No sites at ' + rules().hotStages.join(' or ') + '.';
  } else if (areaPick && query.trim()) {
    box.textContent = 'No site in ' + areaName() + ' matches "' + query.trim() + '".';
  } else if (areaPick) {
    box.textContent = 'No site in ' + areaName() + '.';
  } else {
    box.textContent = 'No site matches "' + query.trim() + '".';
  }
  return box;
}
function renderList() {
  unsentBanner();
  if (!data.sites) return;
  if (banList) return renderBanList();
  if (ADMIN) return adminRender();
  var today = todayKey();
  renderedDay = today;
  $('who').textContent = data.rep;
  // His scoreboard (spec 015), or his target until it comes.
  repTop(today);
  $('draftBanner').hidden = !hasDraft();
  $('noStorage').hidden = storageWorks;

  var chase = 0, late = 0, hot = 0;
  data.sites.forEach((s) => {
    if (inChase(s, today)) { chase++; if (!s.followUp || s.followUp < today) late++; }
    if (isHot(s)) hot++;
  });
  setTab('chase', chase, late > 0);
  setTab('hot', hot, false);
  setTab('all', data.sites.length, false);
  $('searchBox').hidden = tab !== 'all';
  $('clearSearch').hidden = !query;
  renderAreas();

  var box = $('sites');
  box.textContent = '';
  if (!data.sites.length) {
    box.put(el('div', 'No sites yet. Tap + New Site to add your first one.', 'empty'));
    return;
  }
  // A save that didn't go through is never hidden: at the top of every tab.
  var failed = [];
  data.sites.forEach((s, i) => { if (isFailed(s)) failed.push({ s: s, i: i }); });
  var own = tabRows(tab, today);
  var rows = failed.concat(own.filter((r) => !isFailed(r.s)));
  var frag = document.createDocumentFragment(), closed = 0;
  rows.slice(0, shownCount).forEach((r) => {
    if (tab === 'all' && !closed && !isFailed(r.s) && !isOpenSite(r.s)) closed = frag.put(el('div', 'Closed', 'closed-h'));
    frag.put(cardFor(r.s, today));
  });
  if (!own.length) frag.put(emptyFor(tab, today));
  if (rows.length > shownCount) {
    var more = el('button', 'Show more', 'plain more');
    more.id = 'showMore';
    more.onclick = () => { shownCount += PAGE_SIZE; renderList(); };
    frag.put(more);
  }
  box.put(frag);
}
// The red banner's list (spec 015): the sites with a save that didn't go through.
function renderBanList() {
  var box = $('sites'), today = todayKey(), seen = {};
  // (every one went: the list as it was)
  if (!queue.some((e) => e.failed)) { banList = 0; back1(); return renderList(); }
  box.textContent = '';
  $('searchBox').hidden = $('areaRow').hidden = true;
  box.put(el('button', '‹ Back', 'plain')).onclick = () => { banList = 0; back1(); renderList(); };
  queue.forEach((e) => {
    var s = e.failed && !seen[e.card.id] && siteById(e.card.id);
    if (s) { seen[s.id] = 1; box.put(cardFor(s, today)); }
  });
}
function pickTab(name) {
  if (banList) { banList = 0; back1(); }
  if (tab !== name) { tab = name; shownCount = PAGE_SIZE; } renderList();
  scrollTo(0, 0);
}
function stageClass(stage) {
  if (stage === rules().lostStage) return ' lost';
  if (has(rules().closedStages, stage)) return ' won';
  return '';
}
