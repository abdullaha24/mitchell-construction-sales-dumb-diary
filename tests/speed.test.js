'use strict';
// Spec 005 → Server speed: how many sheet opens and tab reads each salesman call costs, and the
// salesmen list kept for 24 hours (Refresh salesmen, Check setup).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSrc, plain } = require('./helpers/load-src');
const {
  makeSpreadsheet, makeSpreadsheetApp, makeUtilities, makeLockService, makeCacheService,
  makePropertiesService, makeSession, makeHtmlService,
} = require('./helpers/fakes');
const { META_TIME_ZONE, metaDataTabs } = require('./fixtures/meta-data');

const META_DATA_ID = '11rcjx1eZA9BqwSTIoK66hrs7M8rYisL12GirSzLyrkc';
const SALES_DIARY_ID = '1tuyVPDB33x1Vw8JQYashM4PRQSjGjQq8MBs7l4cJn5Y';
const SITES = ['site_id', 'rep', 'region', 'site_name', 'buyer_type', 'area', 'contact_name',
  'contact_phone', 'products', 'stage', 'value_rs', 'payment_terms', 'lost_reason',
  'next_followup', 'last_note', 'created_at', 'updated_at', 'worked_at', 'note_at', 'earlier_contacts', 'orders', 'orders_rs', 'no_answer_at'];
const ACTIVITY = ['activity_id', 'timestamp', 'rep', 'site_id', 'action', 'from_stage', 'to_stage',
  'value_rs', 'payment_terms', 'lost_reason', 'note', 'next_followup', 'save_id'];
const RIA = 'a'.repeat(64);
const D = new Date('2026-10-01T05:00:00Z');
const HOUR = 3600 * 1000;
const OWNER = 'owner@example.com';

function world({ activeEmail = OWNER, metaTabs = metaDataTabs(), activity = [], sites = [] } = {}) {
  const lists = [['list', 'value', 'region', 'added_by', 'active', 'sort']];
  ['Tile Adhesives'].forEach((v, i) => lists.push(['product_category', v, '', 'owner', true, (i + 1) * 10]));
  ['Dealer'].forEach((v, i) => lists.push(['buyer_type', v, '', 'owner', true, (i + 1) * 10]));
  ['Other'].forEach((v, i) => lists.push(['lost_reason', v, '', 'owner', true, (i + 1) * 10]));
  const diary = makeSpreadsheet({
    Sites: [SITES, SITES.map((h) => ({ site_id: 'S000001', rep: 'RIA', region: 'North', site_name: 'F-11', buyer_type: 'Dealer',
      contact_phone: '923001234567', stage: 'Visited / Lead', next_followup: D, created_at: D, updated_at: D })[h] ?? ''), ...sites],
    Activity: [ACTIVITY, ...activity],
    Lists: lists,
    Links: [['role', 'rep', 'token', 'active', 'issued_at'], ['rep', 'RIA', RIA, true, D]],
  }, { name: 'Sales Diary' });
  const metaData = metaTabs && makeSpreadsheet(metaTabs, { readOnly: true, timeZone: META_TIME_ZONE, name: 'Meta-Data' });
  const byId = { [SALES_DIARY_ID]: diary };
  if (metaData) byId[META_DATA_ID] = metaData;
  const app = makeSpreadsheetApp({ byId, active: diary });
  const opened = [];
  const props = makePropertiesService();
  const cacheService = makeCacheService();
  const src = loadSrc({
    SpreadsheetApp: { ...app, openById(id) { opened.push(id === SALES_DIARY_ID ? 'diary' : 'meta'); return app.openById(id); } },
    Utilities: makeUtilities(), LockService: makeLockService(), CacheService: cacheService,
    PropertiesService: props, HtmlService: makeHtmlService(),
    Session: makeSession({ activeEmail, effectiveEmail: OWNER }),
  });
  /** What the next call costs: sheet opens, and reads per tab. */
  function cost(call) {
    opened.length = 0;
    const tabs = ['Links', 'Sites', 'Activity', 'Lists'];
    const before = Object.fromEntries(tabs.map((t) => [t, diary.getSheetByName(t)._reads]));
    const result = call();
    return {
      result,
      opens: opened.slice(),
      reads: Object.fromEntries(tabs.map((t) => [t, diary.getSheetByName(t)._reads - before[t]]).filter(([, n]) => n > 0)),
    };
  }
  return { s: src.sandbox, diary, props, cost, ui: app._ui, cache: cacheService };
}

const kept = (w) => JSON.parse(w.props._store.get('salesmen'));

// ------------------------------------------------------------------------- Cost per call

// Spec 017 M1: Activity is read only at its bottom (a few rows, by range), never whole: its whole-tab reads stay 0.
test('a save opens Sales Diary once, not Meta-Data, and reads each tab once (Activity only at its bottom)', () => {
  const w = world();
  w.s.repLoad(RIA); // the first call of the day reads Rep_Mapping and keeps it
  const add = w.cost(() => w.s.repAddSite(RIA, { name: 'X', buyerType: 'Dealer', followUp: 'tomorrow' }));
  assert.equal(add.result.ok, true);
  assert.deepEqual(add.opens, ['diary']);
  assert.deepEqual(add.reads, { Links: 1, Sites: 1, Lists: 1 });

  const update = w.cost(() => w.s.repUpdateSite(RIA, 'S000001', { stage: 'Visited / Lead', followUp: '3days', note: 'x' }));
  assert.equal(update.result.ok, true);
  assert.deepEqual(update.opens, ['diary']);
  assert.deepEqual(update.reads, { Links: 1, Sites: 1, Lists: 1 });

  const snooze = w.cost(() => w.s.repSnoozeSite(RIA, 'S000001', { followUp: '1week' }));
  assert.equal(snooze.result.ok, true);
  assert.equal(snooze.result.notice, undefined, 'it really moved the date');
  assert.deepEqual(snooze.opens, ['diary']);
  assert.deepEqual(snooze.reads, { Links: 1, Sites: 1 }, 'a snooze needs no pick-lists (spec 007)');

  const edit = w.cost(() => w.s.repEditSite(RIA, 'S000001', { name: 'F-11 B', buyerType: 'Dealer', phone: '923001234567' }));
  assert.equal(edit.result.ok, true, edit.result.message);
  assert.deepEqual(edit.opens, ['diary']);
  assert.deepEqual(edit.reads, { Links: 1, Sites: 1, Lists: 1 });

  const check = w.cost(() => w.s.repCheckPhone(RIA, '0300 1234567'));
  assert.deepEqual(check.opens, ['diary']);
  assert.deepEqual(check.reads, { Links: 1, Sites: 1 });
});

test('a contact change (spec 011) costs the same: one open, each tab read once, one Activity write', () => {
  const w = world();
  w.s.repLoad(RIA);
  const writes = () => w.diary._writes().filter((x) => x === 'setValues on Activity').length;
  let before = writes();
  const update = w.cost(() => w.s.repUpdateSite(RIA, 'S000001', { stage: 'Visited / Lead', followUp: '3days', note: 'x',
    contact: { name: 'Bilal', phone: '0300 7654321' } }));
  assert.equal(update.result.ok, true, update.result.message);
  assert.deepEqual(update.opens, ['diary']);
  assert.deepEqual(update.reads, { Links: 1, Sites: 1, Lists: 1 });
  assert.equal(writes() - before, 1, 'the update row and the contact row in one write');
  before = writes();
  const edit = w.cost(() => w.s.repEditSite(RIA, 'S000001', { name: 'F-11', buyerType: 'Dealer', contactName: 'Asif',
    phone: '0300 1112222', newPerson: true }));
  assert.equal(edit.result.ok, true, edit.result.message);
  assert.deepEqual(edit.opens, ['diary']);
  assert.deepEqual(edit.reads, { Links: 1, Sites: 1, Lists: 1 });
  assert.equal(writes() - before, 1);
  const check = w.cost(() => w.s.repCheckPhone(RIA, '0300 7654321', 'S000001'));
  assert.deepEqual(check.reads, { Links: 1, Sites: 1 });
  assert.deepEqual(plain(check.result).mine, [], 'the site itself is skipped');
});

test('opening his page: the light page (spec 015) reads only Links; repLoad one Sales Diary open and one read of Links, Sites and Lists', () => {
  const w = world();
  w.s.repLoad(RIA);
  const page = w.cost(() => w.s.doGet({ parameter: { k: RIA } }));
  assert.deepEqual(page.opens, ['diary']);
  assert.deepEqual(page.reads, { Links: 1 }, 'the link check only');
  // Spec 007: going cold and the last-spoken line come from Sites; Activity only grows.
  const load = w.cost(() => w.s.repLoad(RIA));
  assert.deepEqual(load.opens, ['diary']);
  // Spec 017 M1: his scoreboard comes with his list (one trip): Activity is read at its bottom, never whole.
  assert.deepEqual(load.reads, { Links: 1, Sites: 1, Lists: 1 }, 'Sites read once, Activity never whole');
  assert.equal(load.result.scoreboard.ok, true);
});

test('junk codes cost nothing: no sheet is opened', () => {
  const w = world();
  for (const call of [() => w.s.repAddSite('junk', {}), () => w.s.repUpdateSite('junk', 'S000001', {}), () => w.s.repSnoozeSite('junk', 'S000001', {}), () => w.s.repLoad(undefined)]) {
    const result = w.cost(() => { try { call(); } catch (e) { return e.message; } return ''; });
    assert.equal(result.result, "This link doesn't work. Ask the admin for a new one.");
    assert.deepEqual(result.opens, []);
  }
});

// ----------------------------------------------------------------------- Salesmen kept 24 h

test('the salesmen list is read once and then kept: Meta-Data is not opened again that day', () => {
  const w = world();
  const first = w.cost(() => w.s.repLoad(RIA));
  assert.deepEqual(first.opens, ['diary', 'meta']);
  assert.equal(kept(w).salesmen.length, 7);
  assert.deepEqual(Object.keys(kept(w).salesmen[0]).sort(), ['region', 'rep'], 'codes and regions only');
  const second = w.cost(() => w.s.repLoad(RIA));
  assert.deepEqual(second.opens, ['diary']);
});

test('the kept list is used for up to 24 hours, then read again', () => {
  const w = world();
  const now = Date.now();
  const months = w.s.keptMonths_(new Date(now)); // spec 009: a copy says which months it holds
  w.props._store.set('salesmen', JSON.stringify({ at: now - 60 * 60 * 1000, months, salesmen: [{ rep: 'SH', region: 'Center', row: 5 }], targets: {}, regionTargets: {} }));
  assert.throws(() => w.s.repLoad(RIA), /This link doesn't work/, 'RIA is not in the kept list, so not yet known');
  w.props._store.set('salesmen', JSON.stringify({ at: now - 60 * 60 * 1000, salesmen: [{ rep: 'SH', region: 'Center', row: 5 }], targets: {}, regionTargets: {} }));
  assert.equal(w.s.repLoad(RIA).ok, true, 'a copy kept before last month was (no months, spec 009) is read again');
  w.props._store.set('salesmen', JSON.stringify({ at: now - 60 * 60 * 1000, salesmen: [{ rep: 'SH', region: 'Center', row: 5 }], targets: {} }));
  assert.equal(w.s.repLoad(RIA).ok, true, 'a copy kept before region targets were (spec 008) is read again');
  w.props._store.set('salesmen', JSON.stringify({ at: now - 60 * 60 * 1000, salesmen: [{ rep: 'SH', region: 'Center', row: 5 }] }));
  assert.equal(w.s.repLoad(RIA).ok, true, 'a copy kept before targets were (spec 006) is read again');
  w.props._store.set('salesmen', JSON.stringify({ at: now - 25 * 60 * 60 * 1000, salesmen: [{ rep: 'SH', region: 'Center', row: 5 }], targets: {} }));
  assert.equal(w.s.repLoad(RIA).ok, true, 'older than a day: read again, and RIA is there');
  assert.ok(kept(w).at >= now);
  w.props._store.set('salesmen', 'not json');
  assert.equal(w.s.repLoad(RIA).ok, true, 'an unreadable copy is simply read again');
});

test('cancelling a link still works at once, whatever the kept list says', () => {
  const w = world();
  w.s.repLoad(RIA);
  w.diary.getSheetByName('Links').getRange(2, 4).setValues([[false]]);
  assert.throws(() => w.s.repLoad(RIA), /This link doesn't work/);
});

// ---------------------------------------------------------- Refresh salesmen and Check setup

test('Sales Diary → Refresh salesmen & targets reads Rep_Mapping and Rep-Targets now and shows them', () => {
  const w = world();
  w.props._store.set('salesmen', JSON.stringify({ at: Date.now(), salesmen: [], targets: {} }));
  w.s.menuRefreshSalesmen();
  assert.equal(kept(w).salesmen.length, 7);
  const [title, message] = w.ui.alerts[0].args;
  assert.equal(title, 'Refresh salesmen & targets');
  const lines = message.split('\n');
  assert.deepEqual(lines.slice(0, 4), ['Salesmen: 7', '  North: RIA, AUR, WAK', '  Center: SH, SJ, SM', '  South: IB']);
  assert.match(lines[5], /^Targets for [A-Z][a-z]+ \d{4}$/);
  assert.deepEqual(lines.slice(6, 13).map((l) => l.trim().split(/\s+/)[0]), ['RIA', 'AUR', 'WAK', 'SH', 'SJ', 'SM', 'IB']);
  assert.ok(message.endsWith('Nothing to fix.'));
});

test('Refresh salesmen: owner only; and a Meta-Data problem is shown, the old list kept', () => {
  assert.throws(() => world({ activeEmail: '' }).s.menuRefreshSalesmen(), /only be run by the admin/);
  const w = world({ metaTabs: null });
  w.props._store.set('salesmen', JSON.stringify({ at: 1, salesmen: [{ rep: 'SH', region: 'Center', row: 5 }] }));
  w.s.menuRefreshSalesmen();
  assert.match(w.ui.alerts[0].args[1], /^Can't open the Meta-Data sheet/);
  assert.equal(kept(w).salesmen[0].rep, 'SH', 'a failed refresh does not wipe the kept list');
});

test('Check setup refreshes the kept list too', () => {
  const w = world();
  w.props._store.set('salesmen', JSON.stringify({ at: Date.now(), salesmen: [] }));
  w.s.menuCheckSetup();
  assert.equal(kept(w).salesmen.length, 7);
  assert.equal(plain(w.ui.alerts.length), 1);
});

// --------------------------------------------------------------- Fixes from the 4b review

test('a salesman the owner has just added can use his new link at once (the Links window keeps the list)', () => {
  const w = world();
  // The kept list is from before he was added.
  w.props._store.set('salesmen', JSON.stringify({ at: Date.now(), salesmen: [{ rep: 'SH', region: 'Center' }] }));
  const list = plain(w.s.ownerListLinks());
  assert.ok(list.rows.some((r) => r.who === 'RIA'), 'the Links window reads Rep_Mapping fresh');
  assert.equal(kept(w).salesmen.length, 7, '...and keeps it');
  assert.equal(w.s.repLoad(RIA).ok, true, 'so his link works straight away');
});

test('Check setup refreshes the salesmen list even when a targets tab has a problem', () => {
  const tabs = metaDataTabs();
  tabs['Rep-Targets'][0] = ['Rep', 'Month', 'Amount'];
  const w = world({ metaTabs: tabs });
  w.props._store.set('salesmen', JSON.stringify({ at: Date.now(), salesmen: [] }));
  w.s.menuCheckSetup();
  assert.equal(kept(w).salesmen.length, 7);
});

test('repSaveStatus: which of his saves landed; never anyone else\'s; nothing written', () => {
  const w = world();
  w.s.repAddSite(RIA, { name: 'X', buyerType: 'Dealer', followUp: 'tomorrow', saveId: 'landed0001' });
  const writes = w.diary._writes().length;
  assert.deepEqual(plain(w.s.repSaveStatus(RIA, ['landed0001', 'neverSent01', 'x', 42, null])),
    { ok: true, landed: ['landed0001'] });
  assert.deepEqual(plain(w.s.repSaveStatus(RIA, 'landed0001')), { ok: true, landed: [] }, 'not a list: nothing');
  assert.equal(w.diary._writes().length, writes);
  assert.throws(() => w.s.repSaveStatus('junk', ['landed0001']), /This link doesn't work/);
});

// ============================================================ Spec 017 M1: the backend speed unlock

const ago = (ms) => new Date(Date.now() - ms);
/** An `Activity` row, as the sheet holds it (columns as ACTIVITY). */
const activityRow = (id, when, site, action, saveId = '', rep = 'RIA') => ACTIVITY.map((h) => ({
  activity_id: id, timestamp: when, rep, site_id: site, action, save_id: saveId })[h] ?? '');
/** `n` old `Activity` rows A0000001…, 20 days back, all for site S000001 (a made-up busy tab). */
const oldRows = (n) => Array.from({ length: n }, (_, i) => activityRow(`A${String(i + 1).padStart(7, '0')}`, ago((20 * 24 - n / 60 + i / 60) * HOUR), 'S000001', 'update'));
const activityOf = (w) => w.diary.getSheetByName('Activity');
const sitesOf = (w) => w.diary.getSheetByName('Sites');
/** How many rows of a tab hold something (header excluded). */
const rowsIn = (sheet) => sheet.getLastRow() - 1;
const counters = (w) => JSON.parse(w.props._store.get('id_counters'));

/** `n` `Activity` rows at the live density (~20 a day, for n / 20 days up to now), ids A0000001…, all for site S000001. */
const denseRows = (n) => Array.from({ length: n }, (_, i) => activityRow(`A${String(i + 1).padStart(7, '0')}`, ago((n - i) * 72 * 60 * 1000), 'S000001', 'update'));

test('spec 017 fix round 2: a save reads the save_id column and one block of 60 rows of Activity, never the whole tab (live density: 20 rows a day for 60 days)', () => {
  const w = world({ activity: denseRows(1200) });
  w.s.repLoad(RIA);
  const first = w.cost(() => w.s.repAddSite(RIA, { name: 'First', buyerType: 'Dealer', followUp: 'tomorrow', saveId: 'first00001' }));
  assert.equal(first.result.ok, true);
  assert.equal(first.reads.Activity, undefined, 'no whole-tab read, even for the save that starts the counters');
  const saves = [
    ['order', () => w.s.repUpdateSite(RIA, 'S000001', { order: { value: 1000, terms: 'Cash' }, note: 'again', saveId: 'ord0000001' })],
    ['add', () => w.s.repAddSite(RIA, { name: 'X', buyerType: 'Dealer', followUp: 'tomorrow', saveId: 'add0000001' })],
    ['update', () => w.s.repUpdateSite(RIA, 'S000001', { stage: 'Visited / Lead', followUp: '3days', note: 'x', saveId: 'upd0000001' })],
    ['snooze', () => w.s.repSnoozeSite(RIA, 'S000001', { followUp: '1week', saveId: 'snz0000001' })],
    ['edit', () => w.s.repEditSite(RIA, 'S000001', { name: 'F-11 B', buyerType: 'Dealer', phone: '923001234567', saveId: 'edt0000001' })],
  ];
  w.s.repUpdateSite(RIA, 'S000001', { stage: 'Won (Order)', value: 5000, terms: 'Cash', note: 'won', saveId: 'won0000001' });
  for (const [what, call] of saves) {
    const rowsNow = activityOf(w).getLastRow() - 1;
    const before = activityOf(w)._cellsRead;
    const calls = activityOf(w)._rangeReads;
    const c = w.cost(call);
    assert.equal(c.result.ok, true, `${what}: ${c.result.message}`);
    assert.equal(c.reads.Activity, undefined, `${what}: Activity never read whole`);
    const cells = activityOf(w)._cellsRead - before;
    // header (13) + the save_id column (one cell a row) + one block of 60 rows (13 cells each); nothing else
    assert.ok(cells <= 13 + rowsNow + 60 * 13, `${what}: ${cells} Activity cells read (the tab holds ${rowsNow * 13})`);
    assert.ok(activityOf(w)._rangeReads - calls <= 3, `${what}: header, the save_id column, one block`);
  }
});

test('spec 017 fix round 2: a tab the owner sorted (newest first, or by site) still finds a late resend: the order is never doubled', () => {
  const rows = denseRows(1800); // 90 days
  rows[1790][ACTIVITY.indexOf('save_id')] = 'sorted00001'; // the order's row, a day ago: newest first it is at the top
  rows[1790][ACTIVITY.indexOf('action')] = 'order';
  for (const sorted of [rows.slice().reverse(), rows.slice().sort((a, b) => String(a[ACTIVITY.indexOf('activity_id')]).localeCompare(String(b[ACTIVITY.indexOf('activity_id')])) * -1)]) {
    const w = world({ activity: sorted });
    w.s.repLoad(RIA);
    const before = rowsIn(activityOf(w));
    const r = w.s.repUpdateSite(RIA, 'S000001', { order: { value: 1000, terms: 'Cash' }, note: 'x', saveId: 'sorted00001' });
    assert.equal(r.ok, true);
    assert.equal(rowsIn(activityOf(w)), before, 'found wherever it is: nothing written');
    assert.equal(sitesOf(w).getRange(2, SITES.indexOf('orders') + 1).getValues()[0][0], '', 'no order counted');
  }
});

/** Makes the next write to the end of `Activity` throw once. Returns a function that undoes it. */
function failActivityAppend(w) {
  const sheet = activityOf(w);
  const realRange = sheet.getRange.bind(sheet);
  sheet.getRange = (...args) => {
    const range = realRange(...args);
    if (args[0] === sheet.getLastRow() + 1 && args.length >= 3) range.setValues = () => { throw new Error('Service error: Spreadsheets'); };
    return range;
  };
  return () => { sheet.getRange = realRange; };
}
const pendingKeys = (w) => [...w.props._store.keys()].filter((k) => k.startsWith('pending:'));

test('spec 017 fix round 4: a save whose Activity append failed (the Sites side landed) is never run again: "Not sure" with the site as it is; a new save ID works', () => {
  for (const kind of ['order', 'add', 'update', 'snooze', 'edit']) {
    for (const forget of [false, true]) {
      const w = world({ activity: oldRows(10) });
      w.s.repLoad(RIA);
      if (kind === 'order') w.s.repUpdateSite(RIA, 'S000001', { stage: 'Won (Order)', value: 5000, terms: 'Cash', note: 'won', saveId: 'won0000001' });
      const call = (id = 'half000001', extra = {}) => (kind === 'order' ? w.s.repUpdateSite(RIA, 'S000001', { order: { value: 1000, terms: 'Cash' }, note: 'again', saveId: id })
        : kind === 'add' ? w.s.repAddSite(RIA, { name: 'Half', buyerType: 'Dealer', followUp: 'tomorrow', saveId: id, ...extra })
          : kind === 'snooze' ? w.s.repSnoozeSite(RIA, 'S000001', { followUp: '1week', saveId: id })
            : kind === 'edit' ? w.s.repEditSite(RIA, 'S000001', { name: 'F-11 B', buyerType: 'Dealer', phone: '923001234567', saveId: id })
              : w.s.repUpdateSite(RIA, 'S000001', { stage: 'Rate Quoted', value: 250000, terms: 'Credit', followUp: '3days', note: 'q', saveId: id }));
      const undo = failActivityAppend(w);
      assert.throws(() => call(), /Something went wrong/, kind);
      undo();
      assert.equal(pendingKeys(w).length, 1, `${kind}: a durable pending entry`);
      assert.ok(w.props._store.get(pendingKeys(w)[0]).length < 200, 'IDs and time only');
      const sitesRows = rowsIn(sitesOf(w));
      const actRows = rowsIn(activityOf(w));
      if (forget) w.cache._clear();
      for (let again = 0; again < 2; again++) {
        const r = plain(call('half000001', { name: 'Edited half' })); // even re-saved with other content: never run again
        assert.equal(r.ok, false, kind);
        assert.equal(r.unsure, true);
        assert.equal(r.message, 'Not sure it was saved. Open it to check.');
        assert.ok(r.site && r.site.id, `${kind}: the site as the sheet has it`);
        if (kind === 'add') assert.equal(r.site.name, 'Half', 'the half-made site, as it is');
        assert.equal(rowsIn(sitesOf(w)), sitesRows, `${kind}: nothing more written`);
        assert.equal(rowsIn(activityOf(w)), actRows, kind);
      }
      assert.equal(pendingKeys(w).length, 1, 'the entry stays (that save ID is dead)');
      if (kind === 'order') assert.equal(sitesOf(w).getRange(2, SITES.indexOf('orders') + 1).getValues()[0][0], 1, 'the order counted once, not twice');
      // He opens it and saves again: a new save ID, which runs normally.
      if (kind === 'update' || kind === 'snooze') assert.equal(call('fresh000001').ok, true, kind);
    }
  }
});

test('spec 017 fix round 5: ANY write failing after the entry is made keeps it (Sheets can throw after applying): the retry is never run again, "Not sure" with the site as it is', () => {
  for (const kind of ['add', 'update', 'order', 'split']) {
    const w = world({ activity: oldRows(10) });
    w.s.repLoad(RIA);
    if (kind === 'order') w.s.repUpdateSite(RIA, 'S000001', { stage: 'Won (Order)', value: 5000, terms: 'Cash', note: 'won', saveId: 'won0000001' });
    if (kind === 'split') w.s.repUpdateSite(RIA, 'S000001', { stage: 'Visited / Lead', followUp: '3days', note: 'has a note', saveId: 'seed0000001' }); // a text splits the snooze's runs
    const call = (id = 'first00001') => (kind === 'order' ? w.s.repUpdateSite(RIA, 'S000001', { order: { value: 1000, terms: 'Cash' }, note: 'again', saveId: id })
      : kind === 'add' ? w.s.repAddSite(RIA, { name: 'First', buyerType: 'Dealer', followUp: 'tomorrow', saveId: id })
        : kind === 'split' ? w.s.repSnoozeSite(RIA, 'S000001', { followUp: '1week', saveId: id })
          : w.s.repUpdateSite(RIA, 'S000001', { stage: 'Rate Quoted', value: 250000, terms: 'Credit', followUp: '3days', note: 'q', saveId: id }));
    const sheet = sitesOf(w);
    const real = sheet.getRange.bind(sheet);
    let n = 0;
    // the first setValues throws (for `split`, the second run: the first landed)
    sheet.getRange = (...args) => {
      const r = real(...args);
      const set = r.setValues.bind(r);
      r.setValues = (v) => { if (++n === (kind === 'split' ? 2 : 1)) throw new Error('Service error: Spreadsheets'); return set(v); };
      return r;
    };
    assert.throws(() => call(), /Something went wrong/, kind);
    sheet.getRange = real;
    assert.equal(pendingKeys(w).length, 1, `${kind}: the entry stays`);
    const sitesRows = rowsIn(sitesOf(w));
    const cellsBefore = JSON.stringify(sitesOf(w).getDataRange().getValues());
    const r = plain(call());
    assert.equal(JSON.stringify(sitesOf(w).getDataRange().getValues()), cellsBefore, `${kind}: the site's cells are untouched by the unsure retry`);
    assert.deepEqual([r.ok, r.unsure, r.message], [false, true, 'Not sure it was saved. Open it to check.'], kind);
    assert.equal(!!r.site, kind !== 'add', `${kind}: the site card if there is one`);
    assert.equal(rowsIn(sitesOf(w)), sitesRows, `${kind}: never run again`);
    assert.equal(call('fresh000001').ok, true, kind);
  }
});

test('spec 017 fix round 4: a failing new-area write leaves no entry (the retry runs normally); old entries are purged once a day', () => {
  const w = world({ activity: oldRows(10) });
  w.s.repLoad(RIA);
  const lists = w.diary.getSheetByName('Lists');
  const real = lists.getRange.bind(lists);
  lists.getRange = (...args) => { const r = real(...args); r.setValues = () => { throw new Error('Service error: Spreadsheets'); }; return r; };
  const call = () => w.s.repAddSite(RIA, { name: 'Area Site', buyerType: 'Dealer', followUp: 'tomorrow', area: 'New Colony', newArea: true, saveId: 'area000001' });
  assert.throws(call, /Something went wrong/);
  lists.getRange = real;
  assert.deepEqual(pendingKeys(w), []);
  assert.equal(plain(call()).ok, true);
  assert.equal(rowsIn(sitesOf(w)), 2);
  // purge: once a day, entries older than 30 days (the saves above already purged today: let it be tomorrow)
  w.props._store.delete('pending_purged');
  w.props._store.set('pending:RIA:old0000001', JSON.stringify({ at: Date.now() - 31 * 24 * HOUR }));
  w.props._store.set('pending:RIA:mid0000001', JSON.stringify({ at: Date.now() - 20 * 24 * HOUR }));
  assert.equal(w.s.repSnoozeSite(RIA, 'S000001', { followUp: '1week', saveId: 'next000001' }).ok, true);
  assert.deepEqual(pendingKeys(w), ['pending:RIA:mid0000001'], 'the 31-day-old one is purged, the 20-day-old stays');
  w.props._store.set('pending:RIA:old0000002', JSON.stringify({ at: Date.now() - 40 * 24 * HOUR }));
  assert.equal(w.s.repSnoozeSite(RIA, 'S000001', { followUp: '3days', saveId: 'next000002' }).ok, true);
  assert.ok(pendingKeys(w).includes('pending:RIA:old0000002'), 'not looked at again the same day');
});

test('spec 017: a save writes the site row once and appends once: at most 2 writes (and one format call for a phone)', () => {
  const w = world({ activity: oldRows(20) });
  w.s.repLoad(RIA);
  const counts = (call) => {
    const before = w.diary._writes().length;
    const result = call();
    assert.equal(result.ok, true, result.message);
    const writes = w.diary._writes().slice(before);
    const n = (what) => writes.filter((x) => x === what).length;
    return { sitesSet: n('setValues on Sites'), activitySet: n('setValues on Activity'), formats: writes.filter((x) => x.startsWith('setNumberFormat')).length,
      other: writes.filter((x) => !/^(setValues|setNumberFormat)/.test(x)).length };
  };
  // The rule (fix round 1): two runs of changed cells share one write only when every cell between them is a known app
  // column read as a number, a Date or blank (never the phone, never a text, never an owner's column). So the count
  // depends on the row: here is each save shape, on a row with and without a note (a text) between the cells.
  // A wide update on a row with no note yet: stage, Rs., Cash / Credit, follow-up, note and the times, one write.
  assert.deepEqual(counts(() => w.s.repUpdateSite(RIA, 'S000001', { stage: 'Rate Quoted', value: 250000, terms: 'Credit', followUp: '3days', note: 'quoted', saveId: 'wide000001' })),
    { sitesSet: 1, activitySet: 1, formats: 0, other: 0 });
  // A snooze on that row, which now has a note between next_followup and updated_at: two runs, two writes.
  assert.deepEqual(counts(() => w.s.repSnoozeSite(RIA, 'S000001', { followUp: '1week', saveId: 'snz0000001' })), { sitesSet: 2, activitySet: 1, formats: 0, other: 0 });
  // The same snooze on a row with no note: one write.
  const bare = world({ activity: oldRows(20) });
  bare.s.repLoad(RIA);
  {
    const before = bare.diary._writes().length;
    assert.equal(bare.s.repSnoozeSite(RIA, 'S000001', { followUp: '1week', saveId: 'snz0000002' }).ok, true);
    assert.equal(bare.diary._writes().slice(before).filter((x) => x === 'setValues on Sites').length, 1);
  }
  // Edit details: the name..products run, then the stage (a text) sits before updated_at: two writes.
  assert.deepEqual(counts(() => w.s.repEditSite(RIA, 'S000001', { name: 'F-11 B', buyerType: 'Dealer', contactName: 'Asif', phone: '0300 1112222', saveId: 'edt0000001' })),
    { sitesSet: 2, activitySet: 1, formats: 1, other: 0 });
  // A phone written in an update: one plain-text format call more; the phone is never carried as a gap.
  const phone = counts(() => w.s.repUpdateSite(RIA, 'S000001', { stage: 'Rate Quoted', value: 250000, terms: 'Credit', followUp: '1week', note: 'n', phone: '0300 7654321', saveId: 'phn0000001' }));
  assert.ok(phone.sitesSet <= 2 && phone.activitySet === 1 && phone.formats <= 1 && phone.other === 0, JSON.stringify(phone));
  // A new site: its row (with the plain-text phone format), the created row, and nothing else.
  const added = counts(() => w.s.repAddSite(RIA, { name: 'New', buyerType: 'Dealer', phone: '0300 9998887', followUp: 'tomorrow', saveId: 'add0000001' }));
  assert.deepEqual(added, { sitesSet: 1, activitySet: 1, formats: 1, other: 0 });
  // Won, then a repeat order: its own note is one of the changed cells, and what is between (a Date, blank cells) is plain: one write.
  w.s.repUpdateSite(RIA, 'S000001', { stage: 'Won (Order)', value: 5000, terms: 'Cash', note: 'won', saveId: 'won0000001' });
  assert.deepEqual(counts(() => w.s.repUpdateSite(RIA, 'S000001', { order: { value: 1000, terms: 'Cash' }, note: 'again', saveId: 'ord0000001' })),
    { sitesSet: 1, activitySet: 1, formats: 0, other: 0 });
});

test('spec 017: opening his page is one Sales Diary open, with his scoreboard in it (the same numbers repScoreboard gives)', () => {
  const day = 24 * HOUR;
  const w = world({
    activity: [
      activityRow('A0000001', ago(2 * day), 'S000001', 'update'), activityRow('A0000002', ago(day), 'S000001', 'update'),
      activityRow('A0000003', ago(HOUR), 'S000001', 'stage_change'),
    ],
  });
  w.s.repLoad(RIA); // the first call of the day keeps the salesmen list
  const load = w.cost(() => plain(w.s.repLoad(RIA)));
  assert.deepEqual(load.opens, ['diary']);
  assert.deepEqual(load.reads, { Links: 1, Sites: 1, Lists: 1 });
  assert.equal(load.result.scoreboard.ok, true);
  const alone = w.cost(() => plain(w.s.repScoreboard(RIA)));
  assert.deepEqual(load.result.scoreboard, alone.result, 'repLoad carries exactly what repScoreboard answers');
  assert.deepEqual(Object.keys(load.result.scoreboard).sort(), ['month', 'ok', 'plus', 'streak', 'target', 'today', 'won']);
  assert.throws(() => w.s.repScoreboard('junk'), /This link doesn't work/);
});

test('spec 017: a scoreboard that cannot be worked out never stops his list from opening', () => {
  const w = world();
  activityOf(w).getRange(1, 5).setValues([['what']]); // the Activity tab has lost its `action` header
  const load = plain(w.s.repLoad(RIA));
  assert.equal(load.ok, true);
  assert.equal(load.scoreboard, undefined);
  assert.equal(load.sites.length, 1);
});

// ------------------------------------------------------------------------------------ ID counters

test('spec 017: IDs come from counters in Script Properties, started once from the ID columns, never lower than the rows at the bottom', () => {
  const w = world({ activity: [activityRow('A0000041', ago(HOUR), 'S000300', 'update')] });
  assert.equal(w.props._store.get('id_counters'), undefined);
  const a = w.s.repAddSite(RIA, { name: 'A', buyerType: 'Dealer', followUp: 'tomorrow', saveId: 'idsave0001' });
  assert.equal(a.site.id, 'S000301', 'above every site ID Sites and Activity mention (S000300 is only in Activity)');
  assert.deepEqual(counters(w), { S: 301, A: 42 });
  const b = w.s.repAddSite(RIA, { name: 'B', buyerType: 'Dealer', followUp: 'tomorrow', saveId: 'idsave0002' });
  assert.equal(b.site.id, 'S000302');
  assert.deepEqual(activityOf(w).getRange(2, 1, rowsIn(activityOf(w)), 1).getValues().map((x) => x[0]), ['A0000041', 'A0000042', 'A0000043']);
  assert.deepEqual(counters(w), { S: 302, A: 43 });
  // A save that writes a contact row too takes two IDs.
  w.s.repUpdateSite(RIA, 'S000001', { stage: 'Visited / Lead', followUp: '3days', note: 'x', contact: { name: 'Bilal', phone: '0300 7654321' }, saveId: 'idsave0003' });
  assert.deepEqual(counters(w), { S: 302, A: 45 });
});

test('spec 017: a row somebody added by hand at the bottom with a higher ID is never reused', () => {
  const w = world();
  w.s.repAddSite(RIA, { name: 'A', buyerType: 'Dealer', followUp: 'tomorrow', saveId: 'idsave0001' }); // counters now exist: S 2, A 1
  assert.deepEqual(counters(w), { S: 2, A: 1 });
  // The owner types a site and an activity row by hand at the bottom.
  const sites = sitesOf(w);
  const handSite = SITES.map((h) => ({ site_id: 'S000050', rep: 'RIA', region: 'North', site_name: 'By hand', stage: 'Visited / Lead' })[h] ?? '');
  sites.getRange(sites.getLastRow() + 1, 1, 1, handSite.length).setValues([handSite]);
  const activity = activityOf(w);
  activity.getRange(activity.getLastRow() + 1, 1, 1, ACTIVITY.length).setValues([activityRow('A0000500', ago(HOUR), 'S000050', 'created')]);
  const b = w.s.repAddSite(RIA, { name: 'B', buyerType: 'Dealer', followUp: 'tomorrow', saveId: 'idsave0002' });
  assert.equal(b.site.id, 'S000051');
  const ids = activity.getRange(2, 1, rowsIn(activity), 1).getValues().map((x) => x[0]);
  assert.deepEqual(ids, ['A0000001', 'A0000500', 'A0000501']);
  assert.deepEqual(counters(w), { S: 51, A: 501 });
});

test('spec 017: a damaged or lost counter is made again from the sheet, and 40 saves in a row never repeat an ID', () => {
  const w = world({ activity: oldRows(5) });
  w.props._store.set('id_counters', 'not json');
  const first = w.s.repAddSite(RIA, { name: 'First', buyerType: 'Dealer', followUp: 'tomorrow', saveId: 'idsave0000' });
  assert.equal(first.site.id, 'S000002');
  assert.deepEqual(counters(w), { S: 2, A: 6 });
  for (let i = 1; i <= 40; i++) {
    const r = i % 2 ? w.s.repAddSite(RIA, { name: `S${i}`, buyerType: 'Dealer', followUp: 'tomorrow', saveId: `many${String(i).padStart(6, '0')}` })
      : w.s.repSnoozeSite(RIA, 'S000001', { followUp: i % 4 ? '1week' : '3days', saveId: `many${String(i).padStart(6, '0')}` });
    assert.equal(r.ok, true, r.message);
    if (i === 20) w.props._store.delete('id_counters'); // lost half way
  }
  const activityIds = activityOf(w).getRange(2, 1, rowsIn(activityOf(w)), 1).getValues().map((x) => x[0]);
  assert.equal(new Set(activityIds).size, activityIds.length, 'no activity ID twice');
  const siteIds = sitesOf(w).getRange(2, 1, rowsIn(sitesOf(w)), 1).getValues().map((x) => x[0]);
  assert.equal(new Set(siteIds).size, siteIds.length, 'no site ID twice');
});

// ------------------------------------------------------- One-time save IDs when Google forgets them

test('spec 017: Google drops its memory of a save: sent again, it is still never saved twice (each kind of save)', () => {
  const w = world({ activity: oldRows(30) });
  w.s.repLoad(RIA);
  const kinds = [
    ['repAddSite', () => w.s.repAddSite(RIA, { name: 'X', buyerType: 'Dealer', followUp: 'tomorrow', saveId: 'forget0001' })],
    ['repUpdateSite', () => w.s.repUpdateSite(RIA, 'S000001', { stage: 'Rate Quoted', value: 250000, terms: 'Credit', followUp: '3days', note: 'quoted', saveId: 'forget0002' })],
    ['repSnoozeSite', () => w.s.repSnoozeSite(RIA, 'S000001', { followUp: '1week', saveId: 'forget0003' })],
    ['repEditSite', () => w.s.repEditSite(RIA, 'S000001', { name: 'F-11 B', buyerType: 'Dealer', phone: '923001234567', saveId: 'forget0004' })],
    ['order', () => {
      w.s.repUpdateSite(RIA, 'S000001', { stage: 'Won (Order)', value: 5000, terms: 'Cash', note: 'won', saveId: 'forget0005' });
      w.cache._clear();
      return w.s.repUpdateSite(RIA, 'S000001', { order: { value: 1000, terms: 'Cash' }, note: 'again', saveId: 'forget0006' });
    }],
  ];
  for (const [kind, call] of kinds) {
    const first = call();
    assert.equal(first.ok, true, `${kind}: ${first.message}`);
    const rows = [rowsIn(sitesOf(w)), rowsIn(activityOf(w))];
    const snapshot = JSON.stringify(w.diary._snapshot().sheets.filter((x) => ['Sites', 'Activity'].includes(x.name)).map((x) => x.values));
    w.cache._clear(); // the cache is gone: only the sheet remembers
    const again = call();
    assert.equal(again.ok, true, `${kind} again: ${again.message}`);
    assert.deepEqual([rowsIn(sitesOf(w)), rowsIn(activityOf(w))], rows, `${kind}: no row added by the second send`);
    assert.equal(JSON.stringify(w.diary._snapshot().sheets.filter((x) => ['Sites', 'Activity'].includes(x.name)).map((x) => x.values)), snapshot, `${kind}: nothing changed`);
  }
});

test('spec 017 fix round 1: a save is found in the last 14 days with or without lateRetry: a re-save by hand 10 hours later, cache gone, never counts twice', () => {
  // The save landed 30 hours ago; 70 rows of 12 hours ago come after it (the tab's bottom).
  const rows = () => [activityRow('A0000100', ago(30 * HOUR), 'S000001', 'update', 'late000001'),
    ...Array.from({ length: 70 }, (_, i) => activityRow(`A${String(101 + i).padStart(7, '0')}`, ago(12 * HOUR - i * 1000), 'S000001', 'update'))];
  const send = (w, input) => w.s.repUpdateSite(RIA, 'S000001', { stage: 'Visited / Lead', followUp: '3days', note: 'x', saveId: 'late000001', ...input });
  for (const input of [{ lateRetry: true }, {}]) {
    const w = world({ activity: rows() });
    w.s.repLoad(RIA);
    assert.equal(send(w, input).ok, true);
    assert.equal(rowsIn(activityOf(w)), 71, `${JSON.stringify(input)}: found 30 hours back, not saved again`);
  }
  assert.deepEqual(world({ activity: rows() }).s.repSaveStatus(RIA, ['late000001'], Date.now() - 31 * HOUR).landed, ['late000001'], 'and the status question finds it');
  // lateRetry is not part of what was sent (a repeat that says it is late is the same save)
  const w0 = world();
  assert.deepEqual(plain(w0.s.fingerprintOf_('S000001', { stage: 'X', saveId: 'a', lateRetry: true })), plain(w0.s.fingerprintOf_('S000001', { stage: 'X', saveId: 'a' })));
  // The double save the review found: an order lands, its reply is lost, the cache is gone, and 10 hours later he
  // re-saves the orange card by hand (the page sends no lateRetry): the order is not counted twice.
  const w = world({ activity: oldRows(30) });
  w.s.repLoad(RIA);
  const order = () => w.s.repUpdateSite(RIA, 'S000001', { order: { value: 1000, terms: 'Cash' }, note: 'again', saveId: 'order00001' });
  w.s.repUpdateSite(RIA, 'S000001', { stage: 'Won (Order)', value: 5000, terms: 'Cash', note: 'won', saveId: 'won0000001' });
  assert.equal(order().ok, true);
  const snapshot = () => JSON.stringify(w.diary._snapshot().sheets.filter((x) => ['Sites', 'Activity'].includes(x.name)).map((x) => x.values));
  // 10 hours pass (the saved rows are 10 hours old), and Google's memory is gone.
  activityOf(w).getRange(activityOf(w).getLastRow(), ACTIVITY.indexOf('timestamp') + 1).setValues([[ago(10 * HOUR)]]); // the order's row
  const saved2 = snapshot();
  w.cache._clear();
  assert.equal(order().ok, true, 're-saved by hand, with no lateRetry');
  assert.equal(snapshot(), saved2, 'nothing written by the second send: the order is counted once');
  assert.equal(sitesOf(w).getRange(2, SITES.indexOf('orders') + 1).getValues()[0][0], 1);
});

// ------------------------------------------------------------------------------- writeRowPatch_

/** A Sites tab with the app's columns plus two the owner added in between, and one row. */
function patchWorld(headers, row) {
  const diary = makeSpreadsheet({ Sites: [headers, row] }, { name: 'Sales Diary' });
  const src = loadSrc({ SpreadsheetApp: makeSpreadsheetApp({ byId: {} }), Utilities: makeUtilities() });
  const s = src.sandbox;
  const tab = { sheet: diary.getSheetByName('Sites'), ...(() => {
    const read = s.readTab_.call(null, diary, 'Sites');
    return { columns: read.columns, rows: read.rows };
  })() };
  return { s, diary, tab, row: tab.rows[0], values: () => diary.getSheetByName('Sites').getRange(2, 1, 1, headers.length).getValues()[0], writes: () => diary._writes() };
}
const patchHeaders = (extra = {}) => {
  const list = SITES.slice();
  for (const [after, name] of Object.entries(extra)) list.splice(list.indexOf(after) + 1, 0, name);
  return list;
};

test('spec 017: writeRowPatch_: neighbours in one call; cells apart share one only across numbers, dates and blanks of known columns (not the phone, no text)', () => {
  const headers = SITES;
  const row = headers.map((h) => ({ site_id: 'S000001', rep: 'RIA', site_name: 'F-11', stage: 'Visited / Lead', last_note: 'old note', created_at: D, updated_at: D, value_rs: 5000 })[h] ?? '');
  const w = patchWorld(headers, row);
  w.s.writeRowPatch_(w.tab, w.row, { site_name: "'New", buyer_type: "'Dealer" });
  assert.deepEqual(w.writes(), ['setValues on Sites'], 'two neighbours: one write, nothing read for it');
  // Across a number (value_rs), blanks and a Date (created_at): the stage and updated_at share one write, the Date and number written back as they were.
  const noNote = headers.map((h, i) => (h === 'last_note' ? '' : row[i]));
  const w1 = patchWorld(headers, noNote);
  w1.s.writeRowPatch_(w1.tab, w1.row, { stage: "'Rate Quoted", updated_at: new Date('2026-12-09T05:00:00Z') });
  assert.deepEqual(w1.writes(), ['setValues on Sites'], 'only a number, a Date and blanks between: one write');
  const after1 = w1.values();
  assert.equal(after1[headers.indexOf('created_at')].getTime(), D.getTime());
  assert.equal(after1[headers.indexOf('value_rs')], 5000);
  // A text between (last_note), or the phone (even blank) between: separate writes, and what is between is not written at all.
  const w2 = patchWorld(headers, row);
  w2.s.writeRowPatch_(w2.tab, w2.row, { site_name: "'New", stage: "'Rate Quoted", updated_at: new Date('2026-12-09T05:00:00Z'), worked_at: new Date('2026-12-09T05:00:00Z') });
  assert.deepEqual(w2.writes(), ['setValues on Sites', 'setValues on Sites', 'setValues on Sites'], 'site_name | stage | updated_at+worked_at: the phone and the note split them');
  const after = w2.values();
  assert.equal(after[3], 'New');
  assert.equal(after[9], 'Rate Quoted');
  assert.equal(after[headers.indexOf('last_note')], 'old note');
  assert.equal(after[headers.indexOf('site_id')], 'S000001');
});

test('spec 017: writeRowPatch_ never touches what it did not change: a formula or a text of an unknown column between goes round it', () => {
  const headers = patchHeaders({ buyer_type: 'owner_formula', stage: 'owner_text' });
  const row = headers.map((h) => ({ site_id: 'S000001', rep: 'RIA', site_name: 'F-11', stage: 'Visited / Lead', value_rs: '' })[h] ?? '');
  const w = patchWorld(headers, row);
  const sheet = w.diary.getSheetByName('Sites');
  sheet.getRange(2, headers.indexOf('owner_formula') + 1).setValues([['=1+1']]);
  sheet.getRange(2, headers.indexOf('owner_text') + 1).setValues([["'by hand"]]);
  assert.equal(sheet.getRange(2, headers.indexOf('owner_formula') + 1).getFormulas()[0][0], '=1+1', 'a formula, in the fake');
  const w1 = { ...w, tab: { ...w.tab, ...w.s.readTab_(w.diary, 'Sites') } };
  w1.s.writeRowPatch_(w1.tab, w1.tab.rows[0], { site_name: "'New", area: "'DHA" });
  // site_name and area are apart, and a formula sits between them: two writes, the formula is intact.
  assert.deepEqual(w.writes().filter((x) => x === 'setValues on Sites').length, 2 + 2, 'the two I made for the test, then one per run');
  assert.equal(sheet.getRange(2, headers.indexOf('owner_formula') + 1).getFormulas()[0][0], '=1+1');
  assert.equal(sheet.getRange(2, headers.indexOf('site_name') + 1).getValues()[0][0], 'New');
  assert.equal(sheet.getRange(2, headers.indexOf('area') + 1).getValues()[0][0], 'DHA');
  // A text of a column the app doesn't know, between two cells it changes: also left alone, never written back.
  const before = w.writes().length;
  const read = w.s.readTab_(w.diary, 'Sites');
  w.s.writeRowPatch_(read, read.rows[0], { buyer_type: "'Dealer", value_rs: 5000 });
  assert.equal(w.writes().slice(before).filter((x) => x === 'setValues on Sites').length, 2, 'the unknown text and formula sit between: one write per run');
  assert.equal(sheet.getRange(2, headers.indexOf('owner_text') + 1).getValues()[0][0], 'by hand');
  assert.equal(sheet.getRange(2, headers.indexOf('owner_formula') + 1).getFormulas()[0][0], '=1+1');
});

test('spec 017: writeRowPatch_ writes a text it carries back as plain text (no formula is ever made), and the phone cell as plain text without an apostrophe', () => {
  const headers = SITES;
  const row = headers.map((h) => ({ site_id: 'S000001', rep: 'RIA', site_name: 'F-11', contact_phone: '923001234567', stage: 'Visited / Lead', last_note: '=HYPERLINK("x")', products: 'Tile Adhesives' })[h] ?? '');
  const w = patchWorld(headers, row);
  const sheet = w.diary.getSheetByName('Sites');
  sheet.getRange(2, headers.indexOf('last_note') + 1).setValues([["'=HYPERLINK(\"x\")"]]); // a text, as the app writes one
  const read = w.s.readTab_(w.diary, 'Sites');
  // stage and note_at change; last_note, a text that looks like a formula, is between them.
  w.s.writeRowPatch_(read, read.rows[0], { contact_name: "'Bilal", stage: "'Rate Quoted", note_at: new Date('2026-12-09T05:00:00Z') });
  const after = sheet.getRange(2, 1, 1, headers.length).getValues()[0];
  assert.equal(after[headers.indexOf('last_note')], '=HYPERLINK("x")', 'still the same text, never a formula');
  assert.equal(after[headers.indexOf('products')], 'Tile Adhesives');
  // A phone written: its cell becomes plain text first (one call), then the number goes in as it is.
  const w2 = patchWorld(headers, row);
  const read2 = w2.s.readTab_(w2.diary, 'Sites');
  w2.s.writeRowPatch_(read2, read2.rows[0], { contact_phone: '923007654321', updated_at: new Date('2026-12-09T05:00:00Z') }, ['contact_phone']);
  assert.equal(w2.writes().filter((x) => x === 'setNumberFormat on Sites').length, 1);
  assert.equal(w2.diary.getSheetByName('Sites').getRange(2, headers.indexOf('contact_phone') + 1).getValues()[0][0], '923007654321');
  assert.equal(w2.diary.getSheetByName('Sites')._numberFormat(2, headers.indexOf('contact_phone') + 1), '@');
});

// ----------------------------------------------------------------- Fix round 1: more cases

test('spec 017 fix round 1: IDs are taken before anything is written: Script Properties failing leaves the sheet as it was, and the retry counts once', () => {
  const saves = {
    update: (w, id) => w.s.repUpdateSite(RIA, 'S000001', { stage: 'Rate Quoted', value: 250000, terms: 'Credit', followUp: '3days', note: 'q', saveId: id }),
    details: (w, id) => w.s.repEditSite(RIA, 'S000001', { name: 'F-11 B', buyerType: 'Dealer', phone: '923001234567', area: 'DHA', newArea: true, saveId: id }),
    snooze: (w, id) => w.s.repSnoozeSite(RIA, 'S000001', { followUp: '1week', saveId: id }),
    order: (w, id) => w.s.repUpdateSite(RIA, 'S000001', { order: { value: 1000, terms: 'Cash' }, note: 'again', saveId: id }),
    add: (w, id) => w.s.repAddSite(RIA, { name: 'X', buyerType: 'Dealer', followUp: 'tomorrow', area: 'DHA', newArea: true, saveId: id }),
  };
  for (const [kind, call] of Object.entries(saves)) {
    const w = world({ activity: oldRows(10) });
    w.s.repLoad(RIA);
    if (kind === 'order') w.s.repUpdateSite(RIA, 'S000001', { stage: 'Won (Order)', value: 5000, terms: 'Cash', note: 'won', saveId: 'won0000001' });
    const all = () => JSON.stringify(w.diary._snapshot().sheets.map((x) => x.values));
    const before = all();
    const real = w.props.getScriptProperties;
    const inner = real();
    // (only the ID counters fail: the rest of Script Properties, e.g. the kept salesmen list, works)
    w.props.getScriptProperties = () => ({ getProperty: (key) => inner.getProperty(key),
      setProperty(key, value) { if (key === 'id_counters') throw new Error('Service invoked too many times'); return inner.setProperty(key, value); } });
    assert.throws(() => call(w, 'fail000001'), /Something went wrong/, kind);
    assert.equal(all(), before, `${kind}: nothing written (Sites, Activity and Lists as they were)`);
    w.props.getScriptProperties = real;
    assert.equal(call(w, 'fail000001').ok, true, kind);
    const orders = sitesOf(w).getRange(2, SITES.indexOf('orders') + 1).getValues()[0][0];
    assert.equal(orders, kind === 'order' ? 1 : '', `${kind}: the retry is a plain first try`);
    const sent = activityOf(w).getRange(2, ACTIVITY.indexOf('save_id') + 1, rowsIn(activityOf(w)), 1).getValues().filter((x) => x[0] === 'fail000001').length;
    assert.ok(sent >= 1 && sent <= 2, `${kind}: its row(s) once`);
  }
});

test('spec 017 fix round 1: writeRowPatch_ leaves an owner column, an unchanged phone and a text between changed cells alone', () => {
  const headers = patchHeaders({ site_name: 'owner_number', buyer_type: 'owner_blank' });
  const row = headers.map((h) => ({ site_id: 'S000001', rep: 'RIA', site_name: 'F-11', contact_phone: 300123, owner_number: 42 })[h] ?? '');
  // 1. the owner's column (a number, then a blank that is an ARRAYFORMULA spill in real life) between two changed cells
  const w = patchWorld(headers, row);
  const sheet = w.diary.getSheetByName('Sites');
  w.s.writeRowPatch_(w.tab, w.row, { site_name: "'New", area: "'DHA" });
  assert.deepEqual(w.writes(), ['setValues on Sites', 'setValues on Sites'], 'owner columns split the runs');
  assert.equal(sheet.getRange(2, headers.indexOf('owner_number') + 1).getValues()[0][0], 42);
  assert.equal(sheet.getRange(2, headers.indexOf('owner_blank') + 1).getValues()[0][0], '');
  // 2. a hand-pasted phone (a number, no leading zero kept) between contact_name and products: never written back
  const h2 = SITES;
  const r2 = h2.map((hh) => ({ site_id: 'S000001', rep: 'RIA', contact_phone: 3001234567, products: '', contact_name: '' })[hh] ?? '');
  const w2 = patchWorld(h2, r2);
  w2.s.writeRowPatch_(w2.tab, w2.row, { contact_name: "'Bilal", products: "'Tile Adhesives" });
  assert.deepEqual(w2.writes(), ['setValues on Sites', 'setValues on Sites']);
  assert.equal(w2.values()[h2.indexOf('contact_phone')], 3001234567, 'the phone cell is exactly as it was');
  // 3. the same with a text phone: also never rewritten (no doubled apostrophe)
  const r3 = h2.map((hh) => ({ site_id: 'S000001', rep: 'RIA', contact_phone: '03001234567' })[hh] ?? '');
  const w3 = patchWorld(h2, r3);
  w3.s.writeRowPatch_(w3.tab, w3.row, { contact_name: "'Bilal", products: "'Tile Adhesives" });
  assert.equal(w3.values()[h2.indexOf('contact_phone')], '03001234567');
});

test('spec 017 fix round 2: readActivityTail_ reads only its limit; activitySince_ is not stopped by one backdated row at the bottom', () => {
  const recent = Array.from({ length: 150 }, (_, i) => activityRow(`A${String(i + 1).padStart(7, '0')}`, ago(HOUR - i * 1000), 'S000001', 'update'));
  const backdated = activityRow('A0000999', ago(60 * 24 * HOUR), 'S000001', 'update');
  const w = world({ activity: [...recent, backdated] });
  assert.equal(w.s.readActivityTail_(w.diary, Infinity).rows.length, 60, 'a save reads one block of 60');
  const limited = w.s.readActivityTail_(w.diary, Date.now() - 14 * 24 * HOUR, 100);
  assert.equal(limited.rows.length, 100, 'the cap is the cap: 60, then 40');
  // The summaries' read (activitySince_): the 150 rows of the last hour are all found though the bottom row is 60 days old.
  const since = w.s.activitySince_(w.diary, Date.now() - 2 * HOUR);
  assert.equal(since.length, 150);
  const busy = world({ activity: Array.from({ length: 3000 }, (_, i) => activityRow(`A${String(i + 1).padStart(7, '0')}`, ago(HOUR), 'S000001', 'update')) });
  assert.ok(busy.s.readActivityTail_(busy.diary, 0, 1500).rows.length === 1500, 'never more than the limit');
});

test('spec 017 fix round 2: writeRowPatch_ with a row that was not read by readTab_ (no _raw) never bridges: one write per run', () => {
  const headers = SITES;
  const row = headers.map((h) => ({ site_id: 'S000001', rep: 'RIA' })[h] ?? '');
  const w = patchWorld(headers, row);
  const bare = { _row: w.row._row }; // no `_raw`
  w.s.writeRowPatch_(w.tab, bare, { stage: "'Rate Quoted", updated_at: new Date('2026-12-09T05:00:00Z') });
  assert.deepEqual(w.writes(), ['setValues on Sites', 'setValues on Sites']);
});

test('spec 017 fix round 4: repSaveStatus finds a save in a sorted tab; "certain" only within the pending entries\' life; a pending ID alone is non-committal', () => {
  const rows = denseRows(300);
  rows[3][ACTIVITY.indexOf('save_id')] = 'ancient0001';
  rows[3][ACTIVITY.indexOf('timestamp')] = ago(20 * 24 * HOUR);
  rows[250][ACTIVITY.indexOf('save_id')] = 'recent00001';
  for (const tab of [rows, rows.slice().reverse()]) {
    const w = world({ activity: tab });
    const r = plain(w.s.repSaveStatus(RIA, ['ancient0001', 'recent00001', 'neverSent01'], Date.now() - 21 * 24 * HOUR));
    assert.deepEqual(r.landed.sort(), ['ancient0001', 'recent00001']);
    assert.equal(r.from, 0, 'certain');
    assert.equal(w.cost(() => w.s.repSaveStatus(RIA, ['neverSent02'], Date.now() - HOUR)).reads.Activity, undefined);
    assert.equal(plain(w.s.repSaveStatus(RIA, ['neverSent01'], Date.now() - 40 * 24 * HOUR)).from, undefined, 'older than a pending entry lives: not claimed');
  }
  const w = world({ activity: oldRows(5) });
  w.props._store.set('pending:RIA:half000001', JSON.stringify({ at: Date.now() - 10 * 60 * 1000, siteId: 'S000001', ids: [] }));
  w.props._store.set('pending:RIA:young00001', JSON.stringify({ at: Date.now() - 60 * 1000, siteId: 'S000001', ids: [] }));
  const r = plain(w.s.repSaveStatus(RIA, ['half000001', 'neverSent01', 'young00001'], Date.now() - HOUR));
  assert.deepEqual(r, { ok: true, landed: [], from: 0, unsure: ['half000001'] }, 'only that ID is unsure (one under 6 minutes old may still be running); the batch is still certain');
});

// ---- Spec 017 M3 fix round 1 (#11): the new kinds of save (Log outcome, + Order with a new customer, Edit customer, Fix, Cancel) ----
const V2 = require('./browser/v2-world');
{
  const sid = (() => { let n = 0; return () => `v2speed${String(++n).padStart(9, '0')}`; })();
  const TABS = ['Sites', 'Activity', 'Orders', 'Parties', 'Lists', 'Links'];
  /** reads per tab and the writes a call made */
  function costV2(w, call) {
    const before = Object.fromEntries(TABS.map((t) => [t, w.diary.getSheetByName(t)._reads]));
    const writes0 = w.diary._writes().length;
    const result = plain(call());
    const writes = w.diary._writes().slice(writes0);
    const reads = Object.fromEntries(TABS.map((t) => [t, w.diary.getSheetByName(t)._reads - before[t]]));
    const sets = (tab) => writes.filter((x) => x === `setValues on ${tab}`).length;
    return { result, reads, sets, writes };
  }
  const v2Kinds = (w) => {
    const orderId = w.rows('Orders').find((o) => o.rep === 'RIA' && o.status === 'ok').order_id;
    const party = w.partyOf('S000003');
    return {
      outcome: () => w.s.repUpdateSite(V2.RIA, 'S000001', { outcome: 'met', tag: 'Rate shared', followUp: V2.addDays(V2.TODAY, 3), saveId: sid() }),
      won: () => w.s.repUpdateSite(V2.RIA, 'S000002', { outcome: 'won', value: '450000', terms: 'Credit', products: [], fromStage: 'Rate Quoted', orderDay: V2.TODAY, saveId: sid() }),
      orderNew: () => w.s.repAddOrder(V2.RIA, { party: { name: 'Speed Co', buyerType: 'Dealer', contactName: 'Q', phone: '0300 5550001', area: '' }, value: '9000', terms: 'Cash', saveId: sid() }),
      editParty: () => w.s.repEditParty(V2.RIA, party, { name: 'Renamed Co', buyerType: 'Dealer', contactName: 'Asif', phone: '0345 1234000', saveId: sid() }),
      fix: () => w.s.repFixOrder(V2.RIA, orderId, { value: '91000', saveId: sid() }),
      cancel: () => w.s.repCancelOrder(V2.RIA, orderId, { saveId: sid() }),
    };
  };

  test('spec 017 M3 fix round 1: each new kind of save reads every tab once at most (Activity only at its bottom) and writes a few times', () => {
    for (const kind of ['outcome', 'won', 'orderNew', 'editParty', 'fix', 'cancel']) {
      const w = V2.buildV2World();
      const c = costV2(w, v2Kinds(w)[kind]);
      assert.equal(c.result.ok, true, `${kind}: ${c.result.message}`);
      for (const tab of TABS) assert.ok(c.reads[tab] <= 1, `${kind}: ${tab} read ${c.reads[tab]} times`);
      assert.equal(c.reads.Activity, 0, `${kind}: Activity is never read whole`);
      assert.ok(c.sets('Activity') === 1, `${kind}: one Activity append, got ${c.sets('Activity')}`);
      // (a text cell between two changed ones, last_outcome of the v2 columns for one, makes another write: never more than 3 on a site row)
      assert.ok(c.sets('Sites') <= 3 && c.sets('Orders') <= 2 && c.sets('Parties') <= 2, `${kind}: ${c.writes.join(', ')}`);
      assert.ok(c.writes.length <= 8, `${kind}: ${c.writes.length} writes`);
    }
  });

  test('spec 017 M3 fix round 1: opening his page on a v2 sheet reads Orders once (the scoreboard counts from the same read)', () => {
    const w = V2.buildV2World();
    const before = w.diary.getSheetByName('Orders')._reads;
    assert.equal(plain(w.s.repLoad(V2.RIA)).ok, true);
    assert.equal(w.diary.getSheetByName('Orders')._reads - before, 1);
  });

  test('spec 017 M3 fix round 1: a new kind of save whose Activity append failed is never run again: "Not sure", nothing more written', () => {
    for (const kind of ['outcome', 'won', 'orderNew', 'editParty', 'fix', 'cancel']) {
      const w = V2.buildV2World();
      const origAppend = w.s.appendRows_;
      let armed = true;
      w.s.appendRows_ = function (sheet, rows) {
        if (armed && /Activity/.test(sheet.getName())) { armed = false; throw new Error('Service error'); }
        return origAppend.apply(this, arguments);
      };
      // (one save ID on every try)
      const fixed = {
        outcome: () => w.s.repUpdateSite(V2.RIA, 'S000001', { outcome: 'met', tag: 'Rate shared', followUp: V2.addDays(V2.TODAY, 3), saveId: 'halfv2000000001' }),
        won: () => w.s.repUpdateSite(V2.RIA, 'S000002', { outcome: 'won', value: '450000', terms: 'Credit', products: [], fromStage: 'Rate Quoted', saveId: 'halfv2000000001' }),
        orderNew: () => w.s.repAddOrder(V2.RIA, { party: { name: 'Speed Co', buyerType: 'Dealer', contactName: 'Q', phone: '0300 5550001', area: '' }, value: '9000', terms: 'Cash', saveId: 'halfv2000000001' }),
        editParty: () => w.s.repEditParty(V2.RIA, w.partyOf('S000003'), { name: 'Renamed Co', buyerType: 'Dealer', contactName: 'Asif', phone: '0345 1234000', saveId: 'halfv2000000001' }),
        fix: () => w.s.repFixOrder(V2.RIA, w.rows('Orders').find((o) => o.rep === 'RIA' && o.status === 'ok').order_id, { value: '91000', saveId: 'halfv2000000001' }),
        cancel: () => w.s.repCancelOrder(V2.RIA, w.rows('Orders').find((o) => o.rep === 'RIA' && o.status === 'ok').order_id, { saveId: 'halfv2000000001' }),
      }[kind];
      assert.throws(fixed, /Something went wrong/, kind);
      w.s.appendRows_ = origAppend;
      const rows = () => ['Sites', 'Orders', 'Parties', 'Activity'].map((t) => JSON.stringify(w.rows(t)));
      const snapshot = rows();
      for (let again = 0; again < 2; again++) {
        const r = plain(fixed());
        assert.equal(r.ok, false, kind);
        assert.equal(r.unsure, true, `${kind}: Not sure, never run again`);
        assert.deepEqual(rows(), snapshot, `${kind}: nothing more written`);
      }
    }
  });
}

test('spec 017 M3 fix round 5: the daily purge reads the Script Properties once, not once per origin / pending key', () => {
  const w = V2.buildV2World();
  const props = w.props;
  const old = JSON.stringify({ at: Date.now() - 40 * 86400000 });
  const fresh = JSON.stringify({ at: Date.now() });
  for (let i = 0; i < 400; i++) props._store.set(`origin:RIA:old${String(i).padStart(10, '0')}`, i % 2 ? old : fresh);
  props._store.delete('pending_purged');
  const before = { ...props._reads };
  assert.equal(plain(w.s.repAddSite(V2.RIA, { name: 'Purge Day', buyerType: 'Dealer', followUp: 'tomorrow', saveId: 'purgeday00000001' })).ok, true);
  assert.equal(props._reads.all - before.all, 1, 'one read of all the properties');
  assert.ok(props._reads.one - before.one < 40, `${props._reads.one - before.one} single reads (was one per key)`);
  assert.equal([...props._store.keys()].filter((k) => k.startsWith('origin:RIA:old')).length, 200, 'the old ones are purged, the fresh kept');
});
