// ---- History (spec 015, S15-8, S15-9; ADR-0015): fetched on tap, 10 at a time, newest first ----
// Only the latest ask counts.
var HS = { n: 0 };
function openHistory() {
  var s = siteById(openId);
  HS = { id: s.id, n: HS.n + 1, rows: [], bad: /^new-/.test(s.id) ? 'Not saved yet.' : '' };
  fwd();
  showOnly('hist');
  $('histTitle').textContent = s.name;
  if (HS.bad) drawHist(); else getHist();
}
function getHist() {
  var n = ++HS.n;
  function done(r, bad) { if (n === HS.n) { HS.busy = 0; HS.bad = bad; if (r) { HS.rows = HS.rows.concat(r.rows); HS.more = r.more; HS.next = r.next; } drawHist(); } }
  HS.busy = 1; HS.bad = '';
  drawHist();
  gs((r) => { done(r && r.ok && r, r && r.ok ? '' : 'Something went wrong. Try again.'); }, (e) => { e = readable(e); done(0, /no signal/.test(e) ? 'No signal. Try again.' : e); })
    .repSiteHistory(k, HS.id, HS.next);
}
function drawHist() {
  var box = $('histList'), retry = HS.bad && !/^Not saved/.test(HS.bad);
  box.textContent = '';
  HS.rows.forEach((x) => box.put(el('div', x.t)));
  $('histMsg').textContent = HS.busy ? 'Loading history…' : HS.bad || (HS.rows.length ? '' : 'Nothing yet.');
  $('histMore').textContent = retry ? 'Try again' : 'More';
  $('histMore').hidden = HS.busy || !(retry || HS.more);
}
