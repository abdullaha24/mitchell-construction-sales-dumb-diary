'use strict';
// Spec 015 (an easier diary) on the server: every save's save_id and a save found there never run
// again, repeat orders (ADR-0016) and how every count adds them, ✓ Met / No answer, Sundays, notes of
// 500 letters, the site's history (ADR-0015) and his scoreboard, with their privacy and what they
// cost, and the light first page (ADR-0014).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { loadSrc, plain } = require('./helpers/load-src');
const {
  makeSpreadsheet, makeSpreadsheetApp, makeUtilities, makeLockService, makeCacheService,
  makePropertiesService, makeHtmlService,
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
const AUR = 'e'.repeat(64);
const ADMIN = 'c'.repeat(64);
const OLD_RIA = 'f'.repeat(64);
const NO_LINK = "This link doesn't work. Ask the admin for a new one.";
const DAY = 24 * 60 * 60 * 1000;
const WON = 'Won (Order)';
const RQ = 'Rate Quoted';
const LEAD = 'Visited / Lead';
const LOST = 'Lost / Dead';

/** A moment in Pakistan time (UTC+5). */
const pk = (y, m, d, h = 12, min = 0) => new Date(Date.UTC(y, m - 1, d, h - 5, min));
/** yyyy-MM-dd in Pakistan, `offset` days from now. */
const karachiDay = (offset = 0, from = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' })
  .format(new Date(from + offset * DAY));
/** Midnight Pakistan time of a yyyy-MM-dd day. */
const dayStart = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) - 5 * 3600000); };
const weekday = (key) => new Date(`${key}T00:00:00Z`).getUTCDay();
const LONG_AGO = pk(2026, 8, 10);

const site = (id, rep, name, extra = {}) => SITES.map((h) => ({
  site_id: id, rep, region: 'North', site_name: name, buyer_type: 'Dealer', area: 'DHA', contact_name: 'Asif',
  contact_phone: '923001234567', products: 'Tile Adhesives', stage: LEAD, next_followup: dayStart(karachiDay(0)),
  last_note: 'first note', created_at: LONG_AGO, updated_at: LONG_AGO, worked_at: LONG_AGO, note_at: LONG_AGO, ...extra,
})[h] ?? '');
let activityId = 0;
const act = (when, rep, siteId, action, extra = {}) => ACTIVITY.map((h) => ({
  activity_id: `A${String(++activityId).padStart(7, '0')}`, timestamp: when, rep, site_id: siteId, action, ...extra,
})[h] ?? '');

function world({ sites, activity = [] } = {}) {
  activityId = Math.max(activityId, activity.length);
  const lists = [['list', 'value', 'region', 'added_by', 'active', 'sort']];
  ['Tile Adhesives'].forEach((v, i) => lists.push(['product_category', v, '', 'owner', true, (i + 1) * 10]));
  ['Dealer'].forEach((v, i) => lists.push(['buyer_type', v, '', 'owner', true, (i + 1) * 10]));
  ['Price Too High', 'Other'].forEach((v, i) => lists.push(['lost_reason', v, '', 'owner', true, (i + 1) * 10]));
  const diary = makeSpreadsheet({
    Sites: [SITES, ...(sites || [
      site('S000001', 'RIA', 'Askari Homes', { stage: WON, value_rs: 100000, payment_terms: 'Cash', next_followup: '' }),
      site('S000002', 'RIA', 'F-11 Tower'),
      site('S000003', 'AUR', 'Gulberg Mall'),
    ])],
    Activity: [ACTIVITY, ...activity],
    Lists: lists,
    Links: [['role', 'rep', 'token', 'active', 'issued_at'], ['rep', 'RIA', OLD_RIA, false, LONG_AGO], ['rep', 'RIA', RIA, true, LONG_AGO],
      ['rep', 'AUR', AUR, true, LONG_AGO], ['owner', '', ADMIN, true, LONG_AGO]],
  }, { name: 'Sales Diary' });
  const metaData = makeSpreadsheet(metaDataTabs(), { readOnly: true, timeZone: META_TIME_ZONE, name: 'Meta-Data' });
  const app = makeSpreadsheetApp({ byId: { [SALES_DIARY_ID]: diary, [META_DATA_ID]: metaData } });
  const cache = makeCacheService();
  const opened = [];
  const src = loadSrc({
    PropertiesService: makePropertiesService(),
    SpreadsheetApp: { ...app, openById(id) { opened.push(id === SALES_DIARY_ID ? 'diary' : 'meta'); return app.openById(id); } },
    Utilities: makeUtilities(), LockService: makeLockService(), CacheService: cache, HtmlService: makeHtmlService(),
  });
  const tab = (name) => diary.getSheetByName(name);
  const rows = (name, headers) => tab(name).getDataRange().getValues().slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i]])));
  /** What the next call costs: sheet opens, whole-tab reads, and Activity rows read. */
  function cost(call) {
    opened.length = 0;
    const names = ['Links', 'Sites', 'Activity', 'Lists'];
    const before = Object.fromEntries(names.map((t) => [t, tab(t)._reads]));
    const rowsBefore = tab('Activity')._rowsRead;
    const result = call();
    return {
      result, opens: opened.slice(), activityRows: tab('Activity')._rowsRead - rowsBefore,
      reads: Object.fromEntries(names.map((t) => [t, tab(t)._reads - before[t]]).filter(([, n]) => n > 0)),
    };
  }
  return {
    s: src.sandbox, diary, cache, cost,
    sites: () => rows('Sites', SITES), activity: () => rows('Activity', ACTIVITY),
    siteRow: (id) => rows('Sites', SITES).find((r) => r.site_id === id),
    forget: () => cache._store.clear(), // the 6-hour memory gone
  };
}
const thrown = (fn) => { try { fn(); } catch (e) { return e.message; } return 'nothing thrown'; };
const order = (value, terms = 'Cash', note = '', saveId) => ({ order: { value, terms }, note, ...(saveId ? { saveId } : {}) });

// ------------------------------------------------------------------ save_id (ADR-0014)

test('every row a save writes carries its save_id: created, update + contact, details + contact, snooze, order', () => {
  const w = world();
  assert.equal(w.s.repAddSite(RIA, { name: 'New One', buyerType: 'Dealer', followUp: 'tomorrow', saveId: 'saveAdd0001' }).ok, true);
  assert.equal(w.s.repUpdateSite(RIA, 'S000002', { stage: LEAD, followUp: '3days', note: 'x', contact: { name: 'Bilal', phone: '0300 7654321' },
    saveId: 'saveUpd0001' }).ok, true);
  assert.equal(w.s.repEditSite(RIA, 'S000002', { name: 'F-11 B', buyerType: 'Dealer', contactName: 'Kamran', phone: '0300 1112222',
    newPerson: true, saveId: 'saveEdit001' }).ok, true);
  assert.equal(w.s.repSnoozeSite(RIA, 'S000002', { followUp: '1week', saveId: 'saveSnz0001' }).ok, true);
  assert.equal(w.s.repUpdateSite(RIA, 'S000001', order('15000', 'Cash', '', 'saveOrd0001')).ok, true);
  assert.deepEqual(w.activity().map((a) => [a.action, a.save_id]), [['created', 'saveAdd0001'], ['update', 'saveUpd0001'],
    ['contact', 'saveUpd0001'], ['details', 'saveEdit001'], ['contact', 'saveEdit001'], ['snooze', 'saveSnz0001'], ['order', 'saveOrd0001']]);
});

test('a landed save sent again after the 6-hour memory is gone is never run again (found by its save_id)', () => {
  const w = world();
  const add = { name: 'Once', buyerType: 'Dealer', followUp: 'tomorrow', saveId: 'lateAdd0001' };
  const first = plain(w.s.repAddSite(RIA, add));
  const upd = { stage: LEAD, followUp: '3days', note: 'once', saveId: 'lateUpd0001' };
  w.s.repUpdateSite(RIA, 'S000002', upd);
  w.s.repSnoozeSite(RIA, 'S000002', { followUp: '1week', saveId: 'lateSnz0001' });
  w.s.repUpdateSite(RIA, 'S000001', order('20000', 'Credit', '', 'lateOrd0001'));
  const rows = w.activity().length;
  const sites = w.sites().length;
  w.forget();
  const again = plain(w.s.repAddSite(RIA, add));
  assert.equal(again.ok, true);
  assert.equal(again.site.id, first.site.id, 'the site it made then');
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000002', upd)).ok, true);
  assert.equal(plain(w.s.repSnoozeSite(RIA, 'S000002', { followUp: '1week', saveId: 'lateSnz0001' })).ok, true);
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000001', order('99999', 'Cash', 'changed', 'lateOrd0001'))).ok, true);
  assert.equal(w.activity().length, rows, 'nothing written twice');
  assert.equal(w.sites().length, sites, 'no second site');
  assert.equal(w.siteRow('S000001').orders_rs, 20000, 'the order counted once, as it was');
  // Another salesman's save with the same ID is not his.
  w.forget();
  assert.equal(plain(w.s.repUpdateSite(AUR, 'S000003', { stage: LEAD, followUp: '3days', note: 'his own', saveId: 'lateUpd0001' })).ok, true);
  assert.equal(w.activity().length, rows + 1);
});

test('a No answer whose reply was lost, saved again from the Update form (its keys in another order): written once', () => {
  const w = world();
  const seen = { stage: LEAD, value: null, terms: '', lostReason: '', followUp: karachiDay(0) };
  const tap = { stage: LEAD, value: '', terms: '', lostReason: '', followUp: karachiDay(1), note: 'No answer', phone: '', saveId: 'noAnsLost01',
    seen, touched: ['followUp'], noAnswer: true };
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000002', tap)).ok, true);
  const again = { noAnswer: true, saveId: 'noAnsLost01', note: 'No answer', phone: '', followUp: karachiDay(1), lostReason: '', terms: '',
    value: '', stage: LEAD, seen: { ...seen, via: [{ name: 'Asif', phone: '923001234567' }] }, touched: ['followUp'] };
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000002', again)).ok, true);
  assert.equal(w.activity().length, 1, 'the same save: not run again');
});

test('repSaveStatus: the 6-hour memory first; with `since`, the whole save_id column (any order; certain up to 29 days), never anyone else\'s', () => {
  const w = world();
  w.s.repUpdateSite(RIA, 'S000002', { stage: LEAD, followUp: '3days', note: 'a', saveId: 'statusA0001' });
  w.s.repUpdateSite(AUR, 'S000003', { stage: LEAD, followUp: '3days', note: 'b', saveId: 'statusB0001' });
  assert.deepEqual(plain(w.s.repSaveStatus(RIA, ['statusA0001', 'statusB0001'])).landed, ['statusA0001']);
  w.forget();
  assert.deepEqual(plain(w.s.repSaveStatus(RIA, ['statusA0001'])), { ok: true, landed: [] }, 'no since: the memory only');
  const since = Date.now() - 60000;
  const r = plain(w.s.repSaveStatus(RIA, ['statusA0001', 'statusB0001', 'neverSent01'], since));
  assert.deepEqual(r.landed, ['statusA0001'], "AUR's save is not his");
  assert.equal(r.from, 0, 'searched for certain (fix round 3): from says so');
  const old = plain(w.s.repSaveStatus(RIA, ['neverSent01'], Date.now() - 40 * DAY));
  assert.equal(old.from, undefined, 'older than the pending entries are kept (30 days): not claimed');
  assert.equal(plain(w.s.repSaveStatus(RIA, ['neverSent01'], Date.now() - 20 * DAY)).from, 0, 'within it: searched for certain, any age up to there');
  assert.deepEqual(plain(w.s.repSaveStatus(RIA, ['neverSent01'], Date.now() + DAY)), { ok: true, landed: [] }, 'a time to come: no search');
  assert.equal(thrown(() => w.s.repSaveStatus('junk', ['statusA0001'], since)), NO_LINK);
  w.forget();
  w.s.adminPageUpdateSite(ADMIN, 'S000002', { stage: LEAD, followUp: '1week', note: 'from admin', saveId: 'statusC0001' });
  w.forget();
  assert.deepEqual(plain(w.s.adminPageSaveStatus(ADMIN, ['statusC0001', 'statusA0001'], since)).landed, ['statusC0001'], "only the admin's own");
});

test('speed: repSaveStatus reads Activity only with since and only for IDs the memory lacks, from the bottom', () => {
  const w = world();
  w.s.repUpdateSite(RIA, 'S000002', { stage: LEAD, followUp: '3days', note: 'a', saveId: 'speedA00001' });
  const inMemory = w.cost(() => w.s.repSaveStatus(RIA, ['speedA00001'], Date.now() - DAY));
  assert.equal(inMemory.activityRows, 0, 'all in the memory: Activity not read');
  const missing = w.cost(() => w.s.repSaveStatus(RIA, ['speedB00001'], Date.now() - DAY));
  assert.equal(missing.reads.Activity, undefined, 'never the whole tab');
  assert.ok(missing.activityRows > 0);
});

// ------------------------------------------------------------------ Repeat orders (ADR-0016)

test('+ New order: an order row; the totals on the site; its note the last note; work; stage and Rs. unchanged', () => {
  const w = world({ sites: [site('S000001', 'RIA', 'Askari Homes', { stage: WON, value_rs: 100000, payment_terms: 'Cash', next_followup: '',
    no_answer_at: pk(2026, 11, 1) })] });
  const r = plain(w.s.repUpdateSite(RIA, 'S000001', order('15,000', 'Credit', 'second  order', 'order00001')));
  assert.equal(r.ok, true, r.message);
  const row = w.siteRow('S000001');
  assert.deepEqual([row.stage, row.value_rs, row.payment_terms, row.orders, row.orders_rs, row.last_note, row.no_answer_at],
    [WON, 100000, 'Cash', 1, 15000, 'second order', '']);
  assert.ok(row.worked_at > LONG_AGO && row.note_at > LONG_AGO, 'work, with its note');
  const a = w.activity()[0];
  assert.deepEqual([a.action, a.value_rs, a.payment_terms, a.note, a.from_stage, a.to_stage, a.next_followup],
    ['order', 15000, 'Credit', 'second order', '', '', '']);
  assert.deepEqual([r.site.orders, r.site.ordersRs, r.site.value, r.site.tried], [1, 15000, 100000, undefined]);
  w.s.repUpdateSite(RIA, 'S000001', order('35000', 'Cash', '', 'order00002'));
  assert.deepEqual([w.siteRow('S000001').orders, w.siteRow('S000001').orders_rs, w.siteRow('S000001').last_note], [2, 50000, 'second order'],
    'two orders, Rs. 50,000 (the card says "3 orders · Rs. 150,000")');
});

test('+ New order: only on a Won site; Rs. and Cash / Credit needed; never from the admin link; never twice for one save', () => {
  const w = world();
  for (const [input, message] of [
    [order('15000', 'Cash'), null],
    [order('', 'Cash'), 'Type the Rs. of this order.'],
    [order('15000', ''), 'Tap Cash or Credit.'],
    [order('15000', 'Cash', 'x'.repeat(501)), 'The note is too long (500 letters at most).'],
  ]) {
    const r = plain(w.s.repUpdateSite(RIA, 'S000002', input));
    assert.deepEqual(r, { ok: false, message: 'This site is not at Won (Order) now. Open it to check.' }, 'F-11 Tower is not won');
    if (message) assert.deepEqual(plain(w.s.repUpdateSite(RIA, 'S000001', input)), { ok: false, message });
  }
  assert.equal(thrown(() => w.s.repUpdateSite(RIA, 'S000003', order('15000', 'Cash'))), "That site isn't in your list.");
  assert.deepEqual(plain(w.s.adminPageUpdateSite(ADMIN, 'S000001', order('15000', 'Cash'))),
    { ok: false, message: "A new order is added from the salesman's own page." });
  const first = plain(w.s.repUpdateSite(RIA, 'S000001', order('15000', 'Cash', '', 'orderOnce01')));
  const again = plain(w.s.repUpdateSite(RIA, 'S000001', order('99000', 'Credit', 'changed', 'orderOnce01')));
  assert.deepEqual(again, { ...first, notice: 'This was already saved earlier. Open the site to change it.' },
    'sent again with changes: never run again (report), and he is told');
  assert.equal(w.activity().filter((a) => a.action === 'order').length, 1);
});

// ------------------------------------------------------------------ ✓ Met, No answer, Sundays, notes

test('✓ Met: an Update with the note "Met" and the exact date sent; a day more than 14 days past is refused', () => {
  const w = world();
  const date = karachiDay(3);
  const r = plain(w.s.repUpdateSite(RIA, 'S000002', { stage: LEAD, followUp: date, note: 'Met', saveId: 'met0000001',
    seen: { stage: LEAD, value: null, terms: '', lostReason: '', followUp: karachiDay(0) }, touched: ['followUp'] }));
  assert.equal(r.ok, true, r.message);
  const row = w.siteRow('S000002');
  assert.equal(row.next_followup.getTime(), dayStart(date).getTime());
  assert.equal(row.last_note, 'Met');
  assert.ok(row.worked_at > LONG_AGO, 'work');
  assert.deepEqual([w.activity()[0].action, w.activity()[0].note], ['update', 'Met']);
  // (fix round 2: up to 14 days late it saves with today, see R3)
  assert.deepEqual(plain(w.s.repUpdateSite(RIA, 'S000002', { stage: LEAD, followUp: karachiDay(-15), note: 'Met' })),
    { ok: false, message: 'Pick a follow-up date from today to a year ahead.' }, 'sent again far too late: refused');
});

test('No answer: work, worked_at and no_answer_at; the last note stays; cleared by his next work save, not by a snooze or the admin', () => {
  const w = world();
  const r = plain(w.s.repUpdateSite(RIA, 'S000002', { stage: LEAD, followUp: karachiDay(1), note: 'No answer', noAnswer: true,
    saveId: 'noAns00001' }));
  assert.equal(r.ok, true, r.message);
  let row = w.siteRow('S000002');
  assert.deepEqual([row.last_note, row.note_at.getTime()], ['first note', LONG_AGO.getTime()], 'the real last note stays (S15-20)');
  assert.ok(row.worked_at > LONG_AGO && row.no_answer_at > LONG_AGO);
  assert.equal(r.site.tried, karachiDay(0));
  assert.deepEqual([w.activity()[0].action, w.activity()[0].note], ['update', 'No answer']);
  w.s.repSnoozeSite(RIA, 'S000002', { followUp: '1week' });
  w.s.adminPageUpdateSite(ADMIN, 'S000002', { stage: LEAD, followUp: '1week', note: 'admin note' });
  assert.notEqual(w.siteRow('S000002').no_answer_at, '', 'a snooze or the admin: still "Tried …"');
  const next = plain(w.s.repUpdateSite(RIA, 'S000002', { stage: LEAD, followUp: '3days', note: 'spoke to him' }));
  row = w.siteRow('S000002');
  assert.deepEqual([row.no_answer_at, row.last_note, next.site.tried], ['', 'spoke to him', undefined]);
  // From the admin's link it is an ordinary note.
  w.s.adminPageUpdateSite(ADMIN, 'S000002', { stage: LEAD, followUp: '3days', note: 'No answer', noAnswer: true });
  assert.deepEqual([w.siteRow('S000002').last_note, w.siteRow('S000002').no_answer_at], ['Admin: No answer', '']);
});

test('Sundays (S15-19): Tomorrow, 3 days, 1 week and Snooze move to Monday; a picked Sunday is allowed', () => {
  const w = world();
  const s = w.s;
  // 2026-12-05 is a Saturday, 2026-12-03 a Thursday, 2026-11-29 a Sunday.
  assert.equal(s.followUpKey_('tomorrow', '2026-12-05'), '2026-12-07');
  assert.equal(s.followUpKey_('3days', '2026-12-03'), '2026-12-07');
  assert.equal(s.followUpKey_('1week', '2026-11-29'), '2026-12-07');
  assert.equal(s.followUpKey_('tomorrow', '2026-12-03'), '2026-12-04', 'other days as they were');
  assert.equal(s.followUpKey_('2026-12-06', '2026-12-03'), '2026-12-06', 'Pick date: a Sunday if he chose it');
  const cur = { stage: LEAD, followUp: '' };
  assert.equal(plain(s.checkSnooze_({ followUp: '3days' }, cur, '2026-12-03')).followUp, '2026-12-07');
  assert.equal(plain(s.checkSnooze_({ followUp: '1week' }, cur, '2026-12-05')).followUp, '2026-12-12');
});

test('notes: 500 letters kept whole; 501 refused; a line break is a space', () => {
  const w = world();
  const long = 'n'.repeat(250) + '\n' + 'm'.repeat(249);
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000002', { stage: LEAD, followUp: '3days', note: long })).ok, true);
  assert.equal(w.siteRow('S000002').last_note, `${'n'.repeat(250)} ${'m'.repeat(249)}`);
  assert.equal(w.siteRow('S000002').last_note.length, 500);
  assert.equal(plain(w.s.repAddSite(RIA, { name: 'Long', buyerType: 'Dealer', followUp: 'tomorrow', note: 'x'.repeat(500) })).ok, true);
  assert.deepEqual(plain(w.s.repAddSite(RIA, { name: 'Longer', buyerType: 'Dealer', followUp: 'tomorrow', note: 'x'.repeat(501) })),
    { ok: false, message: 'The note is too long (500 letters at most).' });
});

// ------------------------------------------------------------------ Site history (ADR-0015)

function historyWorld(count = 14) {
  activityId = 0;
  const base = Date.now() - 20 * DAY;
  const at = (i) => new Date(base + i * 3600000);
  const activity = [
    act(at(0), 'AUR', 'S000002', 'created', { to_stage: LEAD, note: 'met him first' }),
    act(at(1), 'AUR', 'S000002', 'stage_change', { from_stage: LEAD, to_stage: RQ, value_rs: 42000, payment_terms: 'Credit', note: 'rate zyada hai' }),
    act(at(2), 'admin', 'S000002', 'update', { note: 'Admin: call the consultant', next_followup: dayStart(karachiDay(2)) }),
    act(at(3), 'RIA', 'S000002', 'snooze', { next_followup: dayStart('2026-12-01') }),
    act(at(4), 'RIA', 'S000002', 'details', { note: 'Phone 923001234567 → 923211234567' }),
    act(at(5), 'RIA', 'S000002', 'contact', { note: 'New contact: Bilal · 923001110001 (was Asif · 923001234567)' }),
    act(at(6), 'RIA', 'S000001', 'order', { value_rs: 15000, payment_terms: 'Cash', note: 'repeat' }),
    act(at(7), 'RIA', 'S000003', 'update', { note: 'not his' }),
    act('', 'RIA', 'S000002', 'update', { note: 'no date: skipped' }),
  ];
  for (let i = 0; i < count - 6; i++) activity.push(act(at(8 + i), 'RIA', 'S000002', 'update', { note: `visit ${i + 1}` }));
  return world({
    sites: [site('S000001', 'RIA', 'Askari Homes', { stage: WON, value_rs: 100000, payment_terms: 'Cash' }),
      site('S000002', 'RIA', 'Handed Over', { created_at: at(0) }), site('S000003', 'AUR', 'Gulberg Mall')],
    activity,
  });
}

test('repSiteHistory: his site\'s 10 newest lines, newest first; More pages back; who did it; the formats', () => {
  const w = historyWorld();
  const page1 = plain(w.s.repSiteHistory(RIA, 'S000002'));
  assert.equal(page1.ok, true);
  assert.equal(page1.rows.length, 10);
  assert.equal(page1.more, true);
  assert.match(page1.rows[0].t, /^\w{3} \d+ \w{3} · visit 8$/);
  const page2 = plain(w.s.repSiteHistory(RIA, 'S000002', page1.rows[9].id));
  assert.equal(page2.more, false);
  const all = page1.rows.concat(page2.rows).map((r) => r.t.replace(/^\w{3} \d+ \w{3} · /, ''));
  assert.deepEqual(all.slice(-6), [
    'New contact: Bilal · 0300 1110001 (was Asif · 0300 1234567)',
    'Details: Phone 0300 1234567 → 0321 1234567',
    'Snoozed to Tue 1 Dec',
    'call the consultant · by Admin',
    'Rate Quoted Rs. 42,000 Credit · rate zyada hai · by AUR',
    'New site · met him first · by AUR',
  ], 'contact changes as their note; the admin\'s without "Admin: "; an earlier salesman\'s with his code');
  assert.equal(all.length, 14, 'every row of the site (one with no date skipped), no other site\'s');
  const ids = page1.rows.concat(page2.rows).map((r) => r.id);
  assert.deepEqual(ids, ids.slice().sort().reverse(), 'newest first');
  assert.deepEqual(plain(w.s.repSiteHistory(RIA, 'S000001')).rows.map((r) => r.t.replace(/^\w{3} \d+ \w{3} · /, '')), ['Order Rs. 15,000 Cash · repeat']);
});

test('repSiteHistory privacy (ADR-0015): nothing for a site that is not his now; junk and cancelled codes refused', () => {
  const w = historyWorld();
  assert.deepEqual(plain(w.s.repSiteHistory(RIA, 'S000003')), { ok: true, rows: [], more: false }, "AUR's site: nothing");
  assert.deepEqual(plain(w.s.repSiteHistory(AUR, 'S000002')), { ok: true, rows: [], more: false },
    'AUR made its first rows, but it is RIA\'s now: nothing');
  for (const bad of ['S000999', 'junk', null, 42]) assert.deepEqual(plain(w.s.repSiteHistory(RIA, bad)).rows, []);
  for (const code of ['junk', OLD_RIA, ADMIN]) assert.equal(thrown(() => w.s.repSiteHistory(code, 'S000002')), NO_LINK);
});

test('speed: repSiteHistory reads Links and Sites once, Activity from the bottom in blocks, never whole; writes nothing', () => {
  activityId = 0;
  const old = Date.now() - 400 * DAY;
  const activity = Array.from({ length: 1500 }, (_, i) => act(new Date(old + i * 60000), 'RIA', 'S000001', 'update', { note: `old ${i}` }));
  for (let i = 0; i < 3; i++) activity.push(act(new Date(Date.now() - (3 - i) * 3600000), 'RIA', 'S000002', 'update', { note: `new ${i}` }));
  const w = world({ sites: [site('S000001', 'RIA', 'Old Site'), site('S000002', 'RIA', 'New Site', { created_at: new Date(Date.now() - 5 * 3600000) })],
    activity });
  const writes = w.diary._writes().length;
  w.s.repLoad(RIA); // the first call of the day reads the salesmen
  const c = w.cost(() => plain(w.s.repSiteHistory(RIA, 'S000002')));
  assert.deepEqual(c.result.rows.length, 3);
  assert.deepEqual(c.opens, ['diary']);
  assert.deepEqual(c.reads, { Links: 1, Sites: 1 }, 'Activity is never read whole');
  assert.ok(c.activityRows <= 501 + 3, `one block from the bottom (and its 3 rows): ${c.activityRows} rows`);
  assert.equal(w.diary._writes().length, writes);
});

// ------------------------------------------------------------------ His scoreboard (S15-16, S15-21)

test('repScoreboard: his This month Won Rs. exactly as his Summary shows it (repeat orders in), his target, only his', () => {
  activityId = 0;
  const now = new Date();
  const month = karachiDay(0).slice(0, 7);
  const first = dayStart(`${month}-01`).getTime() + 3600000;
  const w = world({
    sites: [site('S000001', 'RIA', 'Askari Homes', { stage: WON, value_rs: 100000, payment_terms: 'Cash', next_followup: '' }),
      site('S000002', 'RIA', 'Won Now', { stage: WON, value_rs: 200000, payment_terms: 'Cash', next_followup: '' }),
      site('S000003', 'AUR', 'Gulberg Mall', { stage: WON, value_rs: 999000, payment_terms: 'Cash' })],
    activity: [
      act(new Date(first), 'RIA', 'S000002', 'stage_change', { from_stage: RQ, to_stage: WON, value_rs: 200000, payment_terms: 'Cash' }),
      act(new Date(first + 60000), 'RIA', 'S000001', 'order', { value_rs: 15000, payment_terms: 'Cash' }),
      act(new Date(first + 120000), 'AUR', 'S000003', 'stage_change', { from_stage: RQ, to_stage: WON, value_rs: 999000, payment_terms: 'Cash' }),
    ],
  });
  const sb = plain(w.s.repScoreboard(RIA));
  const summary = plain(w.s.repSummary(RIA, 'this-month'));
  assert.equal(sb.won, 215000);
  assert.equal(summary.tiles.find((t) => t.l === 'Won').rs, 'Rs. 215,000', 'the same as his Summary\'s This month');
  assert.equal(sb.month, month);
  assert.equal(sb.target, plain(w.s.repLoad(RIA)).target.amount);
  assert.ok(!JSON.stringify(sb).includes('999'), 'nothing of AUR\'s');
  assert.deepEqual(Object.keys(sb).sort(), ['month', 'ok', 'plus', 'streak', 'target', 'today', 'won']);
  for (const code of ['junk', OLD_RIA, ADMIN]) assert.equal(thrown(() => w.s.repScoreboard(code)), NO_LINK);
  assert.ok(now);
});

/** His streak on a day `today` (yyyy-MM-dd, noon), with work on the given days: { RIA: [...], AUR: [...] }. */
function streakOn(today, days, { action = 'update' } = {}) {
  activityId = 0;
  const activity = [];
  for (const [rep, list] of Object.entries(days)) {
    for (const d of list) activity.push(act(new Date(dayStart(d).getTime() + 10 * 3600000), rep, rep === 'RIA' ? 'S000002' : 'S000003', action));
  }
  activity.sort((a, b) => a[1] - b[1]);
  const w = world({ activity });
  const now = new Date(dayStart(today).getTime() + 12 * 3600000);
  return plain(w.s.scoreboardFor_(w.diary, { rep: 'RIA', region: 'North', target: null }, now));
}
const daysBefore = (key, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${key}T00:00:00Z`) - (i + 1) * DAY).toISOString().slice(0, 10));

test('streak: working days in a row with real work; Sundays and team-idle days skipped; today once worked; 30+', () => {
  // Wednesday 2 December 2026. Mon 30 Nov, Sat 28 Nov, Fri 27 Nov he worked; Sun 29 Nov nobody (a Sunday).
  assert.equal(streakOn('2026-12-02', { RIA: ['2026-11-30', '2026-11-28', '2026-11-27'], AUR: ['2026-12-01'] }).streak, 0,
    'Tue 1 Dec AUR worked, he didn\'t: broken (today not worked yet: from yesterday)');
  const s = streakOn('2026-12-02', { RIA: ['2026-12-01', '2026-11-30', '2026-11-28', '2026-11-27'], AUR: ['2026-11-26'] });
  assert.deepEqual([s.streak, s.today], [4, false], 'Sunday skipped; stops at Thu 26 Nov (AUR worked, he did not)');
  assert.equal(streakOn('2026-12-02', { RIA: ['2026-12-02', '2026-12-01'], AUR: ['2026-11-30'] }).streak, 2, 'today counts once worked');
  assert.equal(streakOn('2026-12-02', { RIA: ['2026-12-01', '2026-11-28'], AUR: [] }).streak, 2,
    'Mon 30 Nov nobody worked (a holiday): skipped, never breaking it');
  assert.equal(streakOn('2026-12-02', { RIA: ['2026-12-01'], AUR: [] }, { action: 'snooze' }).streak, 0, 'a snooze is not work');
  const many = streakOn('2026-12-31', { RIA: daysBefore('2026-12-31', 40).filter((d) => weekday(d) !== 0) });
  assert.deepEqual([many.streak, many.plus], [30, true], '30+');
  assert.equal(streakOn('2026-12-02', { RIA: ['2026-12-01'], AUR: [] }, { action: 'order' }).streak, 1, 'a repeat order is work');
});

test('speed: repScoreboard opens Sales Diary once, reads Sites once, Activity never whole; writes nothing', () => {
  const w = world();
  const writes = w.diary._writes().length;
  w.s.repLoad(RIA);
  const c = w.cost(() => plain(w.s.repScoreboard(RIA)));
  assert.equal(c.result.ok, true);
  assert.deepEqual(c.opens, ['diary']);
  assert.deepEqual(c.reads, { Links: 1, Sites: 1 });
  assert.equal(w.diary._writes().length, writes);
});

// ------------------------------------------------------------------ Counting repeat orders

/** A month with a won site, a repeat order on a site won long ago, and a quote revised inside the period. */
function countWorld() {
  activityId = 0;
  return world({
    sites: [site('S000001', 'RIA', 'Askari Homes', { stage: WON, value_rs: 100000, payment_terms: 'Cash', next_followup: '' }),
      site('S000002', 'RIA', 'Won Now', { stage: WON, value_rs: 300000, payment_terms: 'Credit', next_followup: '' }),
      site('S000004', 'RIA', 'Quoted', { stage: RQ, value_rs: 450000, payment_terms: 'Cash' }),
      site('S000003', 'AUR', 'Gulberg Mall')],
    activity: [
      act(pk(2026, 11, 2, 9), 'RIA', 'S000002', 'stage_change', { from_stage: RQ, to_stage: WON, value_rs: 300000, payment_terms: 'Credit' }),
      act(pk(2026, 11, 2, 10), 'RIA', 'S000004', 'stage_change', { from_stage: LEAD, to_stage: RQ, value_rs: 400000, payment_terms: 'Cash' }),
      act(pk(2026, 11, 3, 9), 'RIA', 'S000004', 'update', { value_rs: 450000, payment_terms: 'Cash', note: 'revised' }),
      act(pk(2026, 11, 3, 11), 'RIA', 'S000001', 'order', { value_rs: 15000, payment_terms: 'Cash', note: 'repeat' }),
      act(pk(2026, 11, 3, 12), 'RIA', 'S000004', 'order', { value_rs: 7000, payment_terms: 'Cash' }),
    ],
  });
}
const NOW = pk(2026, 11, 4, 12);

test('summaries: a repeat order is won Rs. on its own day (running and finished); never a site\'s won or quoted Rs.', () => {
  const w = countWorld();
  const week = plain(w.s.repSummaryFor_(w.diary, 'RIA', 'this-week', NOW));
  const won = week.tiles.find((t) => t.l === 'Won');
  assert.deepEqual([won.n, won.rs], ['1', 'Rs. 322,000'], 'one site won; its Rs. plus two repeat orders');
  assert.deepEqual(won.ids, ['S000002']);
  assert.deepEqual(plain(won.o).map((o) => o.id), ['S000001', 'S000004'], 'each repeat order its own line, biggest first');
  assert.match(won.o[0].p, /^Repeat order Rs\. 15,000 · Cash · Tue 3 Nov$/);
  const quotes = week.tiles.find((t) => t.l === 'Quotes');
  assert.deepEqual([quotes.n, quotes.rs], ['1', 'Rs. 450,000'], 'the last price inside the period; the order row never counts as a quote price');
  const table = week.tables.find((t) => t.h === 'Won');
  assert.equal(table.n, '1 + 2 repeat orders');
  assert.deepEqual(table.rows.map((r) => `${r.c[0]} ${r.s || ''} ${r.c[1]}`), ['Won Now · Credit Rs. 300,000', 'Askari Homes · repeat order Rs. 15,000',
    'Quoted · repeat order Rs. 7,000']);
  assert.ok(week.text.includes('- Askari Homes · repeat order Rs. 15,000'));
  assert.ok(week.text.includes('Won Rs. includes 2 repeat orders'));
  const worked = week.tiles.find((t) => t.l === 'Sites worked');
  assert.equal(worked.n, '3', 'an order is work');
  // Finished: Last month (November) seen from December, as the period ended.
  const last = plain(w.s.repSummaryFor_(w.diary, 'RIA', 'last-month', pk(2026, 12, 2, 12)));
  assert.equal(last.tiles.find((t) => t.l === 'Won').rs, 'Rs. 322,000');
  assert.equal(last.tiles.find((t) => t.l === 'Quotes').rs, 'Rs. 450,000');
});

test('summaries: Won 0 shows its Rs. when there are only repeat orders; the team table and % add them', () => {
  activityId = 0;
  const w = world({
    sites: [site('S000001', 'RIA', 'Askari Homes', { stage: WON, value_rs: 100000, payment_terms: 'Cash', next_followup: '' })],
    activity: [act(pk(2026, 11, 3, 11), 'RIA', 'S000001', 'order', { value_rs: 15000, payment_terms: 'Cash' })],
  });
  const month = plain(w.s.repSummaryFor_(w.diary, 'RIA', 'this-month', NOW));
  const won = month.tiles.find((t) => t.l === 'Won');
  assert.deepEqual([won.n, won.rs, won.ids.length, won.o.length], ['0', 'Rs. 15,000', 0, 1]);
  assert.ok(month.text.includes('Won 0 · Rs. 15,000 (repeat orders)'));
  assert.ok(/Won\s+0\s+15,000/.test(month.text), 'the monospace line shows the Rs.');
  assert.equal(month.target.won, 'Won Rs. 15,000', 'the target bar counts it');
  const team = plain(w.s.teamSummaryFor_(w.diary, 'this-month', NOW));
  const row = team.tables[0].rows.find((r) => r.rep === 'RIA');
  assert.equal(row.c[3], '0.02M', 'Won in the team table');
  assert.ok(team.cards.some((c) => c.id === 'S000001'), 'the admin\'s reply brings the card of a listed site');
});

test('the daily message: repeat orders under Won by whoever saved them, "(repeat)"; the total shows the Rs.', () => {
  activityId = 0;
  const w = world({
    sites: [site('S000001', 'RIA', 'Askari Homes', { stage: WON, value_rs: 100000, payment_terms: 'Cash', next_followup: '' }),
      site('S000002', 'RIA', 'Won Now', { stage: WON, value_rs: 300000, payment_terms: 'Credit', next_followup: '' })],
    activity: [act(pk(2026, 11, 3, 9), 'RIA', 'S000001', 'order', { value_rs: 15000, payment_terms: 'Cash' })],
  });
  let north = plain(w.s.dailyFor_(w.diary, '2026-11-03', NOW)).regions[0].text;
  assert.ok(north.includes('\n1 activity · Won 0 Rs. 15,000 (repeat orders)\n'), north);
  assert.ok(north.includes('*RIA* · 1 activity\nWon: Askari Homes Rs. 15,000 (repeat)'), north);
  assert.ok(!north.includes('Followed up'), 'named under Won, not also Followed up');
  activityId = 0;
  const w2 = world({
    sites: [site('S000001', 'RIA', 'Askari Homes', { stage: WON, value_rs: 100000, payment_terms: 'Cash', next_followup: '' }),
      site('S000002', 'RIA', 'Won Now', { stage: WON, value_rs: 300000, payment_terms: 'Credit', next_followup: '' })],
    activity: [act(pk(2026, 11, 3, 9), 'RIA', 'S000002', 'stage_change', { from_stage: RQ, to_stage: WON, value_rs: 300000, payment_terms: 'Credit' }),
      act(pk(2026, 11, 3, 10), 'RIA', 'S000002', 'order', { value_rs: 400000, payment_terms: 'Cash' }),
      act(pk(2026, 11, 3, 11), 'RIA', 'S000001', 'order', { value_rs: 15000, payment_terms: 'Cash' })],
  });
  north = plain(w2.s.dailyFor_(w2.diary, '2026-11-03', NOW)).regions[0].text;
  assert.ok(north.includes('Won: Won Now Rs. 400,000 (repeat), Won Now Rs. 300,000, Askari Homes Rs. 15,000 (repeat)'), north);
  assert.ok(north.includes('Won 1 Rs. 715,000'), 'the won site keeps its own Rs.; repeat orders add on top');
});

test('✓ Met and No answer are work: Followed up in the daily message, sites worked in summaries', () => {
  activityId = 0;
  const w = world({
    sites: [site('S000001', 'RIA', 'Askari Homes'), site('S000002', 'RIA', 'F-11 Tower')],
    activity: [act(pk(2026, 11, 3, 9), 'RIA', 'S000001', 'update', { note: 'Met', next_followup: pk(2026, 11, 6, 0) }),
      act(pk(2026, 11, 3, 10), 'RIA', 'S000002', 'update', { note: 'No answer', next_followup: pk(2026, 11, 4, 0) })],
  });
  const north = plain(w.s.dailyFor_(w.diary, '2026-11-03', NOW)).regions[0].text;
  assert.ok(north.includes('*RIA* · 2 activities\nFollowed up: Askari Homes, F-11 Tower'), north);
  const week = plain(w.s.repSummaryFor_(w.diary, 'RIA', 'this-week', NOW));
  assert.equal(week.tiles.find((t) => t.l === 'Sites worked').n, '2');
});

test("the admin's data: this month's repeat orders (site, its salesman now, Rs., day) and their sites' cards; the feed", () => {
  activityId = 0;
  const now = new Date();
  const w = world({
    sites: [site('S000001', 'AUR', 'Askari Homes', { stage: WON, value_rs: 100000, payment_terms: 'Cash', next_followup: '' })],
    activity: [act(new Date(now.getTime() - 3600000), 'RIA', 'S000001', 'order', { value_rs: 15000, payment_terms: 'Cash', note: 'repeat' })],
  });
  const data = plain(w.s.adminPageLoad(ADMIN));
  assert.deepEqual(data.orders, [{ site: 'S000001', rep: 'AUR', value: 15000, day: karachiDay(0, now.getTime() - 3600000) }],
    'counted for the site\'s salesman now');
  assert.ok(data.sites.some((c) => c.id === 'S000001'), 'the card of a site won in an earlier month comes with it');
  if (data.feed.length) assert.deepEqual([data.feed[0].action, data.feed[0].value, data.feed[0].terms], ['order', 15000, 'Cash']);
});

// ------------------------------------------------------------------ The light first page (ADR-0014)

test('the light page: the code, and a one-way scramble of it (SHA-256, 32 hex); doGet reads only Links', () => {
  const w = world();
  assert.equal(w.s.codeHash_(RIA), crypto.createHash('sha256').update(RIA).digest('hex').slice(0, 32));
  const c = w.cost(() => w.s.doGet({ parameter: { k: RIA } }));
  assert.deepEqual(c.reads, { Links: 1 });
  assert.equal(c.activityRows, 0);
});

// ------------------------------------------------------------------ Fix round 1 (cold reviews)

const ALREADY = 'This was already saved earlier. Open the site to change it.';

test('fix S3: sent again changed after the 6-hour memory is gone: not run again, and he is told (the sheet keeps the first)', () => {
  const w = world();
  const upd = { stage: LEAD, followUp: '3days', note: 'first text', saveId: 'changed0001' };
  w.s.repUpdateSite(RIA, 'S000002', upd);
  w.forget();
  const same = plain(w.s.repUpdateSite(RIA, 'S000002', upd));
  assert.equal(same.notice, undefined, 'the same save again: nothing to say');
  w.forget();
  const changed = plain(w.s.repUpdateSite(RIA, 'S000002', { ...upd, note: 'second text' }));
  assert.equal(changed.ok, true);
  assert.equal(changed.notice, ALREADY);
  assert.equal(w.siteRow('S000002').last_note, 'first text');
  assert.equal(w.activity().length, 1);
});

test('fix S3: + New order sent again changed (within 6 hours): never run again, and he is told', () => {
  const w = world();
  w.s.repUpdateSite(RIA, 'S000001', order('15000', 'Cash', '', 'orderChg001'));
  const again = plain(w.s.repUpdateSite(RIA, 'S000001', order('15000', 'Cash', '', 'orderChg001')));
  assert.equal(again.notice, undefined);
  const changed = plain(w.s.repUpdateSite(RIA, 'S000001', order('25000', 'Cash', '', 'orderChg001')));
  assert.equal(changed.notice, ALREADY);
  assert.equal(w.siteRow('S000001').orders_rs, 15000);
});

test('fix round 2 (R2): a quote sent again after 6 hours with another Rs. is told; the same quote is not', () => {
  const w = world();
  const seen = { stage: LEAD, value: null, terms: '', lostReason: '', followUp: karachiDay(0), contact: { name: 'Asif', phone: '923001234567' } };
  const quote = { stage: RQ, value: '300000', terms: 'Credit', lostReason: '', followUp: '3days', note: 'quoted', seen, touched: ['stage', 'money', 'followUp'],
    saveId: 'quoteChg001' };
  assert.equal(w.s.repUpdateSite(RIA, 'S000002', quote).ok, true);
  w.forget();
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000002', quote)).notice, undefined, 'the same save: nothing to say');
  for (const changed of [{ value: '350000' }, { terms: 'Cash' }, { stage: 'Sample / Trial', value: '', terms: '' }]) {
    w.forget();
    const r = plain(w.s.repUpdateSite(RIA, 'S000002', { ...quote, ...changed }));
    assert.deepEqual([r.ok, r.notice], [true, ALREADY], JSON.stringify(changed));
  }
  assert.equal(w.siteRow('S000002').value_rs, 300000, 'the sheet keeps the first');
  assert.equal(w.activity().length, 1);
  // A note-only Update (same stage, money untouched) changed in its follow-up day: told too.
  const note = { stage: LEAD, value: '', terms: '', lostReason: '', followUp: karachiDay(2), note: 'call later', seen, touched: ['followUp'], saveId: 'dayChg00001' };
  const w2 = world();
  assert.equal(w2.s.repUpdateSite(RIA, 'S000002', note).ok, true);
  w2.forget();
  assert.equal(plain(w2.s.repUpdateSite(RIA, 'S000002', note)).notice, undefined);
  w2.forget();
  assert.equal(plain(w2.s.repUpdateSite(RIA, 'S000002', { ...note, followUp: karachiDay(5) })).notice, ALREADY);
});

test('fix round 2 (R2): a contact-only Update sent again the same after 6 hours says nothing (its contact row is not compared)', () => {
  const w = world();
  const seen = { stage: LEAD, value: null, terms: '', lostReason: '', followUp: karachiDay(0), contact: { name: 'Asif', phone: '923001234567' } };
  const input = { stage: LEAD, followUp: karachiDay(0), note: '', contact: { name: 'Bilal', phone: '0300 7654321' }, seen, touched: [],
    saveId: 'contactOnly1' };
  const first = plain(w.s.repUpdateSite(RIA, 'S000002', input));
  assert.equal(first.ok, true);
  assert.deepEqual(w.activity().map((a) => a.action), ['contact']);
  w.forget();
  const again = plain(w.s.repUpdateSite(RIA, 'S000002', input));
  assert.deepEqual([again.ok, again.notice], [true, undefined]);
  assert.equal(w.activity().length, 1);
});

test('fix round 2 (R2): Edit details sent again after 6 hours, edited: never run again, and he is told; unedited: nothing to say', () => {
  const w = world();
  const edit = { name: 'F-11 Tower B', buyerType: 'Dealer', contactName: 'Asif', phone: '923001234567', products: ['Tile Adhesives'], area: 'DHA',
    seen: { contact: { name: 'Asif', phone: '923001234567' } }, saveId: 'editChg0001' };
  assert.equal(w.s.repEditSite(RIA, 'S000002', edit).ok, true);
  w.forget();
  assert.equal(plain(w.s.repEditSite(RIA, 'S000002', edit)).notice, undefined);
  w.forget();
  const r = plain(w.s.repEditSite(RIA, 'S000002', { ...edit, name: 'F-11 Tower C' }));
  assert.deepEqual([r.ok, r.notice], [true, ALREADY]);
  assert.equal(w.siteRow('S000002').site_name, 'F-11 Tower B', 'the sheet keeps the first');
  assert.equal(w.activity().length, 1);
});

const T1_SEEN = { stage: LEAD, value: null, terms: '', lostReason: '', followUp: karachiDay(0), contact: { name: 'Asif', phone: '923001234567' } };
const sentTwice = (w, input) => { w.s.repUpdateSite(RIA, 'S000002', input); w.forget(); return plain(w.s.repUpdateSite(RIA, 'S000002', input)); };

test('fix round 3 (T1a): an identical resend of a late exact day (saved as today) says nothing after 6 hours', () => {
  const r = sentTwice(world(), { stage: LEAD, followUp: karachiDay(-3), note: 'late one', seen: T1_SEEN, touched: ['followUp'], saveId: 'idLate00001' });
  assert.deepEqual([r.ok, r.notice], [true, undefined]);
});

test('fix round 3 (T1b): an identical resend of a number added with no note ("Phone added …" row) says nothing', () => {
  const w = world({ sites: [site('S000001', 'RIA', 'A'), site('S000002', 'RIA', 'F-11 Tower', { contact_phone: '' })] });
  const r = sentTwice(w, { stage: RQ, value: '300000', terms: 'Credit', lostReason: '', followUp: '3days', note: '', phone: '0300 7654321',
    seen: { ...T1_SEEN, contact: { name: 'Asif', phone: '' } }, touched: ['stage', 'money', 'followUp'], saveId: 'idPhone0001' });
  assert.equal(w.activity()[0].note, 'Phone added 923007654321');
  assert.deepEqual([r.ok, r.notice], [true, undefined]);
});

test('fix round 3 (T1c): an identical resend of his own note starting "Admin: " says nothing', () => {
  const r = sentTwice(world(), { stage: LEAD, followUp: '3days', note: 'Admin: said call back', seen: T1_SEEN, touched: ['followUp'], saveId: 'idAdmin0001' });
  assert.deepEqual([r.ok, r.notice], [true, undefined]);
});

test('fix round 3 (T2): sent again after 6 hours with another Lost reason or another new contact person: he is told; the same: not', () => {
  const seen = { stage: LEAD, value: null, terms: '', lostReason: '', followUp: karachiDay(0), contact: { name: 'Asif', phone: '923001234567' } };
  const lost = { stage: LOST, lostReason: 'Price Too High', note: 'gone', seen, touched: ['stage', 'lostReason'], saveId: 'idLost00001' };
  let w = world();
  const first = plain(w.s.repUpdateSite(RIA, 'S000002', lost));
  assert.equal(first.ok, true, first.message);
  w.forget();
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000002', lost)).notice, undefined);
  w.forget();
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000002', { ...lost, lostReason: 'Other' })).notice, ALREADY, 'another Lost reason');
  const both = { stage: LEAD, followUp: '3days', note: 'met the new man', contact: { name: 'Bilal', phone: '0300 7654321' }, seen,
    touched: ['followUp'], saveId: 'idBoth00001' };
  w = world();
  assert.equal(w.s.repUpdateSite(RIA, 'S000002', both).ok, true);
  assert.deepEqual(w.activity().map((a) => a.action), ['update', 'contact']);
  w.forget();
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000002', both)).notice, undefined, 'the same: nothing to say');
  for (const contact of [{ name: 'Kamran', phone: '0300 7654321' }, { name: 'Bilal', phone: '0300 1112222' }, undefined]) {
    w.forget();
    assert.equal(plain(w.s.repUpdateSite(RIA, 'S000002', { ...both, contact })).notice, ALREADY, JSON.stringify(contact));
  }
  assert.equal(w.siteRow('S000002').contact_name, 'Bilal', 'the sheet keeps the first');
});

test('fix round 4 (U3): a note-only Keep save sent again after 6 hours, the day moved by the admin meanwhile: nothing to say; a changed day he picked: told', () => {
  const w = world();
  const dayCol = SITES.indexOf('next_followup') + 1;
  // the admin moved the follow-up after his form opened; his save keeps the day (untouched)
  w.diary.getSheetByName('Sites').getRange(3, dayCol).setValues([[dayStart(karachiDay(4))]]);
  const keep = { stage: LEAD, followUp: karachiDay(0), note: 'called him', touched: [], saveId: 'keepDay0001',
    seen: { stage: LEAD, value: null, terms: '', lostReason: '', followUp: karachiDay(0), contact: { name: 'Asif', phone: '923001234567' } } };
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000002', keep)).ok, true);
  assert.equal(w.siteRow('S000002').next_followup.getTime(), dayStart(karachiDay(4)).getTime(), 'the admin\'s day stays');
  w.forget();
  const r = plain(w.s.repUpdateSite(RIA, 'S000002', keep));
  assert.deepEqual([r.ok, r.notice], [true, undefined], 'the same save: nothing to say');
  // a day he picked himself, sent again changed: told
  const w2 = world();
  const picked = { ...keep, followUp: karachiDay(2), touched: ['followUp'], saveId: 'keepDay0002' };
  assert.equal(plain(w2.s.repUpdateSite(RIA, 'S000002', picked)).ok, true);
  w2.forget();
  assert.equal(plain(w2.s.repUpdateSite(RIA, 'S000002', { ...picked, followUp: karachiDay(5) })).notice, ALREADY);
});

test('fix round 3 (T6): repLoad names the scrambles of his working links only (never a code, never a cancelled or another\'s link)', () => {
  const w = world();
  const page = plain(w.s.repLoad(RIA));
  assert.deepEqual(page.links, [w.s.codeHash_(RIA)]);
  const second = 'ab'.repeat(32);
  const links = w.diary.getSheetByName('Links');
  links.getRange(links.getLastRow() + 1, 1, 1, 5).setValues([['rep', 'RIA', second, true, LONG_AGO]]);
  const again = plain(w.s.repLoad(RIA));
  assert.deepEqual(again.links.slice().sort(), [w.s.codeHash_(RIA), w.s.codeHash_(second)].sort());
  for (const code of [RIA, second, OLD_RIA, AUR, ADMIN]) assert.ok(!JSON.stringify(again).includes(code));
  assert.ok(!again.links.includes(w.s.codeHash_(OLD_RIA)), 'not a cancelled one');
});

test('fix round 2 (R3): an Update or New Site arriving after its exact follow-up day saves with today (a Sunday: Monday), not refused', () => {
  const w = world();
  const today = karachiDay(0);
  const expect = weekday(today) ? today : karachiDay(1);
  const late = karachiDay(-3);
  const r = plain(w.s.repUpdateSite(RIA, 'S000002', { stage: LEAD, followUp: late, note: 'late resend', saveId: 'lateUpd0001' }));
  assert.equal(r.ok, true, r.message);
  assert.equal(r.site.followUp, expect);
  const a = plain(w.s.repAddSite(RIA, { name: 'Late One', buyerType: 'Dealer', followUp: late, saveId: 'lateAdd0001' }));
  assert.equal(a.ok, true, a.message);
  assert.equal(a.site.followUp, expect);
  assert.equal(w.s.repUpdateSite(RIA, 'S000002', { stage: LEAD, followUp: karachiDay(-15), note: 'too late', saveId: 'lateUpd0002' }).ok, false,
    'more than 14 days late: refused as before');
});

test('fix S4: a repeat of a save the version before remembered (its fingerprint unsorted) is the same save', () => {
  const w = world();
  const input = { stage: LEAD, followUp: '3days', note: 'before the update', saveId: 'legacy00001', touched: ['followUp'], value: '' };
  const { saveId, seen, ...rest } = input;
  w.cache.getScriptCache().put(`save:RIA:${saveId}`, JSON.stringify({ fingerprint: JSON.stringify(['S000002', rest]),
    result: { ok: true, site: { id: 'S000002' } } }), 21600);
  const r = plain(w.s.repUpdateSite(RIA, 'S000002', input));
  assert.equal(r.ok, true);
  assert.equal(w.activity().length, 0, 'not written again');
});

test('fix S6: the history of an old quiet site (or one with no date) reads only the columns it needs, and stops at a cap', () => {
  activityId = 0;
  const old = Date.now() - 400 * DAY;
  const activity = [act(new Date(old), 'RIA', 'S000002', 'created', { to_stage: LEAD, note: 'long ago' })];
  for (let i = 0; i < 12000; i++) activity.push(act(new Date(old + (i + 1) * 60000), 'RIA', 'S000001', 'update', { note: `busy ${i}` }));
  const w = world({ sites: [site('S000001', 'RIA', 'Busy Site'), site('S000002', 'RIA', 'Quiet Site', { created_at: '' })], activity });
  w.s.repLoad(RIA);
  const sheet = w.diary.getSheetByName('Activity');
  const cells = sheet._cellsRead;
  const r = plain(w.s.repSiteHistory(RIA, 'S000002'));
  const read = sheet._cellsRead - cells;
  assert.ok(read < 10000 * 5, `only the columns it needs, and a cap: ${read} cells`);
  assert.deepEqual([r.rows.length, r.more, typeof r.next], [0, true, 'string'], 'capped: More goes on from where it stopped');
  let next = r.next;
  let page;
  for (let n = 0; n < 3 && next; n++) { page = plain(w.s.repSiteHistory(RIA, 'S000002', next)); next = page.next; }
  assert.deepEqual(page.rows.map((x) => x.t.replace(/^\w{3} \d+ \w{3} · /, '')), ['New site · long ago'], 'More goes on until it finds it');
  assert.equal(page.more, false);
});

test('fix (nit): history rows with a blank or odd activity_id never repeat on More', () => {
  activityId = 0;
  const base = Date.now() - 2 * DAY;
  const activity = [act(new Date(base), 'RIA', 'S000002', 'created', { to_stage: LEAD })];
  for (let i = 0; i < 12; i++) activity.push(act(new Date(base + (i + 1) * 60000), 'RIA', 'S000002', 'update', { note: `n${i}` }));
  activity.push(ACTIVITY.map((h) => ({ timestamp: new Date(base + 20 * 60000), rep: 'RIA', site_id: 'S000002', action: 'update', note: 'typed by hand' })[h] ?? ''));
  const w = world({ sites: [site('S000001', 'RIA', 'A'), site('S000002', 'RIA', 'B', { created_at: new Date(base) })], activity });
  const p1 = plain(w.s.repSiteHistory(RIA, 'S000002'));
  const p2 = plain(w.s.repSiteHistory(RIA, 'S000002', p1.rows[p1.rows.length - 1].id));
  const all = p1.rows.concat(p2.rows).map((x) => x.t);
  assert.equal(new Set(all).size, all.length, 'no line twice');
  assert.equal(p2.more, false);
});

test('fix round 2 (R1): More follows one row cursor past the 6,000-row cap: every line once, then the end', () => {
  activityId = 0;
  const old = Date.now() - 300 * DAY;
  const activity = [act(new Date(old), 'RIA', 'S000002', 'created', { to_stage: LEAD, note: 'first' })];
  for (let i = 0; i < 14; i++) activity.push(act(new Date(old + (i + 1) * 60000), 'RIA', 'S000002', 'update', { note: `old ${i}` }));
  for (let i = 0; i < 6500; i++) activity.push(act(new Date(old + DAY + i * 60000), 'RIA', 'S000001', 'update', { note: `busy ${i}` }));
  const w = world({ sites: [site('S000001', 'RIA', 'Busy Site'), site('S000002', 'RIA', 'Quiet Site', { created_at: new Date(old) })], activity });
  const lines = [];
  let r = plain(w.s.repSiteHistory(RIA, 'S000002'));
  let calls = 1;
  lines.push(...r.rows.map((x) => x.t));
  // as the page does: More sends back the reply's `next`
  while (r.more && calls < 10) {
    assert.match(r.next, /^@\d+$/, 'whenever there may be more, a row cursor');
    r = plain(w.s.repSiteHistory(RIA, 'S000002', r.next));
    calls++;
    lines.push(...r.rows.map((x) => x.t));
  }
  assert.equal(r.more, false, 'it ends');
  assert.equal(lines.length, 15, `every line: ${lines.length}`);
  assert.equal(new Set(lines).size, 15, 'none twice');
  assert.match(lines[0], /old 13$/);
  assert.match(lines[14], /New site · first$/);
});

test('fix P10: Snooze takes the exact day the button showed (a late resend keeps it); the words still work', () => {
  const s = world().s;
  const cur = { stage: LEAD, followUp: '' };
  assert.equal(plain(s.checkSnooze_({ followUp: '2026-12-07' }, cur, '2026-12-03')).followUp, '2026-12-07');
  assert.equal(plain(s.checkSnooze_({ followUp: 'tomorrow' }, cur, '2026-12-03')).followUp, '2026-12-04');
  for (const bad of ['2026-12-02', '2026-12-03', '2026-12-30', '2026-13-01']) {
    assert.equal(plain(s.checkSnooze_({ followUp: bad }, cur, '2026-12-03')).ok, false, bad);
  }
});

test('fix (nit): No answer only on an open site; a reopened site\'s card shows no repeat orders', () => {
  const w = world({ sites: [site('S000001', 'RIA', 'Won', { stage: WON, value_rs: 100000, payment_terms: 'Cash', next_followup: '', orders: 2, orders_rs: 30000 }),
    site('S000002', 'RIA', 'Reopened', { stage: RQ, value_rs: 100000, payment_terms: 'Cash', orders: 1, orders_rs: 15000 })] });
  assert.deepEqual(plain(w.s.repUpdateSite(RIA, 'S000001', { stage: WON, value: '100000', terms: 'Cash', note: 'No answer', noAnswer: true })),
    { ok: false, message: 'Won and Lost sites have no follow-up.' });
  const cards = plain(w.s.repLoad(RIA)).sites;
  assert.deepEqual([cards.find((c) => c.id === 'S000001').orders, cards.find((c) => c.id === 'S000002').orders], [2, undefined]);
});

test('fix (nit): the streak: "+" only for more than 30; holidays and Sundays never cut a 30-day run short', () => {
  // 30 working days exactly, ending Wed 30 Dec 2026, with five team holidays in it.
  const days = [];
  const idle = new Set(['2026-12-25', '2026-12-16', '2026-12-08', '2026-12-01', '2026-11-27']);
  for (let d = '2026-12-30'; days.length < 30; d = daysBefore(d, 1)[0]) if (weekday(d) && !idle.has(d)) days.push(d);
  const exactly = streakOn('2026-12-31', { RIA: days });
  assert.deepEqual([exactly.streak, exactly.plus], [30, false], '30 exactly, no "+"');
  const more = streakOn('2026-12-31', { RIA: days.concat(daysBefore(days[29], 3).filter((d) => weekday(d))) });
  assert.deepEqual([more.streak, more.plus], [30, true], 'more than 30: "30+"');
});

test('fix S7: Check setup lists a missing column of Activity (and Sites) even when Meta-Data is fine', () => {
  const w = world();
  w.diary.getSheetByName('Activity').getRange(1, ACTIVITY.length).setValues([['old header']]);
  const problems = plain(w.s.diaryColumnProblems_(w.diary));
  assert.ok(problems.includes("Activity has no 'save_id' column in row 1."), problems.join(' | '));
});

test('fix S7: the setup Check setup runs names a missing Activity column and a missing Lists column together', () => {
  const w = world();
  w.diary.getSheetByName('Activity').getRange(1, ACTIVITY.length).setValues([['old header']]);
  w.diary.getSheetByName('Lists').getRange(1, 6).setValues([['order']]);
  const problems = plain(w.s.setUpSalesDiary_(w.diary).problems);
  assert.ok(problems.includes("Activity has no 'save_id' column in row 1."), problems.join(' | '));
  assert.ok(problems.some((p) => /^Lists has no 'sort' column in row 1\./.test(p)), problems.join(' | '));
});
