'use strict';
// Spec 017 M2, owner S17-9: which sites are one party. Same salesman only; the same number, or the same name
// (sb / sahab / mr and dots left out) on two numbers that are the same length and at most 2 digits apart;
// joining is transitive; the main number is the most used one; the others become earlier contacts.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSrc, plain } = require('./helpers/load-src');
const { makeSession, makeUi, makeUtilities } = require('./helpers/fakes');

const s = loadSrc({ Session: makeSession({}), Utilities: makeUtilities() }).sandbox;
let row = 1;
/** A Sites row as readTab_ gives it. */
const site = (id, rep, name, phone, extra = {}) => ({
  site_id: id, rep, region: rep === 'AUR' ? 'South' : 'North', site_name: name, contact_phone: phone, contact_name: '', buyer_type: 'Dealer',
  area: 'DHA', earlier_contacts: '', created_at: new Date(Date.UTC(2026, 10, 1, row, 0)), updated_at: new Date(Date.UTC(2026, 10, 1, row, 0)),
  _row: ++row, ...extra,
});
const group = (...rows) => {
  const out = s.groupIntoParties_(rows.map(s.partySiteOf_));
  return { parties: plain(out.drafts.map((d) => d.sites.map((x) => x.id).sort())), near: plain(out.drafts.map((d) => d.near)), notMerged: out.notMerged, drafts: out.drafts };
};

test('names compare without sb, shb, sahab, sahib, mr, dots, apostrophes and extra spaces', () => {
  for (const [a, b] of [['Atcon Sb.', 'atcon'], ['Mr. Atcon', 'ATCON'], ["Atcon's  Sahib", 'atcons'], ['Atcon  Shb', 'Atcon sahab']]) {
    assert.equal(s.nameKey_(a), s.nameKey_(b), `${a} / ${b}`);
  }
  assert.notEqual(s.nameKey_('Atcon'), s.nameKey_('Atcon Two'));
  assert.equal(s.nameKey_(''), '');
  assert.equal(s.nameKey_('Sb'), '');
});

test('the same number joins; a different number does not; a blank number joins nothing by number', () => {
  const g = group(site('S1', 'RIA', 'One', '923001111111'), site('S2', 'RIA', 'Two', '923001111111'), site('S3', 'RIA', 'Three', '923002222222'),
    site('S4', 'RIA', 'Four', ''), site('S5', 'RIA', 'Five', ''));
  assert.deepEqual(g.parties, [['S1', 'S2'], ['S3'], ['S4'], ['S5']]);
  assert.deepEqual(g.near, [false, false, false, false]);
});

test('the same name on near numbers (same length, at most 2 digits apart) joins, and it is flagged for the dry run', () => {
  const g = group(site('S1', 'RIA', 'Atcon Sb.', '923001234656'), site('S2', 'RIA', 'atcon', '923001234658'), site('S3', 'RIA', 'ATCON', '923001234659'),
    site('S4', 'RIA', 'Atcon', '923001999999'));
  assert.deepEqual(g.parties, [['S1', 'S2', 'S3'], ['S4']]);
  assert.deepEqual(g.near, [true, false]);
  assert.equal(g.notMerged.length, 1, 'same name, different numbers: reported, not merged');
  assert.deepEqual(plain(g.notMerged[0].parties).map((p) => p.map((x) => x.id)), [['S1', 'S2', 'S3'], ['S4']]);
});

test('near numbers with different names do not join; three digits apart does not join; different lengths do not join', () => {
  const g = group(site('S1', 'RIA', 'Alpha', '923001234656'), site('S2', 'RIA', 'Beta', '923001234658'),
    site('S3', 'RIA', 'Gamma', '923001234111'), site('S4', 'RIA', 'Gamma', '923001234222'));
  assert.equal(s.nearPhones_('92300123465', '923001234656'), false, 'not the same length');
  assert.equal(s.nearPhones_('923001234656', '923001234656'), true);
  assert.equal(s.nearPhones_('', '923001234656'), false);
  assert.deepEqual(g.parties, [['S1'], ['S2'], ['S3'], ['S4']]);
});

test('never across salesmen, even with the same number and name', () => {
  const g = group(site('S1', 'RIA', 'Atcon', '923001234656'), site('S2', 'AUR', 'Atcon', '923001234656'));
  assert.deepEqual(g.parties, [['S1'], ['S2']]);
});

test('joining is transitive: A~B by number and B~C by name and a near number is one party', () => {
  const g = group(site('S1', 'RIA', 'Apex', '923001234656'), site('S2', 'RIA', 'Other', '923001234656'), site('S3', 'RIA', 'other sb', '923001234655'));
  assert.deepEqual(g.parties, [['S1', 'S2', 'S3']]);
});

test("a party takes the most used number as its main one (a tie: the most recent) and the other numbers become earlier contacts", () => {
  const g = group(
    site('S1', 'RIA', 'Atcon', '923001234656', { contact_name: 'Asif' }), site('S2', 'RIA', 'Atcon', '923001234656', { contact_name: 'Asif' }),
    site('S3', 'RIA', 'Atcon', '923001234658', { contact_name: 'Bilal' }));
  const [party] = g.drafts;
  assert.equal(party.phone, '923001234656');
  assert.equal(party.name, 'Atcon');
  assert.match(party.earlier, /923001234658/);
  assert.match(party.earlier, /Bilal/);
  assert.ok(!party.earlier.includes('923001234656'), 'the main number is never listed');
  const tie = group(site('S1', 'RIA', 'Atcon', '923001234656'), site('S2', 'RIA', 'Atcon', '923001234658'));
  assert.equal(tie.drafts[0].phone, '923001234658', 'a tie: the more recent site');
});

test('the preview shows a phone by its last 3 digits only', () => {
  assert.equal(s.maskPhone_('923001234656'), '…656');
  assert.equal(s.maskPhone_(''), '(no number)');
});

test('menuMigrateV2 and menuHandOver refuse anyone but the signed-in admin, before touching anything', () => {
  const calls = [];
  const refusing = loadSrc({
    Session: makeSession({ activeEmail: '', effectiveEmail: 'owner@example.com' }),
    SpreadsheetApp: { getActiveSpreadsheet() { calls.push('active'); return null; }, getUi() { calls.push('ui'); return makeUi(); } },
  }).sandbox;
  assert.throws(() => refusing.menuMigrateV2(), /only be run by the admin/);
  assert.throws(() => refusing.menuPreviewV2(), /only be run by the admin/);
  assert.throws(() => refusing.menuHandOver(), /Only the admin/);
  assert.throws(() => refusing.ownerHandOverOptions(), /Only the admin/);
  assert.throws(() => refusing.ownerHandOverList('RIA'), /Only the admin/);
  assert.throws(() => refusing.ownerHandOver('RIA', 'AUR', null, 'handrun00001'), /Only the admin/);
  assert.deepEqual(calls, []);
});

test('a stand-in number never joins sites: 923000000000, 923333333333 and short numbers are no number at all', () => {
  for (const phone of ['923000000000', '923333333333', '92300000', '03000000000', '9230']) {
    assert.equal(s.isPlaceholderPhone_(s.phoneText_(phone) || phone), true, phone);
  }
  for (const phone of ['923001234567', '923331234567', '923009998887']) assert.equal(s.isPlaceholderPhone_(phone), false, phone);
  const g = group(site('S1', 'RIA', 'Atcon', '923000000000'), site('S2', 'RIA', 'Atcon', '923000000000'), site('S3', 'RIA', 'Zed', '923333333333'),
    site('S4', 'RIA', 'Yan', '923333333333'));
  assert.deepEqual(g.parties, [['S1'], ['S2'], ['S3'], ['S4']]);
  assert.equal(s.partyWithPhone_({ rows: [{ party_id: 'P1', rep: 'RIA', contact_phone: '923000000000', _row: 2 }] }, 'RIA', '923000000000'), null);
});
