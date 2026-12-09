// Everything from the server is put on the page with textContent, never as HTML.
var CONFIRM_MS = 8000;
var listed = [];
var busy = false;
var armed = false;
var timer = null;
var runId = '';
var runKey = null;

function setStatus(text, isError) {
  var status = document.getElementById('status');
  status.textContent = text;
  status.className = isError ? 'error' : '';
}

function el(tag, text, className) {
  var node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function fail(error) {
  busy = false;
  setStatus((error && error.message) || 'Something went wrong. Try again.', true);
  refresh();
}

function disarm() {
  clearTimeout(timer);
  armed = false;
  var go = document.getElementById('go');
  go.textContent = 'Hand over';
  go.className = '';
}

function newRun() {
  runId = 'ho-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function fill(select, rows) {
  select.textContent = '';
  var first = el('option', 'Pick a salesman…');
  first.value = '';
  select.appendChild(first);
  rows.forEach(function (row) {
    var option = el('option', row.label);
    option.value = row.rep;
    select.appendChild(option);
  });
}

function chosenIds() {
  if (document.querySelector('input[name=which]:checked').value === 'all') return null;
  var ids = [];
  var boxes = document.querySelectorAll('#customers input');
  for (var i = 0; i < boxes.length; i++) if (boxes[i].checked) ids.push(boxes[i].value);
  return ids;
}

// A new choice (From, To or the ticks) is a new run. Anything else (a failure, a timeout, the confirm step going away)
// keeps the run ID, so a tap repeated after a cut-off run writes no record twice.
function refresh() {
  disarm();
  var from = document.getElementById('from').value;
  var to = document.getElementById('to').value;
  var ids = chosenIds();
  var key = JSON.stringify([from, to, ids]);
  if (key !== runKey) { runKey = key; newRun(); }
  document.getElementById('go').disabled = !from || !to || from === to || busy;
}

function showCustomers(result) {
  var box = document.getElementById('customers');
  box.textContent = '';
  listed = result.parties;
  result.parties.forEach(function (party) {
    var row = el('label', undefined, 'customer');
    var tick = el('input');
    tick.type = 'checkbox';
    tick.value = party.id;
    tick.addEventListener('change', refresh);
    row.appendChild(tick);
    row.appendChild(document.createTextNode(' ' + party.name));
    row.appendChild(el('div', [party.area || 'no area', party.phone, party.openSites + ' open sites', party.orders + ' orders'].join(' · '), 'meta'));
    box.appendChild(row);
  });
  document.getElementById('what').hidden = false;
  setStatus(result.parties.length + ' customers with ' + document.getElementById('from').value + '.');
  refresh();
}

function loadCustomers(note) {
  var from = document.getElementById('from').value;
  document.getElementById('what').hidden = true;
  refresh();
  if (!from) return;
  setStatus('Working…');
  google.script.run.withSuccessHandler(function (result) {
    if (!result.ok) { setStatus(result.message, true); return; }
    showCustomers(result);
    if (typeof note === 'string' && note) setStatus(note, true);
  }).withFailureHandler(fail).ownerHandOverList(from);
}

function handOver() {
  if (busy) return;
  var from = document.getElementById('from').value;
  var to = document.getElementById('to').value;
  var ids = chosenIds();
  var count = ids ? ids.length : listed.length;
  if (ids && !ids.length) { setStatus('Tick at least one customer.', true); return; }
  var go = document.getElementById('go');
  if (!armed) {
    // The confirm step: the first tap says what will happen; a second tap does it.
    armed = true;
    go.textContent = 'Tap again: hand ' + count + ' customer(s) from ' + from + ' to ' + to;
    go.className = 'confirm';
    timer = setTimeout(disarm, CONFIRM_MS);
    return;
  }
  clearTimeout(timer);
  armed = false;
  busy = true;
  go.disabled = true;
  setStatus('Working…');
  google.script.run.withSuccessHandler(function (result) {
    busy = false;
    // Refused (e.g. a customer is not his any more): a new run, and the list is read again so it shows what is true.
    if (!result.ok) { runKey = null; loadCustomers(result.message); return; }
    setStatus(result.message);
    loadOptions(true);
  }).withFailureHandler(fail).ownerHandOver(from, to, ids, runId);
}

function loadOptions(afterRun) {
  var done = afterRun ? document.getElementById('status').textContent : '';
  google.script.run.withSuccessHandler(function (result) {
    if (!result.ok) { setStatus(result.message, true); return; }
    fill(document.getElementById('from'), result.from);
    fill(document.getElementById('to'), result.to);
    document.getElementById('what').hidden = true;
    setStatus(done || 'Pick who the customers come from and who gets them.');
    refresh();
  }).withFailureHandler(fail).ownerHandOverOptions();
}

document.getElementById('from').addEventListener('change', function () { loadCustomers(); });
document.getElementById('to').addEventListener('change', refresh);
document.getElementById('go').addEventListener('click', handOver);
var radios = document.querySelectorAll('input[name=which]');
for (var r = 0; r < radios.length; r++) radios[r].addEventListener('change', refresh);
loadOptions(false);
