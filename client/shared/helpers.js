function $(id) { return document.getElementById(id); }
// (appendChild, shorter: the page's size, spec 015)
Node.prototype.put = Node.prototype.appendChild;
// google.script.run with its two handlers
function gs(ok, fail) { return google.script.run.withSuccessHandler((r) => { if (hooks.reply) hooks.reply(r); ok(r); }).withFailureHandler(fail); }
function el(tag, text, cls) {
  var n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function rules() { return data.rules; }
function has(list, x) { return list.indexOf(x) >= 0; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function siteById(id) {
  for (var i = 0; i < (data.sites || []).length; i++) if (data.sites[i].id === id) return data.sites[i];
  // the admin's summary brought it (spec 011)
  return sum.c[id] || null;
}
// A one-time ID per form, so a save repeated after a lost reply is saved only once.
function newSaveId() {
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  var bytes = new Uint8Array(20);
  (window.crypto || window.msCrypto).getRandomValues(bytes);
  var id = '';
  for (var i = 0; i < bytes.length; i++) id += chars[bytes[i] % chars.length];
  return id;
}
function emptyForm() {
  return { name: '', buyerType: '', contactName: '', phone: '', products: [], area: '', newArea: '', addingArea: false,
    followUp: 'tomorrow', date: '', stage: rules().stages[0], value: '', terms: '', lostReason: '', note: '',
    saveId: newSaveId() };
}
var storageWorks = (() => {
  try { localStorage.setItem('salesdiary.test', '1'); localStorage.removeItem('salesdiary.test'); return true; } catch (e) { return false; }
})();
// "Sat 5 Dec" (spec 015: every date on screen has its weekday; WhatsApp texts don't change).
function shortDay(key) {
  if (!key) return '';
  var p = key.split('-').map(Number);
  return DAYS[new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()] + ' ' + p[2] + ' ' + MONTHS[p[1] - 1];
}
// How a salesman knows a number: 923001234567 → 0300 1234567 (stored form unchanged).
// A typed number in the one tidy stored form (92…), exactly as the server's tidyPhone_
// (src/siterules.js) does it, or '' if it isn't a real number. The card waiting in the save
// queue then dials and WhatsApps the same number Google will store (spec 007).
function tidyPhone(raw) {
  var text = String(raw || '').trim();
  if (!text || !/^[+\d\s\-().]+$/.test(text)) return '';
  var digits = text.replace(/\D/g, '');
  if (digits.indexOf('00') === 0) digits = digits.slice(2);
  else if (digits.indexOf('0') === 0) digits = '92' + digits.slice(1);
  else if (digits.length === 10 && digits.indexOf('3') === 0) digits = '92' + digits;
  if (digits.indexOf('920') === 0) digits = '92' + digits.slice(3);
  var fits = digits.indexOf('923') === 0 ? digits.length === 12 : digits.length >= 10 && digits.length <= 15;
  return fits ? digits : '';
}
function showPhone(p) {
  if (/^923\d{9}$/.test(p)) return '0' + p.slice(2, 5) + ' ' + p.slice(5);
  if (/^92\d+$/.test(p)) return '0' + p.slice(2);
  return p ? '+' + p : '';
}
function rs(n) { return 'Rs. ' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function digitsOf(v) { return String(v || '').replace(/^\s*rs\.?/i, '').replace(/[,\s]/g, ''); }
function toast(text, isError) {
  if (dead) return;
  var t = $('toast');
  t.textContent = text;
  t.className = isError ? 'error' : '';
  t.style.display = 'block';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.style.display = 'none'; }, isError ? 6000 : 2500);
}
function addDays(key, days) {
  var p = key.split('-').map(Number);
  var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + days));
  return d.toISOString().slice(0, 10);
}
// A quick follow-up never lands on a Sunday: it moves to Monday (spec 015, S15-19), as Google's workDay_.
function workDay(key) { return new Date(key + 'T00:00:00Z').getUTCDay() ? key : addDays(key, 1); }
function followKey(choice, date, keepKey) {
  if (choice === 'keep') return keepKey;
  if (choice === 'date') return date;
  return workDay(addDays(todayKey(), { tomorrow: 1, '3days': 3, '1week': 7 }[choice] || 1));
}
// Pick date on a Sunday asks first (spec 015).
function sundayAsk(input, set) {
  var v = input.value;
  if (!v || new Date(v + 'T00:00:00Z').getUTCDay()) return set(v);
  input.value = '';
  set('');
  ask('Sunday is the day off. Pick it anyway?', [['Yes', () => { set(input.value = v); }], ['Pick another', () => { input.focus(); }]]);
}
// Notes (spec 015, S15-7): the box grows (2 to 4 lines); a counter from 450 letters; a line break is a space.
function noteFit(id) {
  var t = $(id), n = t.value.length, c = $(id + 'N');
  t.style.height = 'auto';
  t.style.height = Math.min(t.scrollHeight + 2, 128) + 'px';
  c.textContent = n + ' / 500';
  c.hidden = n < 450;
}
function noteBox(id, set) {
  $(id).oninput = () => {
    var t = $(id);
    if (/\n/.test(t.value)) t.value = t.value.replace(/\s*\n\s*/g, ' ');
    noteFit(id);
    set(t.value);
  };
}
function pill(text, pressed, onTap) {
  var b = el('button', text, 'pill');
  b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
  b.onclick = onTap;
  return b;
}
