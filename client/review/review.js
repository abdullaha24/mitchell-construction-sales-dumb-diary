// ---- The Admin's laptop Review (spec 017 M5, §5.3): the Summary tab on a wide screen. Loaded only then (adminPageReviewCode),
// as one function that gets the page's own helpers through X (window.AX, built by client/admin2/core.js). Everything from
// the server goes on screen with textContent, never as HTML. The numbers are the server's (adminPageReview): nothing is counted here.
var A = X.A, el = X.el, $ = X.$, rs = X.rs, k = X.k;
var PERIODS = [['this-week', 'This week'], ['last-week', 'Last week'], ['this-month', 'This month'], ['last-month', 'Last month']];
var SRC = { pipeline: 'after a sample or quote', direct: 'straight to Won', repeat: 'repeat order' };
// V: what the page shows: the period, the scope, the reply of the server (V.d) and the sort of the scorecard.
// D: the drawer: its steps (D.st), what each loaded.
var V = { p: 'this-week', scope: 'team', d: null, busy: 0, bad: '', n: 0, sort: null, root: null };
var D = { open: 0, st: [], y: 0, n: 0, box: null, id: 0 };

function put(parent, node) { return parent.appendChild(node); }
function div(cls, text) { return el('div', text, cls); }
function repsOf(scope) {
  var r = V.d.reps;
  if (scope === 'team') return r.map((x) => x.rep);
  if (V.d.regions.indexOf(scope) >= 0) return r.filter((x) => x.region === scope).map((x) => x.rep);
  return [scope];
}
function scopeName(scope) { return scope === 'team' ? 'Team' : scope; }
function pc(n, d) { return d ? Math.round(n * 100 / d) + '%' : '—'; }
function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

// ---- Getting the numbers: the Review's reply and the phone Summary's (its WhatsApp text, and the site cards its lists open) ----
function load(quiet) {
  var n = ++V.n, p = V.p;
  V.busy = !quiet || !V.d; V.bad = '';
  X.getSum(p);
  X.gs((r) => {
    if (n !== V.n) return;
    V.busy = 0;
    if (r && r.ok) { V.d = r; } else V.bad = (r && r.message) || 'Something went wrong. Try again.';
    draw();
  }, (e) => {
    if (n !== V.n) return;
    V.busy = 0;
    e = X.readable(e);
    V.bad = /no signal/.test(e) ? "Couldn't get the review: no signal." : e;
    draw();
  }).adminPageReview(k, p);
  if (!quiet) draw();
}
function pickPeriod(p) { if (p === V.p) return; V.p = p; V.d = null; closeDrawer(); load(); }
function pickScope(s) { V.scope = s; closeDrawer(); draw(); }

// ---- Drawing the page ----
function draw() {
  var root = V.root, d = V.d;
  root.textContent = '';
  var head = put(root, div('rv-head'));
  var h = put(head, div());
  put(h, el('h2', 'Review · ' + (d ? d.name : PERIODS.filter((x) => x[0] === V.p)[0][1])));
  put(h, div('sub', d ? d.days + ' · Rs. logged, not invoiced' + (V.bad ? '' : ' · as of ' + d.at) : ''));
  var bar = put(root, div('rv-bar'));
  var seg = put(bar, div('rv-seg'));
  seg.setAttribute('role', 'group');
  PERIODS.forEach((x) => {
    var b = put(seg, el('button', x[1]));
    b.type = 'button';
    b.dataset.period = x[0];
    b.setAttribute('aria-pressed', V.p === x[0] ? 'true' : 'false');
    b.onclick = () => { pickPeriod(x[0]); };
  });
  if (d) scopeBar(bar, head);
  if (V.busy && !d) return void put(root, div('rv-msg', 'Getting the review…'));
  if (V.bad && !d) {
    put(root, div('rv-msg bad', V.bad));
    var again = put(root, el('button', 'Try again', 'plain'));
    again.id = 'rvRetry';
    again.onclick = () => { load(); };
    return;
  }
  if (!d) return;
  if (V.bad) put(root, div('rv-msg bad', V.bad + ' Showing the last numbers.'));
  var S = d.scopes[V.scope];
  kpis(root, S);
  if (S.target) goal(root, S.target);
  if (S.pace) pace(root, S.pace);
  scorecard(root);
  var cols = put(root, div('rv-cols'));
  funnel(cols, S);
  products(cols, S);
  lostReasons(cols, S);
}
function scopeBar(bar, head) {
  var d = V.d, pills = put(bar, div('rv-pills'));
  ['team'].concat(d.regions).forEach((s) => {
    var b = pill(scopeName(s), V.scope === s, () => { pickScope(s); });
    b.dataset.scope = s;
    put(pills, b);
  });
  var sel = put(pills, el('select'));
  sel.id = 'rvRep';
  sel.setAttribute('aria-label', 'One salesman');
  put(sel, el('option', 'Salesman')).value = '';
  d.reps.forEach((x) => { put(sel, el('option', x.rep + ' · ' + x.region)).value = x.rep; });
  var isRep = d.reps.some((x) => x.rep === V.scope);
  sel.value = isRep ? V.scope : '';
  sel.className = isRep ? 'on' : '';
  sel.onchange = () => { if (sel.value) pickScope(sel.value); };
  var at = d.reps.map((x) => x.rep).indexOf(V.scope), step = put(bar, div('rv-step'));
  var prev = at > 0 ? d.reps[at - 1].rep : '', next = at < 0 ? (V.scope === 'team' ? d.reps[0].rep : (d.reps.filter((x) => x.region === V.scope)[0] || {}).rep || '') : (d.reps[at + 1] || {}).rep || '';
  [['rvPrev', prev, '‹ ' + prev], ['rvNext', next, next + ' ›']].forEach((x) => {
    var b = put(step, el('button', x[1] ? x[2] : x[0] === 'rvPrev' ? '‹ Prev' : 'Next ›'));
    b.id = x[0];
    b.type = 'button';
    b.disabled = !x[1];
    b.onclick = () => { pickScope(x[1]); };
  });
  var share = put(head, div('rv-share')), text = shareText();
  var wa = put(share, el('a', 'Share on WhatsApp', 'wa'));
  wa.id = 'rvWa';
  wa.target = '_blank';
  wa.rel = 'noopener';
  if (text) wa.href = 'https://wa.me/?text=' + encodeURIComponent(text); else wa.setAttribute('aria-disabled', 'true');
  var copy = put(share, el('button', 'Copy'));
  copy.id = 'rvCopy';
  copy.type = 'button';
  copy.disabled = !text;
  copy.onclick = () => { copyText(text); };
}
// the existing summary's own WhatsApp text for this period and scope (the monospace block, as the phone sends it)
function shareText() {
  var r = X.sum.got[V.p], s = V.scope;
  if (!r) return '';
  var v = s === 'team' ? r : (V.d.regions.indexOf(s) >= 0 ? (r.regions || []).filter((x) => x.reg === s) : (r.salesmen || []).filter((x) => x.rep === s))[0];
  return (v && v.text) || '';
}
function copyText(text) {
  function byHand() {
    var t = el('textarea');
    t.value = text;
    put(document.body, t);
    t.select();
    var ok = 0;
    try { ok = document.execCommand('copy'); } catch (e) {}
    t.remove();
    X.toast(ok ? 'Copied' : "Couldn't copy: select the text in the summary instead.", !ok);
  }
  try { navigator.clipboard.writeText(text).then(() => { X.toast('Copied'); }, byHand); } catch (e) { byHand(); }
}
function pill(text, on, tap) {
  var b = el('button', text, 'pill');
  b.type = 'button';
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
  b.onclick = tap;
  return b;
}

// ---- The six numbers, each with its move since the period before ----
function delta(dl, bad, small) {
  if (!dl || dl.k === 'same') return el('span', small ? '' : 'no change', 'rv-d');
  var up = dl.k === 'up', n = dl.k === 'new';
  // for Lost (bad) more is red and fewer is green, "new" included
  var good = n ? !bad : (bad ? !up : up);
  var s = el('span', n ? 'new' : (up ? '▲ ' : '▼ ') + dl.p + '%', 'rv-d ' + (n ? 'new ' : '') + (good ? 'up' : 'down') + (small ? ' sm' : ''));
  s.title = n ? 'Nothing in ' + V.d.vs : (up ? 'Up ' : 'Down ') + dl.p + '% on ' + V.d.vs;
  return s;
}
function kpis(root, S) {
  var k = S.kpi, dl = S.delta, box = put(root, div('rv-kpis'));
  [['worked', 'Worked', k.worked, '', '', 'Sites worked', 'worked'],
    ['created', 'New sites', k.created, '', '', 'New sites', 'made'],
    ['samples', 'Samples', k.samples, '', '', 'Samples', 'samples'],
    ['quotes', 'Quoted', k.quotes, k.quotes ? rs(k.quoteRs) : '', 'quoteRs', 'Quoted', 'quoted'],
    ['won', 'Won', k.won, k.wonRs ? rs(k.wonRs) : '', 'wonRs', 'Won', 'won'],
    ['lost', 'Lost', k.lost, '', '', 'Lost', 'lost']].forEach((x) => {
    var t = put(box, el('button', undefined, 'rv-tile ' + (x[0] === 'won' ? 'won' : x[0] === 'lost' ? 'lost' : '')));
    t.type = 'button';
    t.dataset.kpi = x[0];
    put(t, div('rv-cap', x[1]));
    var big = put(t, div('rv-big'));
    put(big, el('b', String(x[2])));
    put(big, delta(dl[x[0]], x[0] === 'lost'));
    var s = put(t, div('rs', x[3]));
    if (x[4] && x[3]) put(s, delta(dl[x[4]], false, true));
    t.onclick = () => { openList(x[6]); };
  });
  put(root, div('rv-vs', 'Against ' + V.d.vs + '. Tap a number to see its sites.'));
}
function goal(root, g) {
  var box = put(root, div('rv-goal'));
  box.id = 'rvGoal';
  if (g.none) return void put(box, el('span', 'No target for ' + V.d.name.replace(/ so far$/, '') + ' in this scope.'));
  put(box, el('b', 'Target ' + g.pct + '%'));
  put(put(box, div('rv-meter')), el('i')).style.width = Math.min(g.pct, 100) + '%';
  put(box, el('span', 'Won ' + rs(g.won) + ' of ' + rs(g.of) + ' · logged, not invoiced'));
}
// This month's pace (owner 2026-12-10): won so far against the monthly target spread over its working days up to today.
function pace(root, g) {
  var box = put(root, div('rv-goal'));
  box.id = 'rvPace';
  if (g.none) return void put(box, el('span', 'No ' + g.name + ' target in this scope, so no pace.'));
  put(box, el('b', g.name + ' pace ' + g.pct + '%'));
  put(put(box, div('rv-meter')), el('i')).style.width = Math.min(g.pct, 100) + '%';
  put(box, el('span', 'Won ' + rs(g.won) + ' of ' + rs(g.expected) + ' expected by today · ' + g.done + ' of ' + g.all + ' working days · target ' + rs(g.target)));
}

// ---- The scorecard: sortable, a region's subtotal over its salesmen ----
var COLS = [['name', 'Salesman', 0], ['days', 'Days worked', 'worked'], ['worked', 'Sites worked', 'worked'], ['pipe', 'Pipe %', 'won:pipeline'], ['quotes', 'Quotes', 'quoted'],
  ['wonRs', 'Won Rs.', 'won'], ['tgt', 'Target %', 'won'], ['zombies', 'Zombies', 'zombies'], ['snoozes', 'Snoozes / updates', 'snoozed']];
function sortValue(r, key) { var v = key === 'tgt' && !V.d.month ? r.pace : r[key]; return key === 'name' ? r.name : v === null || v === undefined ? -1 : v; }
function scorecard(root) {
  var card = put(root, div('rv-card')), rows = V.d.rows;
  var h = put(card, el('h3', 'Salesmen'));
  put(h, el('small', V.d.month ? 'Tap a column heading to sort · tap a number to see its sites' : 'Tap a column heading to sort · Pace % is this month so far against its target'));
  var tb = put(card, el('table', undefined, 'rv-tbl'));
  tb.id = 'rvTable';
  var hr = put(put(tb, el('thead')), el('tr'));
  COLS.forEach((c) => {
    var th = put(hr, el('th', (c[0] === 'tgt' && !V.d.month ? 'Pace %' : c[1]) + (V.sort && V.sort.key === c[0] ? (V.sort.dir > 0 ? ' ▲' : ' ▼') : '')));
    th.dataset.col = c[0];
    if (V.sort && V.sort.key === c[0]) th.setAttribute('aria-sort', V.sort.dir > 0 ? 'ascending' : 'descending');
    th.onclick = () => {
      V.sort = V.sort && V.sort.key === c[0] ? { key: c[0], dir: -V.sort.dir } : { key: c[0], dir: c[0] === 'name' ? 1 : -1 };
      draw();
    };
  });
  var body = put(tb, el('tbody'));
  function line(r) {
    var tr = put(body, el('tr', undefined, r.kind));
    tr.dataset.row = r.name;
    var nm = put(tr, el('td', r.name, r.kind === 'team' ? '' : 'nm'));
    if (r.kind !== 'team') nm.onclick = () => { pickScope(r.name); };
    var scope = r.kind === 'team' ? 'team' : r.name;
    [['days', r.kind === 'rep' ? r.days : '—'], ['worked', r.worked], ['pipe', r.pipe == null ? '—' : r.pipe + '%'], ['quotes', r.quotes], ['wonRs', r.wonRs ? rs(r.wonRs) : '0'],
      ['tgt', (V.d.month ? r.tgt : r.pace) == null ? '—' : (V.d.month ? r.tgt : r.pace) + '%'], ['zombies', r.zombies], ['snoozes', r.snoozes + ' / ' + r.real]].forEach((c, i) => {
      var td = put(tr, el('td', String(c[1])));
      td.dataset.col = c[0];
      var kind = COLS[i + 1][2];
      if (c[1] === '—' || c[1] === 0 || c[1] === '0') td.className = 'none';
      if (c[0] === 'zombies' && r.zombies) td.className = 'bad';
      if (c[0] === 'snoozes' && r.snoozes > r.real) td.className = 'snz';
      td.className += ' hit';
      td.onclick = () => { openList(kind.split(':')[0], kind.split(':')[1], scope); };
    });
  }
  function group(list) {
    var l = list.slice();
    if (V.sort) l.sort((a, b) => { var x = sortValue(a, V.sort.key), y = sortValue(b, V.sort.key); return (x < y ? -1 : x > y ? 1 : 0) * V.sort.dir; });
    return l;
  }
  V.d.regions.forEach((region) => {
    line(rows.filter((r) => r.kind === 'region' && r.name === region)[0]);
    group(rows.filter((r) => r.kind === 'rep' && r.region === region)).forEach(line);
  });
  line(rows.filter((r) => r.kind === 'team')[0]);
}
// ---- Funnel, product mix, lost reasons ----
function funnel(cols, S) {
  var f = S.funnel, card = put(cols, div('rv-card'));
  put(card, el('h3', 'Conversion funnel'));
  var list = put(card, div('rv-list'));
  var steps = [['New leads', f.leads, 'made', 0], ['→ Samples', f.samples, 'samples', 0], ['→ Quoted', f.quoted, 'quoted', 0], ['→ Won (pipeline)', f.pipe.n, 'won:pipeline', f.pipe.rs]];
  steps.forEach((x, i) => {
    var r = put(list, el('button', undefined, 'rv-row step'));
    r.type = 'button';
    r.dataset.step = x[2];
    put(r, el('span', x[0], 't'));
    put(r, el('span', x[1] + '  ·  ' + (i ? pc(x[1], f.leads) : f.leads ? '100%' : '—') + (x[3] ? '  ·  ' + rs(x[3]) : ''), 'r'));
    var bar = put(r, div('bar'));
    put(bar, el('i')).style.width = (f.leads ? Math.min(100, Math.round(x[1] * 100 / f.leads)) : 0) + '%';
    r.onclick = () => { openList(x[2].split(':')[0], x[2].split(':')[1]); };
  });
  var more = f.direct.n + f.repeat.n, plus = put(list, el('button', undefined, 'rv-row plus'));
  plus.type = 'button';
  plus.dataset.step = 'direct';
  put(plus, el('span', '+ ' + more + ' direct / repeat order' + (more === 1 ? '' : 's'), 't'));
  put(plus, el('span', rs(f.direct.rs + f.repeat.rs), 'r'));
  put(plus, el('span', f.direct.n + ' straight to Won · ' + f.repeat.n + ' repeat', 's'));
  plus.onclick = () => { openList('won', 'direct'); };
  put(card, div('rv-foot', 'Counted in the period, not followed one by one: a sample can come from a lead of an earlier week.'));
}
function products(cols, S) {
  var card = put(cols, div('rv-card'));
  var h = put(card, el('h3', 'Product mix'));
  put(h, el('small', 'Won Rs. · open quotes'));
  card.id = 'rvProducts';
  var list = put(card, div('rv-list')), max = 0;
  S.products.forEach((p) => { if (p.rs > max) max = p.rs; });
  if (!S.products.length) put(list, div('rv-empty', 'No orders and no open quotes.'));
  S.products.forEach((p) => {
    var r = put(list, el('button', undefined, 'rv-row'));
    r.type = 'button';
    r.dataset.product = p.name;
    put(r, el('span', p.name, 't'));
    put(r, el('span', p.n ? rs(p.rs) + '  ·  ' + plural(p.n, 'order', 'orders') : '—', 'r'));
    put(r, el('span', p.qn ? 'Open quotes ' + rs(p.qrs) + ' · ' + plural(p.qn, 'site', 'sites') : 'No open quote', 's'));
    put(put(r, div('bar')), el('i')).style.width = (max ? Math.round(p.rs * 100 / max) : 0) + '%';
    r.onclick = () => { openList('product', p.name); };
  });
  put(card, div('rv-foot', 'Orders with several products show under each.'));
}
function lostReasons(cols, S) {
  var card = put(cols, div('rv-card'));
  var h = put(card, el('h3', 'Lost reasons'));
  put(h, el('small', 'sites · quoted Rs. lost'));
  card.id = 'rvLost';
  var list = put(card, div('rv-list'));
  if (!S.lost.length) put(list, div('rv-empty', 'Nothing lost in this period.'));
  S.lost.forEach((l) => {
    var r = put(list, el('button', undefined, 'rv-row'));
    r.type = 'button';
    r.dataset.reason = l.reason;
    put(r, el('span', l.reason, 't'));
    put(r, el('span', String(l.n), 'r'));
    put(r, el('span', l.rs ? 'Quoted ' + rs(l.rs) + ' lost' : 'No Rs. quoted', 's'));
    r.onclick = () => { openList('lost', l.reason); };
  });
}

// ---- The drawer ----
function ensureDrawer() {
  if (D.box) return;
  var d = el('aside', undefined, 'rv-drawer');
  d.id = 'rvDrawer';
  d.setAttribute('role', 'dialog');
  d.setAttribute('aria-label', 'Details');
  var head = put(d, div('rv-dh'));
  var back = put(head, el('button', '‹'));
  back.id = 'rvDBack';
  back.type = 'button';
  back.setAttribute('aria-label', 'Back');
  back.onclick = drawerBack;
  put(head, div('ttl')).id = 'rvDTitle';
  var x = put(head, el('button', '✕'));
  x.id = 'rvDClose';
  x.type = 'button';
  x.setAttribute('aria-label', 'Close');
  x.onclick = () => { closeDrawer(); };
  put(d, div('rv-db')).id = 'rvDBody';
  put($('reviewView'), d);
  D.box = d;
}
// opens the drawer on a first step, or goes one further in it
function push(step) {
  ensureDrawer();
  if (!D.open) {
    D.open = 1;
    D.st = [];
    X.fwd();
    D.box.classList.add('open');
    D.y = scrollY;
  }
  D.st.push(step);
  drawStep();
}
function drawerBack() {
  if (D.st.length > 1) { D.st.pop(); drawStep(); } else closeDrawer();
}
function closeDrawer() {
  if (!D.open) return;
  D.open = 0;
  D.n++;
  D.box.classList.remove('open');
  X.back1();
}
// the phone's Back and Esc: the drawer closes first
function backKey() { if (D.open) { closeDrawer(); return true; } return false; }
function drawStep() {
  var s = D.st[D.st.length - 1], body = $('rvDBody');
  D.n++;
  $('rvDBack').hidden = D.st.length < 2;
  $('rvDTitle').textContent = s.title || '';
  body.textContent = '';
  body.scrollTop = 0;
  s.draw(body, D.n);
}
function needIndex(then) {
  if (A.idx) return then();
  var body = $('rvDBody'), n = D.n;
  body.textContent = '';
  put(body, div('rv-msg', A.idxBad || "Getting everyone's sites…"));
  X.aIndexLoad(() => { if (n === D.n) drawStep(); });
}

// ---- Lists a number opens ----
function siteLine(id, rep, right, sub, extra) {
  var s = V.d.sites[id] || [], rec = id && siteRec(id);
  var name = (rec && rec.name) || s[0] || extra || id || '(no name)';
  return { id: id, top: name, sub: [rep, sub].filter(Boolean).join(' · '), right: right || '', stage: (rec && rec.stage) || s[1] || '' };
}
function uniq(list) {
  var seen = {};
  return list.filter((x) => { var key = x[0] || x.join('|'); if (seen[key]) return false; seen[key] = 1; return true; });
}
function categoriesOf(products) { var l = products.split(' | ').filter(Boolean); return l.length ? l : ['Not tagged']; }
function orderLine(o) {
  var party = A.idx && X.aPartyOf(o[1]), sit = o[2] && siteRec(o[2]), site = V.d.sites[o[2]];
  var who = (party && party.name) || (sit && sit.name) || (site && site[0]) || 'Customer';
  return { party: o[1], id: o[2], top: who, sub: [o[3], X.shortDay(o[6]), SRC[o[7]] || o[7], o[8]].filter(Boolean).join(' · '), right: rs(o[4]) + (o[5] ? ' ' + o[5] : '') };
}
// kind: what was tapped; arg: a product, a reason, a source
function openList(kind, arg, scope) {
  var L = V.d.lists, reps = repsOf(scope || V.scope), ok = (x) => reps.indexOf(x[1]) >= 0, who = scopeName(scope || V.scope), rows = [], title = '', note = '';
  var t = (x) => x.filter(ok);
  if (kind === 'worked') { title = 'Sites worked'; rows = uniq(t(L.worked)).map((x) => siteLine(x[0], x[1], '', '')); }
  else if (kind === 'made') { title = 'New sites'; rows = uniq(t(L.made)).map((x) => siteLine(x[0], x[1], '', '')); }
  else if (kind === 'samples') { title = 'Samples'; rows = uniq(t(L.samples)).map((x) => siteLine(x[0], x[1], '', '')); }
  else if (kind === 'quoted') {
    title = 'Quoted';
    rows = t(L.quoted).map((x) => siteLine(x[0], x[1], rs(x[2]), '')).sort((a, b) => num(b.right) - num(a.right));
  } else if (kind === 'won') {
    title = arg === 'pipeline' ? 'Won after a sample or quote' : arg === 'direct' ? 'Straight to Won, and repeat orders' : 'Won';
    var won = t(L.won).filter((x) => !arg || x[4] === arg || (arg === 'direct' && x[4] === 'direct'));
    rows = won.map((x) => siteLine(x[0], x[1], rs(x[2]) + (x[3] ? ' ' + x[3] : ''), SRC[x[4]] || x[4], x[5]));
    if (!arg || arg === 'direct') rows = rows.concat(t(L.repeats).map((x) => siteLine(x[0], x[1], rs(x[2]) + (x[3] ? ' ' + x[3] : ''), 'repeat order · ' + X.shortDay(x[4]), x[5])));
    rows.sort((a, b) => num(b.right) - num(a.right));
    if (!arg) note = 'Each site won once; repeat orders after them.';
  } else if (kind === 'lost') {
    title = 'Lost' + (arg ? ' · ' + arg : '');
    rows = t(L.lost).filter((x) => !arg || x[3] === arg).map((x) => siteLine(x[0], x[1], x[2] ? rs(x[2]) : '', x[3], x[4])).sort((a, b) => num(b.right) - num(a.right));
  } else if (kind === 'zombies') {
    title = 'Zombies';
    rows = t(L.zombies).map((x) => siteLine(x[0], x[1], 'Pushed ' + x[2] + '×', x[4], x[3]));
  } else if (kind === 'snoozed') {
    title = 'Snoozed sites';
    rows = t(L.snoozed).map((x) => siteLine(x[0], x[1], x[2] > 1 ? x[2] + ' times' : '', ''));
  } else if (kind === 'product') {
    title = arg;
    rows = t(L.orders.map((o) => [o[0], o[3]].concat(o))).filter((x) => categoriesOf(x[10]).indexOf(arg) >= 0).map((x) => orderLine(x.slice(2)));
    note = 'Orders with several products show under each.';
    return push({ title: who + ' · ' + title, draw: (body, n) => { listBody(body, n, rows, 'orders', note, productQuotes(arg, reps)); } });
  }
  push({ title: who + ' · ' + title, draw: (body, n) => { listBody(body, n, rows, 'sites', note); } });
}
function num(s) { return Number(String(s).replace(/\D/g, '').slice(0, 12)) || 0; }
// open Rate Quoted sites of a category (now), as the product row counts them
function productQuotes(cat, reps) {
  return function () {
    return A.idx ? A.idx.sites.map(liveSite).filter((s) => s.stage === 'Rate Quoted' && reps.indexOf(s.rep) >= 0 && (s.products && s.products.length ? s.products : ['Not tagged']).indexOf(cat) >= 0)
      .map((s) => siteLine(s.id, s.rep, s.value ? rs(s.value) : '', 'open quote')) : [];
  };
}
function listBody(body, n, rows, what, note, quotes) {
  body.textContent = '';
  put(body, div('rv-info', plural(rows.length, what === 'orders' ? 'order' : 'site', what === 'orders' ? 'orders' : 'sites') + (note ? ' · ' + note : '')));
  var box = put(body, div('rv-list'));
  box.style.marginTop = '10px';
  if (!rows.length) put(box, div('rv-empty', 'Nothing here.'));
  rows.forEach((r) => { put(box, rowNode(r)); });
  if (quotes) {
    put(body, div('rv-sub', 'Open quotes now'));
    var q = put(body, div('rv-list'));
    if (!A.idx) { put(q, div('rv-empty', "Getting everyone's sites…")); X.aIndexLoad(() => { if (n === D.n) drawStep(); }); } else {
      var list = quotes();
      if (!list.length) put(q, div('rv-empty', 'No open quote.'));
      list.forEach((r) => { put(q, rowNode(r)); });
    }
  }
}
function rowNode(r) {
  var node = el('button', undefined, 'rv-row' + (!r.id && !r.party ? ' off' : ''));
  node.type = 'button';
  put(node, el('span', r.top, 't'));
  put(node, el('span', r.right, 'r'));
  put(node, el('span', [r.stage, r.sub].filter(Boolean).join(' · '), 's'));
  if (r.id || r.party) node.onclick = () => { if (r.id) openSite(r.id); else openParty(r.party); };
  return node;
}

// ---- A site or a customer: facts, other sites and orders, the timeline (History), Edit ----
function liveSite(s) { return X.siteById(s.id) || s; }
function siteRec(id) {
  var s = X.siteById(id);
  if (s) return s;
  var l = A.idx && A.idx.sites.filter((x) => x.id === id)[0];
  return l || null;
}
function openSite(id) { push({ title: (siteRec(id) || {}).name || 'Site', draw: (body, n) => { needIndex(() => { siteBody(body, n, id); }); } }); }
function openParty(id) { push({ title: ((X.aPartyOf(id) || {}).name) || 'Customer', draw: (body, n) => { needIndex(() => { partyBody(body, n, id); }); } }); }
function leave(fn) { D.y = scrollY; fn(); }
function acts(body, list) {
  var row = put(body, div('rv-acts'));
  list.forEach((x) => {
    var b = put(row, el('button', x[0]));
    b.type = 'button';
    b.dataset.act = x[2] || '';
    b.onclick = x[1];
  });
}
function siteBody(body, n, id) {
  var s = siteRec(id), today = X.todayKey();
  body.textContent = '';
  if (!s) return void put(body, div('rv-msg', "This site isn't in the list any more."));
  $('rvDTitle').textContent = s.name;
  var open = X.isOpenSite(s), cold = X.coldDays(s, today), info = put(body, div('rv-info'));
  var line = (parts) => { var d = put(info, div()); parts.forEach((p, i) => { if (i) d.appendChild(document.createTextNode(' · ')); d.appendChild(p); }); d.style.marginTop = '3px'; };
  line([el('b', s.rep || ''), document.createTextNode(s.region || '')].filter((x) => x.textContent));
  line([el('b', s.stage), document.createTextNode(s.value ? rs(s.value) + (s.terms ? ' ' + s.terms : '') : 'no Rs. yet')]);
  var flags = [];
  if (s.push) flags.push(el('span', 'Pushed ' + s.push + (s.push === 1 ? ' time' : ' times'), s.push >= 3 ? 'warn' : ''));
  if (cold) flags.push(el('span', 'Going cold: ' + cold + ' days', 'cold'));
  if (open) flags.push(el('span', s.followUp ? (s.followUp < today ? 'Late: was ' : 'Follow-up ') + X.shortDay(s.followUp) : 'No follow-up date', s.followUp && s.followUp >= today ? '' : 'warn'));
  if (flags.length) line(flags);
  var who = [s.contactName, X.showPhone(s.phone)].filter(Boolean).join(' · ');
  if (who) line([document.createTextNode(who)]);
  var party = s.party && X.aPartyOf(s.party);
  acts(body, [['Edit details', () => { leave(() => { X.aEditSite(id); }); }, 'edit'],
    ['Open site screen', () => { leave(() => { X.showSite(id); }); }, 'open']].concat(party ? [['Customer: ' + party.name + ' ›', () => { openParty(s.party); }, 'party']] : []));
  timeline(body, n, 'site', id);
  if (s.party) related(body, s.party, id);
}
function partyBody(body, n, id) {
  var p = X.aPartyOf(id);
  body.textContent = '';
  if (!p) return void put(body, div('rv-msg', "This customer isn't in the list any more."));
  $('rvDTitle').textContent = p.name;
  var info = put(body, div('rv-info'));
  [[p.rep + (p.region ? ' · ' + p.region : ''), 1], [[p.buyerType, p.area].filter(Boolean).join(' · ')], [[p.contactName, X.showPhone(p.phone)].filter(Boolean).join(' · ') || 'No number yet']].forEach((x) => {
    if (!x[0]) return;
    var d = put(info, div());
    d.style.marginTop = '3px';
    put(d, x[1] ? el('b', x[0]) : document.createTextNode(x[0]));
  });
  acts(body, [['Edit customer', () => { leave(() => { X.aEditParty(id); }); }, 'editParty']]);
  timeline(body, n, 'party', id);
  related(body, id, '');
}
function related(body, partyId, skip) {
  var sites = A.idx.sites.filter((s) => s.party === partyId && s.id !== skip).map(liveSite);
  var orders = A.idx.orders.filter((o) => o.party === partyId).sort((a, b) => (b.day < a.day ? -1 : b.day > a.day ? 1 : 0));
  put(body, div('rv-sub', (skip ? 'Other sites of this customer · ' : 'Sites · ') + sites.length));
  var l = put(body, div('rv-list'));
  if (!sites.length) put(l, div('rv-empty', 'None.'));
  sites.forEach((s) => { put(l, rowNode({ id: s.id, top: s.name, stage: s.stage, sub: s.rep, right: s.value && /Won|Quoted/.test(s.stage) ? rs(s.value) : '' })); });
  var total = 0, count = 0;
  orders.forEach((o) => { if (o.status === 'ok') { count++; total += o.value; } });
  put(body, div('rv-sub', 'Orders · ' + count + (total ? ' · ' + rs(total) : '')));
  var ol = put(body, div('rv-list'));
  if (!orders.length) put(ol, div('rv-empty', 'No order yet.'));
  orders.forEach((o) => {
    var node = rowNode({ id: o.site, top: rs(o.value) + (o.terms ? ' ' + o.terms : '') + ' · ' + X.shortDay(o.day), right: '', stage: '',
      sub: [SRC[o.source] || o.source, o.products, o.status === 'cancelled' ? 'Cancelled' : o.status === 'ok' ? '' : 'Undone'].filter(Boolean).join(' · ') });
    put(ol, node);
  });
}
// the timeline: everyone's rows, newest first (adminPageSiteHistory / adminPagePartyHistory), 15 a page
function timeline(body, n, kind, id) {
  put(body, div('rv-sub', 'Timeline'));
  var box = put(body, div()), msg = put(body, div('rv-info')), more = put(body, el('button', 'More', 'plain'));
  more.type = 'button';
  more.style.margin = '8px 14px';
  more.hidden = true;
  box.id = 'rvTimeline';
  function get(next) {
    msg.textContent = 'Getting the history…';
    more.hidden = true;
    X.gs((r) => {
      if (n !== D.n) return;
      if (r && r.ok) {
        r.rows.forEach((x) => { put(box, div('rv-tl', x.t)); });
        msg.textContent = box.childNodes.length ? '' : 'Nothing yet.';
        more.hidden = !r.more;
        more.onclick = () => { get(r.next); };
      } else msg.textContent = (r && r.message) || 'Something went wrong. Try again.';
    }, (e) => { if (n === D.n) msg.textContent = X.readable(e); })[kind === 'site' ? 'adminPageSiteHistory' : 'adminPagePartyHistory'](k, id, next || undefined);
  }
  get('');
}

// ---- Page: showing, refreshing, coming back from a form ----
function show() {
  V.root = $('rvRoot');
  V.root.className = '';
  [].forEach.call(document.querySelectorAll('#adminTabs .tab'), (b) => { b.setAttribute('aria-selected', b.id === 'atab-sum' ? 'true' : 'false'); });
  if (!V.d) load(); else { draw(); load(true); }
  // the lists of a drawer open on the index of everyone's sites: ask for it quietly
  if (!A.idx) X.aIndexLoad(() => { if (D.open) drawStep(); });
  scrollTo(0, 0);
}
// back from a form or the site screen opened from the drawer: the page where it was, the drawer on the record as it is now
function restore() {
  V.root = $('rvRoot');
  [].forEach.call(document.querySelectorAll('#adminTabs .tab'), (b) => { b.setAttribute('aria-selected', b.id === 'atab-sum' ? 'true' : 'false'); });
  draw();
  if (D.open) drawStep();
  scrollTo(0, D.y);
}
function hide() { if (D.open) { D.open = 0; D.n++; D.box.classList.remove('open'); } }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && D.open && X.screen() === 'review') { closeDrawer(); } });
A.rv = { show: show, restore: restore, hide: hide, back: backKey, refresh: () => { if (X.screen() === 'review') load(true); }, view: V };
var s = document.createElement('style');
s.textContent = '@@CSS@@';
document.head.appendChild(s);
