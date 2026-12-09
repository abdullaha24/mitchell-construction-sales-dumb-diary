// ---- Area (spec 015, S15-12): his 6 most-used areas, search or add, All areas A–Z ----
function repAreas() {
  var box = $('f-areas'), key = form.addingArea ? areaKey(form.newArea) : '';
  var list = key ? data.areas.filter((a) => areaKey(a).indexOf(key) >= 0).slice(0, 8)
    : areaGroups().slice(0, 6).map((g) => g.name);
  // his pick (or his site's) stays
  if (form.area && !form.addingArea && !has(list, form.area)) list.unshift(form.area);
  box.textContent = '';
  list.forEach((a) => { box.put(pill(a, !form.addingArea && form.area === a, () => { pickArea2(a); })); });
  box.put(pill('All areas', false, () => {
    fwd();
    showOnly('area');
    $('areaAll').textContent = '';
    data.areas.slice().sort((a, b) => a.localeCompare(b)).forEach((a) => {
      $('areaAll').put(pill(a, form.area === a && !form.addingArea, () => { back1(); showOnly('form'); pickArea2(a, 1); }));
    });
  })).id = 'allAreas';
  $('f-newarea').value = form.newArea;
  renderSuggestions();
}
function pickArea2(a, set) {
  form.area = form.area === a && !form.addingArea && !set ? '' : a;
  form.addingArea = false;
  form.newArea = '';
  changed();
}
