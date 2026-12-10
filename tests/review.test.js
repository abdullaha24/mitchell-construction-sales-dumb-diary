'use strict';
// Spec 017 M5: the Admin's laptop Review on the server (adminPageReview): the Admin's link only; every number against the phone
// Summary's own (same period, same scope); funnel, Pipe %, product mix (S17-8: a multi-category order's full Rs. under each
// tagged category), lost reasons, deltas against the period before (nothing before = "new", never a percentage of zero), the
// scorecard and the drawer's lists.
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
const SAMPLE = 'Sample / Trial';
const LEAD = 'Visited / Lead';
const LOST = 'Lost / Dead';
const AD = 'Tile Adhesives';
const GR = 'Tile Grouts';
const pk = (y, m, d, h = 12, min = 0) => new Date(Date.UTC(y, m - 1, d, h - 5, min));
const NOW = pk(2026, 12, 9, 18); // Wednesday: This week is Sat 5 Dec ..., Last week Sat 28 Nov - Fri 4 Dec
const OLD = pk(2026, 8, 10);

const site = (id, rep, name, extra = {}) => SITES.map((h) => ({
  site_id: id, rep, region: 'North', site_name: name, buyer_type: 'Dealer', area: 'DHA', contact_name: 'Asif',
  contact_phone: `92300${id.slice(-7)}`, products: AD, stage: LEAD, next_followup: pk(2026, 12, 12, 0),
  created_at: OLD, updated_at: OLD, worked_at: OLD, ...extra,
})[h] ?? '');
let n = 0;
const act = (when, rep, siteId, action, extra = {}) => ACTIVITY.map((h) => ({
  activity_id: `A${String(++n).padStart(7, '0')}`, timestamp: when, rep, site_id: siteId, action, ...extra,
})[h] ?? '');
const move = (when, rep, id, from, to, extra = {}) => act(when, rep, id, 'stage_change', { from_stage: from, to_stage: to, ...extra });

function world({ sites, activity, migrate = true } = {}) {
  n = 0;
  const lists = [['list', 'value', 'region', 'added_by', 'active', 'sort']];
  [AD, GR].forEach((v, i) => lists.push(['product_category', v, '', 'owner', true, (i + 1) * 10]));
  ['Dealer', 'Consultant'].forEach((v, i) => lists.push(['buyer_type', v, '', 'owner', true, (i + 1) * 10]));
  ['Price Too High', 'Other'].forEach((v, i) => lists.push(['lost_reason', v, '', 'owner', true, (i + 1) * 10]));
  const diary = makeSpreadsheet({
    Sites: [SITES, ...sites],
    Activity: [ACTIVITY, ...activity],
    Lists: lists,
    Links: [['role', 'rep', 'token', 'active', 'issued_at'], ['rep', 'RIA', RIA, true, OLD], ['owner', '', OLD_ADMIN, false, OLD], ['owner', '', ADMIN, true, OLD]],
  }, { name: 'Sales Diary' });
  const metaData = makeSpreadsheet(metaDataTabs(), { readOnly: true, timeZone: META_TIME_ZONE, name: 'Meta-Data' });
  const src = loadSrc({
    PropertiesService: makePropertiesService(), SpreadsheetApp: makeSpreadsheetApp({ byId: { [SALES_DIARY_ID]: diary, [META_DATA_ID]: metaData } }),
    Utilities: makeUtilities(), LockService: makeLockService(), CacheService: makeCacheService(), HtmlService: makeHtmlService(),
  });
  const w = { s: src.sandbox, diary };
  if (migrate) assert.equal(plain(w.s.runMigrationV2_(diary, NOW)).ok, true);
  w.review = (period, at = NOW) => plain(w.s.reviewFor_(diary, period, at));
  w.summary = (period, at = NOW) => plain(w.s.teamSummaryFor_(diary, period, at));
  return w;
}

/**
 * RIA (North): S1 a pipeline win (sample 6 Dec, quote 7 Dec, won 8 Dec Rs. 300,000 Cash, two categories) + a repeat order 9 Dec;
 * S2 straight to Won 6 Dec Rs. 100,000; S3 lost 8 Dec (Rs. 40,000 quoted, Price Too High); S5 an open quote of Rs. 60,000.
 * SH (Center): S4 a new lead 7 Dec; S6 an open quote of Rs. 500,000 (Tile Grouts); S7 pushed 3 times.
 * The week before (28 Nov - 2 Dec, the same 5 days): RIA S8 new, S9 quoted Rs. 20,000 and won Rs. 20,000 (a pipeline win).
 */
function scenario() {
  const sites = [
    site('S0000001', 'RIA', 'Askari Homes', { stage: WON, value_rs: 300000, payment_terms: 'Cash', products: `${AD} | ${GR}`, next_followup: '', orders: 1, orders_rs: 50000 }),
    site('S0000002', 'RIA', 'Bahria Plaza', { stage: WON, value_rs: 100000, payment_terms: 'Cash', next_followup: '' }),
    site('S0000003', 'RIA', 'Cantt Tower', { stage: LOST, value_rs: 40000, payment_terms: 'Cash', lost_reason: 'Price Too High', next_followup: '' }),
    site('S0000004', 'SH', 'DHA Villa', { products: GR }),
    site('S0000005', 'RIA', 'Edu Block', { stage: RQ, value_rs: 60000, payment_terms: 'Credit', products: AD }),
    site('S0000006', 'SH', 'F-10 Mall', { stage: RQ, value_rs: 500000, payment_terms: 'Cash', products: GR }),
    site('S0000007', 'SH', 'Gulberg Zombie', {}),
    site('S0000008', 'RIA', 'Old Lead', {}),
    site('S0000009', 'RIA', 'Prev Win', { stage: WON, value_rs: 20000, payment_terms: 'Cash', next_followup: '' }),
  ];
  const activity = [
    act(pk(2026, 11, 10), 'RIA', 'S0000001', 'created', { to_stage: LEAD }),
    move(pk(2026, 12, 6, 10), 'RIA', 'S0000001', LEAD, SAMPLE),
    move(pk(2026, 12, 7, 10), 'RIA', 'S0000001', SAMPLE, RQ, { value_rs: 300000, payment_terms: 'Cash' }),
    move(pk(2026, 12, 8, 10), 'RIA', 'S0000001', RQ, WON, { value_rs: 300000, payment_terms: 'Cash' }),
    act(pk(2026, 12, 9, 10), 'RIA', 'S0000001', 'order', { value_rs: 50000, payment_terms: 'Cash' }),
    act(pk(2026, 12, 6, 11), 'RIA', 'S0000002', 'created', { to_stage: WON, value_rs: 100000, payment_terms: 'Cash' }),
    act(pk(2026, 12, 6, 12), 'RIA', 'S0000003', 'created', { to_stage: LEAD }),
    move(pk(2026, 12, 8, 12), 'RIA', 'S0000003', LEAD, LOST, { value_rs: 40000, payment_terms: 'Cash', lost_reason: 'Price Too High' }),
    act(pk(2026, 12, 7, 13), 'RIA', 'S0000003', 'snooze', { next_followup: pk(2026, 12, 10, 0) }),
    act(pk(2026, 12, 9, 13), 'RIA', 'S0000005', 'snooze', { next_followup: pk(2026, 12, 10, 0) }),
    act(pk(2026, 12, 9, 14), 'admin', 'S0000005', 'update', { note: 'Admin: push' }),
    act(pk(2026, 12, 7, 9), 'SH', 'S0000004', 'created', { to_stage: LEAD }),
    act(pk(2026, 12, 8, 9), 'RIA', 'S0000008', 'update', { note: 'met' }),
    // the week before, the same days
    act(pk(2026, 12, 1, 9), 'RIA', 'S0000008', 'created', { to_stage: LEAD }),
    act(pk(2026, 12, 1, 10), 'RIA', 'S0000009', 'created', { to_stage: RQ, value_rs: 20000, payment_terms: 'Cash' }),
    move(pk(2026, 12, 2, 10), 'RIA', 'S0000009', RQ, WON, { value_rs: 20000, payment_terms: 'Cash' }),
    act(pk(2026, 12, 8, 9), 'SH', 'S0000007', 'snooze', { next_followup: pk(2026, 12, 10, 0) }),
    // the 3rd and 4th of December are in Last week but not in "the same days"
    act(pk(2026, 12, 3, 10), 'SH', 'S0000004', 'update', { note: 'late visit' }),
  ];
  const w = world({ sites, activity });
  // S7: three pushes (the migration counts them from `Activity`'s pushes: set the column directly on the migrated sheet)
  const sheet = w.diary.getSheetByName('Sites');
  const values = sheet.getDataRange().getValues();
  const col = values[0].indexOf('push_count');
  const row = values.findIndex((r) => r[0] === 'S0000007');
  sheet.getRange(row + 1, col + 1).setValues([[3]]);
  return w;
}

test('only the Admin\'s link can ask for the Review or its code; nothing is written', () => {
  const w = scenario();
  const before = JSON.stringify(w.diary._snapshot());
  for (const fn of ['adminPageReview', 'adminPageReviewCode']) {
    for (const code of [RIA, OLD_ADMIN, 'hello', undefined, 'e'.repeat(64)]) {
      assert.throws(() => w.s[fn](code, 'this-week'), (e) => e.message === NO_LINK, `${fn} ${String(code).slice(0, 3)}`);
    }
  }
  assert.throws(() => w.s.adminPageReview(ADMIN, 'next-year'), /Something went wrong/, 'an unknown period');
  assert.equal(JSON.stringify(w.diary._snapshot()), before);
  assert.equal(plain(w.s.adminPageReview(ADMIN, 'this-week')).ok, true);
});

test('the Review says "after Move to v2" on a v17 sheet', () => {
  const w = world({ migrate: false, sites: [site('S0000001', 'RIA', 'A')], activity: [] });
  assert.deepEqual(plain(w.s.reviewFor_(w.diary, 'this-week', NOW)), { ok: false, message: 'Review works after Move to v2.' });
});

test('every headline number is the phone Summary\'s (team, a region, a salesman), for all four periods', () => {
  const w = scenario();
  for (const period of ['this-week', 'last-week', 'this-month', 'last-month']) {
    const r = w.review(period);
    const s = w.summary(period);
    const tile = (view, label) => view.tiles.find((t) => t.l === label);
    const same = (key, view) => {
      const k = r.scopes[key].kpi;
      assert.deepEqual([k.created, k.worked, k.samples, k.quotes, k.won, k.lost].map(String),
        ['New sites', 'Sites worked', 'Samples', 'Quotes', 'Won', 'Lost'].map((l) => tile(view, l).n), `${period} ${key}`);
      assert.equal(`Rs. ${k.quoteRs.toLocaleString('en-US')}`, k.quotes ? tile(view, 'Quotes').rs : `Rs. 0`, `${period} ${key} quoted Rs.`);
      assert.equal(k.wonRs ? `Rs. ${k.wonRs.toLocaleString('en-US')}` : undefined, tile(view, 'Won').rs, `${period} ${key} won Rs.`);
    };
    same('team', s);
    same('North', s.regions.find((x) => x.reg === 'North'));
    same('RIA', s.salesmen.find((x) => x.rep === 'RIA'));
    same('SH', s.salesmen.find((x) => x.rep === 'SH'));
  }
});

test('This week: the team\'s numbers, the funnel, Pipe % and the won Rs. split by where it came from', () => {
  const r = w1().review('this-week');
  const t = r.scopes.team;
  assert.deepEqual(t.kpi, { worked: 5, created: 3, samples: 1, quotes: 1, quoteRs: 300000, won: 2, wonRs: 450000, lost: 1 });
  assert.deepEqual(plain(t.funnel), { leads: 3, samples: 1, quoted: 1, pipe: { n: 1, rs: 300000 }, direct: { n: 1, rs: 100000 }, repeat: { n: 1, rs: 50000 } });
  assert.equal(t.funnel.pipe.rs + t.funnel.direct.rs + t.funnel.repeat.rs, t.kpi.wonRs, 'the three sources add up to the phone\'s Won Rs.');
  const ria = r.rows.find((x) => x.name === 'RIA');
  assert.equal(ria.pipe, 67, 'Pipe % = pipeline Rs. 300,000 of Rs. 450,000 won');
  assert.equal(r.rows.find((x) => x.name === 'SH').pipe, null, 'nothing won: no Pipe %');
});
let cached;
function w1() { return cached || (cached = scenario()); }

test('product mix: an order with several categories counts, in full, under each (S17-8); open Rate Quoted Rs. by category', () => {
  const t = w1().review('this-week').scopes.team;
  const by = Object.fromEntries(t.products.map((p) => [p.name, p]));
  // S1's win (300,000) carries both categories; S2 (100,000) has one; the migrated repeat order (50,000) has none.
  assert.deepEqual([by[AD].n, by[AD].rs], [2, 400000]);
  assert.deepEqual([by[GR].n, by[GR].rs], [1, 300000], 'the FULL Rs. of the order under Tile Grouts too, not half');
  assert.deepEqual([by['Not tagged'].n, by['Not tagged'].rs], [1, 50000]);
  assert.equal(by[AD].rs + by[GR].rs > t.kpi.wonRs - 50000, true, 'a multi-category order shows under each, so the rows add up to more');
  // open quotes now: S5 Rs. 60,000 (Adhesives), S6 Rs. 500,000 (Grouts)
  assert.deepEqual([by[AD].qn, by[AD].qrs, by[GR].qn, by[GR].qrs], [1, 60000, 1, 500000]);
  assert.deepEqual(t.products.map((p) => p.name), [AD, GR, 'Not tagged'], 'biggest Rs. first');
  // a salesman's own mix
  const sh = w1().review('this-week').scopes.SH.products;
  assert.deepEqual(plain(sh), [{ name: GR, n: 0, rs: 0, qn: 1, qrs: 500000 }]);
});

test('lost reasons: how many and how much quoted Rs. was lost for each', () => {
  const r = w1().review('this-week');
  assert.deepEqual(plain(r.scopes.team.lost), [{ reason: 'Price Too High', n: 1, rs: 40000 }]);
  assert.deepEqual(plain(r.scopes.SH.lost), []);
});

test('deltas: the same days of the week before; nothing before is "new", never a percentage of zero; falling and equal', () => {
  const r = w1().review('this-week');
  assert.equal(r.vs, 'last week, same days');
  const t = r.scopes.team;
  // 28 Nov - 2 Dec: RIA made S8 (1 new), worked S8 and S9, quoted S9 Rs. 20,000, won it (pipeline Rs. 20,000); SH's visit on the 3rd is outside the days
  assert.deepEqual(t.prev, { worked: 2, created: 2, samples: 0, quotes: 1, quoteRs: 20000, won: 1, wonRs: 20000, lost: 0 });
  assert.deepEqual(plain(t.delta.worked), { k: 'up', p: 150 });
  assert.deepEqual(plain(t.delta.created), { k: 'up', p: 50 });
  assert.deepEqual(plain(t.delta.samples), { k: 'new' }, '1 now, 0 before: new');
  assert.deepEqual(plain(t.delta.quotes), { k: 'same' });
  assert.deepEqual(plain(t.delta.quoteRs), { k: 'up', p: 1400 });
  assert.deepEqual(plain(t.delta.won), { k: 'up', p: 100 });
  assert.deepEqual(plain(t.delta.lost), { k: 'new' });
  // nothing now and nothing before: same (no arrow); nothing now, something before: down 100
  assert.deepEqual(plain(r.scopes.SH.delta.won), { k: 'same' });
  assert.deepEqual(plain(w1().s.deltaOf_(0, 8)), { k: 'down', p: 100 });
  assert.deepEqual(plain(w1().s.deltaOf_(7, 8)), { k: 'down', p: 13 });
  assert.deepEqual(plain(w1().s.deltaOf_(0, 0)), { k: 'same' });
  assert.deepEqual(plain(w1().s.deltaOf_(1001, 1000)), { k: 'same' }, 'a move under half a percent is not an arrow');
});

test('the comparison period: same days for a running period, the whole one before for a finished period', () => {
  const w = w1();
  const at = (key) => plain(w.s.comparePeriod_(w.s.summaryPeriod_(key, NOW)));
  const day = (ms) => plain(w.s.dayKey_(new Date(ms)));
  const wk = at('this-week');
  assert.deepEqual([day(wk.start), day(wk.end), wk.name], ['2026-11-28', '2026-12-03', 'last week, same days']);
  const lw = at('last-week');
  assert.deepEqual([day(lw.start), day(lw.end), lw.name], ['2026-11-21', '2026-11-28', 'the week before']);
  const tm = at('this-month');
  assert.deepEqual([day(tm.start), day(tm.end), tm.name], ['2026-11-01', '2026-11-10', 'last month, same days']);
  const lm = at('last-month');
  assert.deepEqual([day(lm.start), day(lm.end), lm.name], ['2026-10-01', '2026-11-01', 'October']);
  // a running period late in a month never reaches into the month after the one before
  const late = plain(w.s.comparePeriod_(w.s.summaryPeriod_('this-month', pk(2026, 12, 31, 18))));
  assert.equal(day(late.end), '2026-12-01');
});

test('the scorecard: a row per salesman grouped under its region, region subtotals, a Team row; days, Pipe %, quotes, won, target, zombies, snoozes against real updates', () => {
  const r = w1().review('this-month');
  assert.deepEqual(r.rows.map((x) => `${x.kind}:${x.name}`), ['region:North', 'rep:RIA', 'rep:AUR', 'rep:WAK', 'region:Center', 'rep:SH', 'rep:SJ', 'rep:SM',
    'region:South', 'rep:IB', 'team:Team']);
  const ria = r.rows.find((x) => x.name === 'RIA');
  assert.deepEqual([ria.days, ria.worked, ria.quotes, ria.wonRs, ria.zombies, ria.snoozes], [6, 5, 2, 470000, 0, 2]);
  assert.deepEqual([ria.days, ria.worked, ria.quotes, ria.wonRs, ria.zombies, ria.snoozes, ria.real], [6, 5, 2, 470000, 0, 2, 11]);
  assert.equal(ria.pipe, 68, 'Pipe %: pipeline Rs. 320,000 (Rs. 300,000 and Rs. 20,000) of Rs. 470,000');
  assert.equal(ria.tgt, 40, '470,000 of his Rs. 1,150,000 target, rounded down as the phone does');
  const sh = r.rows.find((x) => x.name === 'SH');
  assert.deepEqual([sh.days, sh.worked, sh.wonRs, sh.zombies, sh.snoozes, sh.real, sh.pipe], [2, 1, 0, 1, 1, 2, null], 'a snooze-only day is not a day worked');
  const center = r.rows.find((x) => x.name === 'Center');
  assert.deepEqual([center.kind, center.region, center.zombies, center.snoozes], ['region', 'Center', 1, 1]);
  const team = r.rows.find((x) => x.kind === 'team');
  assert.deepEqual([team.wonRs, team.zombies, team.snoozes, team.real, team.worked], [470000, 1, 3, 13, 6]);
  assert.equal(r.rows.find((x) => x.name === 'North').tgt, 21, 'a region against its own target');
  // a week has no target
  assert.equal(w1().review('this-week').rows.find((x) => x.name === 'RIA').tgt, null);
  assert.equal(w1().review('this-week').scopes.team.target, null);
  assert.deepEqual(plain(r.scopes.RIA.target), { pct: 40, won: 470000, of: 1150000 });
  assert.deepEqual(plain(r.scopes.AUR.target), { pct: 0, won: 0, of: 1350000 });
});

test('the scopes and their order; the drawer\'s lists carry each entry\'s salesman and the names once', () => {
  const r = w1().review('this-week');
  assert.deepEqual(r.order, ['team', 'North', 'Center', 'South', 'RIA', 'AUR', 'WAK', 'SH', 'SJ', 'SM', 'IB']);
  assert.deepEqual(Object.keys(r.scopes).sort(), [...r.order].sort());
  const l = r.lists;
  assert.deepEqual(l.won.map((x) => x.slice(0, 5)).sort(), [['S0000001', 'RIA', 300000, 'Cash', 'pipeline'], ['S0000002', 'RIA', 100000, 'Cash', 'direct']]);
  assert.deepEqual(l.repeats.map((x) => [x[0], x[1], x[2], x[4]]), [['S0000001', 'RIA', 50000, '2026-12-09']]);
  assert.deepEqual(l.lost.map((x) => [x[0], x[1], x[2], x[3]]), [['S0000003', 'RIA', 40000, 'Price Too High']]);
  assert.deepEqual(l.quoted.map((x) => [x[0], x[1], x[2]]), [['S0000001', 'RIA', 300000]]);
  assert.deepEqual(l.samples, [['S0000001', 'RIA']]);
  assert.deepEqual(l.made.map((x) => x.join()).sort(), ['S0000002,RIA', 'S0000003,RIA', 'S0000004,SH']);
  assert.deepEqual(l.zombies.map((x) => [x[0], x[1], x[2]]), [['S0000007', 'SH', 3]]);
  assert.deepEqual(l.snoozed.map((x) => x.join()).sort(), ['S0000003,RIA,1', 'S0000005,RIA,1', 'S0000007,SH,1']);
  assert.deepEqual(l.orders.map((o) => o[0]).sort(), ['O000002', 'O000003', 'O000004']);
  assert.deepEqual(r.sites.S0000001, ['Askari Homes', WON]);
  // the lists hold only current salesmen's work, and the Admin's saves are nobody's
  assert.ok(![...l.worked, ...l.made].some((x) => x[1] === 'admin'));
  assert.ok(!JSON.stringify(r).includes(ADMIN), 'no link code in the reply');
});

test('a cancelled order counts nowhere; a reopened one only in a period that had already ended (S9-14), as the phone does', () => {
  const w = scenario();
  const sheet = w.diary.getSheetByName('Orders');
  const values = sheet.getDataRange().getValues();
  const status = values[0].indexOf('status');
  const row = values.findIndex((x) => x[0] === 'O000002');
  sheet.getRange(row + 1, status + 1, 1, 1).setValues([['cancelled']]);
  const t = w.review('this-week').scopes.team;
  assert.deepEqual([t.kpi.won, t.kpi.wonRs, t.funnel.direct.n], [1, 350000, 0]);
  assert.equal(w.review('this-week').scopes.team.products.find((p) => p.name === AD).n, 1);
  assert.deepEqual(plain(w.summary('this-week').tiles.find((x) => x.l === 'Won').n), '1', 'the phone agrees');
  // S0000009's win (2 Dec, last week) goes back to an earlier stage on 9 Dec: still counted in Last week, no longer in the running periods
  const w2 = scenario();
  const orders = w2.diary.getSheetByName('Orders');
  const v = orders.getDataRange().getValues();
  const idx = (name) => v[0].indexOf(name) + 1;
  const at = v.findIndex((x) => x[v[0].indexOf('site_id')] === 'S0000009') + 1;
  orders.getRange(at, idx('status'), 1, 1).setValues([['reopened']]);
  orders.getRange(at, idx('cancelled_at'), 1, 1).setValues([[pk(2026, 12, 9, 15)]]);
  for (const period of ['last-week', 'this-week', 'this-month']) {
    assert.equal(w2.review(period).scopes.team.kpi.wonRs, w2.summary(period).tiles.find((x) => x.l === 'Won').rs ? Number(w2.summary(period).tiles.find((x) => x.l === 'Won').rs.replace(/\D/g, '')) : 0, period);
  }
  assert.equal(w2.review('last-week').scopes.team.kpi.wonRs, 20000, 'counted in the week that had ended');
  assert.equal(w2.review('this-month').scopes.team.kpi.wonRs, 450000, 'not in a running period');
});

test('a win of a site handed over since keeps its site ID for the Admin (who may open any site); the salesman\'s own summary sends none', () => {
  const w = scenario();
  const sites = w.diary.getSheetByName('Sites');
  const v = sites.getDataRange().getValues();
  const at = v.findIndex((x) => x[0] === 'S0000002') + 1;
  sites.getRange(at, v[0].indexOf('rep') + 1, 1, 1).setValues([['SH']]);
  const l = w.review('this-week').lists;
  assert.deepEqual(l.won.filter((x) => x[1] === 'RIA' && x[2] === 100000).map((x) => x[0]), ['S0000002']);
  const mine = plain(w.s.repSummary(RIA, 'this-week'));
  assert.ok(!JSON.stringify(mine).includes('S0000002'), 'RIA\'s own summary does not name a site that is no longer his');
});

test('the Review\'s code is served to the Admin only, as the built file', () => {
  const w = scenario();
  const r = plain(w.s.adminPageReviewCode(ADMIN));
  assert.equal(r.ok, true);
  assert.match(r.js, /^\(function/);
  assert.ok(r.js.length > 5000 && !/<\/script|<\?/i.test(r.js));
  // Google's HtmlService parses the file as HTML and refuses bare code ("Malformed HTML content", live 2026-12-10):
  // the built file must be exactly one <script> element, and the page gets only the code inside it.
  const file = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'dist', 'ReviewCode.html'), 'utf8');
  assert.match(file, /^<script>\(function[\s\S]*<\/script>$/);
  assert.equal(file.match(/<\/?script/g).length, 2);
});

test('pace to date (owner 2026-12-10): a week and This month show this month\'s won against the target spread over working days; Last month none', () => {
  assert.deepEqual(plain(scenario().s.workingDays_('2026-12', '2026-12-09')), { done: 8, all: 27 }, 'Sundays 6, 13, 20, 27 December are off');
  assert.deepEqual(plain(scenario().s.workingDays_('2026-12', '2026-12-31')), { done: 27, all: 27 });
  const w = scenario();
  const month = w.review('this-month');
  for (const period of ['this-week', 'last-week', 'this-month']) {
    const r = w.review(period);
    for (const [scope, g] of Object.entries(r.scopes)) {
      assert.ok(g.pace, `${period} ${scope} has a pace`);
      assert.equal(g.pace.name, 'December');
      if (g.pace.none) continue;
      assert.equal(g.pace.won, month.scopes[scope].kpi.wonRs, `${period} ${scope}: won so far this month`);
      assert.equal(g.pace.expected, Math.round(g.pace.target * 8 / 27));
      assert.equal(g.pace.pct, Math.floor(g.pace.won * 100 / g.pace.expected));
    }
    for (const row of r.rows) {
      const g = r.scopes[row.kind === 'team' ? 'team' : row.name].pace;
      assert.equal(row.pace, g.none ? null : g.pct, `${period} row ${row.name}`);
    }
  }
  assert.ok(Object.values(w.review('this-week').scopes).some((g) => !g.pace.none), 'some scope has a December target');
  const last = w.review('last-month');
  assert.ok(Object.values(last.scopes).every((g) => g.pace === null) && last.rows.every((x) => x.pace === null));
});
