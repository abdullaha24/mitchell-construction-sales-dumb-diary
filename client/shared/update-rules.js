// ---- Two people, one site (spec 008) ----
// ---- BEGIN update rules (spec 008; loaded as they are by tests/interleave.test.js) ----
// The five things an Update can change, as a site has them, and its main contact (spec 011).
function snap(x) {
  return { stage: x.stage, value: x.value ? Number(x.value) : null, terms: x.terms || '', lostReason: x.lostReason || '',
    followUp: x.followUp || '', contact: { name: x.contactName || '', phone: x.phone || '' } };
}
function sameSnap(a, b) {
  return a.stage === b.stage && a.value === b.value && a.terms === b.terms && a.lostReason === b.lostReason &&
    a.followUp === b.followUp && (!a.contact || JSON.stringify(a.contact) === JSON.stringify(b.contact));
}
// What an Update form would save, as a site would have it. "Keep" is the date the form showed.
function intendedOf(u, today) {
  var r = rules();
  var money = has(r.valueStages, u.stage);
  var days = { tomorrow: 1, '3days': 3, '1week': 7 }[u.followUp];
  return {
    stage: u.stage, value: money ? Number(digitsOf(u.value)) || null : null, terms: money ? u.terms || '' : '',
    lostReason: u.stage === r.lostStage ? u.lostReason || '' : '',
    followUp: has(r.closedStages, u.stage) ? '' : u.followUp === 'keep' ? (u.shown ? u.shown.followUp : '')
      : u.followUp === 'date' ? u.date || '' : workDay(addDays(today, days || 1)),
  };
}
// What he changes ('touched', sent with the save): each thing the form would save differently
// from what Google had when it opened ('seen'), including what his own unconfirmed saves of
// the site changed (the form shows them). Only what the new stage uses. Google writes only these.
function touchedOf(u, today) {
  var r = rules();
  var want = intendedOf(u, today);
  var seen = u.seen;
  var out = [];
  if (want.stage !== seen.stage) out.push('stage');
  if (has(r.valueStages, want.stage) && (want.value !== seen.value || want.terms !== seen.terms)) out.push('money');
  if (want.stage === r.lostStage && want.lostReason !== seen.lostReason) out.push('lostReason');
  if (!has(r.closedStages, want.stage) && want.followUp !== seen.followUp) out.push('followUp');
  return out;
}
// Did he choose the follow-up, or is it what the form pre-picked (Keep, or Tomorrow for a
// late site) on the date it showed? Bringing the form up to date keeps only his choice (or a
// date from his own unconfirmed save, which the form showed).
function choseFollowUp(u, today) {
  var f = (u.shown && u.shown.followUp) || '', preset = f > today ? 'keep' : f === today ? '' : 'tomorrow';
  return u.followUp !== preset || !!(u.shown && u.seen && u.shown.followUp !== u.seen.followUp);
}
// ---- END update rules ----
// What Google last confirmed for each site (page load, Refresh, a save's reply or refusal):
// never a card still saving or not saved. An Update form records it when it opens ('seen'),
// so a form opened over his own unconfirmed save carries that save's changes as his.
