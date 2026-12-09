// ---- Late & cold across the team ----
function aLateCold(frag, today) {
  var late = data.sites.filter((s) => aLate(s, today)).sort((a, b) => {
    return aByDay(a, b) || shownValue(b) - shownValue(a);
  });
  var cold = data.sites.filter((s) => coldDays(s, today)).sort((a, b) => {
    return shownValue(b) - shownValue(a) || coldDays(b, today) - coldDays(a, today);
  });
  var kinds = el('div', undefined, 'pills');
  kinds.style.marginBottom = '10px';
  [['late', 'Late ' + late.length], ['cold', 'Going cold ' + cold.length]].forEach((k) => {
    var b = pill(k[1], A.lateKind === k[0], () => { A.lateKind = k[0]; A.lateRep = ''; shownCount = PAGE_SIZE; renderList(); });
    b.id = 'kind-' + k[0];
    kinds.put(b);
  });
  frag.put(kinds);
  var list = A.lateKind === 'late' ? late : cold;
  var counts = {};
  list.forEach((s) => { counts[s.rep] = (counts[s.rep] || 0) + 1; });
  var order = data.salesmen.map((s) => s.rep);
  Object.keys(counts).sort().forEach((rep) => { if (!has(order, rep)) order.push(rep); });
  order = order.filter((rep) => counts[rep]);
  if (A.lateRep && !counts[A.lateRep]) A.lateRep = '';
  if (order.length) {
    var row = el('div', undefined, 'areas');
    row.id = 'repRow';
    row.put(pill('Everyone', !A.lateRep, () => { A.lateRep = ''; shownCount = PAGE_SIZE; renderList(); }));
    order.forEach((rep) => {
      var b = pill(rep + ' ', A.lateRep === rep, () => { A.lateRep = A.lateRep === rep ? '' : rep; shownCount = PAGE_SIZE; renderList(); });
      b.put(el('span', String(counts[rep]), 'n'));
      b.setAttribute('data-rep', rep);
      row.put(b);
    });
    frag.put(row);
  }
  var shown = list.filter((s) => !A.lateRep || s.rep === A.lateRep);
  aCards(frag, shown, today, A.lateKind === 'late' ? 'No late sites.' : 'Nothing going cold.');
}
