'use strict';
// The world of spec 015's browser checks (easier, easier-hard): his sites on fake sheets, served through
// the real doGet and server code, and google.script.run / history stubbed onto them.

const { loadSrc } = require('../helpers/load-src');
const {
  makeSpreadsheet, makeSpreadsheetApp, makeUtilities, makeLockService, makeHtmlService, makeCacheService,
  makePropertiesService,
} = require('../helpers/fakes');
const { META_TIME_ZONE, metaDataTabs } = require('../fixtures/meta-data');

const META_DATA_ID = '11rcjx1eZA9BqwSTIoK66hrs7M8rYisL12GirSzLyrkc';
const SALES_DIARY_ID = '1tuyVPDB33x1Vw8JQYashM4PRQSjGjQq8MBs7l4cJn5Y';
const SITES = ['site_id', 'rep', 'region', 'site_name', 'buyer_type', 'area', 'contact_name',
  'contact_phone', 'products', 'stage', 'value_rs', 'payment_terms', 'lost_reason',
  'next_followup', 'last_note', 'created_at', 'updated_at', 'worked_at', 'note_at', 'earlier_contacts', 'orders', 'orders_rs', 'no_answer_at'];
const ACTIVITY = ['activity_id', 'timestamp', 'rep', 'site_id', 'action', 'from_stage', 'to_stage',
  'value_rs', 'payment_terms', 'lost_reason', 'note', 'next_followup', 'save_id'];
const RIA = 'a'.repeat(64);
const ADMIN = 'c'.repeat(64);
const DAY = 24 * 60 * 60 * 1000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const dayKey = (offset) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date(Date.now() + offset * DAY));
const dayCell = (key, hours = 0) => { const [y, m, d] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) - 5 * 3600000 + hours * 3600000); };
const weekday = (key) => new Date(`${key}T00:00:00Z`).getUTCDay();
const addDays = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const workDay = (key) => (weekday(key) ? key : addDays(key, 1));
const short = (key) => `${DAYS[weekday(key)]} ${Number(key.slice(8))} ${MONTHS[Number(key.slice(5, 7)) - 1]}`;
const TODAY = dayKey(0);
/** The last three working days before today on which the team (him) worked: his streak. */
const worked = [];
for (let d = addDays(TODAY, -1); worked.length < 3; d = addDays(d, -1)) if (weekday(d)) worked.push(d);

function buildWorld() {
  const site = (o) => SITES.map((h) => ({ rep: 'RIA', region: 'North', buyer_type: 'Dealer', products: 'Tile Adhesives',
    contact_name: 'Asif', created_at: dayCell('2026-10-01', 10), updated_at: dayCell('2026-10-01', 10), ...o })[h] ?? '');
  const lists = [['list', 'value', 'region', 'added_by', 'active', 'sort']];
  ['Tile Adhesives', 'Tile Grouts'].forEach((v, i) => lists.push(['product_category', v, '', 'owner', true, (i + 1) * 10]));
  ['Dealer', 'Consultant'].forEach((v, i) => lists.push(['buyer_type', v, '', 'owner', true, (i + 1) * 10]));
  ['Price Too High', 'Other'].forEach((v, i) => lists.push(['lost_reason', v, '', 'owner', true, (i + 1) * 10]));
  ['DHA', 'Bahria', 'Gulberg', 'Saddar', 'F-10', 'Askari', 'Clifton', 'Defence'].forEach((v, i) => lists.push(['area', v, 'North', 'RIA', true, (i + 1) * 10]));
  const diary = makeSpreadsheet({
    Sites: [SITES,
      site({ site_id: 'S000001', site_name: 'Due Today', area: 'DHA', contact_phone: '923001234567', stage: 'Visited / Lead',
        next_followup: dayCell(TODAY), last_note: 'first visit', note_at: dayCell('2026-11-20', 10), worked_at: dayCell('2026-11-20', 10) }),
      site({ site_id: 'S000002', site_name: 'Late Quote', area: 'DHA', contact_phone: '923331112222', stage: 'Rate Quoted', value_rs: 450000,
        payment_terms: 'Credit', next_followup: dayCell(addDays(TODAY, -2)), last_note: 'rate zyada hai', note_at: dayCell('2026-11-25', 10),
        worked_at: dayCell('2026-11-25', 10) }),
      site({ site_id: 'S000003', site_name: 'Won Site', area: 'Bahria', contact_phone: '923451234000', stage: 'Won (Order)', value_rs: 100000,
        payment_terms: 'Cash', worked_at: dayCell(worked[0], 10) }),
      site({ site_id: 'S000004', site_name: 'Lost Site', area: 'Gulberg', contact_phone: '923211234567', stage: 'Lost / Dead',
        lost_reason: 'Price Too High', worked_at: dayCell('2026-11-01', 10) }),
      site({ site_id: 'S000005', site_name: 'Later Site', area: 'DHA', contact_phone: '923001112223', stage: 'Visited / Lead',
        next_followup: dayCell(addDays(TODAY, 5)), worked_at: dayCell('2026-11-02', 10) }),
      site({ site_id: 'S000007', site_name: 'Due Two', contact_phone: '923001112224', stage: 'Visited / Lead',
        next_followup: dayCell(TODAY), created_at: dayCell('2026-09-01', 10), worked_at: dayCell('2026-10-15', 10) }),
      site({ site_id: 'S000006', rep: 'AUR', site_name: 'Gulberg Mall', area: 'Gulberg', contact_phone: '923007654321', stage: 'Rate Quoted' })],
    Activity: [ACTIVITY,
      ['A0000001', dayCell('2026-10-01', 10), 'AUR', 'S000002', 'created', '', 'Visited / Lead', '', '', '', 'met him first', '', ''],
      ['A0000002', dayCell('2026-11-25', 10), 'AUR', 'S000002', 'stage_change', 'Visited / Lead', 'Rate Quoted', 450000, 'Credit', '', 'rate zyada hai', '', ''],
      ['A0000003', dayCell('2026-11-26', 10), 'admin', 'S000002', 'update', '', '', '', '', '', 'Admin: call the consultant', '', ''],
      ...worked.slice().reverse().map((d, i) => [`A000001${i}`, dayCell(d, 10 + i), 'RIA', 'S000003', i ? 'update' : 'stage_change',
        i ? '' : 'Rate Quoted', i ? '' : 'Won (Order)', i ? '' : 100000, i ? '' : 'Cash', '', '', '', ''])],
    Lists: lists,
    Links: [['role', 'rep', 'token', 'active', 'issued_at'], ['rep', 'RIA', RIA, true, dayCell('2026-10-01')], ['owner', '', ADMIN, true, dayCell('2026-10-01')]],
  }, { name: 'Sales Diary' });
  const metaData = makeSpreadsheet(metaDataTabs(), { readOnly: true, timeZone: META_TIME_ZONE, name: 'Meta-Data' });
  const cache = makeCacheService();
  const props = makePropertiesService();
  const src = loadSrc({
    PropertiesService: props,
    SpreadsheetApp: makeSpreadsheetApp({ byId: { [SALES_DIARY_ID]: diary, [META_DATA_ID]: metaData } }),
    Utilities: makeUtilities(), LockService: makeLockService(), HtmlService: makeHtmlService(), CacheService: cache,
  });
  return { s: src.sandbox, diary, cache, props };
}

// google.script.run → the real server code. __offline: no signal. __hold[name]: that call's reply waits (ms).
function stub() {
  window.__calls = [];
  window.__hold = {};
  function runner(success, failure) {
    return new Proxy({}, {
      get(_, prop) {
        if (prop === 'withSuccessHandler') return (fn) => runner(fn, failure);
        if (prop === 'withFailureHandler') return (fn) => runner(success, fn);
        return (...args) => {
          window.__calls.push(prop);
          if (window.__offline) return setTimeout(() => failure && failure({ message: 'NetworkError: Connection failure due to HTTP 0' }), 20);
          // __refuse: Google refuses the next Update (its own message)
          if (window.__refuse && prop === 'repUpdateSite') return setTimeout(() => failure && failure({ message: "That site isn't in your list." }), 20);
          const go = () => window.__server(prop, JSON.stringify(args)).then((json) => success && success(JSON.parse(json)),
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

module.exports = { SITES, ACTIVITY, RIA, ADMIN, DAY, dayKey, dayCell, weekday, addDays, workDay, short, TODAY, worked, buildWorld, stub };
