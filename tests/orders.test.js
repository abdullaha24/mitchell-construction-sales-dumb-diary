'use strict';
// Spec 017 M2 (ADR-0018): orders and parties. The orders the migration makes from the old rows (one per move to
// Won, repeat orders, reopened ones), which orders count in a period, the order-day rule, the v17 save shapes
// (new site, update, + New order) after the migration, the order core (add, fix, cancel) and hand-over.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSrc, plain } = require('./helpers/load-src');
const {
  makeSpreadsheet, makeSpreadsheetApp, makeUtilities, makeLockService, makeCacheService,
  makePropertiesService, makeHtmlService, makeSession,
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
const DAY = 24 * 60 * 60 * 1000;
const WON = 'Won (Order)';
const RQ = 'Rate Quoted';
const LEAD = 'Visited / Lead';

const pk = (y, m, d, h = 12, min = 0) => new Date(Date.UTC(y, m - 1, d, h - 5, min));
const karachiDay = (offset = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date(Date.now() + offset * DAY));
const dayStart = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) - 5 * 3600000); };
const LONG_AGO = pk(2026, 8, 10);

const site = (id, rep, name, extra = {}) => SITES.map((h) => ({
  site_id: id, rep, region: rep === 'AUR' ? 'South' : 'North', site_name: name, buyer_type: 'Dealer', area: 'DHA', contact_name: 'Asif',
  contact_phone: '923001234567', products: 'Tile Adhesives', stage: LEAD, next_followup: dayStart(karachiDay(1)),
  last_note: 'first note', created_at: LONG_AGO, updated_at: LONG_AGO, worked_at: LONG_AGO, note_at: LONG_AGO, ...extra,
})[h] ?? '');
let activityId = 0;
const act = (when, rep, siteId, action, extra = {}) => ACTIVITY.map((h) => ({
  activity_id: `A${String(++activityId).padStart(7, '0')}`, timestamp: when, rep, site_id: siteId, action, ...extra,
})[h] ?? '');

/** A world on the v17 shape; `migrate` runs the migration (as of `then`) so it is on v2. */
function world({ sites, activity = [], migrate = true, then = new Date() } = {}) {
  activityId = Math.max(activityId, activity.length);
  const lists = [['list', 'value', 'region', 'added_by', 'active', 'sort']];
  ['Tile Adhesives', 'Tile Grouts'].forEach((v, i) => lists.push(['product_category', v, '', 'owner', true, (i + 1) * 10]));
  ['Dealer', 'Project Owner'].forEach((v, i) => lists.push(['buyer_type', v, '', 'owner', true, (i + 1) * 10]));
  ['Price Too High', 'Other'].forEach((v, i) => lists.push(['lost_reason', v, '', 'owner', true, (i + 1) * 10]));
  const diary = makeSpreadsheet({
    Sites: [SITES, ...(sites || [
      site('S000001', 'RIA', 'Askari Homes', { stage: WON, value_rs: 100000, payment_terms: 'Cash', next_followup: '' }),
      site('S000002', 'RIA', 'F-11 Tower', { contact_phone: '923007654321' }),
      site('S000003', 'AUR', 'Gulberg Mall', { contact_phone: '923009998887' }),
    ])],
    Activity: [ACTIVITY, ...(activity.length ? activity : [
      act(pk(2026, 10, 5), 'RIA', 'S000001', 'created', { to_stage: WON, value_rs: 100000, payment_terms: 'Cash' }),
    ])],
    Lists: lists,
    Links: [['role', 'rep', 'token', 'active', 'issued_at'], ['rep', 'RIA', RIA, true, LONG_AGO], ['rep', 'AUR', AUR, true, LONG_AGO],
      ['owner', '', ADMIN, true, LONG_AGO]],
  }, { name: 'Sales Diary' });
  const metaData = makeSpreadsheet(metaDataTabs(), { readOnly: true, timeZone: META_TIME_ZONE, name: 'Meta-Data' });
  const app = makeSpreadsheetApp({ byId: { [SALES_DIARY_ID]: diary, [META_DATA_ID]: metaData }, active: diary });
  const props = makePropertiesService();
  const cache = makeCacheService();
  const src = loadSrc({
    PropertiesService: props, SpreadsheetApp: app, Utilities: makeUtilities(), LockService: makeLockService(),
    CacheService: cache, HtmlService: makeHtmlService(),
    Session: makeSession({ activeEmail: 'owner@example.com', effectiveEmail: 'owner@example.com' }),
  });
  const w = { s: src.sandbox, diary, props, cache, ui: app._ui };
  const rows = (name) => {
    const values = diary.getSheetByName(name).getDataRange().getValues();
    return values.slice(1).map((r) => Object.fromEntries(values[0].map((h, i) => [h, r[i]])));
  };
  w.rows = rows;
  w.prop = (key) => props.getScriptProperties().getProperty(key);
  if (migrate) assert.equal(plain(w.s.runMigrationV2_(diary, then)).ok, true);
  return w;
}

// -------------------------------------------------------------------- Orders from the old rows

test('migration orders: a win is one order per move to Won; moved back = reopened; repeat orders; a site that is gone is skipped', () => {
  const now = pk(2026, 12, 9, 18);
  const w = world({
    migrate: false,
    sites: [
      site('S000001', 'RIA', 'Direct Co', { stage: WON, value_rs: 100000, payment_terms: 'Cash', created_at: pk(2026, 11, 3) }),
      site('S000002', 'RIA', 'Pipeline Co', { stage: WON, value_rs: 200000, payment_terms: 'Credit', contact_phone: '923007654321' }),
      site('S000003', 'AUR', 'Repeat Co', { stage: WON, value_rs: 50000, payment_terms: 'Cash', contact_phone: '923009998887' }),
      site('S000004', 'RIA', 'Back Co', { stage: LEAD, contact_phone: '923001112223' }),
    ],
    activity: [
      act(pk(2026, 11, 3), 'RIA', 'S000001', 'created', { to_stage: WON, value_rs: 100000, payment_terms: 'Cash' }),
      act(pk(2026, 11, 4), 'RIA', 'S000002', 'created', { to_stage: LEAD }),
      act(pk(2026, 11, 20), 'RIA', 'S000002', 'stage_change', { from_stage: LEAD, to_stage: WON, value_rs: 180000, payment_terms: 'Credit' }),
      act(pk(2026, 11, 25), 'RIA', 'S000002', 'update', { value_rs: 200000, payment_terms: 'Credit', note: 'rate changed' }),
      act(pk(2026, 11, 6), 'AUR', 'S000003', 'created', { to_stage: WON, value_rs: 50000, payment_terms: 'Cash' }),
      act(pk(2026, 11, 12), 'AUR', 'S000003', 'order', { value_rs: 30000, payment_terms: 'Cash' }),
      act(pk(2026, 12, 2), 'AUR', 'S000003', 'order', { value_rs: 45000, payment_terms: 'Credit', note: 'again' }),
      act(pk(2026, 10, 2), 'RIA', 'S000004', 'created', { to_stage: LEAD }),
      act(pk(2026, 10, 9), 'RIA', 'S000004', 'stage_change', { from_stage: LEAD, to_stage: WON, value_rs: 75000, payment_terms: 'Cash' }),
      act(pk(2026, 11, 2), 'RIA', 'S000004', 'stage_change', { from_stage: WON, to_stage: LEAD, note: 'cancelled' }),
      act(pk(2026, 11, 9), 'RIA', 'S000099', 'order', { value_rs: 999, payment_terms: 'Cash' }), // its site is gone
    ],
  });
  const orders = plain(w.s.planMigration_(w.diary, now).orders).map((o) => ({
    site: o.site, day: o.day, value: o.value, terms: o.terms, source: o.source, status: o.status, rep: o.rep,
    cancelled: o.cancelledAt === null ? null : new Date(o.cancelledAt).toISOString(), by: o.savedBy,
  }));
  assert.deepEqual(orders, [
    { site: 'S000004', day: '2026-10-09', value: 75000, terms: 'Cash', source: 'pipeline', status: 'reopened', rep: 'RIA',
      cancelled: pk(2026, 11, 2).toISOString(), by: 'RIA' },
    { site: 'S000001', day: '2026-11-03', value: 100000, terms: 'Cash', source: 'direct', status: 'ok', rep: 'RIA', cancelled: null, by: 'RIA' },
    { site: 'S000003', day: '2026-11-06', value: 50000, terms: 'Cash', source: 'direct', status: 'ok', rep: 'AUR', cancelled: null, by: 'AUR' },
    { site: 'S000003', day: '2026-11-12', value: 30000, terms: 'Cash', source: 'repeat', status: 'ok', rep: 'AUR', cancelled: null, by: 'AUR' },
    // Rs. 200,000: the last Rs. saved for the site in the month it was won, like the month's figure in v17.
    { site: 'S000002', day: '2026-11-20', value: 200000, terms: 'Credit', source: 'pipeline', status: 'ok', rep: 'RIA', cancelled: null, by: 'RIA' },
    { site: 'S000003', day: '2026-12-02', value: 45000, terms: 'Credit', source: 'repeat', status: 'ok', rep: 'AUR', cancelled: null, by: 'AUR' },
  ]);
  assert.deepEqual(plain(w.s.planMigration_(w.diary, now).differences), []);
});

test('migration orders: a site won again after it was moved back makes a second order', () => {
  const now = pk(2026, 12, 9, 18);
  const w = world({
    migrate: false,
    sites: [site('S000001', 'RIA', 'Twice Co', { stage: WON, value_rs: 60000, payment_terms: 'Cash' })],
    activity: [
      act(pk(2026, 11, 3), 'RIA', 'S000001', 'created', { to_stage: WON, value_rs: 80000, payment_terms: 'Credit' }),
      act(pk(2026, 11, 14), 'RIA', 'S000001', 'stage_change', { from_stage: WON, to_stage: RQ, value_rs: 80000, payment_terms: 'Credit', next_followup: pk(2026, 11, 20) }),
      act(pk(2026, 11, 22), 'RIA', 'S000001', 'stage_change', { from_stage: RQ, to_stage: WON, value_rs: 60000, payment_terms: 'Cash' }),
    ],
  });
  const orders = plain(w.s.planMigration_(w.diary, now).orders);
  assert.deepEqual(orders.map((o) => [o.day, o.value, o.status]), [['2026-11-03', 80000, 'reopened'], ['2026-11-22', 60000, 'ok']]);
});

test('which orders count in a period: ok yes, cancelled never, reopened only in periods that ended before it was moved back', () => {
  const w = world({ migrate: false });
  const { orderCounts_ } = w.s;
  const o = (status, day, cancelledAt = null) => ({ status, day, cancelledAt });
  const start = '2026-11-01';
  const end = '2026-12-01';
  const endMs = pk(2026, 12, 1, 0).getTime();
  assert.equal(orderCounts_(o('ok', '2026-11-15'), start, end, endMs), true);
  assert.equal(orderCounts_(o('ok', '2026-10-31'), start, end, endMs), false);
  assert.equal(orderCounts_(o('ok', '2026-12-01'), start, end, endMs), false);
  assert.equal(orderCounts_(o('cancelled', '2026-11-15', pk(2026, 11, 16).getTime()), start, end, endMs), false);
  assert.equal(orderCounts_(o('reopened', '2026-11-15', pk(2026, 12, 3).getTime()), start, end, endMs), true, 'moved back after the month ended');
  assert.equal(orderCounts_(o('reopened', '2026-11-15', pk(2026, 11, 20).getTime()), start, end, endMs), false, 'moved back inside the month');
  assert.equal(orderCounts_(o('reopened', '2026-11-15', null), start, end, endMs), false);
});

test('the order day: today by default, yesterday, up to 7 days back, never the future', () => {
  const { checkOrderDay_ } = world({ migrate: false }).s;
  const today = '2026-12-09';
  const day = (raw) => plain(checkOrderDay_(raw, today));
  assert.deepEqual(day(undefined), { ok: true, day: today });
  assert.deepEqual(day('today'), { ok: true, day: today });
  assert.deepEqual(day('yesterday'), { ok: true, day: '2026-12-08' });
  assert.deepEqual(day('2026-12-02'), { ok: true, day: '2026-12-02' });
  for (const bad of ['2026-12-01', '2026-12-10', '2027-01-01', '2026-02-30', 'tomorrow', 5, {}, '12/09/2026']) {
    assert.equal(day(bad).ok, false, String(bad));
  }
});

// -------------------------------------------------------------- The v17 shapes, after the migration

const NEW_SITE = { name: 'Zed Builders', buyerType: 'Project Owner', contactName: 'Zahid', phone: '0300 5554443', products: ['Tile Grouts'], area: 'DHA', followUp: 'tomorrow' };

test('a new site after the migration gets a party (and says so in Activity); the same number joins the same party', () => {
  const w = world();
  const parties = () => w.rows('Parties');
  const before = parties().length;
  const first = plain(w.s.repAddSite(RIA, { ...NEW_SITE, saveId: 'newsite0001' }));
  assert.equal(first.ok, true);
  assert.equal(parties().length, before + 1);
  const made = parties().at(-1);
  assert.match(made.party_id, /^P\d{6}$/);
  assert.equal(made.party_name, 'Zed Builders');
  assert.equal(made.contact_phone, '923005554443');
  assert.equal(made.rep, 'RIA');
  const mine = w.rows('Sites').find((r) => r.site_name === 'Zed Builders');
  assert.equal(mine.party_id, made.party_id);
  const log = w.rows('Activity').filter((r) => r.site_id === mine.site_id).map((r) => [r.action, r.party_id]);
  assert.deepEqual(log, [['party_created', made.party_id], ['created', made.party_id]].sort());
  // The same number again, another site: the same party, no new row.
  const again = plain(w.s.repAddSite(RIA, { ...NEW_SITE, name: 'Zed Second Floor', saveId: 'newsite0002' }));
  assert.equal(again.ok, true);
  assert.equal(parties().length, before + 1);
  assert.equal(w.rows('Sites').find((r) => r.site_name === 'Zed Second Floor').party_id, made.party_id);
  // Another salesman's party is never joined.
  assert.equal(plain(w.s.repAddSite(AUR, { ...NEW_SITE, name: 'Zed South', saveId: 'newsite0003' })).ok, true);
  const south = w.rows('Sites').find((r) => r.site_name === 'Zed South');
  assert.notEqual(south.party_id, made.party_id);
  assert.equal(parties().find((p) => p.party_id === south.party_id).rep, 'AUR');
});

test('a new site straight at Won makes a direct order for today; a resend makes nothing twice', () => {
  const w = world();
  const input = { ...NEW_SITE, stage: WON, value: '250,000', terms: 'Cash', saveId: 'wonsite0001' };
  assert.equal(plain(w.s.repAddSite(RIA, input)).ok, true);
  const orders = w.rows('Orders');
  const mine = orders.at(-1);
  assert.equal(mine.source, 'direct');
  assert.equal(mine.status, 'ok');
  assert.equal(mine.value_rs, 250000);
  assert.equal(mine.payment_terms, 'Cash');
  assert.equal(mine.rep, 'RIA');
  assert.equal(mine.saved_by, 'RIA');
  assert.equal(mine.save_id, 'wonsite0001');
  assert.equal(mine.cancelled_at, '');
  assert.equal(w.s.dayKey_(mine.order_date), karachiDay(0));
  assert.equal(mine.site_id, w.rows('Sites').find((r) => r.site_name === 'Zed Builders').site_id);
  const count = orders.length;
  assert.equal(plain(w.s.repAddSite(RIA, input)).ok, true);
  assert.equal(w.rows('Orders').length, count);
});

test('Update to Won makes a pipeline order, back to another stage reopens it, Won again makes a new one, and a revised Rs. fixes it', () => {
  const w = world();
  const upd = (extra, id) => plain(w.s.repUpdateSite(RIA, 'S000002', { saveId: id, ...extra }));
  assert.equal(upd({ stage: WON, value: '300,000', terms: 'Credit', note: 'done' }, 'upd00000001').ok, true);
  let orders = w.rows('Orders').filter((o) => o.site_id === 'S000002');
  assert.deepEqual(orders.map((o) => [o.source, o.status, o.value_rs, o.payment_terms]), [['pipeline', 'ok', 300000, 'Credit']]);
  assert.equal(w.s.dayKey_(orders[0].order_date), karachiDay(0));
  assert.equal(upd({ stage: WON, value: '320,000', terms: 'Credit' }, 'upd00000002').ok, true);
  orders = w.rows('Orders').filter((o) => o.site_id === 'S000002');
  assert.deepEqual(orders.map((o) => [o.status, o.value_rs]), [['ok', 320000]], 'a revised Rs. corrects its order, no second one');
  assert.equal(upd({ stage: RQ, value: '320,000', terms: 'Credit', followUp: 'tomorrow', note: 'client changed mind' }, 'upd00000003').ok, true);
  orders = w.rows('Orders').filter((o) => o.site_id === 'S000002');
  assert.deepEqual(orders.map((o) => o.status), ['reopened']);
  assert.equal(Object.prototype.toString.call(orders[0].cancelled_at), '[object Date]');
  assert.equal(upd({ stage: WON, value: '310,000', terms: 'Cash' }, 'upd00000004').ok, true);
  orders = w.rows('Orders').filter((o) => o.site_id === 'S000002');
  assert.deepEqual(orders.map((o) => [o.status, o.value_rs]), [['reopened', 320000], ['ok', 310000]]);
  const log = w.rows('Activity').filter((r) => r.site_id === 'S000002').map((r) => r.order_id).filter(Boolean);
  assert.ok(log.length >= 3);
  // A site with no party yet got one on its first save.
  assert.match(w.rows('Sites').find((r) => r.site_id === 'S000002').party_id, /^P\d{6}$/);
});

test('+ New order on a Won site makes a repeat order and keeps the site card totals', () => {
  const w = world();
  const reply = plain(w.s.repUpdateSite(RIA, 'S000001', { order: { value: 15000, terms: 'Cash' }, note: 'top up', saveId: 'order000001' }));
  assert.equal(reply.ok, true);
  const mine = w.rows('Orders').at(-1);
  assert.deepEqual([mine.source, mine.status, mine.value_rs, mine.site_id, mine.rep, mine.saved_by], ['repeat', 'ok', 15000, 'S000001', 'RIA', 'RIA']);
  assert.equal(reply.site.orders, 1);
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000001', { order: { value: 15000, terms: 'Cash' }, note: 'top up', saveId: 'order000001' })).ok, true);
  assert.equal(w.rows('Orders').length, 2, 'the migrated win and this one, not three');
});

test('a site typed by hand with no party_id never breaks anything: the next save gives it a party', () => {
  const w = world();
  const sites = w.diary.getSheetByName('Sites');
  const header = sites.getRange(1, 1, 1, sites.getLastColumn()).getValues()[0];
  const row = header.map((h) => ({ site_id: 'S000050', rep: 'RIA', region: 'North', site_name: 'Hand Typed', stage: LEAD, contact_phone: '923331234567',
    next_followup: dayStart(karachiDay(1)), created_at: new Date(), updated_at: new Date() })[h] ?? '');
  sites.getRange(sites.getLastRow() + 1, 1, 1, row.length).setValues([row]);
  assert.equal(plain(w.s.repLoad(RIA)).ok !== false, true);
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000050', { stage: RQ, value: '90,000', terms: 'Cash', followUp: 'tomorrow', saveId: 'hand0000001' })).ok, true);
  const party = w.rows('Sites').find((r) => r.site_id === 'S000050').party_id;
  assert.match(party, /^P\d{6}$/);
  assert.equal(w.rows('Parties').filter((p) => p.party_id === party).length, 1);
});

test("the admin's save shape (adminPageUpdateSite) makes the same orders, saved by the admin and credited to the salesman", () => {
  const w = world();
  const reply = plain(w.s.adminPageUpdateSite(ADMIN, 'S000002', { stage: WON, value: '120,000', terms: 'Cash', note: 'told by phone', saveId: 'admupd000001' }));
  assert.equal(reply.ok, true);
  const mine = w.rows('Orders').at(-1);
  assert.deepEqual([mine.source, mine.rep, mine.saved_by, mine.value_rs], ['pipeline', 'RIA', 'admin', 120000]);
});

// ------------------------------------------------------------------------- The order core

const RIA_SALER = { rep: 'RIA', region: 'North' };
const partyOf = (w, siteId) => w.rows('Sites').find((r) => r.site_id === siteId).party_id;

test('add order: on a party (repeat or first), on an open site (closes it at Won), and the day rule', () => {
  const w = world();
  const now = new Date();
  const party = partyOf(w, 'S000001');
  const add = (input, id) => plain(w.s.saveAddOrder_(w.diary, RIA_SALER, input, now, id).result);
  let reply = add({ partyId: party, siteId: 'S000001', value: '40,000', terms: 'Credit', orderDay: 'yesterday' }, 'addord000001');
  assert.equal(reply.ok, true);
  let mine = w.rows('Orders').at(-1);
  assert.deepEqual([mine.source, mine.value_rs, mine.payment_terms, w.s.dayKey_(mine.order_date)], ['repeat', 40000, 'Credit', karachiDay(-1)]);
  assert.ok(Math.abs(mine.created_at.getTime() - now.getTime()) < 1000, 'created_at is when it was typed');
  assert.equal(w.rows('Activity').at(-1).action, 'order');
  // Not a party of his, a day too far back, a future day, no Rs.
  assert.equal(add({ partyId: partyOf(w, 'S000003'), value: '1,000', terms: 'Cash' }, 'addord000002').ok, false);
  assert.equal(add({ partyId: party, value: '1,000', terms: 'Cash', orderDay: karachiDay(-9) }, 'addord000003').ok, false);
  assert.equal(add({ partyId: party, value: '1,000', terms: 'Cash', orderDay: karachiDay(1) }, 'addord000004').ok, false);
  assert.equal(add({ partyId: party, terms: 'Cash' }, 'addord000005').ok, false);
  assert.equal(add({ partyId: party, value: '1,000', terms: 'Maybe' }, 'addord000006').ok, false);
  // On an open site: it closes the site at Won, as a pipeline order.
  reply = add({ partyId: partyOf(w, 'S000002'), siteId: 'S000002', value: '55,000', terms: 'Cash' }, 'addord000007');
  assert.equal(reply.ok, true);
  mine = w.rows('Orders').at(-1);
  assert.deepEqual([mine.source, mine.site_id], ['pipeline', 'S000002']);
  assert.equal(w.rows('Sites').find((r) => r.site_id === 'S000002').stage, WON);
  // Resent: nothing again.
  const count = w.rows('Orders').length;
  assert.equal(add({ partyId: party, siteId: 'S000001', value: '40,000', terms: 'Credit', orderDay: 'yesterday' }, 'addord000001').ok, true);
  assert.equal(w.rows('Orders').length, count);
});

test('fix and cancel: his own orders any time, the admin any; Activity says who and what; a cancelled order counts nowhere', () => {
  const w = world();
  const now = new Date();
  const party = partyOf(w, 'S000001');
  const add = plain(w.s.saveAddOrder_(w.diary, RIA_SALER, { partyId: party, siteId: 'S000001', value: '40,000', terms: 'Credit' }, now, 'fixord000001').result);
  const id = add.order.id;
  const fix = (saver, input, saveId) => plain(w.s.saveFixOrder_(w.diary, saver, id, input, now, saveId).result);
  assert.equal(fix(RIA_SALER, { value: '42,500', note: 'rate was wrong' }, 'fixord000002').ok, true);
  let order = w.rows('Orders').find((o) => o.order_id === id);
  assert.deepEqual([order.value_rs, order.note], [42500, 'rate was wrong']);
  assert.match(w.rows('Activity').at(-1).note, /Rs\. 40,000 → 42,500/);
  assert.deepEqual([w.rows('Activity').at(-1).action, w.rows('Activity').at(-1).rep, w.rows('Activity').at(-1).order_id], ['order_edited', 'RIA', id]);
  assert.equal(fix({ rep: 'AUR', region: 'South' }, { value: '1,000' }, 'fixord000003').ok, false, 'not his order');
  assert.equal(fix(RIA_SALER, {}, 'fixord000004').ok, false, 'nothing to save');
  assert.equal(fix({ admin: true }, { terms: 'Cash', orderDay: 'yesterday' }, 'fixord000005').ok, true, 'the admin');
  assert.equal(w.rows('Activity').at(-1).rep, 'admin');
  assert.equal(w.rows('Sites').find((r) => r.site_id === 'S000001').orders, 1, 'the card total follows');
  const cancel = (saver, saveId) => plain(w.s.saveCancelOrder_(w.diary, saver, id, {}, now, saveId).result);
  assert.equal(cancel({ rep: 'AUR', region: 'South' }, 'cancord00001').ok, false);
  assert.equal(cancel(RIA_SALER, 'cancord00002').ok, true);
  order = w.rows('Orders').find((o) => o.order_id === id);
  assert.equal(order.status, 'cancelled');
  assert.equal(Object.prototype.toString.call(order.cancelled_at), '[object Date]');
  assert.equal(w.rows('Activity').at(-1).action, 'order_cancelled');
  assert.equal(w.rows('Sites').find((r) => r.site_id === 'S000001').orders, 0);
  assert.equal(fix(RIA_SALER, { value: '1,000' }, 'fixord000006').ok, false, 'a cancelled order is not fixed');
  const before = w.rows('Activity').length;
  assert.equal(cancel(RIA_SALER, 'cancord00003').ok, true, 'cancelled twice is told, not an error');
  assert.equal(w.rows('Activity').length, before);
  // It counts nowhere: not in a summary.
  const facts = plain(w.s.orderFacts_(w.diary)).filter((o) => o.id === id);
  assert.equal(facts[0].status, 'cancelled');
  const period = { running: true, start: dayStart(karachiDay(-30)).getTime(), end: dayStart(karachiDay(2)).getTime(), month: '', today: karachiDay(0) };
  const summary = w.s.summaryFacts_(w.s.readTab_(w.diary, 'Sites').rows, [], period, w.s.orderFacts_(w.diary));
  assert.equal(plain(summary.orders).length, 0, 'no repeat order counts');
});

// ------------------------------------------------------------------------------------ Hand over

const HAND_RIA = 'RIA';
const TO_AUR = { rep: 'AUR', region: 'South' };

test('hand over: parties and all their sites move in one go; orders keep their salesman; one Activity row per party', () => {
  const w = world();
  const now = new Date();
  // A second site for RIA's party, and one for a different party.
  assert.equal(plain(w.s.repAddSite(RIA, { ...NEW_SITE, saveId: 'hand0000010' })).ok, true);
  assert.equal(plain(w.s.repAddSite(RIA, { ...NEW_SITE, name: 'Zed Second', saveId: 'hand0000011' })).ok, true);
  const zed = w.rows('Sites').find((r) => r.site_name === 'Zed Builders').party_id;
  const ordersBefore = JSON.stringify(w.rows('Orders'));
  const done = plain(w.s.handOverParties_(w.diary, HAND_RIA, TO_AUR, [zed], now, 'handrun00001'));
  assert.deepEqual(done, { ok: true, parties: 1, sites: 2 });
  assert.deepEqual(w.rows('Sites').filter((r) => r.party_id === zed).map((r) => [r.rep, r.region]), [['AUR', 'South'], ['AUR', 'South']]);
  const party = w.rows('Parties').find((p) => p.party_id === zed);
  assert.deepEqual([party.rep, party.region], ['AUR', 'South']);
  assert.equal(w.rows('Sites').find((r) => r.site_id === 'S000001').rep, 'RIA', 'his others stay');
  assert.equal(JSON.stringify(w.rows('Orders')), ordersBefore, 'orders keep their salesman');
  const log = w.rows('Activity').at(-1);
  assert.deepEqual([log.action, log.rep, log.party_id, log.note, log.save_id], ['handover', 'admin', zed, 'RIA → AUR', `handrun00001:${zed}`]);
  // The new salesman sees them; the old one no longer does.
  assert.ok(plain(w.s.repLoad(AUR)).sites.some((c) => c.name === 'Zed Builders'));
  assert.ok(!plain(w.s.repLoad(RIA)).sites.some((c) => c.name === 'Zed Builders'));
  // Refused for others' parties, refused for the same person.
  assert.equal(plain(w.s.handOverParties_(w.diary, HAND_RIA, TO_AUR, [zed], now)).ok, false, 'no longer his');
  assert.equal(plain(w.s.handOverParties_(w.diary, HAND_RIA, { rep: 'RIA', region: 'North' }, null, now)).ok, false);
  const all = plain(w.s.handOverParties_(w.diary, HAND_RIA, TO_AUR, null, now, 'handrun00002'));
  assert.equal(all.ok, true);
  assert.ok(w.rows('Sites').every((r) => r.rep === 'AUR'));
});

test('hand over (finding 6): cut off at EVERY write, the same run again finishes it, with no Activity row twice and nothing left behind', () => {
  const total = (() => {
    const t = world();
    const start = t.diary._writes().length;
    t.s.handOverParties_(t.diary, HAND_RIA, TO_AUR, null, new Date(), 'handcut00001');
    return t.diary._writes().length - start;
  })();
  assert.ok(total >= 5);
  const hers = world().rows('Parties').filter((p) => p.rep === 'RIA').length;
  for (let cut = 0; cut < total; cut++) {
    const w = world();
    const now = new Date();
    w.diary._failAfterWrites(cut);
    assert.throws(() => w.s.handOverParties_(w.diary, HAND_RIA, TO_AUR, null, now, 'handcut00001'), /cut off/, `cut ${cut}`);
    w.diary._failAfterWrites(Infinity);
    // The customers that did not finish are still RIA's, so the window still offers them and the same run finishes.
    const again = plain(w.s.handOverParties_(w.diary, HAND_RIA, TO_AUR, null, now, 'handcut00001'));
    assert.equal(again.ok, true, `cut ${cut}: ${again.message || ''}`);
    assert.ok(w.rows('Sites').every((r) => r.rep === 'AUR' || r.rep === ''), `cut ${cut}: every site moved`);
    assert.ok(w.rows('Parties').every((p) => p.rep === 'AUR'), `cut ${cut}: every party moved`);
    const handovers = w.rows('Activity').filter((r) => r.action === 'handover');
    assert.equal(handovers.length, hers, `cut ${cut}: one row per party handed over`);
    assert.equal(new Set(handovers.map((r) => r.party_id)).size, handovers.length, `cut ${cut}: none twice`);
  }
});

test("hand over (findings 5, 6): the window's From lists every code that holds customers; To only salesmen now; it opens like the Links window", () => {
  const w = world();
  // A man who left: his customers are in Parties and Sites but he is not in Rep_Mapping any more.
  const append = (name, make) => {
    const sheet = w.diary.getSheetByName(name);
    const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, header.length).setValues([header.map((h) => make[h] ?? '')]);
  };
  append('Sites', { site_id: 'S000060', rep: 'GONE', region: 'North', site_name: 'Orphan Co', stage: LEAD, contact_phone: '923331230000',
    party_id: 'P000900', next_followup: dayStart(karachiDay(1)), created_at: new Date(), updated_at: new Date() });
  append('Parties', { party_id: 'P000900', rep: 'GONE', region: 'North', party_name: 'Orphan Co', contact_phone: '923331230000', default_area: 'DHA' });
  const options = plain(w.s.ownerHandOverOptions());
  assert.equal(options.ok, true);
  assert.ok(options.from.some((f) => f.rep === 'GONE'), 'a man who left can be handed over from');
  assert.ok(options.from.some((f) => f.rep === 'RIA') && options.from.some((f) => f.rep === 'AUR'));
  assert.ok(options.to.length > 0 && options.to.every((x) => x.rep !== 'GONE'), 'to: only salesmen in Rep_Mapping now');
  const list = plain(w.s.ownerHandOverList('GONE'));
  assert.deepEqual(list.parties.map((p) => [p.id, p.name, p.phone, p.openSites]), [['P000900', 'Orphan Co', '…000', 1]]);
  assert.doesNotMatch(JSON.stringify(list), /92333/, 'no full phone number');
  // To must be a salesman now.
  assert.equal(plain(w.s.ownerHandOver('GONE', 'GONE', null, 'handwin00001')).ok, false);
  assert.equal(plain(w.s.ownerHandOver('GONE', 'NOBODY', null, 'handwin00001')).ok, false);
  assert.equal(plain(w.s.ownerHandOver('GONE', 'AUR', ['P000900'], 'bad id!')).ok, false, 'a bad run id');
  const done = plain(w.s.ownerHandOver('GONE', 'AUR', ['P000900'], 'handwin00002'));
  assert.equal(done.ok, true);
  assert.match(done.message, /Done: 1 customer\(s\), 1 site\(s\) now with AUR/);
  assert.equal(w.rows('Sites').find((r) => r.site_id === 'S000060').rep, 'AUR');
  w.s.menuHandOver();
  assert.equal(w.ui.dialogs.at(-1).title, 'Hand over customers');
});

test('hand over: before the move to v2 the window says so and does nothing', () => {
  const w = world({ migrate: false });
  assert.match(plain(w.s.ownerHandOverOptions()).message, /after Move to v2/);
});

// ============================================================ M2 fix round 1 (findings 1-11 and the nits)

const rollback = (w) => w.props._store.delete('schema_version'); // as if a run was cut off just before the flag
const blankRow = (w, tab, siteId) => {
  const sheet = w.diary.getSheetByName(tab);
  const values = sheet.getDataRange().getValues();
  const at = values.findIndex((r) => r[0] === siteId);
  sheet.getRange(at + 1, 1, 1, values[0].length).setValues([values[0].map(() => '')]);
};
const justNow = () => new Date(Date.now() - 60000);

test('finding 1: a re-run puts the orders an earlier try made right (v17 saves came in between) and voids one the plan dropped', () => {
  const w = world({
    migrate: false,
    sites: [
      site('S000001', 'RIA', 'Win Co', { stage: WON, value_rs: 100000, payment_terms: 'Cash', contact_phone: '923001110001' }),
      site('S000002', 'RIA', 'Back Co', { stage: WON, value_rs: 50000, payment_terms: 'Cash', contact_phone: '923001110002' }),
      site('S000003', 'RIA', 'Gone Co', { stage: WON, value_rs: 70000, payment_terms: 'Cash', contact_phone: '923001110003' }),
    ],
    activity: ['S000001', 'S000002', 'S000003'].map((id, i) => act(justNow(), 'RIA', id, 'created', { to_stage: WON, value_rs: [100000, 50000, 70000][i], payment_terms: 'Cash' })),
  });
  assert.equal(plain(w.s.runMigrationV2_(w.diary, new Date())).ok, true);
  rollback(w); // cut off just before the flag; v17 saves keep coming
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000002', { stage: RQ, value: '50,000', terms: 'Cash', followUp: 'tomorrow', note: 'changed mind', saveId: 'recon000001' })).ok, true);
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000001', { stage: WON, value: '120,000', terms: 'Credit', note: 'rate up', saveId: 'recon000002' })).ok, true);
  blankRow(w, 'Sites', 'S000003');
  const done = plain(w.s.runMigrationV2_(w.diary, new Date()));
  assert.equal(done.ok, true, done.message);
  assert.deepEqual([done.reconciled, done.voided, done.orders], [2, 1, 0]);
  const orders = w.rows('Orders');
  const of = (id) => orders.find((o) => o.site_id === id);
  assert.deepEqual([of('S000001').value_rs, of('S000001').payment_terms, of('S000001').status], [120000, 'Credit', 'ok']);
  assert.equal(of('S000002').status, 'reopened');
  assert.equal(Object.prototype.toString.call(of('S000002').cancelled_at), '[object Date]');
  assert.deepEqual([of('S000003').status, /Not in the migration plan/.test(of('S000003').note)], ['cancelled', true]);
  assert.deepEqual(plain(w.s.planMigration_(w.diary, new Date()).differences), []);
  assert.equal(w.prop('schema_version'), '2');
});

test('finding 2: a tab called "Copy of Sites" that was already there is never taken for the backup', () => {
  const w = world({ migrate: false });
  const stale = w.diary.insertSheet('Copy of Sites');
  stale.getRange(1, 1, 2, 2).setValues([['junk', 'junk'], ['old', 'old']]);
  const live = w.diary.getSheetByName('Sites').getDataRange().getValues();
  assert.equal(plain(w.s.runMigrationV2_(w.diary, new Date())).ok, true);
  assert.deepEqual(w.diary.getSheetByName('Backup_Sites_v1').getDataRange().getValues(), live, 'the backup is the live tab as it was');
  assert.deepEqual(w.diary.getSheetByName('Copy of Sites').getDataRange().getValues(), [['junk', 'junk'], ['old', 'old']], 'the stray is left alone');
});

test('finding 3: a move to Won while a win is still open (stage changed by hand in between) ends the first win and starts the next, same month and cross-month, with v17 parity', () => {
  for (const [first, second, firstDay, label] of [[pk(2026, 11, 3), pk(2026, 11, 10), '2026-11-03', 'same month'], [pk(2026, 10, 20), pk(2026, 11, 10), '2026-10-20', 'cross-month']]) {
    const w = world({
      migrate: false,
      sites: [site('S000001', 'RIA', 'Twice Co', { stage: WON, value_rs: 120000, payment_terms: 'Cash' })],
      activity: [
        act(first, 'RIA', 'S000001', 'created', { to_stage: LEAD }),
        act(first, 'RIA', 'S000001', 'stage_change', { from_stage: LEAD, to_stage: WON, value_rs: 100000, payment_terms: 'Cash' }),
        // (stage set back to Rate Quoted by hand in the sheet: no row)
        act(second, 'RIA', 'S000001', 'stage_change', { from_stage: RQ, to_stage: WON, value_rs: 120000, payment_terms: 'Cash' }),
      ],
    });
    const plan = w.s.planMigration_(w.diary, pk(2026, 12, 9, 18));
    assert.deepEqual(plain(plan.orders).map((o) => [o.day, o.status]), [[firstDay, 'reopened'], ['2026-11-10', 'ok']], label);
    assert.deepEqual(plain(plan.differences), [], `${label}: the figures stay the same as v17`);
  }
});

// ---- Finding 4: a save cut off between its writes never leaves an order v17 would not count

const CUT_SHAPES = {
  'a new site added at Won': {
    run: (w, id) => w.s.repAddSite(RIA, { ...NEW_SITE, stage: WON, value: '250,000', terms: 'Cash', saveId: id }),
    done: (w, id) => w.rows('Orders').filter((o) => o.save_id === id).length === 1,
  },
  'an Update to Won': {
    run: (w, id) => w.s.repUpdateSite(RIA, 'S000002', { stage: WON, value: '300,000', terms: 'Credit', note: 'done', saveId: id }),
    done: (w, id) => w.rows('Orders').filter((o) => o.save_id === id).length === 1,
  },
  'a Won site moved back': {
    run: (w, id) => w.s.repUpdateSite(RIA, 'S000001', { stage: RQ, value: '100,000', terms: 'Cash', followUp: 'tomorrow', note: 'changed mind', saveId: id }),
    done: (w) => w.rows('Orders').find((o) => o.site_id === 'S000001').status === 'reopened',
  },
  'a revised Rs. on a Won site': {
    run: (w, id) => w.s.repUpdateSite(RIA, 'S000001', { stage: WON, value: '130,000', terms: 'Cash', saveId: id }),
    done: (w) => w.rows('Orders').find((o) => o.site_id === 'S000001').value_rs === 130000 && w.rows('Activity').some((r) => r.action === 'order_edited'),
  },
  '+ New order on a Won site': {
    run: (w, id) => w.s.repUpdateSite(RIA, 'S000001', { order: { value: 15000, terms: 'Cash' }, note: 'top up', saveId: id }),
    done: (w, id) => w.rows('Orders').filter((o) => o.save_id === id).length === 1,
  },
  'the order core (add order)': {
    run: (w, id) => w.s.saveAddOrder_(w.diary, RIA_SALER, { partyId: partyOf(w, 'S000002'), siteId: 'S000002', value: '55,000', terms: 'Cash' }, new Date(), id).result,
    done: (w, id) => w.rows('Orders').filter((o) => o.save_id === id).length === 1,
  },
};

/** The Activity row is the marker, written last: a save with one has everything (order, party). */
const pendingKey = (w) => [...w.props._store.keys()].filter((k) => k.startsWith('pending:'));

for (const [name, shape] of Object.entries(CUT_SHAPES)) {
  test(`finding 4: ${name} cut off at every write: one rule (any write after the entry: Not sure, nothing more written, a new save ID works once)`, () => {
    const total = (() => {
      const t = world();
      const start = t.diary._writes().length;
      shape.run(t, 'cutorder001');
      assert.deepEqual(pendingKey(t), [], `${name}: a finished save leaves no pending entry`);
      return t.diary._writes().length - start;
    })();
    assert.ok(total >= 3, `${name}: writes ${total}`);
    let kept = 0;
    for (let cut = 0; cut < total; cut++) {
      const w = world();
      const sheets = () => [w.rows('Orders').length, w.rows('Parties').length, w.rows('Activity').length, w.rows('Sites').length,
        JSON.stringify(w.rows('Sites')), JSON.stringify(w.rows('Orders'))];
      w.diary._failAfterWrites(cut);
      try { shape.run(w, 'cutorder001'); } catch (e) { /* cut off */ }
      w.diary._failAfterWrites(Infinity);
      const written = w.rows('Activity').some((a) => a.save_id === 'cutorder001');
      if (written) assert.ok(shape.done(w, 'cutorder001'), `${name}: cut ${cut}: its Activity row is there, so everything landed`);
      const keys = pendingKey(w);
      assert.ok(keys.length <= 1, `${name}: cut ${cut}: at most its pending entry`);
      for (const k of keys) assert.ok(String(w.props._store.get(k)).length < 8000, `${name}: the pending entry is under its limit`);
      if (!keys.length) { // the save had not begun (a new area is written before): a plain first try
        shape.run(w, 'cutorder001');
        assert.ok(shape.done(w, 'cutorder001'), `${name}: cut ${cut}: the resend did it`);
        assert.deepEqual(pendingKey(w), [], `${name}: and left no entry`);
        continue;
      }
      if (written) continue;
      kept++;
      const before = sheets();
      for (const clear of [false, true]) {
        if (clear) w.cache._clear();
        const reply = shape.run(w, 'cutorder001'); // the page sends it again (also with the 6-hour memory gone)
        assert.ok(!reply || reply.unsure === true, `${name}: cut ${cut}: Not sure`);
        assert.deepEqual(sheets(), before, `${name}: cut ${cut}${clear ? ' cache cleared' : ''}: nothing more written`);
      }
      shape.run(w, 'cutorder002'); // the page then uses a new save ID: it works
      const after = sheets();
      shape.run(w, 'cutorder002');
      assert.deepEqual(sheets(), after, `${name}: cut ${cut}: the new save ID is done once`);
      assert.deepEqual(pendingKey(w).filter((k) => k.endsWith('cutorder002')), [], `${name}: the new save leaves no entry`);
    }
    assert.ok(kept >= 1, `${name}: some cut leaves a pending entry`);
  });
}

test('finding 4: Orders carries the save_id (a narrow column read finds the order of a save the page sends again)', () => {
  const w = world();
  const reply = plain(w.s.saveAddOrder_(w.diary, RIA_SALER, { partyId: partyOf(w, 'S000001'), siteId: 'S000001', value: '9,000', terms: 'Cash' }, new Date(), 'narrowsave01').result);
  const orders = w.s.readOrdersTail_(w.diary);
  const found = plain(w.s.orderSaved_(orders, 'RIA', 'narrowsave01'));
  assert.equal(found.order_id, reply.order.id);
  assert.equal(w.s.orderSaved_(orders, 'AUR', 'narrowsave01'), null, "someone else's save id is not his");
  assert.equal(w.s.orderSaved_(orders, 'RIA', 'nothingsaved'), null);
});

test('finding 7: the dry run lists Won sites with no win in Activity, one number joining different names, and the weeks that change', () => {
  const now = pk(2026, 12, 9, 18);
  const w = world({
    migrate: false,
    sites: [
      site('S000001', 'RIA', 'No Move Co', { stage: WON, value_rs: 40000, payment_terms: 'Cash', contact_phone: '923001110001' }),
      site('S000002', 'RIA', 'Atcon', { contact_phone: '923001110002' }),
      site('S000003', 'RIA', 'Totally Different', { contact_phone: '923001110002' }),
      site('S000004', 'RIA', 'Stand In One', { contact_phone: '923000000000' }),
      site('S000005', 'RIA', 'Stand In Two', { contact_phone: '923000000000' }),
      site('S000006', 'RIA', 'Revised Co', { stage: WON, value_rs: 120000, payment_terms: 'Cash', contact_phone: '923001110006' }),
    ],
    activity: [
      act(pk(2026, 11, 3), 'RIA', 'S000006', 'created', { to_stage: WON, value_rs: 100000, payment_terms: 'Cash' }),
      act(pk(2026, 11, 10), 'RIA', 'S000006', 'update', { value_rs: 120000, payment_terms: 'Cash', note: 'rate up' }),
    ],
  });
  const plan = w.s.planMigration_(w.diary, now);
  assert.deepEqual(plain(plan.noWin), ['S000001']);
  assert.deepEqual(plain(plan.differentNames), [{ rep: 'RIA', ids: ['S000002', 'S000003'], phones: ['…002', '…002'] }]);
  assert.equal(plan.grouped.drafts.length, 5, 'the two stand-in numbers did not join');
  assert.deepEqual(plain(plan.differences), [], 'the month gate holds');
  assert.ok(plan.weekDifferences.some((l) => /week from 2026-10-31 RIA/.test(l)), `a week differs: ${plain(plan.weekDifferences)}`);
  const text = w.s.migrationPreviewRows_(plan).map((r) => r.join(' ')).join('\n');
  assert.match(text, /Won sites with NO win in Activity.*NO order/);
  assert.match(text, /site S000001/);
  assert.match(text, /One number joins sites with DIFFERENT names/);
  assert.match(text, /party of RIA S000002 S000003 …002 …002/);
  assert.match(text, /Won Rs. per salesman per week/);
  assert.match(text, /CHANGES 2026-10-31 RIA/);
  assert.doesNotMatch(text, /92300/, 'no full phone number');
  const summary = w.s.migrationSummary_(plan);
  assert.match(summary, /Won sites with no win in Activity \(no order\): 1/);
  assert.match(summary, /one number, different names: 1/);
  assert.match(summary, /Weeks where won Rs. would change \(for information\): \d+/);
});

test('finding 8 (ADR-0004): after a hand-over the old salesman can fix or cancel his own order, and is given no site and no site is changed', () => {
  const w = world();
  const now = new Date();
  const orderId = w.rows('Orders')[0].order_id;
  assert.equal(plain(w.s.handOverParties_(w.diary, 'RIA', TO_AUR, [partyOf(w, 'S000001')], now, 'adr4handover1')).ok, true);
  const siteBefore = JSON.stringify(w.rows('Sites').find((r) => r.site_id === 'S000001'));
  const fix = plain(w.s.saveFixOrder_(w.diary, RIA_SALER, orderId, { value: '90,000' }, now, 'adr4fix00001').result);
  assert.equal(fix.ok, true);
  assert.equal(fix.order.value, 90000);
  assert.equal('site' in fix, false, 'no site card for a site that is not his now');
  assert.equal(JSON.stringify(w.rows('Sites').find((r) => r.site_id === 'S000001')), siteBefore, 'and his old site row is not touched');
  assert.equal(plain(w.s.saveFixOrder_(w.diary, { admin: true }, orderId, { value: '95,000' }, now, 'adr4fix00002').result).site.value, 95000, 'the admin may');
  const cancelled = plain(w.s.saveCancelOrder_(w.diary, RIA_SALER, orderId, {}, now, 'adr4cancel01').result);
  assert.equal(cancelled.ok, true);
  assert.equal('site' in cancelled, false);
});

test('finding 9: every change of an order\'s Rs. or Cash / Credit, by any path, writes an order_edited row (old → new)', () => {
  const w = world();
  const last = () => w.rows('Activity').at(-1);
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000001', { stage: WON, value: '120,000', terms: 'Cash', saveId: 'edited000001' })).ok, true);
  const rows = w.rows('Activity').filter((r) => r.action === 'order_edited');
  assert.equal(rows.length, 1);
  assert.match(rows[0].note, /Rs\. 100,000 → 120,000/);
  assert.deepEqual([rows[0].rep, rows[0].site_id, rows[0].save_id, /^O\d{6}$/.test(rows[0].order_id)], ['RIA', 'S000001', 'edited000001', true]);
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000001', { stage: WON, value: '120,000', terms: 'Credit', saveId: 'edited000002' })).ok, true);
  assert.match(last().note, /Cash → Credit/);
  const count = w.rows('Activity').length;
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000001', { stage: WON, value: '120,000', terms: 'Credit', note: 'just a note', saveId: 'edited000003' })).ok, true);
  assert.equal(w.rows('Activity').filter((r) => r.action === 'order_edited').length, 2, 'a note alone is no edit');
  assert.equal(w.rows('Activity').length, count + 1);
  assert.equal(plain(w.s.adminPageUpdateSite(ADMIN, 'S000001', { stage: WON, value: '125,000', terms: 'Credit', saveId: 'edited000004' })).ok, true);
  assert.deepEqual([last().action, last().rep, /Rs\. 120,000 → 125,000/.test(last().note)], ['order_edited', 'admin', true]);
  assert.equal(w.rows('Orders').find((o) => o.site_id === 'S000001').value_rs, 125000);
  // The order core already did it.
  const fixed = plain(w.s.saveFixOrder_(w.diary, RIA_SALER, w.rows('Orders')[0].order_id, { value: '130,000' }, new Date(), 'edited000005').result);
  assert.equal(fixed.ok, true);
  assert.equal(last().action, 'order_edited');
});

test('finding 10: a re-run joins sites added since to the customer that has their number (the main number or an earlier one), never a duplicate', () => {
  const w = world({ migrate: false });
  assert.equal(plain(w.s.runMigrationV2_(w.diary, new Date())).ok, true);
  rollback(w);
  const partyOfSite = w.rows('Sites').find((r) => r.site_id === 'S000002').party_id; // phone 923007654321
  const sheet = w.diary.getSheetByName('Sites');
  const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const add = (id, name, phone) => sheet.getRange(sheet.getLastRow() + 1, 1, 1, header.length).setValues([header.map((h) => ({
    site_id: id, rep: 'RIA', region: 'North', site_name: name, stage: LEAD, contact_phone: phone, next_followup: dayStart(karachiDay(1)),
    created_at: new Date(), updated_at: new Date() })[h] ?? '')]);
  add('S000070', 'Added Later', '923007654321'); // the number of an existing customer
  add('S000071', 'Brand New', '923335550000'); // a number nobody has
  const parties = w.rows('Parties').length;
  const done = plain(w.s.runMigrationV2_(w.diary, new Date()));
  assert.equal(done.ok, true, done.message);
  assert.deepEqual([done.parties, done.joined, done.linked], [1, 1, 2]);
  assert.equal(w.rows('Parties').length, parties + 1);
  const sites = w.rows('Sites');
  assert.equal(sites.find((r) => r.site_id === 'S000070').party_id, partyOfSite);
  assert.notEqual(sites.find((r) => r.site_id === 'S000071').party_id, partyOfSite);
  assert.equal(new Set(w.rows('Parties').map((p) => p.party_id)).size, w.rows('Parties').length);
});

test('nit: push counts skip contact and details rows and the admin\'s, and are not stopped by them', () => {
  const w = world({ migrate: false });
  const move = (action, by = 'RIA', note = '') => ({ site: 'S000002', action, by, note, when: new Date(), to: '', value: null });
  const rows = [{ site_id: 'S000002', stage: LEAD }];
  const count = (...moves) => w.s.migrationPushCounts_(rows, moves).get('S000002') || 0;
  assert.equal(count(move('snooze'), move('update'), move('snooze')), 3);
  assert.equal(count(move('snooze'), move('contact'), move('details'), move('update', 'admin'), move('snooze')), 2);
  assert.equal(count(move('snooze'), move('update', 'RIA', 'real note'), move('snooze')), 1);
  assert.equal(count(move('snooze'), move('stage_change')), 0);
});

test('nit: after the migration push_count follows the saves: snooze +1, an empty same-stage update +1, a stage change or real work resets it', () => {
  const w = world();
  const push = () => w.rows('Sites').find((r) => r.site_id === 'S000002').push_count;
  assert.equal(plain(w.s.repSnoozeSite(RIA, 'S000002', { followUp: '3days', saveId: 'push0000001' })).ok, true);
  assert.equal(push(), 1);
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000002', { stage: LEAD, followUp: '1week', saveId: 'push0000002' })).ok, true);
  assert.equal(push(), 2, 'an empty same-stage update is one more push');
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000002', { stage: LEAD, followUp: '1week', note: 'met him', saveId: 'push0000003' })).ok, true);
  assert.equal(push(), 0, 'a note is real work');
  assert.equal(plain(w.s.repSnoozeSite(RIA, 'S000002', { followUp: '3days', saveId: 'push0000004' })).ok, true);
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000002', { stage: RQ, value: '90,000', terms: 'Cash', followUp: '1week', saveId: 'push0000005' })).ok, true);
  assert.equal(push(), 0, 'a stage change resets it');
});

test('nit: Edit details keeps the main number of a one-site customer in step; a customer with two sites keeps its own', () => {
  const w = world();
  const partyRow = (siteId) => w.rows('Parties').find((p) => p.party_id === w.rows('Sites').find((r) => r.site_id === siteId).party_id);
  assert.equal(partyRow('S000002').contact_phone, '923007654321');
  const edit = (id, phone, saveId) => plain(w.s.repEditSite(RIA, id, { name: 'F-11 Tower', buyerType: 'Dealer', phone, saveId }));
  assert.equal(edit('S000002', '923331112223', 'details00001').ok, true);
  assert.equal(partyRow('S000002').contact_phone, '923331112223', 'one site: the customer follows');
  // Two sites on one customer: the customer's number is left alone.
  assert.equal(plain(w.s.repAddSite(RIA, { ...NEW_SITE, phone: '923331112223', name: 'Second Site', saveId: 'details00002' })).ok, true);
  assert.equal(edit('S000002', '923005550000', 'details00003').ok, true);
  assert.equal(partyRow('S000002').contact_phone, '923331112223');
});

test('nit: Snooze and Edit details give a site with no party one (§8.2.6)', () => {
  for (const act2 of ['snooze', 'details']) {
    const w = world();
    const sheet = w.diary.getSheetByName('Sites');
    const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, header.length).setValues([header.map((h) => ({ site_id: 'S000050', rep: 'RIA', region: 'North',
      site_name: 'Hand Typed', stage: LEAD, buyer_type: 'Dealer', contact_phone: '923331234567', next_followup: dayStart(karachiDay(1)),
      created_at: new Date(), updated_at: new Date() })[h] ?? '')]);
    const reply = act2 === 'snooze' ? w.s.repSnoozeSite(RIA, 'S000050', { followUp: '1week', saveId: 'link00000001' })
      : w.s.repEditSite(RIA, 'S000050', { name: 'Hand Typed', buyerType: 'Dealer', phone: '923331234567', area: 'DHA', saveId: 'link00000001' });
    assert.equal(plain(reply).ok, true, act2);
    const party = w.rows('Sites').find((r) => r.site_id === 'S000050').party_id;
    assert.match(party, /^P\d{6}$/, act2);
    assert.equal(w.rows('Parties').filter((p) => p.party_id === party).length, 1, act2);
  }
});

test('nit: writeColumnCells_ never turns a formula in the span into its value', () => {
  const w = world();
  const tab = w.s.readTab_(w.diary, 'Sites');
  const column = tab.columns.party_id + 1;
  const sheet = tab.sheet;
  sheet.getRange(3, column).setValues([['=1+1']]); // row 3 sits between the two rows written
  const wanted = new Map([[2, 'P000901'], [4, 'P000902']]);
  // (the fake keeps a formula through a write; Google would turn it into its value: so look at what is written where)
  const spans = [];
  const real = sheet.getRange;
  sheet.getRange = (r, c, nr, nc) => {
    const range = real(r, c, nr, nc);
    const set = range.setValues;
    range.setValues = (v) => { spans.push([r, nr]); return set(v); };
    return range;
  };
  w.s.writeColumnCells_(w.s.readTab_(w.diary, 'Sites'), 'party_id', wanted);
  sheet.getRange = real;
  assert.deepEqual(spans, [[2, 1], [4, 1]], 'two writes of one cell each: the row between is not written at all');
  assert.equal(sheet.getRange(2, column, 1, 1).getValues()[0][0], 'P000901');
  assert.equal(sheet.getRange(4, column, 1, 1).getValues()[0][0], 'P000902');
  assert.equal(sheet.getRange(3, column, 1, 1).getFormulas()[0][0], '=1+1', 'the formula in between is still a formula');
});

test('nit: an order day typed by hand (day first, or a date cell) is read; one that cannot be read counts nowhere', () => {
  const { orderDayOf_ } = world({ migrate: false }).s;
  assert.equal(orderDayOf_('2026-12-07'), '2026-12-07');
  assert.equal(orderDayOf_('7/12/2026'), '2026-12-07');
  assert.equal(orderDayOf_('07-12-2026'), '2026-12-07');
  assert.equal(orderDayOf_('7.12.2026'), '2026-12-07');
  assert.equal(orderDayOf_('2026/12/7'), '2026-12-07');
  assert.equal(orderDayOf_(dayStart('2026-12-07')), '2026-12-07');
  for (const bad of ['31/02/2026', 'soon', '', '12/2026', null]) assert.equal(orderDayOf_(bad), '', String(bad));
});

// ---- M2 fix round 2

const addRow = (w, tab, values) => {
  const sheet = w.diary.getSheetByName(tab);
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, values.length).setValues([values]);
};
const setCell = (w, tab, row, header, value) => {
  const sheet = w.diary.getSheetByName(tab);
  const at = sheet.getDataRange().getValues()[0].indexOf(header) + 1;
  sheet.getRange(row, at).setValues([[value]]);
};

test('round 2, blocker 1: a column with no header but with the Admin\'s notes is never written over or read as party_id', () => {
  for (const setup of [false, true]) {
    const sites = [
      site('S000001', 'RIA', 'Askari Homes', { stage: WON, value_rs: 100000, payment_terms: 'Cash' }).concat(['call back sat']),
      site('S000002', 'RIA', 'F-11 Tower', { contact_phone: '923007654321' }).concat(['']),
      site('S000003', 'AUR', 'Gulberg Mall', { contact_phone: '923009998887' }).concat(['vip']),
    ];
    const w = world({ sites, migrate: false });
    if (setup) w.s.setUpSalesDiary_(w.diary); // Check setup adds the columns first
    assert.equal(plain(w.s.runMigrationV2_(w.diary, new Date())).ok, true, `setup ${setup}`);
    const values = w.diary.getSheetByName('Sites').getDataRange().getValues();
    const notes = SITES.length; // the headerless column's index
    assert.equal(values[0][notes], '', 'still no header');
    assert.deepEqual(values.slice(1).map((r) => r[notes]), ['call back sat', '', 'vip'], `setup ${setup}: the notes are intact`);
    assert.deepEqual(w.rows('Sites').map((r) => /^P\d{6}$/.test(r.party_id)), [true, true, true], `setup ${setup}: party_id is its own column`);
    assert.equal(w.rows('Parties').length, 3);
  }
});

test('round 2, should-fix 1: Move to v2 again after a rollback makes no second order for a v2-era win and the figures still agree', () => {
  const w = world({
    sites: [site('S000001', 'RIA', 'Askari Homes', { stage: LEAD }), site('S000002', 'RIA', 'B', { stage: WON, value_rs: 1000, payment_terms: 'Cash', contact_phone: '923001112223' })],
    activity: [act(pk(2026, 10, 5), 'RIA', 'S000001', 'created', { to_stage: LEAD }), act(pk(2026, 10, 5), 'RIA', 'S000002', 'created', { to_stage: WON, value_rs: 1000, payment_terms: 'Cash' })],
  });
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000001', { stage: WON, value: '50,000', terms: 'Cash', saveId: 'upd00000001' })).ok, true);
  assert.equal(plain(w.s.saveAddOrder_(w.diary, RIA_SALER, { partyId: partyOf(w, 'S000002'), siteId: 'S000002', value: '7,000', terms: 'Cash' }, new Date(), 'addord000009').result).ok, true);
  const before = w.rows('Orders').map((o) => [o.order_id, o.site_id, o.source, o.status, o.save_id]);
  w.props.getScriptProperties().deleteProperty('schema_version'); // the rollback of the ADR
  const now = new Date();
  assert.deepEqual(plain(w.s.planMigration_(w.diary, now).differences), [], 'the figures agree with the v2-era orders in Orders');
  const again = plain(w.s.runMigrationV2_(w.diary, now));
  assert.equal(again.ok, true, again.message);
  assert.equal(again.orders, 0, 'no second order for the v2-era win or order');
  assert.deepEqual(w.rows('Orders').map((o) => [o.order_id, o.site_id, o.source, o.status, o.save_id]), before);
});

test('round 2, should-fix 2: a move to Won again (the stage changed by hand in between) never leaves two open wins on one site', () => {
  const w = world({ sites: [site('S000001', 'RIA', 'Askari Homes', { stage: LEAD })], activity: [act(pk(2026, 10, 5), 'RIA', 'S000001', 'created', { to_stage: LEAD })] });
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000001', { stage: WON, value: '50,000', terms: 'Cash', saveId: 'upd00000001' })).ok, true);
  setCell(w, 'Sites', 2, 'stage', RQ); // the Admin changes it by hand
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000001', { stage: WON, value: '60,000', terms: 'Cash', saveId: 'upd00000002' })).ok, true);
  assert.deepEqual(w.rows('Orders').map((o) => [o.source, o.status, o.value_rs]), [['pipeline', 'reopened', 50000], ['pipeline', 'ok', 60000]]);
  // the order core's move to Won does the same
  setCell(w, 'Sites', 2, 'stage', RQ);
  const reply = plain(w.s.saveAddOrder_(w.diary, RIA_SALER, { partyId: partyOf(w, 'S000001'), siteId: 'S000001', value: '70,000', terms: 'Cash' }, new Date(), 'addord000010').result);
  assert.equal(reply.ok, true, reply.message);
  assert.deepEqual(w.rows('Orders').map((o) => o.status), ['reopened', 'reopened', 'ok']);
});

test('round 2, should-fix 3 (server): All his customers also moves his sites with no customer yet, after linking them', () => {
  const w = world();
  addRow(w, 'Sites', site('S000050', 'RIA', 'Hand Typed', { contact_phone: '923331234567' }));
  assert.equal(w.rows('Sites').find((r) => r.site_id === 'S000050').party_id, '');
  const done = plain(w.s.handOverParties_(w.diary, 'RIA', { rep: 'AUR', region: 'South' }, null, new Date(), 'handall00001'));
  assert.equal(done.ok, true, done.message);
  const moved = w.rows('Sites').find((r) => r.site_id === 'S000050');
  assert.equal(moved.rep, 'AUR');
  assert.match(moved.party_id, /^P\d{6}$/);
  assert.equal(w.rows('Parties').find((p) => p.party_id === moved.party_id).rep, 'AUR');
  assert.ok(w.rows('Sites').every((r) => r.rep !== 'RIA'), 'nothing of his is left behind');
});

test('round 2, should-fix 4: a cancel cut off after its order patch is answered Not sure, not "already cancelled"', () => {
  const w = world();
  const now = new Date();
  const id = plain(w.s.saveAddOrder_(w.diary, RIA_SALER, { partyId: partyOf(w, 'S000001'), siteId: 'S000001', value: '40,000', terms: 'Credit' }, now, 'addord000001').result).order.id;
  w.diary._failAfterWrites(1); // the order patch lands, the next write throws
  assert.throws(() => w.s.saveCancelOrder_(w.diary, RIA_SALER, id, {}, now, 'cancel000001'), /cut off/);
  w.diary._failAfterWrites(Infinity);
  const again = plain(w.s.saveCancelOrder_(w.diary, RIA_SALER, id, {}, now, 'cancel000001').result);
  assert.equal(again.ok, false);
  assert.equal(again.unsure, true);
  assert.equal(w.rows('Activity').filter((r) => r.action === 'order_cancelled').length, 0, 'nothing more written');
});

test('round 2, should-fix 5: the Admin\'s Won card carries the WIN\'s salesman after a hand-over (Team tab and region bar credit as the summaries do)', () => {
  const w = world({ sites: [site('S000001', 'RIA', 'Askari Homes', { stage: LEAD })], activity: [act(pk(2026, 10, 5), 'RIA', 'S000001', 'created', { to_stage: LEAD })] });
  const now = new Date();
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000001', { stage: WON, value: '50,000', terms: 'Cash', saveId: 'upd00000001' })).ok, true);
  assert.equal(plain(w.s.handOverParties_(w.diary, 'RIA', { rep: 'AUR', region: 'South' }, [partyOf(w, 'S000001')], now, 'handrun0001')).ok, true);
  const data = plain(w.s.adminDataFor_(w.diary, [], now));
  const card = data.sites.find((c) => c.id === 'S000001');
  assert.equal(w.rows('Sites')[0].rep, 'AUR', 'the site is with AUR now');
  assert.deepEqual([card.rep, card.region, card.value], ['RIA', 'North', 50000], 'its Won card credits who won it');
});

test('round 2, nits: the order core answers "not found" alike, takes an unchanged old day back, and words a reopened order', () => {
  const w = world();
  const now = new Date();
  const mine = plain(w.s.saveAddOrder_(w.diary, RIA_SALER, { partyId: partyOf(w, 'S000001'), siteId: 'S000001', value: '9,000', terms: 'Cash' }, now, 'addord000002').result).order.id;
  const stranger = plain(w.s.saveFixOrder_(w.diary, { rep: 'AUR', region: 'South' }, mine, { value: '9,500' }, now, 'fixord000001').result);
  const nobody = plain(w.s.saveFixOrder_(w.diary, { rep: 'AUR', region: 'South' }, 'O999999', { value: '9,500' }, now, 'fixord000002').result);
  assert.equal(stranger.message, nobody.message, "one neutral answer: another's order and no order look the same");
  // an old day (20 days back, typed in the sheet) sent back unchanged is not a new day: no 7-day check
  const old = karachiDay(-20);
  const row = w.rows('Orders').findIndex((o) => o.order_id === mine) + 2;
  setCell(w, 'Orders', row, 'order_date', dayStart(old));
  const fixed = plain(w.s.saveFixOrder_(w.diary, RIA_SALER, mine, { value: '9,700', orderDay: old }, now, 'fixord000003').result);
  assert.equal(fixed.ok, true, fixed.message);
  const changed = plain(w.s.saveFixOrder_(w.diary, RIA_SALER, mine, { value: '9,800', orderDay: karachiDay(-19) }, now, 'fixord000004').result);
  assert.equal(changed.ok, false, 'a CHANGED day is still range-checked');
  // a reopened order
  setCell(w, 'Orders', row, 'status', 'reopened');
  const reopened = plain(w.s.saveFixOrder_(w.diary, RIA_SALER, mine, { value: '9,900' }, now, 'fixord000005').result);
  assert.match(reopened.message, /moved back/);
});

test('round 2, nit: a re-run after a run cut off between Sites.party_id and Parties finishes those customers first', () => {
  const w = world({ migrate: false });
  w.s.setUpSalesDiary_(w.diary);
  setCell(w, 'Sites', 2, 'party_id', 'P000001'); // written, its Parties row was not
  addRow(w, 'Sites', site('S000004', 'RIA', 'Askari Homes Two')); // the same number, no customer yet
  const done = plain(w.s.runMigrationV2_(w.diary, new Date()));
  assert.equal(done.ok, true, done.message);
  const sites = w.rows('Sites');
  assert.equal(sites.find((r) => r.site_id === 'S000004').party_id, 'P000001', 'it joined the customer the cut-off run had named');
  assert.equal(w.rows('Parties').filter((p) => p.party_id === 'P000001').length, 1);
});

test('merge round: a party\'s cancelled orders do not make a siteless order a repeat (ok and reopened ones do)', () => {
  const w = world({ sites: [site('S000001', 'RIA', 'Askari Homes', { stage: LEAD })], activity: [act(pk(2026, 10, 5), 'RIA', 'S000001', 'created', { to_stage: LEAD })] });
  const now = new Date();
  const party = partyOf(w, 'S000001');
  const first = plain(w.s.saveAddOrder_(w.diary, RIA_SALER, { partyId: party, value: '5,000', terms: 'Cash' }, now, 'addord000020').result);
  assert.equal(first.ok, true, first.message);
  assert.equal(w.rows('Orders')[0].source, 'direct');
  assert.equal(plain(w.s.saveCancelOrder_(w.diary, RIA_SALER, first.order.id, {}, now, 'cancel000020').result).ok, true);
  assert.equal(plain(w.s.saveAddOrder_(w.diary, RIA_SALER, { partyId: party, value: '6,000', terms: 'Cash' }, now, 'addord000021').result).ok, true);
  assert.equal(w.rows('Orders')[1].source, 'direct', 'only a cancelled order before it: still a first order');
  assert.equal(plain(w.s.saveAddOrder_(w.diary, RIA_SALER, { partyId: party, value: '7,000', terms: 'Cash' }, now, 'addord000022').result).ok, true);
  assert.equal(w.rows('Orders')[2].source, 'repeat', 'an ok order before it');
  setCell(w, 'Orders', 3, 'status', 'reopened');
  setCell(w, 'Orders', 4, 'status', 'cancelled');
  assert.equal(plain(w.s.saveAddOrder_(w.diary, RIA_SALER, { partyId: party, value: '8,000', terms: 'Cash' }, now, 'addord000023').result).ok, true);
  assert.equal(w.rows('Orders')[3].source, 'repeat', 'a reopened order before it counts');
});

// ---- M2 fix round 3

const lead2 = () => world({
  sites: [site('S000001', 'RIA', 'Askari Homes', { stage: LEAD }), site('S000002', 'RIA', 'B', { stage: LEAD, contact_phone: '923001112223' })],
  activity: [act(pk(2026, 10, 5), 'RIA', 'S000001', 'created', { to_stage: LEAD }), act(pk(2026, 10, 5), 'RIA', 'S000002', 'created', { to_stage: LEAD })],
});
const win1 = (w) => assert.equal(plain(w.s.repUpdateSite(RIA, 'S000001', { stage: WON, value: '50,000', terms: 'Cash', saveId: 'upd00000001' })).ok, true);
const statuses = (w) => w.rows('Orders').map((o) => [o.order_id, o.site_id, o.rep, o.value_rs, o.status]);
const rerun = (w) => {
  const now = new Date();
  assert.deepEqual(plain(w.s.planMigration_(w.diary, now).differences), [], 'no unexplained difference');
  const done = plain(w.s.runMigrationV2_(w.diary, now));
  assert.equal(done.ok, true, done.message);
  assert.equal(w.prop('schema_version'), '2');
  return done;
};

test('round 3, should-fix 1(a): a v2 win moved back to Rate Quoted by a v17 save after a rollback: Move to v2 again reopens THAT order', () => {
  const w = lead2();
  win1(w);
  rollback(w);
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000001', { stage: RQ, value: '50,000', terms: 'Cash', followUp: karachiDay(1), note: 'back', saveId: 'upd00000002' })).ok, true);
  const done = rerun(w);
  assert.equal(done.orders, 0, 'no second order');
  assert.equal(done.reconciled, 1);
  assert.deepEqual(statuses(w), [['O000001', 'S000001', 'RIA', 50000, 'reopened']]);
  assert.ok(w.rows('Orders')[0].cancelled_at, 'ended at the move back');
  const [fact] = w.s.readOrderFacts_(w.diary);
  const month = w.s.currentMonthKey_(new Date());
  const end = `${w.s.nextMonthKey_(month)}-01`;
  assert.equal(w.s.orderCounts_(fact, `${month}-01`, end, w.s.dayStart_(end).getTime()), false, 'a reopened win of this month counts nowhere');
});

test('round 3, should-fix 1(e): moved back, then won again by a v17 save: the old order reopened, the new win gets its own order', () => {
  const w = lead2();
  win1(w);
  rollback(w);
  w.s.repUpdateSite(RIA, 'S000001', { stage: RQ, value: '50,000', terms: 'Cash', followUp: karachiDay(1), note: 'back', saveId: 'upd00000002' });
  w.s.repUpdateSite(RIA, 'S000001', { stage: WON, value: '70,000', terms: 'Cash', saveId: 'upd00000003' });
  const done = rerun(w);
  assert.equal(done.orders, 1);
  assert.deepEqual(statuses(w), [['O000001', 'S000001', 'RIA', 50000, 'reopened'], ['O000002', 'S000001', 'RIA', 70000, 'ok']]);
  assert.equal(plain(w.s.runMigrationV2_(w.diary, new Date())).already, true);
});

const refused = (w, pattern) => {
  const plan = plain(w.s.planMigration_(w.diary, new Date()));
  assert.ok(plan.differences.length >= 1, 'a difference is found');
  const done = plain(w.s.runMigrationV2_(w.diary, new Date()));
  assert.equal(done.ok, false);
  assert.match(done.message, pattern);
  assert.equal(w.prop('schema_version'), null, 'the flag stays off');
  const preview = plain(w.s.migrationPreviewRows_(w.s.planMigration_(w.diary, new Date()))).map((r) => r.join(' | ')).join('\n');
  assert.match(preview, pattern, 'the preview lists it too');
};

test('round 4, d: a hand-over before the rollback changes the figures: Move to v2 again refuses and says why', () => {
  const w = lead2();
  win1(w);
  assert.equal(plain(w.s.handOverParties_(w.diary, 'RIA', { rep: 'AUR', region: 'South' }, null, new Date(), 'run000000001')).ok, true);
  rollback(w);
  refused(w, /site S000001, order O000001: the site was handed over: the order credits RIA, the old rows credit AUR/);
});

test('round 4, cancel: a v2 cancel before the rollback refuses with its cause, and nothing is undone', () => {
  const w = lead2();
  win1(w);
  assert.equal(plain(w.s.saveCancelOrder_(w.diary, RIA_SALER, 'O000001', {}, new Date(), 'cancel000001').result).ok, true);
  rollback(w);
  refused(w, /order O000001: the order was cancelled in v2/);
  assert.deepEqual(statuses(w), [['O000001', 'S000001', 'RIA', 50000, 'cancelled']]);
});

test('round 4: hand-over, then the Admin moves it back after the rollback: nothing differs, the order is reopened', () => {
  const x = lead2();
  win1(x);
  x.s.handOverParties_(x.diary, 'RIA', { rep: 'AUR', region: 'South' }, null, new Date(), 'run000000001');
  rollback(x);
  x.s.adminPageUpdateSite(ADMIN, 'S000001', { stage: RQ, value: '50,000', terms: 'Cash', followUp: karachiDay(1), note: 'back', saveId: 'admupd000009' });
  rerun(x);
  assert.deepEqual(statuses(x), [['O000001', 'S000001', 'RIA', 50000, 'reopened']]);
});

test('round 4, R1: Rs. changed by a v17 save after the rollback refuses with that cause', () => {
  const w = lead2();
  win1(w);
  rollback(w);
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000001', { stage: WON, value: '70,000', terms: 'Cash', note: 'more', saveId: 'upd00000002' })).ok, true);
  refused(w, /Rs\. changed after the rollback: the order says 50000, the old rows say 70000/);
});

test('round 4, R2: a site removed after the rollback refuses with that cause', () => {
  const w = lead2();
  win1(w);
  rollback(w);
  const sh = w.diary.getSheetByName('Sites');
  const n = sh.getLastColumn();
  sh.getRange(2, 1, 1, n).setValues([Array(n).fill('')]);
  refused(w, /the site was removed from Sites/);
});

test('round 4, R3: moved back then won again in the running month (v2), then a rollback: it goes through', () => {
  const w = world({
    then: new Date(Date.now() - 2 * 3600e3),
    sites: [site('S000001', 'RIA', 'Askari Homes', { stage: WON, value_rs: 50000, payment_terms: 'Cash', next_followup: '' }), site('S000002', 'RIA', 'B', { stage: LEAD, contact_phone: '923001112223' })],
    activity: [act(pk(2026, 10, 5), 'RIA', 'S000001', 'created', { to_stage: LEAD }), act(new Date(Date.now() - 3 * 3600e3), 'RIA', 'S000001', 'stage_change', { from_stage: LEAD, to_stage: WON, value_rs: 50000, payment_terms: 'Cash' }),
      act(pk(2026, 10, 5), 'RIA', 'S000002', 'created', { to_stage: LEAD })],
  });
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000001', { stage: RQ, value: '50,000', terms: 'Cash', followUp: karachiDay(1), note: 'back', saveId: 'upd00000002' })).ok, true);
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000001', { stage: WON, value: '50,000', terms: 'Cash', saveId: 'upd00000003' })).ok, true);
  const before = statuses(w);
  rollback(w);
  rerun(w);
  assert.deepEqual(statuses(w), before, 'the orders are as v2 left them');
});

test('round 4, R4: an order_id pasted onto another site\'s row ties nothing: that win is planned from its own row', () => {
  const w = lead2();
  win1(w);
  rollback(w);
  assert.equal(plain(w.s.repUpdateSite(RIA, 'S000002', { stage: WON, value: '30,000', terms: 'Cash', saveId: 'upd00000005' })).ok, true);
  const sheet = w.diary.getSheetByName('Activity');
  const vals = sheet.getDataRange().getValues();
  sheet.getRange(vals.length, vals[0].indexOf('order_id') + 1).setValues([['O000001']]);
  rerun(w);
  assert.deepEqual(statuses(w).map((r) => [r[1], r[3], r[4]]), [['S000001', 50000, 'ok'], ['S000002', 30000, 'ok']]);
});

test('round 4, R5: a migration order fixed or cancelled in v2 is never put back by a re-run; the figures differ and it refuses', () => {
  const mk = () => world({
    sites: [site('S000001', 'RIA', 'Askari Homes', { stage: WON, value_rs: 50000, payment_terms: 'Cash', next_followup: '' })],
    activity: [act(pk(2026, 10, 5), 'RIA', 'S000001', 'created', { to_stage: LEAD }), act(pk(2026, 11, 10), 'RIA', 'S000001', 'stage_change', { from_stage: LEAD, to_stage: WON, value_rs: 50000, payment_terms: 'Cash' })],
  });
  const fixed = mk();
  assert.equal(plain(fixed.s.saveFixOrder_(fixed.diary, { admin: true }, 'O000001', { value: '60,000' }, new Date(), 'fix000000001')).result.ok, true);
  rollback(fixed);
  refused(fixed, /order O000001: the order was fixed in v2: it says Rs\. 60000 now/);
  assert.equal(fixed.rows('Orders')[0].value_rs, 60000, 'not put back');
  const cancelled = mk();
  assert.equal(plain(cancelled.s.saveCancelOrder_(cancelled.diary, RIA_SALER, 'O000001', {}, new Date(), 'cancel000001').result).ok, true);
  rollback(cancelled);
  refused(cancelled, /order O000001: the order was cancelled in v2/);
  assert.equal(cancelled.rows('Orders')[0].status, 'cancelled', 'not put back');
});

test('round 3, should-fix 1: a difference nothing explains still refuses (an order no Activity row names)', () => {
  const w = lead2();
  win1(w);
  rollback(w);
  const sheet = w.diary.getSheetByName('Orders');
  const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const extra = { order_id: 'O000099', party_id: 'P000002', site_id: 'S000002', rep: 'RIA', region: 'North', order_date: dayStart(karachiDay(0)), value_rs: 9000,
    payment_terms: 'Cash', source: 'repeat', status: 'ok', created_at: new Date(), updated_at: new Date(), save_id: 'by-hand', saved_by: 'RIA' };
  addRow(w, 'Orders', header.map((h) => extra[h] ?? ''));
  const plan = plain(w.s.planMigration_(w.diary, new Date()));
  assert.equal(plan.differences.length, 1);
  const done = plain(w.s.runMigrationV2_(w.diary, new Date()));
  assert.equal(done.ok, false);
  assert.match(done.message, /would change/);
  assert.equal(w.prop('schema_version'), null);
});

test('round 3, nit 2: the Admin\'s reply card after saving a handed-over Won site is the page\'s card (the WIN\'s salesman)', () => {
  const w = lead2();
  win1(w);
  w.s.handOverParties_(w.diary, 'RIA', { rep: 'AUR', region: 'South' }, null, new Date(), 'run000000001');
  const loaded = plain(w.s.adminDataFor_(w.diary, [], new Date())).sites.find((c) => c.id === 'S000001');
  const reply = plain(w.s.adminPageUpdateSite(ADMIN, 'S000001', { stage: WON, value: '50,000', terms: 'Cash', note: 'called', saveId: 'admupd000010' }));
  assert.equal(reply.ok, true, reply.message);
  assert.deepEqual([reply.site.rep, reply.site.region, reply.site.value, reply.site.terms], [loaded.rep, loaded.region, loaded.value, loaded.terms]);
  assert.deepEqual([reply.site.rep, reply.site.region], ['RIA', 'North']);
  // on the v17 sheet the card is the sheet's, as before
  rollback(w);
  const old = plain(w.s.adminPageUpdateSite(ADMIN, 'S000001', { stage: WON, value: '50,000', terms: 'Cash', note: 'again', saveId: 'admupd000011' }));
  assert.equal(old.site.rep, 'AUR');
});

test('round 3, nit 3: writeColumnCells_ joins runs across BLANK cells only, never over a value or a formula', () => {
  const w = world({ sites: [1, 2, 3, 4, 5, 6].map((n) => site(`S00000${n}`, 'RIA', `N${n}`, { contact_phone: `92300111222${n}` })) });
  const tab = () => w.s.readTab_(w.diary, 'Sites');
  const column = tab().columns.party_id + 1;
  const count = (wanted) => {
    const sheet = w.diary.getSheetByName('Sites');
    const spans = [];
    const real = sheet.getRange;
    sheet.getRange = (r, c, nr, nc) => { const g = real(r, c, nr, nc); const set = g.setValues; g.setValues = (v) => { spans.push([r, nr]); return set(v); }; return g; };
    w.s.writeColumnCells_(tab(), 'party_id', wanted);
    sheet.getRange = real;
    return spans;
  };
  for (let r = 2; r <= 7; r++) w.diary.getSheetByName('Sites').getRange(r, column).setValues([['']]);
  assert.deepEqual(count(new Map([[2, 'P9'], [4, 'P8'], [7, 'P7']])), [[2, 6]], 'blank cells between: one write');
  assert.deepEqual(w.rows('Sites').map((r) => r.party_id), ['P9', '', 'P8', '', '', 'P7']);
  w.diary.getSheetByName('Sites').getRange(5, column).setValues([['P5']]); // a value in between
  assert.deepEqual(count(new Map([[4, 'P8'], [7, 'P7']])), [[4, 1], [7, 1]], 'a value between keeps the runs apart');
  assert.equal(w.rows('Sites')[3].party_id, 'P5', 'and is untouched');
});

test('round 3, nit 4: a salesman-side order check reads Orders by column, never a whole matching row', () => {
  const w = world();
  const sheet = w.diary.getSheetByName('Orders');
  const orders = w.s.readOrdersTail_(w.diary);
  const wide = [];
  const real = sheet.getRange;
  sheet.getRange = (r, c, nr, nc) => { if (nc > 1) wide.push([r, c, nr, nc]); return real(r, c, nr, nc); };
  const party = w.rows('Orders')[0].party_id;
  const found = w.s.ordersWhere_(orders, 'party_id', party, ['status']);
  sheet.getRange = real;
  assert.ok(found.length >= 1);
  assert.deepEqual(wide, [], 'only one-column reads');
  assert.ok(found.every((r) => 'status' in r));
});
