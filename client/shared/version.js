// ---- "New version — tap to reload" (spec 017 §8.2.7a): the salesman's pages and the v17 Admin's page ----
// Once the sheet is on v2, every reply of Google's carries the page version it goes with (`appVersion`) and the web app's
// address. A page built with another version shows a bar with a link to the same address (his code in it) as soon as
// no save of his is still going (a save Google refused does not hold it back): the saves made on this page go first.
// ONLY a tap reloads: the app runs in a frame of Google's page, and top navigation without a tap is blocked there (fix round 2).
var newer = '', known = '';
function verStart() { hooks.reply = verSeen; hooks.queue = verBar; }
function verSeen(r) {
  if (r && r.appUrl) known = r.appUrl;
  if (r && r.appVersion && r.appVersion !== APP_VERSION && r.appUrl) newer = r.appUrl;
  verBar();
}
function verBar() {
  var b = $('newVer');
  b.hidden = !newer || queue.some((e) => e.status !== 'failed' || !e.refused);
  if (newer) b.href = newer + '?k=' + encodeURIComponent(k);
}
