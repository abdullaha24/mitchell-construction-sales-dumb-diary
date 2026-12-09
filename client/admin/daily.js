// ---- Daily message (spec 012): one region's day as WhatsApp text, built on the server. One trip
// brings all three regions of a day, so the pills switch with no trip. The server decides the days:
// opening asks for '' (the last working day), ‹ › go to the reply's prev / next. Every ask has a
// number and only the latest one's reply or failure is acted on; a newer tap (or a kept day shown)
// makes older ones void. Each past day's reply is kept (DM.got); today's is "so far" and never
// kept. The screen shows DM.shown and changes only when a reply comes: a day that can't be fetched
// leaves him on the day he had, with Try again for the day he asked for. Only a "(so far)" text
// goes stale: after midnight it is asked again for that same day (Copy / Share held back until it
// comes). The text shows exactly as it will paste. ----
var DM = { shown: null, got: {}, def: {}, n: 0, busy: false, ask: '', bad: '', reg: '' };
function aDailyView() {
  var r = DM.shown;
  return r && r.regions.filter((x) => x.region === DM.reg)[0];
}
// The button: the day it opens on (known for today's date: at once).
function aDailyOpen() {
  fwd();
  showOnly('daily');
  var r = DM.def.at === todayKey() && DM.got[DM.def.day];
  if (r) return aDailyShow(r);
  DM.shown = null;
  aDailyGet('');
}
function aDailyShow(r) {
  DM.n++; DM.busy = false; DM.bad = ''; DM.shown = r;
  aDailyDraw();
}
function aDailyGo(day) {
  if (DM.got[day]) aDailyShow(DM.got[day]); else aDailyGet(day);
}
// A "(so far)" text from before midnight: ask again for that day (unless an ask is on its way).
function aDailyStale() {
  var r = DM.shown;
  if (screen !== 'daily' || !r || r.next || r.day === todayKey()) return false;
  if (!DM.busy) aDailyGet(r.day);
  return true;
}
function aDailyFail(bad) {
  DM.busy = false; DM.bad = bad;
  aDailyDraw();
}
function aDailyGet(day) {
  var n = ++DM.n, at = todayKey();
  DM.busy = true; DM.bad = ''; DM.ask = day;
  gs((r) => {
    var ok = r && r.ok && (!day || r.day === day);
    if (ok && r.next) DM.got[r.day] = r;
    if (ok && !day) DM.def = { at: at, day: r.day };
    if (n !== DM.n) return;
    if (!ok) return aDailyFail('Something went wrong. Try again.');
    DM.busy = false; DM.shown = r;
    aDailyDraw();
  }, (e) => {
    if (n !== DM.n) return;
    e = readable(e);
    aDailyFail(!/no signal/.test(e) ? e : day && DM.shown ? "Couldn't get " + shortDay(day) + ': no signal.'
      : "Couldn't get the message: no signal. Try again.");
  }).adminPageDaily(k, day);
  aDailyDraw();
}
function aDailyDraw() {
  if (screen !== 'daily') return;
  var r = DM.shown, day = r ? r.day : '', regions = aRegions(), m = $('dailyMsg');
  [['dailyPrev', r && r.prev], ['dailyNext', r && r.next]].forEach((x, i) => {
    var b = $(x[0]), to = x[1];
    b.style.visibility = to ? '' : 'hidden';
    b.textContent = to ? (i ? '' : '‹ ') + aDayName(to) + ' ' + Number(to.slice(8)) + (i ? ' ›' : '') : '';
    b.onclick = () => { aDailyGo(to); };
  });
  $('dailyDay').textContent = day ? shortDay(day) + (r.next ? '' : ' (so far)') : '';
  // the pill he used last
  if (!DM.reg) DM.reg = (fetchStored('salesdiary.daily') || {}).r;
  if (!has(regions, DM.reg)) DM.reg = regions[0];
  var row = $('dailyRegions');
  row.textContent = '';
  regions.forEach((reg) => {
    row.put(pill(reg, reg === DM.reg, () => { DM.reg = reg; store('salesdiary.daily', { r: reg }); aDailyDraw(); aDailyStale(); }))
      .id = 'daily-' + reg;
  });
  m.textContent = DM.busy ? 'Getting the message…' : DM.bad;
  m.hidden = !m.textContent;
  $('dailyRetry').hidden = !DM.bad || DM.busy;
  var v = aDailyView();
  $('dailyText').hidden = $('sumShare').hidden = !v;
  $('sumHold').hidden = $('sumCopy').hidden = true;
  if (!v) return;
  $('dailyText').textContent = v.text;
  $('sumWa').href = 'https://wa.me/?text=' + encodeURIComponent(v.text);
}
