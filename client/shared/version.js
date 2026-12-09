// ---- "New version — tap to reload" (spec 017 §8.2.7a): the salesman's pages only ----
// Once the sheet is on v2, every reply of Google's carries the page version it goes with (`appVersion`) and the web app's
// address. A page built with another version shows a bar with a link to the same address (his code in it) as soon as
// no save of his is still going (a save Google refused does not hold it back): the saves made on this page go first. The v18
// page (the one before) does more: once its queue is EMPTY and he is on his list, it reloads by itself, so an old tab can
// never linger on the old rules (M3 fix round 1). Not twice within a minute (no loop).
var newer = '';
function verStart() { hooks.reply = verSeen; hooks.queue = verBar; setInterval(verBar, 5000); }
function verSeen(r) {
  if (r && r.appVersion && r.appVersion !== APP_VERSION && r.appUrl) newer = r.appUrl;
  verBar();
}
// (a browser check may replace this)
function verReload(url) { try { top.location.href = url; } catch (e) { location.href = url; } }
function verBar() {
  var b = $('newVer');
  b.hidden = !newer || queue.some((e) => e.status !== 'failed' || !e.refused);
  if (!newer) return;
  b.href = newer + '?k=' + encodeURIComponent(k);
  if (APP_VERSION === '18' && !queue.length && screen === 'list' && !dead) {
    var last = Number((fetchStored('salesdiary.reload') || {}).at) || 0;
    if (Date.now() - last > 60000) { store('salesdiary.reload', { at: Date.now() }); verReload(b.href); }
  }
}
