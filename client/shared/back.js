// ---- The phone's Back button (spec 015, S15-2) ----
// Each screen or question opened on top is one step in the phone's history (Apps Script's
// google.script.history; the link's code stays in the address). Every way back inside the app
// steps it back too, so his main list is always one Back from leaving. nav.d: steps open.
// nav.exp: the steps the app itself is going back to, [depth, when]: their pops are its own (a
// stale one, after 2 s, never swallows a real Back).
var nav = { d: 0, exp: [], phone: 0 };
function hist(f, d) { try { google.script.history[f]({ d: d }, { k: k }); } catch (e) {} }
function fwd() { hist('push', ++nav.d); }
// Back to n steps (0: his list). Not while the phone's own Back is being acted on (it moved already).
function navTo(n) {
  if (nav.phone || dead || nav.d <= n) return;
  nav.exp.push([n, Date.now()]);
  history.go(n - nav.d);
  nav.d = n;
}
function back1() { navTo(nav.d - 1); }
// The phone's Back: the screen or question on top closes, as its own Back / ✕ / Cancel would.
function phoneBack(e) {
  if (dead) return;
  var d = (e && e.state && e.state.d) || 0, t = Date.now(), i;
  nav.exp = nav.exp.filter((x) => t - x[1] < 2000);
  for (i = 0; i < nav.exp.length; i++) if (nav.exp[i][0] === d) return nav.exp.splice(i, 1);
  // A step left from before the page was opened again (its screens are gone): back past it.
  if (d > nav.d) { if (!nav.d) { nav.exp.push([0, t]); history.go(-d); } return; }
  if (d === nav.d) return;
  nav.d = d;
  nav.phone = 1;
  try {
    if (!$('snoozeSheet').hidden) closeSnooze();
    else if (confirmNoNumber) { confirmNoNumber = false; renderSave(); nav.phone = 0; fwd(); }
    else if (banList) { banList = 0; renderList(); }
    else if (!(ADMIN ? aBack() : repBack())) {
      if (screen === 'summary') $('sumBack').click();
      else if (screen !== 'list') $('cancel').click();
    }
  } finally {
    nav.phone = 0;
  }
  // Back on his list: nothing more to step back.
  if (screen === 'list' && !banList && $('snoozeSheet').hidden && !(ADMIN && A.drill)) navTo(0);
}
try { google.script.history.setChangeHandler(phoneBack); } catch (e) {}
// (this page, opened again where it was, starts on his list)
hist('replace', 0);
