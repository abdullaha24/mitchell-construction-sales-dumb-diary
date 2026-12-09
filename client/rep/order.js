// ---- + New order (spec 015, S15-10; ADR-0016): Rs. and Cash / Credit, a note; the site stays Won ----
// One save ID for the whole form: Google never logs it twice, even sent again changed.
var OF = null;
function orderKey() { return DRAFT_KEY + '.order.' + openId; }
function repOrder(entry) {
  retrying = entry || null;
  OF = entry ? clone(entry.state) : fetchStored(orderKey()) || { value: '', terms: '', note: '', saveId: newSaveId() };
  fwd();
  showOnly('order');
  $('orderTitle').textContent = 'New order · ' + siteById(openId).name;
  drawOrder();
}
function orderKeep() {
  if (retrying) { retrying.state = clone(OF); saveQueue(); } else store(orderKey(), OF);
  clearProblem();
}
function drawOrder() {
  $('o-value').value = OF.value;
  pills('o-terms', rules().paymentTerms, OF.terms, (t) => { OF.terms = t; orderKeep(); drawOrder(); });
  $('o-note').value = OF.note;
  noteFit('o-note');
  renderSave();
}
function repOrderBack(was) {
  if (!was) store(orderKey(), null);
  retrying = null;
  back1();
  showOnly('site');
}
function repOrderSave() {
  var rs = Number(digitsOf(OF.value)) || 0, s = siteById(openId), card = clone(s);
  if (!/^\d+$/.test(digitsOf(OF.value)) || rs < 1) return problemHere('Type the Rs. of this order.');
  if (!OF.terms) return problemHere('Tap Cash or Credit.');
  card.orders = (card.orders || 0) + 1;
  card.ordersRs = (card.ordersRs || 0) + rs;
  card.worked = todayKey();
  delete card.tried;
  if (OF.note.trim()) { card.note = OF.note.trim(); card.noteDay = todayKey(); }
  store(orderKey(), null);
  enqueue({ id: OF.saveId, fn: 'repUpdateSite', siteId: s.id, card: card, state: clone(OF), carries: [],
    input: { order: { value: OF.value, terms: OF.terms }, note: OF.note, saveId: OF.saveId } }, retrying);
  retrying = OF = null;
  showList(true);
}
