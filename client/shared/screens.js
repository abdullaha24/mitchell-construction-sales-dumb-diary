// ---- Screens ----
function showOnly(name) {
  if (dead) return;
  if (screen === 'list' && name !== 'list') listScroll = scrollY || 0;
  if (screen === 'summary') { sum.ly = scrollY; sum.d = nav.d - 1; }
  // (a number check waiting on its 700 ms timer is no use to a screen that has gone: it would only ask Google for nothing)
  if (name !== 'site') clearTimeout(checkUpdPhone.timer);
  if (name !== 'form') clearTimeout(checkPhone.timer);
  screen = name;
  $('tabs').hidden = name !== 'list';
  // one screen: its <main> (Admin.html and Rep.html add their own: dailyView; histView, orderView, areaView)
  [].forEach.call(document.querySelectorAll('main'), (m) => { m.hidden = m.id !== (name === 'summary' ? 'sum' : name) + 'View'; });
  $('formActions').hidden = !/^(site|form|order)$/.test(name);
  $('newSite').hidden = $('summary').hidden = name !== 'list';
  if (ADMIN) adminShowOnly(name);
  clearProblem();
  scrollTo(0, 0);
}
// back: return to where he was in the list (after Back or an Update), not the top; or to the
// summary he opened the site from (spec 011), where he was; or (spec 015) to the New Site form
// he opened it from.
function showList(back) {
  // (the form he was on, as it was: kept in the page too, if the phone can't keep it)
  if (back && fromNew) { var e = queue.indexOf(fromNew) < 0 ? null : fromNew; fromNew = 0; back1(); return showForm('', e, 1); }
  fromNew = 0;
  if (back && sum.o) { navTo(sum.d); showOnly('summary'); sum.o = 0; renderSum(); return scrollTo(0, sum.ly); }
  sum.o = 0;
  // (back to the red banner's list if he opened the site from it)
  if (!back) banList = 0;
  navTo((ADMIN && A.drill) || banList ? 1 : 0);
  showOnly('list');
  renderList();
  if (back) scrollTo(0, listScroll);
}
// same: it takes the place of the screen or question it was opened from (no step on Back)
function showSite(id, retryEntry, same) {
  var s = siteById(id);
  if (!s) return showList();
  if (!same) fwd();
  openId = id;
  retrying = retryEntry || null;
  openEarlier = confirmNoNumber = false;
  var draft = retryEntry ? clone(retryEntry.state) : fetchStored(updKey(id));
  upd = draft ? Object.assign(emptyUpdate(s), draft) : emptyUpdate(s);
  // A form kept from before spec 008 has no 'seen': it saves as it always did.
  if (draft && !draft.seen) upd.seen = null;
  if (!upd.saveId) upd.saveId = newSaveId();
  carryContact(upd, id, queue, confirmedFor(s).contact, retryEntry);
  $('u-phoneNote').hidden = $('u-cNote').hidden = true;
  showOnly('site');
  renderSiteHead(s);
  renderUpdate();
  if (draft && !retryEntry) rebaseOpenForm();
}
function showForm(editId, retryEntry, same) {
  if (!same) fwd();
  mode = editId ? { kind: 'edit', siteId: editId } : { kind: 'new' };
  retrying = retryEntry || null;
  var draft = retryEntry ? clone(retryEntry.state) : fetchStored(formKey()) || (same && form);
  if (draft) {
    form = Object.assign(emptyForm(), draft);
  } else if (editId) {
    var s = siteById(editId);
    form = Object.assign(emptyForm(), { name: s.name, buyerType: s.buyerType, contactName: s.contactName,
      phone: showPhone(s.phone), products: s.products.slice(), area: s.area, saw: { name: s.contactName, phone: s.phone } });
  } else {
    form = emptyForm();
  }
  if (!form.saveId) form.saveId = newSaveId();
  confirmNoNumber = false; phoneCheck = { valid: true };
  $('phoneNote').hidden = true;
  showOnly('form');
  renderForm();
  if (form.phone && !editId) checkPhone();
}

$('newSite').onclick = () => { if (data.sites) showForm(''); };
$('editDetails').onclick = () => { retrying = null; showForm(openId); };
// Back throws away an unsaved update or edit (a new site's draft is kept: the list says so).
// A failed save he reopened stays in the queue as "Not saved" when he goes Back.
$('cancel').onclick = () => {
  var wasRetrying = !!retrying;
  retrying = null;
  if (screen === 'order') return repOrderBack(wasRetrying);
  if (screen === 'form' && mode.kind === 'edit') {
    if (!wasRetrying) store(formKey(), null);
    back1();
    return showSite(mode.siteId, null, 1);
  }
  if (screen === 'site' && !wasRetrying && fresh) store(updKey(openId), null);
  showList(true);
};
$('save').onclick = () => {
  if (screen === 'site') saveUpdate(); else if (screen === 'order') repOrderSave(); else saveForm();
};

$('f-name').oninput = (e) => { form.name = e.target.value; confirmNoNumber = false; clearProblem(); touched(); renderSave(); };
$('f-contact').oninput = (e) => { form.contactName = e.target.value; form.newPerson = null; clearProblem(); touched(); };
$('f-phone').oninput = (e) => {
  form.phone = e.target.value; confirmNoNumber = false; phoneCheck = { valid: true }; form.newPerson = null; form.dupOk = 0;
  $('phoneNote').hidden = true; clearProblem(); touched(); renderSave();
  repDupeButtons();
  // Check once he pauses, when it could be a whole number (10+ digits).
  clearTimeout(checkPhone.timer);
  if (form.phone.replace(/\D/g, '').length >= 10) checkPhone.timer = setTimeout(checkPhone, 700);
};
$('f-phone').addEventListener('change', checkPhone);
// Spec 015: the search-or-add area box filters his region's areas; what he types is the area unless he taps one.
$('f-newarea').oninput = (e) => {
  form.newArea = e.target.value; form.addingArea = !!form.newArea.trim(); clearProblem(); touched(); repAreas();
};
$('f-date').onchange = (e) => { sundayAsk(e.target, (v) => { form.date = v; touched(); }); };
$('f-value').oninput = (e) => { form.value = e.target.value; clearProblem(); touched(); };
noteBox('f-note', (v) => { form.note = v; clearProblem(); touched(); });

$('u-value').oninput = (e) => { upd.value = e.target.value; updTouched(); };
noteBox('u-note', (v) => { upd.note = v; updTouched(); });
$('u-date').onchange = (e) => { sundayAsk(e.target, (v) => { upd.date = v; updTouched(); }); };
$('u-phone').oninput = (e) => {
  upd.phone = e.target.value; updTouched();
  $('u-phoneNote').hidden = true;
  clearTimeout(checkUpdPhone.timer);
  if (upd.phone.replace(/\D/g, '').length >= 10) checkUpdPhone.timer = setTimeout(checkUpdPhone, 700);
};
// + New contact person (spec 011): × drops it; a typed change makes it a new person, not Make main.
$('u-addC').onclick = () => { setContact({ name: '', phone: '' }); $('u-cName').focus(); };
$('u-cX').onclick = () => { setContact(null); };
['u-cName', 'u-cPhone'].forEach((id, i) => {
  $(id).oninput = (e) => {
    var c = upd.contact;
    c[i ? 'phone' : 'name'] = e.target.value; c.again = false;
    updTouched(); renderSave();
    if (!i) return;
    $('u-cNote').hidden = true;
    clearTimeout(checkUpdPhone.timer);
    if (c.phone.replace(/\D/g, '').length >= 10) checkUpdPhone.timer = setTimeout(checkUpdPhone, 700, 1);
  };
});

['chase', 'hot', 'all'].forEach((name) => {
  $('tab-' + name).onclick = () => { pickTab(name); };
});
$('search').oninput = (e) => {
  query = e.target.value; shownCount = PAGE_SIZE;
  clearTimeout(renderList.timer);
  // one redraw once he pauses, not per letter
  renderList.timer = setTimeout(renderList, 120);
};
$('snoozeCancel').onclick = $('snoozeBack').onclick = closeSnooze;
$('snoozeDrop').onclick = dropSnooze;
$('snoozeOpen').onclick = openSnoozedSite;
$('clearSearch').onclick = () => {
  query = ''; $('search').value = ''; shownCount = PAGE_SIZE;
  renderList();
  $('search').focus();
};
