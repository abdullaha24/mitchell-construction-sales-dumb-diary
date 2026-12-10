'use strict';
// Spec 017 M3, the server side of the salesman's v2 page: repLoad's v2 payload, Log outcome with the honest-work rules
// (empty push = Snooze, zombie), orders (new customer, direct, order day, fix, cancel), customers, party history, one
// salesman never reaching another's data (ADR-0004), saves idempotent per save ID, and the v17-shaped saves still working
// after the migration. The world: the browser checks' fake sheets moved to v2 by the real migration.
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('./browser/v2-world');

const AUR = 'b'.repeat(64);
const plain = (x) => JSON.parse(JSON.stringify(x));
let n = 0;
const sid = () => `save${String(++n).padStart(6, '0')}abcd`;
const world = (opts) => {
  const w = W.buildV2World(opts);
  w.addRow('Links', { role: 'rep', rep: 'AUR', token: AUR, active: true, issued_at: new Date() });
  return w;
};
const site = (w, id) => w.rows('Sites').find((r) => r.site_id === id);
const acts = (w) => w.rows('Activity');
const day = (off) => W.addDays(W.TODAY, off);

test('repLoad on a v2 sheet: his customers, sites and orders only, the tags, the version; a v17 sheet is unchanged', () => {
  const v17 = W.buildWorld();
  const old = plain(v17.s.repLoad(W.RIA));
  assert.equal(old.v2, undefined);
  assert.equal(old.appVersion, undefined);
  const w = world();
  const r = plain(w.s.repLoad(W.RIA));
  assert.equal(r.v2, 1);
  assert.match(r.appVersion, /^\d+\.\d+$/);
  assert.match(r.appUrl, /^https:\/\/script\.google\.com\//);
  assert.ok(r.sites.every((s) => s.id !== 'S000006'), "AUR's site is not here");
  const mine = new Set(w.rows('Parties').filter((p) => p.rep === 'RIA').map((p) => p.party_id));
  assert.deepEqual(new Set(r.parties.map((p) => p.id)), mine);
  assert.ok(r.orders.length >= 3 && r.orders.every((o) => mine.has(o.party)));
  assert.ok(r.outcomeTags.includes('Met on site'));
  assert.equal(r.rules.zombiePushes, 3);
  assert.equal(r.sites.find((s) => s.id === 'S000007').pushes, 3);
  const aur = plain(w.s.repLoad(AUR));
  assert.deepEqual(aur.sites.map((s) => s.id), ['S000006']);
  assert.ok(aur.orders.every((o) => !mine.has(o.party)));
  });

test('doGet serves the v2 page only once the sheet is on v2', () => {
  const before = W.buildWorld();
  const after = world();
  assert.ok(!before.s.doGet({ parameter: { k: W.RIA } }).getContent().includes('Log outcome'));
  assert.ok(after.s.doGet({ parameter: { k: W.RIA } }).getContent().includes('Log outcome'));
});

test('an empty date push is saved as a Snooze: no work, one more push, and he is told', () => {
  const w = world();
  const before = site(w, 'S000001');
  const r = plain(w.s.repUpdateSite(W.RIA, 'S000001', { outcome: 'met', followUp: day(3), saveId: sid() }));
  assert.equal(r.ok, true);
  assert.equal(r.demoted, true);
  assert.match(r.notice, /Saved as Snooze/);
  const after = site(w, 'S000001');
  assert.equal(after.push_count, 1);
  assert.equal(after.worked_at.getTime(), before.worked_at.getTime(), 'worked_at never moves');
  assert.equal(after.last_note, before.last_note);
  assert.equal(acts(w).slice(-1)[0].action, 'snooze');
});

test('real work: Met with a tag or a note, No answer; they reset the pushes, set worked_at and last_outcome', () => {
  const w = world();
  w.setCells('Sites', 'site_id', 'S000001', { push_count: 2 });
  let r = plain(w.s.repUpdateSite(W.RIA, 'S000001', { outcome: 'met', tag: 'Rate shared', followUp: day(3), saveId: sid() }));
  assert.equal(r.ok, true);
  assert.equal(r.demoted, undefined);
  let row = site(w, 'S000001');
  assert.equal(row.last_outcome, 'Rate shared');
  assert.ok(row.push_count === 0 || row.push_count === '');
  assert.ok(row.worked_at.getTime() > Date.now() - 60000);
  const last = acts(w).slice(-1)[0];
  assert.deepEqual([last.action, last.outcome_tag], ['update', 'Rate shared']);
  r = plain(w.s.repUpdateSite(W.RIA, 'S000002', { outcome: 'noanswer', followUp: day(1), saveId: sid() }));
  assert.equal(r.ok, true);
  assert.ok(site(w, 'S000002').no_answer_at !== '');
  r = plain(w.s.repUpdateSite(W.RIA, 'S000005', { outcome: 'met', note: 'met the owner', followUp: day(7), saveId: sid() }));
  assert.equal(site(w, 'S000005').last_note, 'met the owner');
  // an unknown tag is refused
  r = plain(w.s.repUpdateSite(W.RIA, 'S000005', { outcome: 'met', tag: 'Made up', followUp: day(3), saveId: sid() }));
  assert.equal(r.ok, false);
});

test('a zombie (pushed 3 times) needs "still alive" and a tag; Snooze is refused outright', () => {
  const w = world();
  const input = { outcome: 'met', followUp: day(3) };
  let r = plain(w.s.repUpdateSite(W.RIA, 'S000007', { ...input, saveId: sid() }));
  assert.deepEqual([r.ok, r.zombie], [false, true]);
  assert.equal(site(w, 'S000007').push_count, 3, 'nothing written');
  r = plain(w.s.repUpdateSite(W.RIA, 'S000007', { ...input, alive: true, saveId: sid() }));
  assert.equal(r.ok, false);
  assert.match(r.message, /tag/);
  r = plain(w.s.repSnoozeSite(W.RIA, 'S000007', { followUp: 'tomorrow', v2: true, saveId: sid() }));
  assert.deepEqual([r.ok, r.zombie], [false, true]);
  // M3 fix round 1 (#4): a v17-shaped snooze (an old page, no v2 flag) gets the zombie check too
  r = plain(w.s.repSnoozeSite(W.RIA, 'S000007', { followUp: 'tomorrow', saveId: sid() }));
  assert.deepEqual([r.ok, r.zombie], [false, true]);
  assert.equal(site(w, 'S000007').push_count, 3, 'nothing written');
  r = plain(w.s.repUpdateSite(W.RIA, 'S000007', { ...input, alive: true, tag: 'Decision pending', followUp: day(3), saveId: sid() }));
  assert.equal(r.ok, true);
  assert.ok([0, ''].includes(site(w, 'S000007').push_count));
  // a stage move needs no question
  w.setCells('Sites', 'site_id', 'S000007', { push_count: 4 });
  r = plain(w.s.repUpdateSite(W.RIA, 'S000007', { outcome: 'sample', followUp: day(3), saveId: sid() }));
  assert.equal(r.ok, true);
});

test('Won order via Log outcome: a pipeline order, the site closes; Lost needs a reason; a stale stage is refused', () => {
  const w = world();
  const orders = w.rows('Orders').length;
  let r = plain(w.s.repUpdateSite(W.RIA, 'S000002', { outcome: 'won', value: '450000', terms: 'Credit', products: ['Tile Grouts'], fromStage: 'Rate Quoted', saveId: sid() }));
  assert.equal(r.ok, true);
  assert.equal(r.site.stage, 'Won (Order)');
  const o = w.rows('Orders').slice(-1)[0];
  assert.deepEqual([w.rows('Orders').length, o.source, o.site_id, o.value_rs, o.products], [orders + 1, 'pipeline', 'S000002', 450000, 'Tile Grouts']);
  r = plain(w.s.repUpdateSite(W.RIA, 'S000005', { outcome: 'lost', followUp: '', saveId: sid() }));
  assert.equal(r.ok, false);
  r = plain(w.s.repUpdateSite(W.RIA, 'S000005', { outcome: 'lost', lostReason: 'Price Too High', saveId: sid() }));
  assert.equal(r.ok, true);
  r = plain(w.s.repUpdateSite(W.RIA, 'S000001', { outcome: 'quote', value: '5000', terms: 'Cash', followUp: day(3), fromStage: 'Rate Quoted', saveId: sid() }));
  assert.equal(r.changed, true);
});

test('a save is never run twice for one save ID', () => {
  const w = world();
  const input = { outcome: 'met', tag: 'Met on site', followUp: day(3), saveId: sid() };
  assert.equal(plain(w.s.repUpdateSite(W.RIA, 'S000001', input)).ok, true);
  const rows = acts(w).length;
  assert.equal(plain(w.s.repUpdateSite(W.RIA, 'S000001', input)).ok, true);
  assert.equal(acts(w).length, rows);
  const order = { partyId: w.partyOf('S000003'), value: '1000', terms: 'Cash', saveId: sid() };
  w.s.repAddOrder(W.RIA, order);
  const count = w.rows('Orders').length;
  w.s.repAddOrder(W.RIA, order);
  assert.equal(w.rows('Orders').length, count);
});

test('orders: direct, repeat, order day rules, a new customer in the same save, a site that wins', () => {
  const w = world();
  const party = w.partyOf('S000003');
  let r = plain(w.s.repAddOrder(W.RIA, { partyId: party, value: '12,000', terms: 'Cash', products: ['Tile Grouts'], orderDay: 'yesterday', saveId: sid() }));
  assert.equal(r.ok, true);
  assert.deepEqual([r.order.day, r.order.source], [day(-1), 'repeat']);
  assert.equal(plain(w.s.repAddOrder(W.RIA, { partyId: party, value: '1', terms: 'Cash', orderDay: day(-7), saveId: sid() })).ok, true);
  assert.equal(plain(w.s.repAddOrder(W.RIA, { partyId: party, value: '1', terms: 'Cash', orderDay: day(-8), saveId: sid() })).ok, false);
  assert.equal(plain(w.s.repAddOrder(W.RIA, { partyId: party, value: '1', terms: 'Cash', orderDay: day(1), saveId: sid() })).ok, false);
  // a new customer
  const parties = w.rows('Parties').length;
  r = plain(w.s.repAddOrder(W.RIA, { party: { name: 'New Builders', buyerType: 'Dealer', contactName: 'Zed', phone: '0345 9990001' }, value: '50000', terms: 'Credit', saveId: sid() }));
  assert.equal(r.ok, true);
  assert.equal(w.rows('Parties').length, parties + 1);
  assert.equal(r.order.source, 'direct');
  assert.equal(r.party.name, 'New Builders');
  // the same number again joins the customer
  r = plain(w.s.repAddOrder(W.RIA, { party: { name: 'Other name', buyerType: 'Dealer', phone: '03459990001' }, value: '60000', terms: 'Cash', saveId: sid() }));
  assert.equal(w.rows('Parties').length, parties + 1);
  assert.equal(r.order.source, 'repeat');
  assert.equal(plain(w.s.repAddOrder(W.RIA, { party: { name: 'No number', buyerType: 'Dealer' }, value: '1', terms: 'Cash', saveId: sid() })).ok, false);
  // a site that wins
  r = plain(w.s.repAddOrder(W.RIA, { partyId: w.partyOf('S000002'), siteId: 'S000002', value: '450000', terms: 'Credit', saveId: sid() }));
  assert.equal(r.ok, true);
  assert.equal(r.order.source, 'pipeline');
  assert.equal(r.site.stage, 'Won (Order)');
});

test('fix and cancel: his own orders only, any time; each writes an Activity row; a cancelled order counts nowhere', () => {
  const w = world();
  const mine = w.rows('Orders').find((o) => o.order_id === 'O900001');
  let r = plain(w.s.repFixOrder(W.RIA, 'O900001', { value: '90000', saveId: sid() }));
  assert.equal(r.ok, true);
  assert.equal(r.order.value, 90000);
  assert.equal(acts(w).slice(-1)[0].action, 'order_edited');
  assert.equal(plain(w.s.repFixOrder(W.RIA, 'O900001', { orderDay: day(-9), saveId: sid() })).ok, false);
  // another salesman can neither fix nor cancel it, and gets the same neutral answer as for a missing one
  const a = plain(w.s.repFixOrder(AUR, 'O900001', { value: '1', saveId: sid() }));
  const b = plain(w.s.repFixOrder(AUR, 'O999999', { value: '1', saveId: sid() }));
  assert.deepEqual(a, b);
  assert.equal(plain(w.s.repCancelOrder(AUR, 'O900001', { saveId: sid() })).ok, false);
  r = plain(w.s.repCancelOrder(W.RIA, 'O900001', { saveId: sid() }));
  assert.equal(r.ok, true);
  assert.equal(w.rows('Orders').find((o) => o.order_id === 'O900001').status, 'cancelled');
  assert.equal(acts(w).slice(-1)[0].action, 'order_cancelled');
  assert.ok(!plain(w.s.repLoad(W.RIA)).orders.some((o) => o.id === 'O900001'));
  assert.ok(mine);
});

test('fix round 8: the save ID of an order (`sid`) goes only with his own orders, never another salesman\'s', () => {
  const w = world();
  w.setCells('Orders', 'order_id', 'O900002', { rep: 'AUR', save_id: 'secretsaveid00000001' });
  w.setCells('Orders', 'order_id', 'O900001', { save_id: 'mysaveid0000000001' });
  const r = plain(w.s.repLoad(W.RIA));
  const other = r.orders.find((o) => o.id === 'O900002');
  const own = r.orders.find((o) => o.id === 'O900001');
  assert.ok(other && other.mine === false, 'the order of his customer by another salesman is on his page');
  assert.equal(other.sid, undefined, 'without its save ID');
  assert.equal(own.sid, 'mysaveid0000000001', 'his own carries it');
});

test('+ Site: for one of his customers or a new one; never another salesman\'s customer', () => {
  const w = world();
  const party = w.partyOf('S000003');
  const base = { name: 'Second Site', buyerType: 'Dealer', contactName: 'Asif', phone: '0345 1234000', products: [], stage: 'Visited / Lead', followUp: day(1) };
  let r = plain(w.s.repAddSite(W.RIA, { ...base, partyId: party, saveId: sid() }));
  assert.equal(r.ok, true);
  assert.equal(site(w, r.site.id).party_id, party);
  assert.equal(r.site.party, party);
  const parties = w.rows('Parties').length;
  r = plain(w.s.repAddSite(W.RIA, { ...base, name: 'Fresh Site', partyName: 'Fresh Customer', phone: '0300 5550001', saveId: sid() }));
  assert.equal(r.ok, true);
  assert.equal(w.rows('Parties').length, parties + 1);
  assert.equal(r.party.name, 'Fresh Customer');
  const theirs = w.partyOf('S000006');
  assert.equal(plain(w.s.repAddSite(W.RIA, { ...base, partyId: theirs, saveId: sid() })).ok, false);
  assert.equal(plain(w.s.repAddOrder(W.RIA, { partyId: theirs, value: '1', terms: 'Cash', saveId: sid() })).ok, false);
  // a v17-shaped site (no partyId) still works and joins a customer by number
  r = plain(w.s.repAddSite(W.RIA, { ...base, name: 'Old Shape', saveId: sid() }));
  assert.equal(r.ok, true);
  assert.equal(site(w, r.site.id).party_id, party);
});

test('customers: edit (the sites with the old number follow), a number is not removed, never another salesman\'s', () => {
  const w = world();
  const party = w.partyOf('S000001');
  let r = plain(w.s.repEditParty(W.RIA, party, { name: 'Renamed', buyerType: 'Dealer', contactName: 'Asif', phone: '0300 1234999', saveId: sid() }));
  assert.equal(r.ok, true);
  assert.equal(r.party.phone, '923001234999');
  assert.equal(site(w, 'S000001').contact_phone, '923001234999', 'the site that carried the old number follows');
  assert.equal(acts(w).slice(-1)[0].action, 'party_edited');
  assert.equal(plain(w.s.repEditParty(W.RIA, party, { name: 'Renamed', buyerType: 'Dealer', contactName: 'Asif', phone: '', saveId: sid() })).ok, false);
  assert.equal(plain(w.s.repEditParty(AUR, party, { name: 'X', buyerType: 'Dealer', phone: '0300 1', saveId: sid() })).ok, false);
  // "new person": the old contact stays as an earlier contact and the sites keep theirs
  r = plain(w.s.repEditParty(W.RIA, party, { name: 'Renamed', buyerType: 'Dealer', contactName: 'Bilal', phone: '0300 2222222', newPerson: true, saveId: sid() }));
  assert.equal(r.ok, true);
  assert.equal(r.party.earlier.length, 2, 'both earlier contacts are kept: the default is to keep the old one');
  // (fix round 2: the old contact is kept as an earlier one AND the sites that carry the old number follow it, as for the Admin)
  assert.equal(site(w, 'S000001').contact_phone, '923002222222');
});

test('party history: his customer\'s rows (sites and orders), 10 at a time; nothing for another salesman\'s', () => {
  const w = world();
  const party = w.partyOf('S000003');
  w.s.repAddOrder(W.RIA, { partyId: party, value: '5000', terms: 'Cash', saveId: sid() });
  const r = plain(w.s.repPartyHistory(W.RIA, party));
  assert.equal(r.ok, true);
  assert.ok(r.rows.some((x) => /Order Rs\. 5,000|Order/.test(x.t)));
  const theirs = plain(w.s.repPartyHistory(AUR, party));
  assert.deepEqual([theirs.ok, theirs.rows, theirs.more], [true, [], false]);
  assert.throws(() => w.s.repPartyHistory(W.ADMIN, party), /doesn't work/);
});

test('v17-shaped saves still work on the migrated sheet (old pages and waiting saves at cutover)', () => {
  const w = world();
  let r = plain(w.s.repUpdateSite(W.RIA, 'S000001', { stage: 'Visited / Lead', followUp: day(3), note: 'Met', phone: '', saveId: sid() }));
  assert.equal(r.ok, true);
  assert.match(r.appVersion, /^\d+\.\d+$/, 'and they tell an old page there is a new version');
  r = plain(w.s.repSnoozeSite(W.RIA, 'S000005', { followUp: '3days', saveId: sid() }));
  assert.equal(r.ok, true);
  r = plain(w.s.repUpdateSite(W.RIA, 'S000002', { stage: 'Won (Order)', value: '450000', terms: 'Credit', followUp: '', note: '', phone: '', saveId: sid() }));
  assert.equal(r.ok, true);
  assert.ok(w.rows('Orders').some((o) => o.site_id === 'S000002' && o.source === 'pipeline'));
  r = plain(w.s.repUpdateSite(W.RIA, 'S000002', { order: { value: '1000', terms: 'Cash' }, note: '', saveId: sid() }));
  assert.equal(r.ok, true);
  assert.ok(w.rows('Orders').some((o) => o.site_id === 'S000002' && o.source === 'repeat'));
  // an outcome save on a sheet that is not on v2 is refused (a page that is too new)
  const v17 = W.buildWorld();
  assert.equal(plain(v17.s.repUpdateSite(W.RIA, 'S000001', { outcome: 'met', tag: 'x', followUp: day(3), saveId: sid() })).ok, false);
});

test('M3 fix round 1 (#4): on a v2 sheet an old page\'s Update that is not real work is a Snooze, never work', () => {
  const w = world();
  const before = site(w, 'S000001');
  const fu = (n) => day(n);
  // the exact note 'Met' and a new date: an empty push (a v17 page's ✓ Met)
  let r = plain(w.s.repUpdateSite(W.RIA, 'S000001', { stage: before.stage, note: 'Met', followUp: fu(3), saveId: sid() }));
  assert.equal(r.ok, true);
  assert.equal(r.demoted, true);
  let row = site(w, 'S000001');
  assert.equal(row.push_count, 1);
  assert.equal(row.worked_at.getTime(), before.worked_at.getTime(), 'worked_at never moves');
  assert.equal(row.last_note, before.last_note, "'Met' is not written as a note");
  assert.equal(acts(w).slice(-1)[0].action, 'snooze');
  // the same date again: nothing to save
  const n = acts(w).length;
  r = plain(w.s.repUpdateSite(W.RIA, 'S000001', { stage: before.stage, note: 'Met', followUp: fu(3), saveId: sid() }));
  assert.deepEqual([r.ok, r.nothing], [true, true]);
  assert.equal(acts(w).length, n);
  // a real note, a stage move, No answer, a new number are work, as ever
  r = plain(w.s.repUpdateSite(W.RIA, 'S000001', { stage: before.stage, note: 'rate shared with the engineer', followUp: fu(5), saveId: sid() }));
  assert.equal(r.demoted, undefined);
  assert.ok(site(w, 'S000001').worked_at.getTime() > before.worked_at.getTime());
  r = plain(w.s.repUpdateSite(W.RIA, 'S000002', { stage: 'Sample / Trial', followUp: fu(5), saveId: sid() }));
  assert.equal(r.demoted, undefined);
  // a zombie's old-page empty push is refused
  w.setCells('Sites', 'site_id', 'S000005', { push_count: 3 });
  r = plain(w.s.repUpdateSite(W.RIA, 'S000005', { stage: site(w, 'S000005').stage, note: 'Met', followUp: fu(4), saveId: sid() }));
  assert.deepEqual([r.ok, r.zombie], [false, true]);
});

test('M3 fix round 1 (#1, ADR-0004): a customer\'s History never shows the notes of a site that is someone else\'s now', () => {
  const w = world();
  const party = w.partyOf('S000003');
  w.setCells('Sites', 'site_id', 'S000009', { rep: 'BOB', party_id: party });
  w.addRow('Activity', { activity_id: 'A9999999', timestamp: new Date(), rep: 'BOB', site_id: 'S000009', action: 'update',
    note: 'BOB PRIVATE NOTE', party_id: party, save_id: 'bobsave001' });
  w.addRow('Activity', { activity_id: 'A9999998', timestamp: new Date(), rep: 'RIA', site_id: '', action: 'order',
    value_rs: 1234, party_id: party, save_id: 'ownorder01' });
  const r = plain(w.s.repPartyHistory(W.RIA, party));
  const text = JSON.stringify(r.rows);
  assert.ok(!text.includes('BOB PRIVATE'), 'another salesman\'s note stays private');
  assert.ok(text.includes('Order'), 'his own site-less rows (an order, the customer\'s details) still show');
});

test('M3 fix round 1 (#7): Edit details refuses a save of another kind (an old page sending a v2 save as repEditSite)', () => {
  const w = world();
  const before = site(w, 'S000001');
  for (const input of [{ value: '25000', terms: 'Cash', saveId: sid() }, { outcome: 'met', followUp: day(3), saveId: sid() }, { partyId: 'P000001', name: 'X', saveId: sid() }, null]) {
    const r = plain(w.s.repEditSite(W.RIA, 'S000001', input));
    assert.equal(r.ok, false);
    assert.match(r.message, /does not belong here/);
  }
  assert.deepEqual(site(w, 'S000001'), before, 'nothing written');
});

test('M3 fix round 1 (#2): a save that names a customer by its temporary ID ("p-<save id>") gets the customer that save made, landed or half-written', () => {
  for (const half of [false, true]) {
    const w = world();
    const made = 'newcustsave00001' + (half ? 'h' : 'n');
    const input = { name: 'Tower', buyerType: 'Dealer', contactName: 'Z', phone: '0301 7654321', partyName: 'Temp Co', followUp: 'tomorrow', stage: 'Visited / Lead', saveId: made };
    if (half) {
      const orig = w.s.appendRows_;
      let armed = true;
      w.s.appendRows_ = function (sheet) { if (armed && /Activity/.test(sheet.getName())) { armed = false; throw new Error('Service error'); } return orig.apply(this, arguments); };
      assert.throws(() => w.s.repAddSite(W.RIA, input), /Something went wrong/);
      w.s.appendRows_ = orig;
    } else {
      assert.equal(plain(w.s.repAddSite(W.RIA, input)).ok, true);
    }
    const real = w.rows('Parties').find((p) => p.party_name === 'Temp Co').party_id;
    const ref = `p-${made}`;
    let r = plain(w.s.repAddOrder(W.RIA, { partyId: ref, value: '25000', terms: 'Cash', saveId: sid() }));
    assert.equal(r.ok, true, `${half ? 'half-written' : 'landed'}: ${r.message}`);
    assert.equal(w.rows('Orders').slice(-1)[0].party_id, real);
    r = plain(w.s.repEditParty(W.RIA, ref, { name: 'Temp Co', buyerType: 'Dealer', contactName: 'Zed K', phone: '0301 7654321', saveId: sid() }));
    assert.equal(r.ok, true, r.message);
    assert.equal(w.rows('Parties').find((p) => p.party_id === real).contact_name, 'Zed K');
    // another salesman's temporary ID is nothing
    assert.equal(plain(w.s.repAddOrder(AUR, { partyId: ref, value: '1', terms: 'Cash', saveId: sid() })).ok, false);
  }
});

test('M3 fix round 1 (#5): an order carries the exact day it was made on, whatever day the server saves it', () => {
  const w = world();
  const party = w.partyOf('S000003');
  // saved at 00:30 on 1 December (Pakistan time): the page sent "yesterday's" exact day key; the word "today" would be the 1st
  const now = new Date('2026-11-30T19:30:00Z');
  const call = (input) => plain(w.s.forSalesman_(() => w.s.saveAddOrder_(w.diary, { rep: 'RIA', region: 'North' }, { partyId: party, siteId: undefined, value: '5000', terms: 'Cash', ...input }, now, input.saveId).result));
  assert.equal(call({ orderDay: '2026-11-30', saveId: sid() }).ok, true);
  assert.equal(w.s.dayKey_(w.rows('Orders').slice(-1)[0].order_date), '2026-11-30');
  assert.equal(call({ orderDay: 'today', saveId: sid() }).ok, true);
  assert.equal(w.s.dayKey_(w.rows('Orders').slice(-1)[0].order_date), '2026-12-01', 'the old words still work, for saves queued by an older page');
  assert.equal(call({ orderDay: '2026-12-02', saveId: sid() }).ok, false, 'never a day in the future');
});

test('M3 fix round 1 (#10): repLoad sends the orders that were moved back (`reopened`) apart, never in a customer\'s own totals', () => {
  const w = world({ after: (x) => {
    const party = x.partyOf('S000003');
    x.addRow('Orders', { order_id: 'O9199991', party_id: party, rep: 'RIA', region: 'North', order_date: W.dayCell(W.addDays(W.monthStart(W.TODAY), -3)), value_rs: 50000, payment_terms: 'Cash',
      source: 'pipeline', status: 'reopened', cancelled_at: W.dayCell(W.TODAY, 12), created_at: W.dayCell(W.TODAY, 11), updated_at: W.dayCell(W.TODAY, 11), save_id: 'reopenedx00001', saved_by: 'RIA' });
  } });
  const r = plain(w.s.repLoad(W.RIA));
  assert.deepEqual(r.reopened.map((o) => [o.id, o.mine, typeof o.rc]), [['O9199991', true, 'number']]);
  assert.ok(!r.orders.some((o) => o.id === 'O9199991'));
  const p = r.parties.find((x) => x.id === w.partyOf('S000003'));
  assert.equal(p.n, 3, 'the customer totals count ok orders only');
});

test('M3 fix round 1 (#2): a customer made by an ORDER whose save half-wrote is found by the order\'s save ID', () => {
  const w = world();
  const made = 'ordercustsave0001';
  const orig = w.s.appendRows_;
  let armed = false;
  w.s.appendRows_ = function (sheet) { if (armed && /Activity/.test(sheet.getName())) { armed = false; throw new Error('Service error'); } return orig.apply(this, arguments); };
  armed = true;
  assert.throws(() => w.s.repAddOrder(W.RIA, { party: { name: 'Order Co', buyerType: 'Dealer', contactName: 'Q', phone: '0300 5550009', area: '' }, value: '9000', terms: 'Cash', saveId: made }), /Something went wrong/);
  const real = w.rows('Parties').find((p) => p.party_name === 'Order Co').party_id;
  const r = plain(w.s.repAddOrder(W.RIA, { partyId: `p-${made}`, value: '1000', terms: 'Cash', saveId: sid() }));
  assert.equal(r.ok, true, r.message);
  assert.equal(w.rows('Orders').slice(-1)[0].party_id, real);
});

test('M3 fix round 2 (#4): an order on a site named by its temporary ID ("new-<save id>") goes to the site that save made, landed or half-written', () => {
  for (const half of [false, true]) {
    const w = world();
    const party = w.partyOf('S000001');
    const made = `newsitesave000${half ? 'h' : 'n'}1`;
    const input = { name: 'Field Visit', buyerType: 'Dealer', contactName: 'Z', phone: '0301 7654322', partyId: party, followUp: 'tomorrow', stage: 'Visited / Lead', saveId: made };
    if (half) {
      const orig = w.s.appendRows_;
      let armed = true;
      w.s.appendRows_ = function (sheet) { if (armed && /Activity/.test(sheet.getName())) { armed = false; throw new Error('Service error'); } return orig.apply(this, arguments); };
      assert.throws(() => w.s.repAddSite(W.RIA, input), /Something went wrong/);
      w.s.appendRows_ = orig;
    } else assert.equal(plain(w.s.repAddSite(W.RIA, input)).ok, true);
    const real = w.rows('Sites').find((s) => s.site_name === 'Field Visit').site_id;
    const r = plain(w.s.repAddOrder(W.RIA, { partyId: party, siteId: `new-${made}`, value: '30000', terms: 'Cash', saveId: sid() }));
    assert.equal(r.ok, true, `${half ? 'half-written' : 'landed'}: ${r.message}`);
    assert.equal(w.rows('Orders').slice(-1)[0].site_id, real);
    assert.equal(site(w, real).stage, 'Won (Order)');
  }
});

test('M3 fix round 4 (#1): a temporary customer / site is found by the form\'s ORIGIN, whatever save ID finally made it (landed, half-written; never another salesman\'s)', () => {
  for (const half of [false, true]) {
    const w = world();
    const origin = `origin00000000${half ? 'h' : 'n'}1`;
    const input = { name: 'Origin Tower', buyerType: 'Dealer', contactName: 'Z', phone: '0301 7654333', partyName: 'Origin Co', followUp: 'tomorrow', stage: 'Visited / Lead',
      origin, saveId: `resave0000000000${half ? 'h' : 'n'}2` };
    if (half) {
      const orig = w.s.appendRows_;
      let armed = true;
      w.s.appendRows_ = function (sheet) { if (armed && /Activity/.test(sheet.getName())) { armed = false; throw new Error('Service error'); } return orig.apply(this, arguments); };
      assert.throws(() => w.s.repAddSite(W.RIA, input), /Something went wrong/);
      w.s.appendRows_ = orig;
    } else assert.equal(plain(w.s.repAddSite(W.RIA, input)).ok, true);
    const party = w.rows('Parties').find((p) => p.party_name === 'Origin Co').party_id;
    // the order names the customer by the origin (the save ID it was first saved under), not by the save that landed
    const r = plain(w.s.repAddOrder(W.RIA, { partyId: `p-${origin}`, value: '8000', terms: 'Cash', saveId: sid() }));
    assert.equal(r.ok, true, r.message);
    assert.equal(w.rows('Orders').slice(-1)[0].party_id, party);
    const site2 = w.rows('Sites').find((s) => s.site_name === 'Origin Tower').site_id;
    assert.equal(plain(w.s.repAddOrder(W.RIA, { partyId: party, siteId: `new-${origin}`, value: '9000', terms: 'Cash', saveId: sid() })).ok, true);
    assert.equal(w.rows('Orders').slice(-1)[0].site_id, site2);
    // not another salesman's
    assert.equal(plain(w.s.repAddOrder(AUR, { partyId: `p-${origin}`, value: '1', terms: 'Cash', saveId: sid() })).ok, false);
  }
});
