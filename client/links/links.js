// Everything from the server is put on the page with textContent, never as HTML.
var CONFIRM_MS = 6000;
var busy = false;

function setStatus(text, isError) {
  var status = document.getElementById('status');
  status.textContent = text;
  status.className = isError ? 'error' : '';
}

function setBusy(value) {
  busy = value;
  var buttons = document.querySelectorAll('button');
  for (var i = 0; i < buttons.length; i++) buttons[i].disabled = value;
}

function call(name, who, doneText) {
  setBusy(true);
  setStatus('Working…');
  google.script.run
    .withSuccessHandler(function (result) { render(result); if (result && result.ok) setStatus(doneText); })
    .withFailureHandler(function (error) {
      setBusy(false);
      setStatus((error && error.message) || 'Something went wrong. Try again.', true);
    })[name](who);
}

// A button that needs a second tap to confirm. The first tap changes its words.
function confirmButton(label, confirmLabel, onConfirm) {
  var button = el('button', label);
  var armed = false;
  var timer = null;
  button.addEventListener('click', function () {
    if (busy) return;
    if (!armed) {
      armed = true;
      button.textContent = confirmLabel;
      button.className = 'confirm';
      timer = setTimeout(function () {
        armed = false; button.textContent = label; button.className = '';
      }, CONFIRM_MS);
      return;
    }
    // Disarm first, so if the action fails the next tap asks again.
    clearTimeout(timer);
    armed = false;
    button.textContent = label;
    button.className = '';
    onConfirm();
  });
  return button;
}

function el(tag, text, className) {
  var node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function copyLink(input, button) {
  function selectIt() {
    input.focus();
    input.select();
    setStatus('Selected: press Ctrl+C to copy.');
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(input.value).then(function () {
      button.textContent = 'Copied';
      setTimeout(function () { button.textContent = 'Copy'; }, 2000);
    }, selectIt);
  } else {
    selectIt();
  }
}

function personRow(person) {
  var box = el('div', undefined, 'person');
  var name = el('div', person.label, 'name');
  if (person.region) name.appendChild(el('span', person.region, 'region'));
  box.appendChild(name);
  var buttons = el('div', undefined, 'buttons');
  var who = person.who;
  var whose = who === 'owner' ? 'your' : who + "'s";
  var Whose = who === 'owner' ? 'Your' : who + "'s";
  if (person.former) {
    box.appendChild(el('div', 'Not in the salesmen list any more, but still has a link. ' +
      'Cancel it, so it can never work again if this code is given to someone new.', 'made'));
    buttons.appendChild(confirmButton('Cancel link', 'Tap again to cancel ' + whose + ' link',
      function () { call('ownerCancelLink', who, 'Link cancelled.'); }));
    box.appendChild(buttons);
    return box;
  }
  box.appendChild(el('div', person.link ? 'Link made ' + person.made : 'No link', 'made'));
  if (person.link) {
    var input = el('input', undefined, 'link');
    input.readOnly = true;
    input.value = person.link;
    box.appendChild(input);

    var copy = el('button', 'Copy');
    copy.addEventListener('click', function () { copyLink(input, copy); });
    buttons.appendChild(copy);

    var whatsapp = el('a', 'Send on WhatsApp', 'button');
    whatsapp.href = 'https://wa.me/?text=' + encodeURIComponent(person.message);
    whatsapp.target = '_blank';
    whatsapp.rel = 'noopener noreferrer';
    buttons.appendChild(whatsapp);

    buttons.appendChild(confirmButton('New link', 'Tap again: ' + Whose + ' old link will stop working',
      function () { call('ownerNewLink', who, 'New link made.'); }));
    buttons.appendChild(confirmButton('Cancel link', 'Tap again to cancel ' + whose + ' link',
      function () { call('ownerCancelLink', who, 'Link cancelled.'); }));
  } else {
    var make = el('button', 'New link');
    make.addEventListener('click', function () {
      if (!busy) call('ownerNewLink', who, 'Link made.');
    });
    buttons.appendChild(make);
  }
  box.appendChild(buttons);
  return box;
}

function render(result) {
  var people = document.getElementById('people');
  people.textContent = '';
  busy = false;
  if (!result || !result.ok) {
    setStatus((result && result.message) || 'Something went wrong. Try again.', true);
    return;
  }
  setStatus('');
  for (var i = 0; i < result.rows.length; i++) people.appendChild(personRow(result.rows[i]));
}

google.script.run
  .withSuccessHandler(render)
  .withFailureHandler(function (error) {
    setStatus((error && error.message) || 'Something went wrong. Try again.', true);
  })
  .ownerListLinks();
