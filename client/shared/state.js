// Everything from the server or the sheet goes on screen with textContent, never as HTML.
var data = JSON.parse(document.getElementById('data').textContent);
var k = data.k;
// The admin's screen (spec 008) is this page with Admin.html inside: the same site screen,
// Update form and save queue; its own tabs and lists. A salesman's page has none of it.
var ADMIN = !!data.admin;
// Spec 015 (ADR-0014): the page comes with no data; repLoad / adminPageLoad bring it. A salesman's
// phone keeps his drafts, waiting saves and last list under a scramble of his code (kh), never
// under the code itself.
var KEY = ADMIN ? 'admin' : data.kh;
var DRAFT_KEY = 'salesdiary.draft.' + KEY;
// (spec 017 M3 fix round 1: the v2 page keeps its saves under its own key, 'queue2', so an old page open before the
// deploy never reads the new kinds of save and sends them as something else; it adopts the v18 queue once)
var QUEUE_KEY = 'salesdiary.queue' + (typeof APP_VERSION !== 'undefined' && APP_VERSION !== '18' ? '2' : '') + '.' + KEY;
// Written when Google says this link no longer works (fix round 2): every open tab of it forgets
// what it kept and writes nothing more.
var DEAD_KEY = 'salesdiary.dead.' + KEY;
// Google's data has come: until then a list kept on the phone may show, greyed, and nothing saves.
var fresh = false;
// Hooks a page may set (spec 017 M3; `removed`: a save left the queue): reply (every reply from Google), queue (the queue changed), retry (a save was tapped), x (a save with no site card).
var hooks = {};
// OPT-IN, set only by the v2 salesman page (client/rep2/start.js): his loads are owed until one comes that no later save outdates, one at a
// time, and a load reply re-applies what was applied since it started. The v18 pages and the Admin's pages leave this false and behave
// as they always did.
var owesLoads = false;
// Spec 015 fix round 4: this link no longer works (repGone): no screen, question, save or reply
// brings anything back; only the message shows.
var dead = 0;
var FOLLOW = [['tomorrow', 'Tomorrow'], ['3days', '3 days'], ['1week', '1 week'], ['date', 'Pick date']];
var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var SAVE_WAIT_MS = 30000;
// 'list' | 'form' | 'site'
var screen = 'list';
// the details form: { kind: 'new' } or { kind: 'edit', siteId }
var mode = { kind: 'new' };
// the site on the site screen
var openId = '';
var form = {};
var upd = null;
// a site opened with Open <site> from the New Site form: Back (and Save) return to the form (spec 015)
var fromNew = 0;
var confirmNoNumber = false;
var phoneCheck = { valid: true };
// Earlier contacts opened on the site screen (spec 011).
var openEarlier = false;
// Saves waiting to be sent or confirmed, oldest first (spec 005). Each:
// { id, fn, siteId, input, card (what the list shows meanwhile), state, form | upd (to reopen),
//   status: 'saving' | 'failed', message }
var queue = [];
var sending = false;
// The three tabs (spec 006). All work on the phone from data.sites: no trip to Google.
var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];
// Pakistan time: UTC+5, no daylight saving
var PK_OFFSET_MS = 5 * 60 * 60 * 1000;
// cards per tab before "Show more", so a long list stays fast
var PAGE_SIZE = 50;
// 'chase' | 'hot' | 'all'; the app always opens on Today's Chase
var tab = 'chase';
var shownCount = PAGE_SIZE;
// the All My Parties search
var query = '';
// the All My Parties area filter (spec 007): an area key, '' = all areas
var areaPick = '';
// the open Snooze panel: { id, entry (a failed snooze it retries) }
var snoozing = null;
// where he was in the list, for coming back to it
var listScroll = 0;
// the day the list was last drawn for
var renderedDay = '';
// Google's clock minus the phone's, so a wrong phone clock doesn't matter
var clockGap = 0;
function setClock() { clockGap = typeof data.now === 'number' ? data.now - Date.now() : 0; }
setClock();
// Today in Pakistan time, worked out from Google's clock, so it rolls over by itself.
function todayKey() {
  if (typeof data.now !== 'number') return data.today;
  var key = new Date(Date.now() + clockGap + PK_OFFSET_MS).toISOString().slice(0, 10);
  return key < data.today ? data.today : key;
}
