'use strict';
// The world of spec 017 M4's browser check (admin2.check.js): a v17-shaped fake sheet built around the real "today"
// in Pakistan, moved to the v2 model by the real migration (runMigrationV2_), then served through the real doGet and
// server code. Names, numbers and Rs. are made up. google.script.run is stubbed onto the server code.

const { loadSrc } = require('../helpers/load-src');
const {
  makeSpreadsheet, makeSpreadsheetApp, makeUtilities, makeLockService, makeHtmlService, makeCacheService,
  makePropertiesService,
} = require('../helpers/fakes');
const { META_TIME_ZONE } = require('../fixtures/meta-data');

const META_DATA_ID = '11rcjx1eZA9BqwSTIoK66hrs7M8rYisL12GirSzLyrkc';
const SALES_DIARY_ID = '1tuyVPDB33x1Vw8JQYashM4PRQSjGjQq8MBs7l4cJn5Y';
const SITES = ['site_id', 'rep', 'region', 'site_name', 'buyer_type', 'area', 'contact_name',
  'contact_phone', 'products', 'stage', 'value_rs', 'payment_terms', 'lost_reason',
  'next_followup', 'last_note', 'created_at', 'updated_at', 'worked_at', 'note_at', 'earlier_contacts', 'orders', 'orders_rs', 'no_answer_at'];
const ACTIVITY = ['activity_id', 'timestamp', 'rep', 'site_id', 'action', 'from_stage', 'to_stage',
  'value_rs', 'payment_terms', 'lost_reason', 'note', 'next_followup', 'save_id'];
const ADMIN = 'c'.repeat(64);
const RIA = 'a'.repeat(64);
const SH = 'b'.repeat(64);
const DAY = 24 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Today in Pakistan, as yyyy-MM-dd, `offset` days away. */
function dayKey(offset) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date(Date.now() + offset * DAY));
}
/** Midnight Pakistan time of a day `offset` days away, plus `hours`. */
function dayCell(offset, hours = 0) {
  const [y, m, d] = dayKey(offset).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - 5 * 60 * 60 * 1000 + hours * 60 * 60 * 1000);
}
const weekdayOf = (key) => new Date(`${key}T00:00:00Z`).getUTCDay();
const short = (key) => `${DAYS[weekdayOf(key)]} ${Number(key.slice(8))} ${MONTHS[Number(key.slice(5, 7)) - 1]}`;
const TODAY = dayKey(0);
const MONTH = MONTH_NAMES[Number(TODAY.slice(5, 7)) - 1];
const monthCell = () => {
  const [y, m] = TODAY.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1) - 5 * 60 * 60 * 1000);
};

function buildWorld() {
  const site = (o) => SITES.map((h) => ({
    region: 'North', buyer_type: 'Dealer', products: 'Tile Adhesives', contact_name: 'Asif', contact_phone: '923001234567',
    created_at: dayCell(-40), updated_at: dayCell(-40), ...o,
  })[h] ?? '');
  const WON = 'Won (Order)';
  const rows = [
    site({ site_id: 'S000001', rep: 'RIA', site_name: 'Late Quote', stage: 'Rate Quoted', value_rs: 300000, payment_terms: 'Credit',
      contact_phone: '923001110001', contact_name: 'Rafiq', next_followup: dayCell(-3), worked_at: dayCell(-10), last_note: 'waiting for consultant', note_at: dayCell(-10),
      area: 'Gulberg' }),
    site({ site_id: 'S000002', rep: 'RIA', site_name: 'Fresh Lead', stage: 'Visited / Lead', contact_phone: '', next_followup: dayCell(2),
      created_at: dayCell(0, 8), worked_at: dayCell(0, 8) }),
    site({ site_id: 'S000003', rep: 'SH', region: 'Center', site_name: 'Big Cold', stage: 'Rate Quoted', value_rs: 900000, payment_terms: 'Cash',
      contact_phone: '923001110003', next_followup: dayCell(1), worked_at: dayCell(-8), earlier_contacts: `923331112222 · Bilal · ${dayKey(-20)}`,
      products: 'Tile Grouts' }),
    site({ site_id: 'S000004', rep: 'SH', region: 'Center', site_name: 'Won Mall', stage: WON, value_rs: 500000, payment_terms: 'Cash',
      contact_phone: '923001110004', worked_at: dayCell(0, 9) }),
    site({ site_id: 'S000005', rep: 'RIA', site_name: 'Lost Plaza', stage: 'Lost / Dead', value_rs: 200000, payment_terms: 'Cash',
      contact_phone: '923001110005', lost_reason: 'Price Too High', worked_at: dayCell(0, 9) }),
    site({ site_id: 'S000006', rep: 'AUR', site_name: 'Old Lead', stage: 'Visited / Lead', contact_phone: '923331112222', next_followup: dayCell(-1),
      worked_at: dayCell(-5) }),
    site({ site_id: 'S000007', rep: 'AUR', site_name: 'Clash Tower', stage: 'Sample / Trial', contact_phone: '923001110001', next_followup: dayCell(3),
      worked_at: dayCell(-2) }),
    site({ site_id: 'S000008', rep: 'SH', region: 'Center', site_name: 'Zombie Site', stage: 'Visited / Lead', contact_phone: '923001110008',
      next_followup: dayCell(1), worked_at: dayCell(-6) }),
    site({ site_id: 'S000009', rep: 'RIA', site_name: 'گلبرگ مال', stage: 'Visited / Lead', contact_phone: '923001110009', next_followup: dayCell(4),
      area: 'Gulberg', worked_at: dayCell(-1) }),
    ...[10, 11, 12, 13].map((n) => site({ site_id: `S0000${n}`, rep: 'AUR', site_name: `Direct Won ${n - 9}`, stage: WON, value_rs: 100000 + n * 1000, payment_terms: 'Cash',
      contact_phone: `92300111${String(n).padStart(4, '0')}`, worked_at: dayCell(0, 10), created_at: dayCell(0, 10) })),
  ];
  let id = 0;
  const act = (when, rep, siteId, action, o = {}) => ACTIVITY.map((h) => ({
    activity_id: `A${String(++id).padStart(7, '0')}`, timestamp: when, rep, site_id: siteId, action, ...o,
  })[h] ?? '');
  const activity = [
    act(dayCell(-40), 'SH', 'S000003', 'created', { to_stage: 'Visited / Lead' }),
    act(dayCell(-40), 'SH', 'S000004', 'created', { to_stage: 'Visited / Lead' }),
    act(dayCell(0, 8), 'RIA', 'S000002', 'created', { to_stage: 'Visited / Lead' }),
    act(dayCell(0, 8.5), 'RIA', 'S000001', 'snooze', { next_followup: dayCell(1) }),
    act(dayCell(0, 8.6), 'RIA', 'S000001', 'snooze', { next_followup: dayCell(-3) }),
    act(dayCell(0, 9), 'SH', 'S000004', 'stage_change', { from_stage: 'Rate Quoted', to_stage: WON, value_rs: 500000, payment_terms: 'Cash' }),
    act(dayCell(0, 9.5), 'RIA', 'S000005', 'stage_change', { from_stage: 'Rate Quoted', to_stage: 'Lost / Dead', lost_reason: 'Price Too High', note: 'too dear' }),
    act(dayCell(0, 10), 'admin', 'S000003', 'update', { note: 'Admin: push him', next_followup: dayCell(1) }),
    act(dayCell(0, 10.1), 'SH', 'S000008', 'snooze', { next_followup: dayCell(1) }),
    act(dayCell(0, 10.2), 'SH', 'S000008', 'snooze', { next_followup: dayCell(1) }),
    act(dayCell(0, 10.3), 'SH', 'S000008', 'snooze', { next_followup: dayCell(1) }),
    // a repeat order of Won Mall, yesterday (a v17 `order` row: the migration makes an order of it)
    act(dayCell(-1, 11), 'SH', 'S000004', 'order', { value_rs: 40000, payment_terms: 'Cash', note: 'second lot' }),
    ...[10, 11, 12, 13].map((n) => act(dayCell(0, 10 + (n - 10) / 10), 'AUR', `S0000${n}`, 'created', { to_stage: WON, value_rs: 100000 + n * 1000, payment_terms: 'Cash' })),
  ];
  activity.unshift(act(dayCell(-2, 10), 'AUR', 'S000006', 'details', { note: 'Area' }));
  const lists = [['list', 'value', 'region', 'added_by', 'active', 'sort']];
  ['Tile Adhesives', 'Tile Grouts'].forEach((v, i) => lists.push(['product_category', v, '', 'owner', true, (i + 1) * 10]));
  ['Dealer', 'Consultant'].forEach((v, i) => lists.push(['buyer_type', v, '', 'owner', true, (i + 1) * 10]));
  ['Price Too High', 'Other'].forEach((v, i) => lists.push(['lost_reason', v, '', 'owner', true, (i + 1) * 10]));
  ['Gulberg', 'DHA'].forEach((v, i) => lists.push(['area', v, 'North', 'RIA', true, (i + 1) * 10]));
  const diary = makeSpreadsheet({
    Sites: [SITES, ...rows],
    Activity: [ACTIVITY, ...activity],
    Lists: lists,
    Links: [['role', 'rep', 'token', 'active', 'issued_at'], ['rep', 'RIA', RIA, true, dayCell(-40)], ['rep', 'SH', SH, true, dayCell(-40)],
      ['owner', '', ADMIN, true, dayCell(-40)]],
  }, { name: 'Sales Diary' });
  const metaData = makeSpreadsheet({
    Rep_Mapping: [['Rep', 'Region'], ['RIA', 'North'], ['AUR', 'North'], ['SH', 'Center']],
    'Rep-Targets': [['Rep', 'Month', 'Target'], ['RIA', monthCell(), 1000000]],
    Targets: [['Region', 'Month', 'Target'], ['North', monthCell(), 2000000], ['Center', monthCell(), 1500000],
      ['UNASSIGNED', monthCell(), 500000]],
  }, { readOnly: true, timeZone: META_TIME_ZONE, name: 'Meta-Data' });
  const src = loadSrc({
    PropertiesService: makePropertiesService(),
    SpreadsheetApp: makeSpreadsheetApp({ byId: { [SALES_DIARY_ID]: diary, [META_DATA_ID]: metaData } }),
    Utilities: makeUtilities(), LockService: makeLockService(), HtmlService: makeHtmlService(), CacheService: makeCacheService(),
  });
  const done = JSON.parse(JSON.stringify(src.sandbox.runMigrationV2_(diary, new Date())));
  if (!done.ok) throw new Error(`the fake world did not migrate: ${JSON.stringify(done)}`);
  return { s: src.sandbox, diary };
}

// google.script.run → the real server code. __offline: no signal. __hold[name]: that call's reply waits (ms).
function stub() {
  window.__calls = [];
  window.__hold = {};
  window.__offline = false;
  function runner(success, failure) {
    return new Proxy({}, {
      get(_, prop) {
        if (prop === 'withSuccessHandler') return (fn) => runner(fn, failure);
        if (prop === 'withFailureHandler') return (fn) => runner(success, fn);
        return (...args) => {
          window.__calls.push(prop);
          if (window.__offline) return setTimeout(() => failure && failure({ message: 'NetworkError: Connection failure due to HTTP 0' }), 30);
          const go = () => window.__server(prop, JSON.stringify(args)).then(
            // Like Google's own google.script.run (seen live 2026-12-10): a null property arrives as undefined.
            (json) => success && success(JSON.parse(json, function (key, v) { return v === null && !Array.isArray(this) ? undefined : v; })),
            (error) => failure && failure({ message: String(error.message || error).replace(/^Error: /, '') }));
          if (window.__hold[prop]) setTimeout(go, window.__hold[prop]); else go();
        };
      },
    });
  }
  // Apps Script's google.script.history, on the page's own history (the phone's Back is history.back()).
  window.google = { script: { get run() { return runner(null, null); }, history: { push: (s) => history.pushState(s, ''),
    replace: (s) => history.replaceState(s, ''), setChangeHandler: (f) => addEventListener('popstate', (e) => f({ state: e.state })) } } };
}

module.exports = { buildWorld, stub, ADMIN, RIA, SH, SITES, ACTIVITY, dayKey, dayCell, short, TODAY, MONTH };
