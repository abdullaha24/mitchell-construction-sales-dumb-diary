// ---- Real work, or an empty push? (spec 017 §4.2) ----
// ---- BEGIN work rule (the server's twin is workVerdict_ in src/outcome.js; tests/workrule.test.js runs both over a table of inputs) ----
// r: { valueStages, closedStages, zombiePushes }; b: the site now { stage, value, terms, followUp, pushes };
// w: what he sends { outcome, stage, value (a number, or null for a blank Rs. = "unchanged", never 0), terms, followUp, tag, note, phone, alive }.
function workVerdict(r, b, w) {
  var valued = r.valueStages.indexOf(w.stage) >= 0, same = w.stage === b.stage, unchanged = valued && same && w.value === null;
  var value = unchanged ? b.value : w.value, terms = unchanged ? b.terms : w.terms;
  var stageChanged = !same, money = valued && (value !== b.value || terms !== b.terms);
  var real = stageChanged || money || !!w.tag || !!w.note || w.outcome === 'noanswer' || !!w.phone;
  // pushed 3 times with no progress: a ✓ Met or an empty push that moves nothing, unless he said it is still alive
  // (a push that keeps its date is "nothing to save" first: Google says so before it asks anything)
  var nothing = !real && w.followUp === b.followUp;
  var zombie = !nothing && b.pushes >= r.zombiePushes && !stageChanged && (w.outcome === 'met' || !real) && !w.alive;
  return { stageChanged: stageChanged, money: money, real: real, zombie: zombie, nothing: nothing };
}
// ---- END work rule ----
