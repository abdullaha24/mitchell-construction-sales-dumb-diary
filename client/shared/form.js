// ---- Details form: + New Site (with Stage, spec 005) and Edit details ----
function renderForm() {
  var r = rules();
  var isNew = mode.kind === 'new';
  $('formTitle').textContent = isNew ? 'New site' : 'Edit details';
  $('f-name').value = form.name;
  $('f-contact').value = form.contactName;
  $('f-phone').value = form.phone;
  $('f-newarea').value = form.newArea;

  pills('f-buyer', data.buyerTypes, form.buyerType, (x) => { form.buyerType = x; changed(); });
  var products = $('f-products'); products.textContent = '';
  var categoryList = data.categories.concat(form.products.filter((p) => !has(data.categories, p)));
  categoryList.forEach((c) => {
    var on = form.products.indexOf(c) >= 0;
    products.put(pill(c, on, () => {
      form.products = on ? form.products.filter((p) => p !== c) : form.products.concat([c]);
      changed();
    }));
  });
  // Spec 015: his most-used areas, the search-or-add box and All areas (Rep.html).
  repAreas();

  $('f-stageBox').hidden = $('f-noteBox').hidden = !isNew;
  stagePart('f-', form, changed, FOLLOW);
  $('f-followBox').hidden = !isNew || has(r.closedStages, form.stage);
  $('clearForm').hidden = !isNew || !!retrying;
  renderSave();
}
// In Edit details any change makes it a new save (a corrected resend is saved). A new site
// keeps its ID, so it can never be made twice; the server says if it was already saved.
function touched() {
  if (mode.kind === 'edit') form.saveId = newSaveId();
  saveDraft();
}
function changed() {
  confirmNoNumber = false;
  clearProblem();
  touched();
  renderForm();
}

// "Did you mean": the same rules as the server (src/siterules.js areaMatches_).
function areaKey(s) { return String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); }
function distance(a, b) {
  var prev = []; for (var j = 0; j <= b.length; j++) prev[j] = j;
  for (var i = 1; i <= a.length; i++) {
    var cur = [i];
    for (j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
function closeAreas(typed) {
  var key = areaKey(typed);
  if (key.length < 3) return [];
  for (var i = 0; i < data.areas.length; i++) if (areaKey(data.areas[i]) === key) return [data.areas[i]];
  return data.areas.map((name) => {
    var other = areaKey(name);
    var prefix = other.length >= 3 && (other.indexOf(key) === 0 || key.indexOf(other) === 0);
    return { name: name, d: prefix ? 0 : distance(key, other) };
  }).filter((m) => m.d <= 2)
    .sort((x, y) => x.d - y.d || x.name.localeCompare(y.name))
    .slice(0, 3).map((m) => m.name);
}
function renderSuggestions() {
  var box = $('areaSuggest'); box.textContent = '';
  if (!form.addingArea) return;
  closeAreas(form.newArea).forEach((name) => {
    // already a button above
    if (areaKey(name).indexOf(areaKey(form.newArea)) >= 0) return;
    box.put(pill('Did you mean ' + name + '?', false, () => {
      form.area = name; form.addingArea = false; form.newArea = ''; changed();
    }));
  });
}

// ---- Phone check (duplicate warning, ADR-0004) ----
function checkPhone() {
  var typed = form.phone.trim();
  var note = $('phoneNote');
  if (!typed) { phoneCheck = { valid: true }; note.hidden = true; return; }
  gs((r) => {
    if (form.phone.trim() !== typed) return;
    phoneCheck = r;
    showPhoneNote(note, mode.kind === 'new' ? { valid: r.valid, team: r.team } : r, true);
  }, () => { /* no signal: the save will check again */ })
    .repCheckPhone(k, typed, mode.siteId);
}

function saveForm() {
  var r = rules();
  var note = $('formNote');
  // Shown under the form and as a pop-up just above Save, which he may be looking at.
  function problem(text) { note.textContent = text; note.hidden = false; toast(text, true); }
  if (!form.name.trim()) return problem('Type the site name.');
  if (!form.buyerType) return problem('Tap a buyer type.');
  if (phoneCheck.valid === false && form.phone.trim()) return problem('Check the number.');
  var isNew = mode.kind === 'new';
  var site = isNew ? null : siteById(mode.siteId);
  if (!isNew) {
    if (site && site.phone && !form.phone.trim()) return problem("A site's number can be changed, not removed.");
    // Spec 011: a changed number (or a changed name without one) may be a new person: ask once.
    var newP = tidyPhone(form.phone);
    if (form.newPerson == null && (site.phone ? newP && newP !== site.phone
      : site.contactName && loose(form.contactName) !== loose(site.contactName))) return askNewPerson();
  } else {
    var trouble = stageProblem(form.stage, form.value, form.terms, form.lostReason, form.note, form.followUp, form.date,
      !!form.phone.trim(), "Type the contact's number: a site at " + form.stage + ' needs one.');
    if (trouble) return problem(trouble);
    if (!form.phone.trim() && !confirmNoNumber) { confirmNoNumber = true; clearProblem(); renderSave(); return; }
    if (!form.dupOk && repDupes(form.phone).length) return repAskDupe();
  }
  if (!form.saveId) { form.saveId = newSaveId(); saveDraft(); }
  note.hidden = true;
  var area = form.addingArea ? form.newArea.trim() : form.area;
  var input = {
    name: form.name, buyerType: form.buyerType, contactName: form.contactName, phone: form.phone,
    products: form.products, area: area, saveId: form.saveId,
  };
  if (form.saw) input.seen = { contact: form.saw };
  if (form.newPerson) input.newPerson = true;
  var card;
  if (isNew) {
    input.followUp = has(r.closedStages, form.stage) ? '' : followKey(form.followUp, form.date, '');
    input.stage = form.stage; input.value = form.value; input.terms = form.terms;
    input.lostReason = form.lostReason; input.note = form.note;
    var closed = has(r.closedStages, form.stage);
    card = { id: 'new-' + form.saveId, name: form.name.trim(), area: area, buyerType: form.buyerType,
      stage: form.stage, value: has(r.valueStages, form.stage) ? Number(digitsOf(form.value)) : null,
      terms: has(r.valueStages, form.stage) ? form.terms : '', lostReason: form.stage === r.lostStage ? form.lostReason : '',
      followUp: closed ? '' : followKey(form.followUp, form.date, ''), phone: tidyPhone(form.phone),
      contactName: form.contactName.trim(), products: form.products.slice(), note: form.note.trim(), created: todayKey(),
      worked: todayKey(), noteDay: form.note.trim() ? todayKey() : '' };
    var saved = clone(form);
    var replaces = retrying;
    // a retried site leaves his other new-site draft alone
    if (!replaces) store(DRAFT_KEY, null);
    form = emptyForm(); phoneCheck = { valid: true }; retrying = null;
    enqueue({ id: saved.saveId, fn: 'repAddSite', input: input, card: card, state: saved }, replaces);
    // He sees his new site at the top of All My Parties, "Saving…" (spec 006).
    tab = 'all'; shownCount = PAGE_SIZE; query = ''; areaPick = ''; $('search').value = '';
    showList();
  } else {
    var id = mode.siteId;
    card = clone(site);
    if (form.newPerson) moveMain(card, { name: form.contactName, phone: form.phone });
    card.name = form.name.trim(); card.buyerType = form.buyerType; card.contactName = form.contactName.trim();
    card.phone = tidyPhone(form.phone) || site.phone; card.products = form.products.slice(); card.area = area;
    if (card.phone !== site.phone) dropEarlier(card);
    var editReplaces = retrying;
    // the queue carries it now
    store(formKey(), null);
    enqueue({ id: form.saveId, fn: 'repEditSite', siteId: id, input: input, card: card, state: clone(form) }, editReplaces);
    phoneCheck = { valid: true }; retrying = null;
    back1();
    showSite(id, null, 1);
  }
}

// "Is this a new person?" (spec 011): Yes keeps the old one as an earlier contact.
function askNewPerson() {
  ask('Is this a new person?', [['Yes, keep the old one', () => { form.newPerson = true; saveForm(); }],
    ['No, fix the number', () => { form.newPerson = false; saveForm(); }]]);
}
