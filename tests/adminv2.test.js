'use strict';
// Spec 017 M4: the Admin's v2 screen on the server: who may call (only the Admin's link), the v2 parts of adminPageLoad (feed with
// orders, Habits and Clashes with their boundary cases), the search index, History of a site and a customer, Edit details /
// Edit party / Fix / Cancel (rows say `admin`, never `worked_at`, a resent save is never run twice, "Not sure").
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSrc, plain } = require('./helpers/load-src');
const {
  makeSpreadsheet, makeSpreadsheetApp, makeUtilities, makeLockService, makeCacheService, makePropertiesService, makeHtmlService,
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
const ADMIN = 'c'.repeat(64);
const OLD_ADMIN = 'd'.repeat(64);
const NO_LINK = "This link doesn't work. Ask the admin for a new one.";
const WON = 'Won (Order)';
const RQ = 'Rate Quoted';
const LEAD = 'Visited / Lead';
const pk = (y, m, d, h = 12, min = 0) => new Date(Date.UTC(y, m - 1, d, h - 5, min));
const NOW = pk(2026, 12, 9, 18);
const OLD = pk(2026, 8, 10);

const site = (id, rep, name, extra = {}) => SITES.map((h) => ({
  site_id: id, rep, region: rep === 'AUR' ? 'South' : 'North', site_name: name, buyer_type: 'Dealer', area: 'DHA', contact_name: 'Asif',
  contact_phone: '923001234567', products: 'Tile Adhesives', stage: LEAD, next_followup: pk(2026, 12, 12, 0),
  created_at: OLD, updated_at: OLD, worked_at: OLD, ...extra,
})[h] ?? '');
let n = 0;
const act = (when, rep, siteId, action, extra = {}) => ACTIVITY.map((h) => ({
  activity_id: `A${String(++n).padStart(7, '0')}`, timestamp: when, rep, site_id: siteId, action, ...extra,
})[h] ?? '');

function world({ sites, activity = [], migrate = true } = {}) {
  n = 0;
  const lists = [['list', 'value', 'region', 'added_by', 'active', 'sort']];
  ['Tile Adhesives', 'Tile Grouts'].forEach((v, i) => lists.push(['product_category', v, '', 'owner', true, (i + 1) * 10]));
  ['Dealer', 'Consultant'].forEach((v, i) => lists.push(['buyer_type', v, '', 'owner', true, (i + 1) * 10]));
  ['Price Too High', 'Other'].forEach((v, i) => lists.push(['lost_reason', v, '', 'owner', true, (i + 1) * 10]));
  const diary = makeSpreadsheet({
    Sites: [SITES, ...(sites || [
      site('S000001', 'RIA', 'Askari Homes', { stage: WON, value_rs: 100000, payment_terms: 'Cash', next_followup: '' }),
      site('S000002', 'RIA', 'F-11 Tower', { contact_phone: '923007654321' }),
      site('S000003', 'AUR', 'Gulberg Mall', { contact_phone: '923009998887' }),
    ])],
    Activity: [ACTIVITY, ...(activity.length ? activity : [
      act(pk(2026, 12, 2), 'RIA', 'S000001', 'created', { to_stage: WON, value_rs: 100000, payment_terms: 'Cash' }),
    ])],
    Lists: lists,
    Links: [['role', 'rep', 'token', 'active', 'issued_at'], ['rep', 'RIA', RIA, true, OLD], ['owner', '', OLD_ADMIN, false, OLD], ['owner', '', ADMIN, true, OLD]],
  }, { name: 'Sales Diary' });
  const metaData = makeSpreadsheet(metaDataTabs(), { readOnly: true, timeZone: META_TIME_ZONE, name: 'Meta-Data' });
  const props = makePropertiesService();
  const src = loadSrc({
    PropertiesService: props, SpreadsheetApp: makeSpreadsheetApp({ byId: { [SALES_DIARY_ID]: diary, [META_DATA_ID]: metaData } }),
    Utilities: makeUtilities(), LockService: makeLockService(), CacheService: makeCacheService(), HtmlService: makeHtmlService(),
  });
  const w = { s: src.sandbox, diary, props };
  w.rows = (name) => {
    const v = diary.getSheetByName(name).getDataRange().getValues();
    return v.slice(1).map((r) => Object.fromEntries(v[0].map((h, i) => [h, r[i]])));
  };
  if (migrate) assert.equal(plain(w.s.runMigrationV2_(diary, NOW)).ok, true);
  w.load = () => plain(w.s.adminDataFor_(diary, [], NOW));
  return w;
}

const NEW_FNS = [['adminPageSearchIndex', []], ['adminPageSiteHistory', ['S000001']], ['adminPagePartyHistory', ['P000001']],
  ['adminPageEditSite', ['S000001', { name: 'x', buyerType: 'Dealer', phone: '0300 1234567', saveId: 'abcdefgh1' }]],
  ['adminPageEditParty', ['P000001', { name: 'x', buyerType: 'Dealer', phone: '0300 1234567', saveId: 'abcdefgh2' }]],
  ['adminPageFixOrder', ['O000001', { value: '5', saveId: 'abcdefgh3' }]], ['adminPageCancelOrder', ['O000001', { saveId: 'abcdefgh4' }]]];

test("a salesman's link, a cancelled admin link and junk can call none of the new admin functions, and nothing is written", () => {
  const w = world();
  const before = JSON.stringify(w.diary._snapshot());
  for (const [fn, args] of NEW_FNS) {
    for (const code of [RIA, OLD_ADMIN, 'hello', undefined, 'e'.repeat(64)]) {
      assert.throws(() => w.s[fn](code, ...args), (e) => e.message === NO_LINK, `${fn} ${String(code).slice(0, 3)}`);
    }
  }
  assert.equal(JSON.stringify(w.diary._snapshot()), before);
});

test('the Admin\'s load on a v2 sheet carries the version and the v2 parts; on a v17 sheet it is the v17 data', () => {
  const v2 = world().s.adminPageLoad(ADMIN);
  assert.match(v2.appVersion, /^\d+\.\d+$/);
  assert.ok(v2.v2 && Array.isArray(v2.habits) && Array.isArray(v2.clashes) && v2.choices.buyerTypes.includes('Dealer'));
  const v17 = world({ migrate: false }).s.adminPageLoad(ADMIN);
  assert.equal(v17.appVersion, undefined);
  assert.equal(v17.v2, undefined);
});

const habit = (w, rep) => w.load().habits.find((h) => h.rep === rep);
const directSite = (i, rep = 'RIA') => site(`S0001${String(i).padStart(2, '0')}`, rep, `D${i}`, { stage: WON, value_rs: 1000 * i, payment_terms: 'Cash', contact_phone: `92300100${String(i).padStart(4, '0')}`, next_followup: '' });
const directRows = (i, rep = 'RIA') => act(pk(2026, 12, 3), rep, directSite(i)[0], 'created', { to_stage: WON, value_rs: 1000 * i, payment_terms: 'Cash' });

test('Habits: more than 75% of at least 3 orders straight to Won (boundaries)', () => {
  // 3 of 4 = 75%: not flagged; 4 of 4: flagged; 2 of 2: too few orders.
  const mk = (direct, pipe) => {
    const sites = []; const activity = [];
    for (let i = 1; i <= direct; i++) { sites.push(directSite(i)); activity.push(directRows(i)); }
    for (let i = 1; i <= pipe; i++) {
      const s = site(`S0002${String(i).padStart(2, '0')}`, 'RIA', `P${i}`, { stage: WON, value_rs: 5000, payment_terms: 'Cash', contact_phone: `92300200${String(i).padStart(4, '0')}`, next_followup: '' });
      sites.push(s);
      activity.push(act(pk(2026, 11, 20), 'RIA', s[0], 'created', { to_stage: LEAD }), act(pk(2026, 12, 4), 'RIA', s[0], 'stage_change', { from_stage: LEAD, to_stage: WON, value_rs: 5000, payment_terms: 'Cash' }));
    }
    return world({ sites, activity });
  };
  assert.deepEqual(habit(mk(3, 1), 'RIA').flags, [], '3 of 4 is exactly 75%');
  assert.deepEqual(habit(mk(4, 1), 'RIA').flags, ['direct'], '4 of 5 is 80%');
  assert.deepEqual(habit(mk(2, 0), 'RIA').flags, [], 'two orders are too few');
  assert.deepEqual(plain(habit(mk(3, 0), 'RIA')).direct, 3);
  assert.deepEqual(habit(mk(3, 0), 'RIA').flags, ['direct']);
});

test('Habits: 14 days of real work and no Lost; snoozes more than real updates (boundaries)', () => {
  const days = (count, lost) => {
    const s = site('S000001', 'RIA', 'Busy'); const activity = [];
    for (let d = 1; d <= count; d++) activity.push(act(pk(2026, 12, d, 10), 'RIA', 'S000001', 'update', { note: 'met' }));
    if (lost) activity.push(act(pk(2026, 12, 2, 11), 'RIA', 'S000001', 'stage_change', { from_stage: LEAD, to_stage: 'Lost / Dead', lost_reason: 'Other', note: 'x' }));
    return world({ sites: [s], activity });
  };
  assert.deepEqual(habit(days(13, false), 'RIA').flags, []);
  assert.deepEqual(habit(days(14, false), 'RIA').flags, ['noLost']);
  assert.deepEqual(habit(days(14, true), 'RIA').flags, [], 'one Lost clears it');
  const snooze = (snoozes, updates) => {
    const activity = [];
    for (let i = 0; i < snoozes; i++) activity.push(act(pk(2026, 12, 5, 9, i), 'RIA', 'S000001', 'snooze', { next_followup: pk(2026, 12, 8, 0) }));
    for (let i = 0; i < updates; i++) activity.push(act(pk(2026, 12, 6, 9, i), 'RIA', 'S000001', 'update', { note: 'x' }));
    return world({ sites: [site('S000001', 'RIA', 'S')], activity });
  };
  assert.deepEqual(habit(snooze(3, 3), 'RIA').flags, [], 'equal is not more');
  assert.deepEqual(habit(snooze(4, 3), 'RIA').flags, ['snooze']);
  assert.deepEqual(habit(snooze(0, 0), 'RIA').flags, []);
  // the Admin's own rows are nobody's habit
  const w = world({ sites: [site('S000001', 'RIA', 'S')], activity: [act(pk(2026, 12, 5), 'admin', 'S000001', 'snooze')] });
  assert.equal(habit(w, 'RIA').snoozes, 0);
});

test('Clashes: the same number on open sites of different salesmen, main or earlier; not the same salesman, closed sites, stand-ins', () => {
  const w = world({ sites: [
    site('S000001', 'RIA', 'A', { contact_phone: '923001111111' }),
    site('S000002', 'AUR', 'B', { contact_phone: '923001111111' }),
    site('S000003', 'RIA', 'C', { contact_phone: '923002222222' }),
    site('S000004', 'RIA', 'D', { contact_phone: '923002222222' }),
    site('S000005', 'SH', 'E', { contact_phone: '923003333333', earlier_contacts: `923004444444 · Bilal · 2026-11-11` }),
    site('S000006', 'AUR', 'F', { contact_phone: '923004444444' }),
    site('S000007', 'AUR', 'G', { contact_phone: '923005556677', stage: 'Lost / Dead', next_followup: '' }),
    site('S000008', 'RIA', 'H', { contact_phone: '923005556677' }),
    site('S000009', 'RIA', 'I', { contact_phone: '923000000000' }),
    site('S000010', 'AUR', 'J', { contact_phone: '923000000000' }),
  ] });
  const c = w.load().clashes;
  assert.deepEqual(c.map((x) => [x.phone, x.reps, x.sites.map((s) => `${s.id}:${s.via}`)]), [
    ['923001111111', ['AUR', 'RIA'], ['S000001:main', 'S000002:main']],
    ['923004444444', ['AUR', 'SH'], ['S000005:earlier', 'S000006:main']],
  ]);
});

test('the search index: every customer, site and order (earlier contacts, Urdu names), and nothing on a v17 sheet', () => {
  const w = world({ sites: [site('S000001', 'RIA', 'گلبرگ مال', { stage: WON, value_rs: 5000, payment_terms: 'Cash', earlier_contacts: '923331112222 · Bilal · 2026-11-11', next_followup: '' })],
    activity: [act(pk(2026, 12, 2), 'RIA', 'S000001', 'created', { to_stage: WON, value_rs: 5000, payment_terms: 'Cash' })] });
  const idx = plain(w.s.adminPageSearchIndex(ADMIN));
  assert.equal(idx.ok, true);
  assert.deepEqual([idx.parties.length, idx.sites.length, idx.orders.length], [1, 1, 1]);
  assert.equal(idx.sites[0].name, 'گلبرگ مال');
  assert.deepEqual(idx.parties[0].earlier.map((e) => e.phone), ['923331112222']);
  assert.match(idx.sites[0].party, /^P\d{6}$/);
  assert.deepEqual(plain(world({ migrate: false }).s.adminPageSearchIndex(ADMIN)).ok, false);
});

test('Edit details by the Admin: the row says admin, worked_at is never touched, a resend is not run twice, the reply card names the salesman', () => {
  const w = world();
  const before = w.rows('Sites').find((r) => r.site_id === 'S000002');
  const input = { name: 'F-11 Tower B', buyerType: 'Consultant', contactName: 'Asif', phone: '0300 7654321', products: ['Tile Adhesives'], area: 'DHA', saveId: 'editsite0001' };
  const r = plain(w.s.adminPageEditSite(ADMIN, 'S000002', input));
  assert.equal(r.ok, true);
  assert.match(r.appVersion, /^\d+\.\d+$/);
  assert.deepEqual([r.site.rep, r.site.name, r.site.buyerType], ['RIA', 'F-11 Tower B', 'Consultant']);
  const after = w.rows('Sites').find((x) => x.site_id === 'S000002');
  assert.equal(after.site_name, 'F-11 Tower B');
  assert.equal(after.worked_at.getTime(), before.worked_at.getTime());
  const rows = w.rows('Activity').filter((x) => x.save_id === 'editsite0001');
  assert.deepEqual(rows.map((x) => [x.rep, x.action]), [['admin', 'details']]);
  const writes = w.diary._writes().length;
  assert.equal(plain(w.s.adminPageEditSite(ADMIN, 'S000002', input)).ok, true);
  assert.equal(w.diary._writes().length, writes, 'the resend wrote nothing');
  assert.equal(plain(w.s.adminPageEditSite(ADMIN, 'S000002', { ...input, name: '', saveId: 'editsite0002' })).ok, false);
  assert.throws(() => w.s.adminPageEditSite(ADMIN, 'S999999', { ...input, saveId: 'editsite0003' }), /isn't in the diary/, 'no such site is refused');
});

test('Edit party: only changed cells, an admin row last, the old contact kept as earlier, a clash with someone else\'s change refused, a resend not run twice', () => {
  const w = world();
  const party = w.rows('Parties')[0];
  const input = { name: party.party_name, buyerType: 'Dealer', contactName: 'Rafiq', phone: '0300 5550000', area: 'Bahria', keepOld: true, saveId: 'editparty001',
    seen: { name: party.party_name, buyerType: 'Dealer', contactName: party.contact_name, phone: party.contact_phone, area: party.default_area } };
  const r = plain(w.s.adminPageEditParty(ADMIN, party.party_id, input));
  assert.equal(r.ok, true);
  assert.deepEqual([r.party.contactName, r.party.phone, r.party.area], ['Rafiq', '923005550000', 'Bahria']);
  assert.equal(r.party.earlier[0].phone, party.contact_phone, 'the old contact is an earlier one');
  const a = w.rows('Activity').filter((x) => x.save_id === 'editparty001');
  assert.deepEqual(a.map((x) => [x.rep, x.action, x.party_id]), [['admin', 'party_edited', party.party_id]]);
  assert.match(a[0].note, /Contact name; Phone 923001234567 → 923005550000; Area/);
  const writes = w.diary._writes().length;
  w.s.adminPageEditParty(ADMIN, party.party_id, input);
  assert.equal(w.diary._writes().length, writes);
  // someone else changed the contact since his form opened
  const stale = plain(w.s.adminPageEditParty(ADMIN, party.party_id, { ...input, contactName: 'Zed', saveId: 'editparty002' }));
  assert.deepEqual([stale.ok, stale.changed], [false, true]);
  assert.equal(stale.party.contactName, 'Rafiq');
  assert.equal(plain(w.s.adminPageEditParty(ADMIN, party.party_id, { ...input, name: '', saveId: 'editparty003' })).message, 'Type the name.');
  assert.equal(plain(w.s.adminPageEditParty(ADMIN, 'P999999', { ...input, saveId: 'editparty004' })).ok, false);
  // a begun save that failed is never run again
  w.props.getScriptProperties().setProperty('pending:admin:editparty005', JSON.stringify({ at: 1 }));
  const unsure = plain(w.s.adminPageEditParty(ADMIN, party.party_id, { ...input, name: 'Other', saveId: 'editparty005' }));
  assert.deepEqual([unsure.ok, unsure.unsure], [false, true]);
});

test('Fix and Cancel of an order by the Admin: admin rows, the figures follow, a salesman\'s order of any salesman', () => {
  const w = world();
  const order = w.rows('Orders')[0];
  const fix = plain(w.s.adminPageFixOrder(ADMIN, order.order_id, { value: '120000', terms: 'Credit', saveId: 'fixorder0001' }));
  assert.equal(fix.ok, true);
  assert.deepEqual([fix.order.value, fix.order.terms], [120000, 'Credit']);
  assert.deepEqual(w.rows('Activity').filter((x) => x.save_id === 'fixorder0001').map((x) => [x.rep, x.action, x.order_id]), [['admin', 'order_edited', order.order_id]]);
  const cancel = plain(w.s.adminPageCancelOrder(ADMIN, order.order_id, { saveId: 'cancelord001' }));
  assert.equal(cancel.order.status, 'cancelled');
  assert.deepEqual(w.rows('Activity').filter((x) => x.save_id === 'cancelord001').map((x) => [x.rep, x.action]), [['admin', 'order_cancelled']]);
  assert.equal(plain(w.s.adminPageFixOrder(ADMIN, order.order_id, { value: '5', saveId: 'fixorder0002' })).ok, false, 'a cancelled order is not fixed');
  assert.equal(plain(w.s.adminPageCancelOrder(ADMIN, 'O999999', { saveId: 'cancelord002' })).ok, false);
});

test('History: a site\'s and a customer\'s rows, everyone\'s, with who; 15 at a time, More goes on', () => {
  const activity = [act(pk(2026, 12, 2), 'RIA', 'S000001', 'created', { to_stage: WON, value_rs: 100000, payment_terms: 'Cash' })];
  for (let i = 0; i < 20; i++) activity.push(act(pk(2026, 12, 3, 9, i), i % 2 ? 'admin' : 'RIA', 'S000001', 'update', { note: i % 2 ? `Admin: note ${i}` : `note ${i}` }));
  const w = world({ activity });
  const first = plain(w.s.adminPageSiteHistory(ADMIN, 'S000001'));
  assert.equal(first.rows.length, 15);
  assert.equal(first.more, true);
  assert.match(first.rows[0].t, /^Thu 3 Dec · Admin · note 19$/);
  assert.match(first.rows[1].t, /RIA · note 18$/);
  const next = plain(w.s.adminPageSiteHistory(ADMIN, 'S000001', first.next));
  assert.equal(next.rows.length, 6);
  assert.equal(next.more, false);
  assert.match(next.rows[5].t, /Wed 2 Dec · RIA · New site · Won \(Order\) Rs\. 100,000 Cash/);
  const party = w.rows('Sites')[0].party_id;
  const ph = plain(w.s.adminPagePartyHistory(ADMIN, party));
  assert.equal(ph.rows.length, 15);
  assert.equal(plain(w.s.adminPageSiteHistory(ADMIN, 'S000002')).rows.length, 0);
  assert.throws(() => w.s.adminPageSiteHistory(ADMIN, 'nope'), /isn't in the diary/);
});

test('Today\'s feed on the v2 sheet names an order\'s customer and carries the order', () => {
  const w = world();
  const order = w.rows('Orders')[0];
  w.s.adminPageFixOrder(ADMIN, order.order_id, { value: '120000', terms: 'Credit', saveId: 'fixorder0009' });
  const d = plain(w.s.adminDataFor_(w.diary, [], new Date()));
  const line = d.feed.find((f) => f.action === 'order_edited');
  assert.ok(line && line.order === order.order_id && line.by === 'admin' && line.name === 'Askari Homes');
});

test("Today's feed is one list, newest first across everyone, whatever order the rows are in the sheet", () => {
  const w = world({ sites: [site('S000001', 'RIA', 'A'), site('S000002', 'AUR', 'B'), site('S000003', 'SH', 'C')], activity: [
    act(pk(2026, 12, 9, 10, 0), 'RIA', 'S000001', 'update', { note: 'x' }),
    act(pk(2026, 12, 9, 10, 20), 'RIA', 'S000001', 'update', { note: 'y' }),
    act(pk(2026, 12, 9, 10, 5), 'AUR', 'S000002', 'update', { note: 'z' }),
    act(pk(2026, 12, 9, 10, 18), 'AUR', 'S000002', 'update', { note: 'w' }),
    act(pk(2026, 12, 9, 10, 10), 'SH', 'S000003', 'update', { note: 'v' }),
  ] });
  const feed = w.load().feed;
  assert.deepEqual(feed.map((f) => `${f.time} ${f.by}`), ['10:20 RIA', '10:18 AUR', '10:10 SH', '10:05 AUR', '10:00 RIA']);
});

// ---- Fix round 1: the Admin's Edit details sends what he touched and saw; Keep the old contact; a customer's number reaches its one site ----
const SAW = (s) => ({ name: s.site_name, buyerType: s.buyer_type, area: s.area, products: String(s.products).split(' | '), contact: { name: s.contact_name, phone: s.contact_phone } });

test("Admin Edit details never writes back a salesman's edit made meanwhile; a touched field someone changed is refused with the site as it is", () => {
  const w = world();
  const opened = w.rows('Sites').find((r) => r.site_id === 'S000002');
  const seen = SAW(opened);
  // the salesman renames the site and adds a product while the Admin's form is open
  assert.equal(plain(w.s.saveDetails_(w.diary, { rep: 'RIA', region: 'North' }, 'S000002',
    { name: 'F-11 Tower NEW', buyerType: 'Dealer', contactName: 'Asif', phone: '0300 7654321', products: ['Tile Adhesives', 'Tile Grouts'], area: 'DHA', saveId: 'salesman0001' }, NOW, 'salesman0001').result).ok, true);
  // the Admin changes only the buyer type; his form still holds the old name and products
  const r = plain(w.s.adminPageEditSite(ADMIN, 'S000002', { name: 'F-11 Tower', buyerType: 'Consultant', contactName: 'Asif', phone: '0300 7654321',
    products: ['Tile Adhesives'], area: 'DHA', touched: ['buyerType'], seen, saveId: 'adminedit001' }));
  assert.equal(r.ok, true);
  assert.deepEqual([r.site.name, r.site.buyerType, r.site.products], ['F-11 Tower NEW', 'Consultant', ['Tile Adhesives', 'Tile Grouts']]);
  const row = w.rows('Sites').find((x) => x.site_id === 'S000002');
  assert.deepEqual([row.site_name, row.buyer_type, row.products], ['F-11 Tower NEW', 'Consultant', 'Tile Adhesives | Tile Grouts']);
  assert.deepEqual(w.rows('Activity').filter((x) => x.save_id === 'adminedit001').map((x) => x.note), ['Buyer type']);
  // he touches the name the salesman changed: refused, the site as it is now, nothing written
  const writes = w.diary._writes().length;
  const c = plain(w.s.adminPageEditSite(ADMIN, 'S000002', { name: 'Admin Name', buyerType: 'Consultant', contactName: 'Asif', phone: '0300 7654321',
    products: ['Tile Adhesives', 'Tile Grouts'], area: 'DHA', touched: ['name'], seen, saveId: 'adminedit002' }));
  assert.deepEqual([c.ok, c.changed, c.site.name], [false, true, 'F-11 Tower NEW']);
  assert.equal(w.diary._writes().length, writes);
  // setting a touched field to what the sheet already has is no conflict
  assert.equal(plain(w.s.adminPageEditSite(ADMIN, 'S000002', { name: 'F-11 Tower NEW', buyerType: 'Consultant', contactName: 'Asif', phone: '0300 7654321',
    products: ['Tile Adhesives', 'Tile Grouts'], area: 'Bahria', touched: ['name', 'area'], seen, saveId: 'adminedit003' })).ok, true);
});

test("a salesman's own Edit details (no `touched`) still writes every field as before", () => {
  const w = world();
  const r = plain(w.s.saveDetails_(w.diary, { rep: 'RIA', region: 'North' }, 'S000002',
    { name: 'Renamed', buyerType: 'Consultant', contactName: 'Asif', phone: '0300 7654321', products: ['Tile Grouts'], area: 'DHA', saveId: 'salesman0002' }, NOW, 'salesman0002').result);
  assert.deepEqual([r.ok, r.site.name, r.site.buyerType, r.site.products], [true, 'Renamed', 'Consultant', ['Tile Grouts']]);
});

test('Admin Edit details: "keep the old one" (newPerson) puts the old contact in Earlier contacts; an untouched contact is never changed', () => {
  const w = world();
  const seen = SAW(w.rows('Sites').find((r) => r.site_id === 'S000002'));
  const r = plain(w.s.adminPageEditSite(ADMIN, 'S000002', { name: 'F-11 Tower', buyerType: 'Dealer', contactName: 'Bilal', phone: '0300 5551111',
    products: ['Tile Adhesives'], area: 'DHA', touched: ['contact'], newPerson: true, seen, saveId: 'adminedit010' }));
  assert.equal(r.ok, true);
  const row = w.rows('Sites').find((x) => x.site_id === 'S000002');
  assert.deepEqual([row.contact_name, row.contact_phone], ['Bilal', '923005551111']);
  assert.match(row.earlier_contacts, /923007654321 · Asif/);
  assert.deepEqual(w.rows('Activity').filter((x) => x.save_id === 'adminedit010').map((x) => [x.rep, x.action]), [['admin', 'contact']]);
  // an Admin who changes only the area leaves the contact alone, whatever his form held
  const r2 = plain(w.s.adminPageEditSite(ADMIN, 'S000001', { name: 'Askari Homes', buyerType: 'Dealer', contactName: 'Someone Else', phone: '0300 9990000',
    products: ['Tile Adhesives'], area: 'Bahria', touched: ['area'], seen: SAW(w.rows('Sites').find((x) => x.site_id === 'S000001')), saveId: 'adminedit011' }));
  assert.equal(r2.ok, true);
  const row1 = w.rows('Sites').find((x) => x.site_id === 'S000001');
  assert.deepEqual([row1.contact_name, row1.contact_phone, row1.area], ['Asif', '923001234567', 'Bahria']);
});

test("Edit customer's number reaches a one-site customer's site (the old site number kept as earlier, ADR-0011); every site that carries the old number follows", () => {
  const w = world();
  const party = w.rows('Parties').find((p) => p.party_name === 'F-11 Tower');
  const input = (extra) => ({ name: party.party_name, buyerType: 'Dealer', contactName: party.contact_name, phone: '0300 5550000', area: party.default_area, keepOld: true, ...extra });
  assert.equal(plain(w.s.adminPageEditParty(ADMIN, party.party_id, input({ saveId: 'editparty020' }))).ok, true);
  const one = w.rows('Sites').find((s) => s.site_id === 'S000002');
  assert.equal(one.contact_phone, '923005550000');
  assert.match(one.earlier_contacts, /923007654321 · Asif/);
  // "No": the old number is not kept
  const p2 = w.rows('Parties').find((p) => p.party_name === 'Gulberg Mall');
  assert.equal(plain(w.s.adminPageEditParty(ADMIN, p2.party_id, { ...input({ saveId: 'editparty021' }), name: p2.party_name, contactName: p2.contact_name, area: p2.default_area, keepOld: false })).ok, true);
  const s3 = w.rows('Sites').find((s) => s.site_id === 'S000003');
  assert.deepEqual([s3.contact_phone, s3.earlier_contacts], ['923005550000', '']);
  // two sites of one customer that both carry the customer's old number: both follow it (fix round 2: one rule for both savers)
  const m = world({ sites: [site('S000001', 'RIA', 'Mall A'), site('S000002', 'RIA', 'Mall B')] });
  const mp = m.rows('Parties');
  assert.equal(mp.length, 1);
  assert.equal(plain(m.s.adminPageEditParty(ADMIN, mp[0].party_id, { name: mp[0].party_name, buyerType: 'Dealer', contactName: mp[0].contact_name, phone: '0300 6660000', area: mp[0].default_area, keepOld: true, saveId: 'editparty022' })).ok, true);
  assert.deepEqual(m.rows('Sites').map((s) => s.contact_phone), ['923006660000', '923006660000']);
});

// ---- Spec 017 M3 fix round 2 (#1, #2): ONE Edit customer for the salesman and the Admin ----
function editBoth(name, fn) {
  const savers = {
    salesman: (w) => (pid, input) => plain(w.s.repEditParty(RIA, pid, input)),
    admin: (w) => (pid, input) => plain(w.s.adminPageEditParty(ADMIN, pid, input)),
  };
  for (const [who, make] of Object.entries(savers)) {
    test(`Edit customer (${who}): ${name}`, () => fn(make, who));
  }
}
const malls = () => world({ sites: [site('S000001', 'RIA', 'Mall A'), site('S000002', 'RIA', 'Mall B')] });
const partyIn = (w) => w.rows('Parties')[0];
const seenOf = (p) => ({ name: p.party_name, buyerType: p.buyer_type, contactName: p.contact_name, phone: p.contact_phone, area: p.default_area });
const setParty = (w, id, cells) => {
  const sheet = w.diary.getSheetByName('Parties');
  const grid = sheet.getDataRange().getValues();
  const row = grid.findIndex((r, i) => i > 0 && r[grid[0].indexOf('party_id')] === id);
  for (const [h, v] of Object.entries(cells)) sheet.getRange(row + 1, grid[0].indexOf(h) + 1).setValues([[v]]);
};
const form = (p, extra) => ({ name: p.party_name, buyerType: p.buyer_type, contactName: p.contact_name, phone: '0300 6660000', area: p.default_area, seen: seenOf(p), ...extra });

editBoth('a changed buyer type goes to all the customer\'s sites, a changed number to every site that carries the old number (kept as earlier)', (make, who) => {
  const w = malls();
  const p = partyIn(w);
  const r = make(w)(p.party_id, form(p, { buyerType: 'Consultant', saveId: `editboth01${who}`.padEnd(14, 'x') }));
  assert.equal(r.ok, true, r.message);
  const sites = w.rows('Sites');
  assert.deepEqual(sites.map((s) => s.buyer_type), ['Consultant', 'Consultant']);
  assert.deepEqual(sites.map((s) => s.contact_phone), ['923006660000', '923006660000']);
  assert.ok(sites.every((s) => /923001234567/.test(s.earlier_contacts)), 'the old contact is kept by default');
  assert.match(w.rows('Parties')[0].earlier_contacts, /923001234567/);
  const a = w.rows('Activity').slice(-1)[0];
  assert.deepEqual([a.rep, a.action], [who === 'admin' ? 'admin' : 'RIA', 'party_edited']);
  assert.ok(sites.every((s) => s.worked_at.getTime() === OLD.getTime()), 'never worked_at');
});

editBoth('keepOld: false keeps no earlier contact on the customer or its sites', (make, who) => {
  const w = malls();
  const p = partyIn(w);
  const r = make(w)(p.party_id, form(p, { keepOld: false, saveId: `editboth02${who}`.padEnd(14, 'x') }));
  assert.equal(r.ok, true, r.message);
  assert.equal(w.rows('Parties')[0].earlier_contacts, '');
  assert.ok(w.rows('Sites').every((s) => s.earlier_contacts === ''));
});

editBoth('a number the owning salesman already has on another customer is refused, in the same words', (make, who) => {
  const w = world({ sites: [site('S000001', 'RIA', 'Mall A'), site('S000002', 'RIA', 'Mall B', { contact_phone: '923007654321' })] });
  const parties = w.rows('Parties');
  const p = parties.find((x) => x.party_name === 'Mall A');
  const r = make(w)(p.party_id, form(p, { phone: '0300 7654321', saveId: `editboth03${who}`.padEnd(14, 'x') }));
  assert.equal(r.ok, false);
  assert.equal(r.message, 'You already have this number on Mall B.');
});

editBoth('no lost update: a field he left alone is never written; a field he changed that moved meanwhile is refused', (make, who) => {
  const w = malls();
  const p = partyIn(w);
  const form0 = form(p, {});
  // someone renamed the customer after his form opened; he changes only the number
  setParty(w, p.party_id, { party_name: 'Renamed Elsewhere' });
  let r = make(w)(p.party_id, { ...form0, saveId: `editboth04${who}`.padEnd(14, 'x') });
  assert.equal(r.ok, true, r.message);
  assert.equal(w.rows('Parties')[0].party_name, 'Renamed Elsewhere', 'the name he did not touch is not written back');
  assert.equal(w.rows('Parties')[0].contact_phone, '923006660000');
  // someone else changed the contact name; he also changed it (to another value): refused with the customer as it is now
  setParty(w, p.party_id, { contact_name: 'Moved By Someone' });
  r = make(w)(p.party_id, { ...form0, phone: '0300 6660000', contactName: 'Mine', seen: { ...form0.seen, phone: '923006660000', name: 'Renamed Elsewhere' }, saveId: `editboth05${who}`.padEnd(14, 'x') });
  assert.deepEqual([r.ok, r.changed], [false, true]);
  assert.equal(r.party.contactName, 'Moved By Someone');
});

// ---- Spec 017 M3 fix round 2 (#3, #11): Fix order and Cancel order ----
for (const who of ['salesman', 'admin']) {
  test(`Fix order (${who}): products the order already holds stay allowed after the category is turned off; Cancel refuses a reopened order`, () => {
    const w = world();
    const order = w.rows('Orders').find((o) => o.rep === 'RIA');
    // the order holds Tile Grouts; the Admin turned that category off in Lists since
    const lists = w.diary.getSheetByName('Lists');
    const grid = lists.getDataRange().getValues();
    const at = grid.findIndex((r) => r[1] === 'Tile Grouts');
    lists.getRange(at + 1, 5).setValues([[false]]);
    w.diary.getSheetByName('Orders').getRange(w.rows('Orders').findIndex((o) => o.order_id === order.order_id) + 2, 9).setValues([['Tile Adhesives | Tile Grouts']]);
    const fix = (input) => (who === 'admin' ? plain(w.s.adminPageFixOrder(ADMIN, order.order_id, input)) : plain(w.s.repFixOrder(RIA, order.order_id, input)));
    const r = fix({ products: ['Tile Adhesives', 'Tile Grouts'], note: 'same products', saveId: `fixprod000${who}`.padEnd(14, 'x') });
    assert.equal(r.ok, true, r.message);
    assert.equal(w.rows('Orders').find((o) => o.order_id === order.order_id).products, 'Tile Adhesives | Tile Grouts');
    // an order whose Won site was moved back (reopened) counts in a finished month: it is not cancelled by hand
    w.diary.getSheetByName('Orders').getRange(w.rows('Orders').findIndex((o) => o.order_id === order.order_id) + 2, 12).setValues([['reopened']]);
    const cancel = who === 'admin' ? plain(w.s.adminPageCancelOrder(ADMIN, order.order_id, { saveId: `cnlreop000${who}`.padEnd(14, 'x') })) : plain(w.s.repCancelOrder(RIA, order.order_id, { saveId: `cnlreop000${who}`.padEnd(14, 'x') }));
    assert.equal(cancel.ok, false);
    assert.match(cancel.message, /undone/);
    assert.equal(w.rows('Orders').find((o) => o.order_id === order.order_id).status, 'reopened');
  });
}

// ---- M3 fix round 3 nits: seen is compared tidied; an untouched inactive buyer type is not refused ----
editBoth('a seen value with stray spaces still counts as untouched; an inactive buyer type he did not touch is not refused', (make, who) => {
  const w = malls();
  const p = partyIn(w);
  setParty(w, p.party_id, { buyer_type: 'Retired Type' });
  const row = w.rows('Parties')[0];
  const input = form(row, { seen: { ...seenOf(row), name: `${row.party_name.replace(' ', '  ')} `, buyerType: 'Retired Type' }, buyerType: 'Retired Type', saveId: `editboth06${who}`.padEnd(14, 'x') });
  const r = make(w)(p.party_id, input);
  assert.equal(r.ok, true, r.message);
  assert.equal(w.rows('Parties')[0].contact_phone, '923006660000');
  assert.equal(w.rows('Parties')[0].buyer_type, 'Retired Type');
});
