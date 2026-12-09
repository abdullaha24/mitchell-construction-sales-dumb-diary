// ---- Team: each salesman and region against this month's target, what is open, and when he last saved (the old Plan tab) ----
function aTeam(frag) {
  var month = aMonthName();
  var by = {};
  function stats(rep) {
    return by[rep] || (by[rep] = { won: 0, wonN: 0, repN: 0, lostN: 0, noNumber: 0, rq: 0, stages: {} });
  }
  data.sites.forEach((s) => {
    var st = stats(s.rep);
    if (aWonMonth(s)) { st.won += Number(s.value) || 0; st.wonN++; }
    if (aLostMonth(s)) st.lostN++;
    if (isOpenSite(s)) {
      st.stages[s.stage] = (st.stages[s.stage] || 0) + 1;
      // open: Rate Quoted
      if (has(rules().valueStages, s.stage)) st.rq += Number(s.value) || 0;
      if (aNoNumber(s)) st.noNumber++;
    }
  });
  var known = data.salesmen.map((s) => s.rep);
  var regions = aRegions();
  var teamTarget = 0, teamHasTarget = false, teamWon = 0;
  regions.forEach((r) => { if (data.regionTargets[r]) { teamTarget += data.regionTargets[r]; teamHasTarget = true; } });
  // This month's orders no site card carries add to won Rs. (by who won them): repeat orders, and a customer's order with no site.
  aOrders('').forEach((o) => {
    var st = stats(o.rep);
    st.won += o.value;
    if (o.source === 'repeat') st.repN++; else st.wonN++;
  });
  data.salesmen.forEach((s) => { teamWon += stats(s.rep).won; });

  function moneyLine(target, won) {
    return (target ? month + ' target ' + rs(target) + ' · ' : 'No target for ' + month + ' · ') + 'Won ' + rs(won) +
      (target ? ' (' + aPct(won, target) + ')' : '') + ' logged, not invoiced';
  }
  var top = el('div', undefined, 'card region');
  top.id = 'teamAll';
  top.put(el('div', 'All salesmen', 'big-name'));
  top.put(el('div', moneyLine(teamHasTarget ? teamTarget : 0, teamWon), 'a-line'));
  frag.put(top);
  var house = el('div', undefined, 'card region');
  house.id = 'teamHouse';
  house.put(el('div', 'House / office sales', 'big-name'));
  var ht = data.regionTargets[data.houseRegion];
  house.put(el('div', (ht ? month + ' target ' + rs(ht) : 'No target for ' + month) + ' · Not logged in the diary.', 'a-line'));
  frag.put(house);

  function chip(text, title, test) {
    var b = el('button', text, 'chip');
    b.type = 'button';
    b.addEventListener('click', () => { adminDrill(title, test); });
    return b;
  }
  function salesmanCard(rep, target, snoozes, last, former) {
    var st = stats(rep);
    var card = el('div', undefined, 'card team');
    card.setAttribute('data-rep', rep);
    card.put(el('div', rep, 'big-name'));
    if (!former) {
      card.put(el('div', target ? month + ' target ' + rs(target) : 'No target for ' + month, 'a-line'));
      card.put(el('div', 'Won ' + rs(st.won) + (target ? ' · ' + aPct(st.won, target) : '') + ' · logged, not invoiced', 'a-line won'));
      card.put(el('div', last ? 'Last saved ' + shortDay(last) : 'No saves yet this month', 'a-line last'));
    }
    var chips = el('div', undefined, 'chips');
    aOpenStages().forEach((stage) => {
      var n = st.stages[stage] || 0;
      var text = stage + ' ' + n + (has(rules().valueStages, stage) && st.rq ? ' · ' + rs(st.rq) : '');
      chips.put(chip(text, rep + ' · ' + stage, (s) => s.rep === rep && s.stage === stage && isOpenSite(s)));
    });
    card.put(chips);
    var month2 = el('div', undefined, 'chips');
    month2.put(el('span', 'This month:', 'a-line'));
    month2.put(chip('Won ' + st.wonN, rep + ' · Won this month', (s) => s.rep === rep && aWonMonth(s)));
    month2.put(el('span', 'Repeat orders ' + st.repN, 'chip plainchip'));
    month2.put(chip('Lost ' + st.lostN, rep + ' · Lost this month', (s) => s.rep === rep && aLostMonth(s)));
    card.put(month2);
    if (st.noNumber || snoozes) {
      var more = el('div', undefined, 'chips');
      if (st.noNumber) more.put(chip('No number ' + st.noNumber, rep + ' · No number', (s) => s.rep === rep && aNoNumber(s)));
      if (snoozes) more.put(el('span', 'Snoozed ' + aPlural(snoozes, 'time', 'times') + ' this month', 'a-line snoozes'));
      card.put(more);
    }
    return card;
  }
  regions.forEach((region) => {
    var reps = data.salesmen.filter((s) => s.region === region);
    var won = 0;
    reps.forEach((s) => { won += stats(s.rep).won; });
    var head = el('div', undefined, 'card region');
    head.setAttribute('data-region', region);
    head.put(el('div', region, 'big-name'));
    head.put(el('div', moneyLine(data.regionTargets[region], won), 'a-line'));
    frag.put(head);
    reps.forEach((s) => frag.put(salesmanCard(s.rep, s.target, s.snoozes, s.last, false)));
  });
  var others = [];
  data.sites.forEach((s) => { if (s.rep && !has(known, s.rep) && !has(others, s.rep)) others.push(s.rep); });
  if (others.length) {
    frag.put(el('div', 'Not in the salesmen list', 'a-sub'));
    others.sort().forEach((rep) => frag.put(salesmanCard(rep, null, 0, '', true)));
  }
}
