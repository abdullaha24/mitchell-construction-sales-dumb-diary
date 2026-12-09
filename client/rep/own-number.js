// ---- His own number on another of his sites (spec 015, S15-11): Open buttons, one question ----
// Matched on the phone against his own list (main or earlier contacts), so it works without signal.
function repDupes(phone) {
  var p = tidyPhone(phone);
  return !p || mode.kind !== 'new' ? [] : data.sites.filter((s) => {
    return (!retrying || s.id !== retrying.card.id) && (s.phone === p || (s.earlier || []).some((e) => e.phone === p));
  }).slice(0, 3);
}
function repDupeButtons() {
  var box = $('dupes'), list = repDupes(form.phone);
  box.textContent = '';
  if (list.length) box.put(el('div', 'You already have this number:', 'note warn'));
  list.forEach((s) => { box.put(el('button', 'Open ' + s.name, 'plain')).onclick = () => { openDupe(s.id); }; });
}
// Keeps the New Site draft: Back (or Save) on the site returns to it.
function openDupe(id, same) {
  fromNew = retrying || 1;
  showSite(id, null, same);
}
function repAskDupe() {
  var s = repDupes(form.phone)[0];
  ask('You already have this number on ' + s.name + '. Add a second site anyway?', [
    ['Yes, add it', () => { form.dupOk = 1; saveForm(); }], ['Open ' + s.name, () => { openDupe(s.id, 1); }, 1]]);
}
