// ---- Wiring (spec 017 M3): run once from repStart (summary.js's last lines call it) ----
var SAVES = { order: saveOrderForm, site: saveSiteForm, party: saveEditParty, details: saveEditDetails, fix: saveFixForm };
function wire() {
  owesLoads = true;
  hooks.reapply = reapplyLogged;
  hooks.x = applyX;
  hooks.wait = waitsForParty;
  hooks.removed = creatorGone;
  hooks.landed = landedEntry;
  var bar = hooks.queue;
  hooks.queue = () => { if (bar) bar(); sweepSoon(); };
  hooks.changedParty = changedParty;
  hooks.changedSite = changedSite;
  hooks.retry = retryEntry;
  hooks.redraw = redrawOther;
  $('addOrder').onclick = () => { if (data.sites) openOrder(); };
  $('addSite').onclick = () => { if (data.sites) openSiteForm(); };
  ['chase', 'hot', 'parties', 'orders'].forEach((name) => { $('tab-' + name).onclick = () => { pickTab(name); }; });
  $('search').oninput = (e) => {
    query = e.target.value; shownCount = PAGE_SIZE;
    clearTimeout(renderList.timer);
    // one redraw once he pauses, not per letter
    renderList.timer = setTimeout(renderList, 120);
  };
  $('clearSearch').onclick = () => { query = ''; $('search').value = ''; shownCount = PAGE_SIZE; renderList(); $('search').focus(); };
  $('snoozeCancel').onclick = $('snoozeBack').onclick = closeSnooze;
  $('fBack').onclick = fBack;
  $('fSave').onclick = () => { if (F) SAVES[F.kind](); };
  $('histBack').onclick = goBack;
  $('histMore').onclick = getHist;
}
