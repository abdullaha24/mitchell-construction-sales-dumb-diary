// ---- Area filter (All My Parties, spec 007): his own sites' areas, most sites first ----
function areaGroups() {
  var groups = {};
  data.sites.forEach((s) => {
    var key = areaKey(s.area || '');
    if (!key) return;
    var g = groups[key] || (groups[key] = { key: key, count: 0, names: {} });
    g.count++;
    g.names[s.area] = (g.names[s.area] || 0) + 1;
  });
  return Object.keys(groups).map((key) => {
    var g = groups[key];
    // Shown under the spelling most of his sites use.
    g.name = Object.keys(g.names).sort((a, b) => g.names[b] - g.names[a] || a.localeCompare(b))[0];
    return g;
  }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
function pickArea(key) {
  areaPick = key; shownCount = PAGE_SIZE;
  renderList();
}
function renderAreas() {
  var row = $('areaRow');
  var groups = tab === 'all' ? areaGroups() : [];
  if (areaPick && !groups.some((g) => g.key === areaPick) && tab === 'all') areaPick = '';
  var keepScroll = row.scrollLeft;
  row.textContent = '';
  row.hidden = !groups.length;
  if (!groups.length) return;
  row.put(pill('All areas', !areaPick, () => { pickArea(''); }));
  groups.forEach((g) => {
    var b = pill(g.name + ' ', areaPick === g.key, () => { pickArea(areaPick === g.key ? '' : g.key); });
    b.put(el('span', String(g.count), 'n'));
    b.setAttribute('data-area', g.key);
    row.put(b);
  });
  row.scrollLeft = keepScroll;
}
function areaName() {
  var groups = areaGroups();
  for (var i = 0; i < groups.length; i++) if (groups[i].key === areaPick) return groups[i].name;
  return '';
}

// Search: capitals, spaces and dashes don't matter; every word must match; a number matches
// however he types it (0300 123, 92300123). Each site's text is worked out once. Spec 011: earlier
// contacts' names and numbers are searched too.
