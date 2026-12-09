// ---- "New version — tap to reload" (spec 017 §8.2.7a): the salesman's pages only ----
// Once the sheet is on v2, every reply of Google's carries the page version it goes with (`appVersion`) and the web app's
// address. A page built with another version shows a bar with a link to the same address (his code in it) as soon as
// nothing of his is waiting to be saved: the saves made on this page go first.
var newer = '';
function verStart() { hooks.reply = verSeen; hooks.queue = verBar; }
function verSeen(r) {
  if (r && r.appVersion && r.appVersion !== APP_VERSION && r.appUrl) newer = r.appUrl;
  verBar();
}
function verBar() {
  var b = $('newVer');
  b.hidden = !newer || !!queue.length;
  if (newer) b.href = newer + '?k=' + encodeURIComponent(k);
}
