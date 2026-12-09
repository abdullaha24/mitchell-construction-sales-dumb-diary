// ---- His scoreboard (spec 015, S15-16, S15-21): only his own numbers ----
// It comes with his list (repLoad, spec 017 M1); asked again (getScore) only after a win, an order or his first work of the day.
var SB = null, sbN = 0;
function getScore() {
  var n = ++sbN;
  gs((r) => { if (n === sbN && r && r.ok) { SB = r; redraw(); } }, () => {}).repScoreboard(k);
}
// Under his name: "December: Rs. 90,000 of 450,000 (20%)", a thin bar, "Worked 6 days in a row";
// his target as before until it comes.
function repTop(today) {
  var t = $('target'), g = data.target, b = SB && SB.month === today.slice(0, 7) && SB;
  var month = MONTH_NAMES[Number(today.slice(5, 7)) - 1], pct = b && b.target ? Math.floor(b.won * 100 / b.target) : 0;
  t.textContent = '';
  if (b) {
    t.put(el('div', month + ': ' + rs(b.won) + (b.target ? ' of ' + rs(b.target).slice(4) + ' (' + pct + '%)' : ' won')));
    if (b.target) t.put(el('div', '', 'meter')).put(el('i')).style.width = Math.min(pct, 100) + '%';
    if (b.streak > 1) t.put(el('div', 'Worked ' + b.streak + (b.plus ? '+' : '') + ' days in a row'));
  } else if (g && g.amount && g.month === today.slice(0, 7)) {
    t.put(document.createTextNode(month + ' target: '));
    t.put(el('span', rs(g.amount), 'nowrap'));
  }
  t.hidden = !t.firstChild;
}
