// ---- Drafts kept on the phone until saved (specs 003-005, no signal) ----
function isDead() { var d = !ADMIN && fetchStored(DEAD_KEY); if (d) repGone(d.m); return d; }
function store(key, value) {
  if (key !== DEAD_KEY && isDead()) return;
  // (storage blocked: nothing kept)
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
}
function fetchStored(key) {
  try { var d = JSON.parse(localStorage.getItem(key) || 'null'); return d && typeof d === 'object' ? d : null; } catch (e) { return null; }
}
function formKey() { return mode.kind === 'edit' ? DRAFT_KEY + '.edit.' + mode.siteId : DRAFT_KEY; }
function updKey(id) { return DRAFT_KEY + '.update.' + id; }
function saveDraft() {
  if (retrying) { retrying.state = clone(form); saveQueue(); } else store(formKey(), form);
}
function hasDraft() {
  var d = fetchStored(DRAFT_KEY);
  return !!(d && (d.name || d.contactName || d.phone || d.newArea || (d.products && d.products.length)));
}
