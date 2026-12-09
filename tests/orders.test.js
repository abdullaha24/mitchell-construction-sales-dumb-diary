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
  const src = loadSrc({
    PropertiesService: props, SpreadsheetApp: app, Utilities: makeUtilities(), LockService: makeLockService(),
    CacheService: makeCacheService(), HtmlService: makeHtmlService(),
    Session: makeSession({ activeEmail: 'owner@example.com', effectiveEmail: 'owner@example.com' }),
  });
  const w = { s: src.sandbox, diary, props, ui: app._ui };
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

test('hand over: parties and all their sites move in one go; orders keep their salesman; one Activity row per party', () => {
  const w = world();
  const now = new Date();
  // A second site for RIA's party, and one for a different party.
  assert.equal(plain(w.s.repAddSite(RIA, { ...NEW_SITE, saveId: 'hand0000010' })).ok, true);
  assert.equal(plain(w.s.repAddSite(RIA, { ...NEW_SITE, name: 'Zed Second', saveId: 'hand0000011' })).ok, true);
  const zed = w.rows('Sites').find((r) => r.site_name === 'Zed Builders').party_id;
  const ordersBefore = JSON.stringify(w.rows('Orders'));
  const done = plain(w.s.handOverParties_(w.diary, { rep: 'RIA', region: 'North' }, { rep: 'AUR', region: 'South' }, [zed], now));
  assert.deepEqual(done, { ok: true, parties: 1, sites: 2 });
  assert.deepEqual(w.rows('Sites').filter((r) => r.party_id === zed).map((r) => [r.rep, r.region]), [['AUR', 'South'], ['AUR', 'South']]);
  const party = w.rows('Parties').find((p) => p.party_id === zed);
  assert.deepEqual([party.rep, party.region], ['AUR', 'South']);
  assert.equal(w.rows('Sites').find((r) => r.site_id === 'S000001').rep, 'RIA', 'his others stay');
  assert.equal(JSON.stringify(w.rows('Orders')), ordersBefore, 'orders keep their salesman');
  const log = w.rows('Activity').at(-1);
  assert.deepEqual([log.action, log.rep, log.party_id, log.note], ['handover', 'admin', zed, 'RIA → AUR']);
  // The new salesman sees them; the old one no longer does.
  assert.ok(plain(w.s.repLoad(AUR)).sites.some((c) => c.name === 'Zed Builders'));
  assert.ok(!plain(w.s.repLoad(RIA)).sites.some((c) => c.name === 'Zed Builders'));
  // All of his, refused for others' parties, refused for the same person.
  assert.equal(plain(w.s.handOverParties_(w.diary, { rep: 'RIA', region: 'North' }, { rep: 'AUR', region: 'South' }, [zed], now)).ok, false, "no longer his");
  assert.equal(plain(w.s.handOverParties_(w.diary, { rep: 'RIA', region: 'North' }, { rep: 'RIA', region: 'North' }, null, now)).ok, false);
  const all = plain(w.s.handOverParties_(w.diary, { rep: 'RIA', region: 'North' }, { rep: 'AUR', region: 'South' }, null, now));
  assert.equal(all.ok, true);
  assert.ok(w.rows('Sites').every((r) => r.rep === 'AUR'));
});

test('hand over: a cut-off run is finished by running it again, with no Activity row twice', () => {
  const w = world();
  const now = new Date();
  const total = (() => {
    const t = world();
    t.s.handOverParties_(t.diary, { rep: 'RIA', region: 'North' }, { rep: 'AUR', region: 'South' }, null, now);
    return t.diary._writes().length;
  })();
  const migrated = w.diary._writes().length;
  w.diary._failAfterWrites(Math.floor((total - migrated) / 2));
  assert.throws(() => w.s.handOverParties_(w.diary, { rep: 'RIA', region: 'North' }, { rep: 'AUR', region: 'South' }, null, now), /cut off/);
  w.diary._failAfterWrites(Infinity);
  assert.equal(plain(w.s.handOverParties_(w.diary, { rep: 'RIA', region: 'North' }, { rep: 'AUR', region: 'South' }, null, now)).ok, true);
  assert.ok(w.rows('Sites').every((r) => r.rep === 'AUR') && w.rows('Parties').every((p) => p.rep === 'AUR' || p.rep === ''));
  const handovers = w.rows('Activity').filter((r) => r.action === 'handover');
  assert.equal(new Set(handovers.map((r) => r.party_id)).size, handovers.length);
});

test('menuHandOver: only after the migration, only known salesmen, and it asks before it moves anything', () => {
  const before = world({ migrate: false });
  before.s.menuHandOver();
  assert.match(before.ui.alerts.at(-1).args[1], /Migrate to v2 first/);
  const w = world();
  w.ui._promptAnswers.push('RIA', 'NOBODY');
  w.s.menuHandOver();
  assert.match(w.ui.alerts.at(-1).args[1], /isn't a salesman/);
  assert.ok(w.rows('Sites').filter((r) => r.rep === 'RIA').length > 0);
  w.ui._promptAnswers.push('RIA', 'AUR', 'all');
  w.ui._alertAnswers.push('NO');
  w.s.menuHandOver();
  assert.ok(w.rows('Sites').filter((r) => r.rep === 'RIA').length > 0, 'No moved nothing');
  w.ui._promptAnswers.push('RIA', 'AUR', 'all');
  w.ui._alertAnswers.push('YES', 'OK');
  w.s.menuHandOver();
  assert.ok(w.rows('Sites').every((r) => r.rep === 'AUR'));
  assert.match(w.ui.alerts.at(-1).args[1], /Done: \d+ customer\(s\)/);
});
