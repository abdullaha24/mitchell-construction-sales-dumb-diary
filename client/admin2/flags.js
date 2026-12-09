// ---- Red flags (spec 017 §5.1): what needs the Admin's eye. Late, Going cold, Zombies, Habits, Clashes & missing.
// Never a Rs. 5,000 flag, never Ugrahi, never invoiced (S17-6). Each pill's number is the list under it. ----
var A_FLAGS = [['late', 'Late'], ['cold', 'Going cold'], ['zombie', 'Zombies'], ['habits', 'Habits'], ['clash', 'Clashes & missing']];
function aZombie(s) { return isOpenSite(s) && (s.push || 0) >= 3; }
function aHabitFlags() { return (data.habits || []).filter((h) => h.flags.length); }
function aFlagLists(today) {
  var late = data.sites.filter((s) => aLate(s, today)).sort((a, b) => aByDay(a, b) || shownValue(b) - shownValue(a));
  var cold = data.sites.filter((s) => coldDays(s, today)).sort((a, b) => shownValue(b) - shownValue(a) || coldDays(b, today) - coldDays(a, today));
  var zombie = data.sites.filter(aZombie).sort((a, b) => b.push - a.push || shownValue(b) - shownValue(a));
  var missing = data.sites.filter(aNoNumber);
  return { late: late, cold: cold, zombie: zombie, missing: missing };
}
// The red number on the tab: sites that are late, going cold or pushed, once each.
function aFlagCount(today) {
  var n = 0;
  data.sites.forEach((s) => { if (aLate(s, today) || coldDays(s, today) || aZombie(s)) n++; });
  return n;
}
// A habit in plain words, with the numbers behind it.
function aHabitLines(h) {
  var out = [];
  if (has(h.flags, 'direct')) out.push(h.direct + ' of ' + h.orders + ' orders (' + Math.round(h.direct * 100 / h.orders) + '%) went straight to Won, with no sample or quote first.');
  if (has(h.flags, 'noLost')) out.push('Worked ' + h.days + ' days this month and logged no lost site.');
  if (has(h.flags, 'snooze')) out.push(h.snoozes + ' snoozes against ' + aPlural(h.real, 'real update', 'real updates') + ' this month.');
  return out;
}
function aFlags(frag, today) {
  var L = aFlagLists(today), clash = data.clashes || [];
  var counts = { late: L.late.length, cold: L.cold.length, zombie: L.zombie.length, habits: aHabitFlags().length, clash: clash.length + L.missing.length };
  var kinds = el('div', undefined, 'pills');
  kinds.style.marginBottom = '10px';
  A_FLAGS.forEach((x) => {
    var b = pill(x[1] + ' ' + counts[x[0]], A.flag === x[0], () => { A.flag = x[0]; A.flagRep = ''; shownCount = PAGE_SIZE; renderList(); });
    b.id = 'flag-' + x[0];
    kinds.put(b);
  });
  frag.put(kinds);
  if (A.flag === 'habits') return aHabits(frag);
  if (A.flag === 'clash') return aClashes(frag, L.missing, today);
  var list = L[A.flag];
  frag.put(el('div', A.flag === 'late' ? 'Follow-up day passed (or none set), oldest first.' : A.flag === 'cold' ? 'Samples and quotes with no real update for ' + (rules().coldDays || 7) + ' days or more.'
    : 'Open sites pushed 3 times or more with nothing moving.', 'a-line')).style.marginBottom = '10px';
  var counted = {};
  list.forEach((s) => { counted[s.rep] = (counted[s.rep] || 0) + 1; });
  var order = data.salesmen.map((s) => s.rep);
  Object.keys(counted).sort().forEach((rep) => { if (!has(order, rep)) order.push(rep); });
  order = order.filter((rep) => counted[rep]);
  if (A.flagRep && !counted[A.flagRep]) A.flagRep = '';
  if (order.length) {
    var row = el('div', undefined, 'areas');
    row.id = 'repRow';
    row.put(pill('Everyone', !A.flagRep, () => { A.flagRep = ''; shownCount = PAGE_SIZE; renderList(); }));
    order.forEach((rep) => {
      var b = pill(rep + ' ', A.flagRep === rep, () => { A.flagRep = A.flagRep === rep ? '' : rep; shownCount = PAGE_SIZE; renderList(); });
      b.put(el('span', String(counted[rep]), 'n'));
      b.setAttribute('data-rep', rep);
      row.put(b);
    });
    frag.put(row);
  }
  aCards(frag, list.filter((s) => !A.flagRep || s.rep === A.flagRep), today,
    A.flag === 'late' ? 'No late sites.' : A.flag === 'cold' ? 'Nothing going cold.' : 'No site pushed 3 times.');
}
// Habits: per salesman, this month. Only the ones with a flag get lines; the others are named below.
function aHabits(frag) {
  var all = data.habits || [], flagged = aHabitFlags(), clean = all.filter((h) => !h.flags.length);
  frag.put(el('div', aMonthName() + ' so far. Numbers, not verdicts: a quiet start of the month can look like a habit.', 'a-line')).style.marginBottom = '10px';
  if (!flagged.length) frag.put(el('div', 'No habits to look at.', 'empty'));
  flagged.forEach((h) => {
    var card = el('div', undefined, 'card habit');
    card.dataset.rep = h.rep;
    var s = data.salesmen.filter((x) => x.rep === h.rep)[0];
    card.put(el('div', h.rep + (s && s.region ? ' · ' + s.region : ''), 'big-name'));
    aHabitLines(h).forEach((t) => card.put(el('div', t, 'a-line')));
    frag.put(card);
  });
  if (clean.length && flagged.length) frag.put(el('div', 'Nothing to flag: ' + clean.map((h) => h.rep).join(' · '), 'a-line')).style.marginTop = '12px';
}
function aClashes(frag, missing, today) {
  var clash = data.clashes || [];
  frag.put(el('div', 'The same number on open sites of different salesmen (also earlier contacts).', 'a-line')).style.marginBottom = '10px';
  if (!clash.length) frag.put(el('div', 'No shared numbers.', 'empty'));
  clash.forEach((c) => {
    var card = el('div', undefined, 'card clash');
    card.dataset.phone = c.phone;
    card.put(el('div', showPhone(c.phone) + ' · ' + c.reps.join(' and '), 'big-name'));
    c.sites.forEach((x) => {
      var line = el('div', x.rep + ' · ' + x.name + ' · ' + x.stage + (x.via === 'earlier' ? ' (earlier contact)' : ''), 'a-line tap');
      line.setAttribute('role', 'button');
      line.onclick = () => { if (siteById(x.id)) showSite(x.id); else toast("This site isn't on this screen. Search for it."); };
      card.put(line);
    });
    frag.put(card);
  });
  frag.put(el('div', 'Open sites with no number · ' + missing.length, 'a-sub'));
  aCards(frag, missing, today, 'Every open site has a number.');
}
