'use strict';
// Builds tests/fixtures/live-shaped/sheets.json: a live-shaped Sales Diary (spec 017 M2) with MADE-UP
// names, phones and Rs. (the repo is public), covering 5 Nov - 9 Dec 2026, the 7 salesmen and the test
// salesman DSS. It is made by driving the v17 SERVER CODE (the pre-M2 `src/`, whichever folder you give
// it) through a clock, so every row is exactly what v17 writes:
//
//   node tests/fixtures/live-shaped/generate.js <folder with the pre-M2 src/*.js>
//
// Run once; the output is committed. The seeded random part keeps it repeatable. The scripted part
// plants every shape the live sheet showed (one dealer with the same number on 11 Won rows, typo numbers
// on one name, one number shared by differently named sites, same name on far-apart numbers, the same
// number held by two salesmen, dummy and odd numbers, blank numbers, reverts, repeat orders, snooze chains).

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadWorld, encode, TEAM, DIR } = require('./world');

const srcDir = process.argv[2];
if (!srcDir) throw new Error('Usage: node generate.js <folder with the pre-M2 src/*.js>');

const w = loadWorld(path.resolve(srcDir), { Sites: [[]], Activity: [[]], Lists: [[]], Links: [[]] });
const s = w.s;
const code = (name) => vm.runInContext(name, s);
const HEADERS = code('DIARY_HEADERS');
const STARTING = code('STARTING_LISTS');

// ---- the sheets, empty, from the code's own data model ----
const lists = [HEADERS.Lists];
Object.entries(STARTING).forEach(([list, items]) => items.forEach((value, i) => lists.push([list, value, '', 'owner', true, (i + 1) * 10])));
const AREAS = { North: ['Gulberg', 'Model Town', 'Cantt'], Center: ['DHA', 'Johar', 'Saddar'], South: ['Clifton', 'Bahria', 'Korangi'] };
let sort = 10;
for (const [region, areas] of Object.entries(AREAS)) for (const a of areas) lists.push(['area', a, region, 'owner', true, sort += 10]);
const diary = w.diary;
const reset = (name, header) => {
  const sheet = diary.getSheetByName(name);
  sheet.getRange(1, 1, 1, header.length).setValues([header]);
  return sheet;
};
reset('Sites', HEADERS.Sites);
reset('Activity', HEADERS.Activity);
diary.getSheetByName('Sites').getRange(1, HEADERS.Sites.indexOf('contact_phone') + 1, 1000, 1).setNumberFormat('@');
const listsSheet = diary.getSheetByName('Lists');
listsSheet.getRange(1, 1, lists.length, 6).setValues(lists);
reset('Links', HEADERS.Links);

// ---- seeded randomness and a clock ----
let seed = 20261209;
const rng = () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (list) => list[Math.floor(rng() * list.length)];
const chance = (p) => rng() < p;
const int = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const pk = (y, m, d, h = 12, min = 0) => new Date(Date.UTC(y, m - 1, d, h - 5, min));
const START = Date.UTC(2026, 10, 5); // 5 Nov 2026
const dayOf = (offset) => { const d = new Date(START + offset * 86400000); return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCDay()]; };
const LAST_OFFSET = 34; // 9 Dec
let counter = 0;
const saveId = () => `gen${String(++counter).padStart(8, '0')}`;
const regionOf = Object.fromEntries(TEAM);
const sm = (rep) => ({ rep, region: regionOf[rep] });
const phoneNo = () => `92300${String(int(1000000, 9999999))}`;
const rs = () => int(4, 180) * 5000;

/** @type {Map<string, any>} */
const sites = new Map();
const stats = { fails: 0 };

/** Runs one v17 save; scripted ones must work, random ones may be refused (a clash, "nothing to save"). */
function run(strict, label, fn) {
  const out = fn();
  const result = out.result;
  if (!result.ok) {
    if (strict) throw new Error(`${label}: ${result.message}`);
    stats.fails++;
  }
  return result;
}

function newSite(rep, input, now, strict = true, random = false) {
  const r = run(strict, `new ${input.name}`, () => s.saveNewSite_(diary, sm(rep), {
    buyerType: pick(STARTING.buyer_type), contactName: '', products: [pick(STARTING.product_category)], followUp: 'tomorrow',
    ...input, saveId: saveId(),
  }, now, saveId()));
  if (!r.ok) return null;
  const site = { random, id: r.site.id, rep, stage: r.site.stage, phone: r.site.phone, value: r.site.value, terms: r.site.terms };
  sites.set(site.id, site);
  return site;
}
function update(who, id, input, now, strict = true) {
  const saver = who === 'admin' ? { admin: true } : sm(who);
  const r = run(strict, `update ${id}`, () => s.saveUpdate_(diary, saver, id, { followUp: '3days', ...input, saveId: saveId() }, now, saveId()));
  if (r.ok) {
    const site = sites.get(id);
    site.stage = r.site.stage; site.phone = r.site.phone; site.value = r.site.value; site.terms = r.site.terms;
  }
  return r;
}
const snooze = (rep, id, now, strict = true) => run(strict, `snooze ${id}`, () => s.saveSnooze_(diary, sm(rep), id,
  { followUp: pick(['tomorrow', '3days', '1week']), saveId: saveId() }, now, saveId()));
const reorder = (rep, id, now, value, strict = true) => run(strict, `order ${id}`, () => s.saveOrder_(diary, sm(rep), id,
  { order: { value, terms: pick(['Cash', 'Credit']) }, note: chance(0.5) ? 'repeat' : '', saveId: saveId() }, now, saveId()));
const details = (rep, id, input, now, strict = true) => run(strict, `details ${id}`, () => s.saveDetails_(diary, sm(rep), id,
  { products: [pick(STARTING.product_category)], buyerType: pick(STARTING.buyer_type), ...input, saveId: saveId() }, now, saveId()));

// ---- scripted shapes (day offsets from 5 Nov; every one a working day) ----
/** @type {Array<{ day: number, hour: number, min: number, run: () => void }>} */
const script = [];
const at = (day, hour, min, fn) => script.push({ day, hour, min, run: () => fn(pk(...dayOf(day).slice(0, 3), hour, min)) });
const won = (value, terms = pick(['Cash', 'Credit'])) => ({ stage: 'Won (Order)', value, terms });

// A. One dealer, one number, eleven Won rows with three spellings (rep AUR). Two were quoted first.
{
  const names = ['Maple Traders', 'Maple traders.', 'Maple'];
  const days = [1, 3, 5, 8, 10, 13, 16, 20, 24, 27, 31];
  days.forEach((day, i) => {
    const input = { name: names[i % 3], phone: '923001000111', buyerType: 'Dealer', contactName: i % 2 ? 'Maple counter' : 'Mr. Maple' };
    if (i === 0) {
      let first;
      at(day, 11, 5, (t) => { first = newSite('AUR', { ...input, stage: 'Won (Order)', value: 35000, terms: 'Cash' }, t).id; });
      at(14, 15, 30, (t) => reorder('AUR', first, t, 22000)); // a repeat order on the dealer's first row
    } else if (i === 1 || i === 5) {
      let id;
      at(day, 10, 15, (t) => { id = newSite('AUR', { ...input, stage: 'Rate Quoted', value: 90000 + i * 1000, terms: 'Credit' }, t).id; });
      at(day + 4, 15, 40, (t) => update('AUR', id, won(90000 + i * 1000, 'Credit'), t));
    } else {
      at(day, 11 + (i % 5), 5 + i, (t) => newSite('AUR', { ...input, stage: 'Won (Order)', value: 35000 + i * 12500, terms: i % 3 ? 'Cash' : 'Credit' }, t));
    }
  });
}
// B. One name, three typo numbers, each one or two digits from the next (rep SJ).
{
  const ids = [];
  [['Quartz Eng', '923001110656'], ['Quartz Eng.', '923001110858'], ['quartz eng', '923001110859']].forEach(([name, phone], i) => {
    at(2 + i * 3, 10, 20, (t) => ids.push(newSite('SJ', { name, phone, buyerType: 'Contractor / Applicator' }, t).id));
  });
  at(20, 12, 5, (t) => update('SJ', ids[1], { stage: 'Sample / Trial', note: 'sample sent' }, t));
  at(26, 12, 5, (t) => update('SJ', ids[1], won(260000, 'Cash'), t));
}
// C. Same: names with sb / Sb. / shb (rep AR), one lost.
{
  const ids = [];
  [['Hamza sb', '923001126254'], ['Hamza Sb.', '923001124253'], ['Hamza shb', '923001226253']].forEach(([name, phone], i) => {
    at(4 + i * 2, 13, 10, (t) => ids.push(newSite('AR', { name, phone, contactName: 'Hamza' }, t).id));
  });
  at(22, 14, 0, (t) => update('AR', ids[0], { stage: 'Rate Quoted', value: 120000, terms: 'Cash', note: 'rate shared' }, t));
  at(29, 14, 0, (t) => update('AR', ids[0], { stage: 'Lost / Dead', lostReason: 'Price Too High' }, t));
}
// D. A name on two near numbers and one far one; a different name one digit from the far one (rep IB).
{
  at(3, 9, 45, (t) => newSite('IB', { name: 'Bluebird', phone: '923005315313' }, t));
  at(5, 9, 45, (t) => newSite('IB', { name: 'Bluebird Mr.', phone: '923005313313' }, t));
  let far;
  at(7, 9, 45, (t) => { far = newSite('IB', { name: 'Bluebird', phone: '923007125111' }, t).id; });
  at(9, 9, 45, (t) => newSite('IB', { name: 'Falcon', phone: '923007125112' }, t));
  at(15, 16, 0, (t) => update('IB', far, won(75000, 'Cash'), t));
}
// E. One number on three differently named sites: a contractor with several owners' sites (rep SM).
{
  const ids = [];
  [['Ravi eng', 'Karim'], ['Tariq sb', 'Karim'], ['Nadir sb', 'Rashid']].forEach(([name, contact], i) => {
    at(6 + i * 4, 11, 30, (t) => ids.push(newSite('SM', { name, contactName: contact, phone: '923002223334', buyerType: 'Contractor / Applicator' }, t).id));
  });
  at(25, 12, 0, (t) => update('SM', ids[0], won(310000, 'Credit'), t));
  at(30, 12, 0, (t) => update('SM', ids[2], { stage: 'Sample / Trial', note: 'sample' }, t));
}
// F. One name on three far-apart numbers (rep SH): never merged.
['923004001001', '923004002002', '923004003003'].forEach((phone, i) => {
  at(4 + i * 6, 10, 50, (t) => newSite('SH', { name: 'Zed Associates', phone }, t));
});
// G. The same number held by two different salesmen (WAK, AR): never merged across salesmen.
{
  let a;
  at(8, 10, 10, (t) => { a = newSite('WAK', { name: 'Cityline Hardware', phone: '923004447788', buyerType: 'Dealer' }, t).id; });
  at(12, 10, 10, (t) => newSite('AR', { name: 'Cityline Hardware', phone: '923004447788', buyerType: 'Dealer', stage: 'Won (Order)', value: 54000, terms: 'Cash' }, t));
  at(14, 10, 10, (t) => update('WAK', a, won(88000, 'Credit'), t));
}
// H. Dummy-ish numbers on different names (SM). I. An odd prefix (WAK).
at(10, 17, 0, (t) => newSite('SM', { name: 'Dummy One', phone: '923333333333' }, t));
at(10, 17, 5, (t) => newSite('SM', { name: 'Dummy Two', phone: '923333333331' }, t));
{
  let id;
  at(11, 17, 20, (t) => { id = newSite('WAK', { name: 'Odd Prefix Works', phone: '926095801186' }, t).id; });
  at(18, 17, 20, (t) => update('WAK', id, { stage: 'Rate Quoted', value: 45000, terms: 'Cash' }, t));
  at(23, 17, 20, (t) => update('WAK', id, won(45000, 'Cash'), t));
}
// J. Blank numbers: each one its own party, even with the same name.
['AUR', 'SH', 'IB', 'AR'].forEach((rep, i) => at(5 + i, 9, 30, (t) => newSite(rep, { name: 'No Number Co', phone: '' }, t)));
at(7, 9, 30, (t) => newSite('SH', { name: 'No Number Co', phone: '' }, t));
// K. Histories.
{
  // Lost -> Won, Won -> Lead -> Won (same month), Won -> Quote kept open (reopened), Won (30 Nov) reverted in December,
  // Won reverted after its month ended and won again.
  let a, b, c, d, e;
  at(2, 10, 0, (t) => { a = newSite('SH', { name: 'Rhea Plaza', phone: phoneNo(), stage: 'Rate Quoted', value: 150000, terms: 'Cash' }, t).id; });
  at(6, 10, 0, (t) => update('SH', a, { stage: 'Lost / Dead', lostReason: 'Competitor Approved' }, t));
  at(13, 10, 0, (t) => update('SH', a, { stage: 'Rate Quoted', value: 140000, terms: 'Cash' }, t)); // lost -> quote again
  at(19, 10, 0, (t) => update('SH', a, won(140000, 'Cash'), t));
  at(3, 11, 0, (t) => { b = newSite('SJ', { name: 'Sable Heights', phone: phoneNo(), stage: 'Won (Order)', value: 210000, terms: 'Credit' }, t).id; });
  at(9, 11, 0, (t) => update('SJ', b, { stage: 'Visited / Lead', note: 'order cancelled by client' }, t)); // Won -> Lead (S9-14)
  at(16, 11, 0, (t) => update('SJ', b, won(200000, 'Credit'), t));
  at(4, 12, 0, (t) => { c = newSite('IB', { name: 'Tern Estate', phone: phoneNo(), stage: 'Won (Order)', value: 99000, terms: 'Cash' }, t).id; });
  at(12, 12, 0, (t) => update('IB', c, { stage: 'Rate Quoted', value: 99000, terms: 'Cash' }, t)); // Won -> Quote, stays open
  at(23, 12, 30, (t) => { d = newSite('AUR', { name: 'Umber Towers', phone: phoneNo(), stage: 'Won (Order)', value: 480000, terms: 'Credit' }, t).id; }); // 28 Nov
  at(28, 12, 30, (t) => update('AUR', d, { stage: 'Rate Quoted', value: 480000, terms: 'Credit', note: 'client wants a re-quote' }, t)); // 3 Dec: after November ended
  at(25, 9, 15, (t) => { e = newSite('WAK', { name: 'Vista Villas', phone: phoneNo(), stage: 'Rate Quoted', value: 66000, terms: 'Cash' }, t).id; });
  at(25, 23, 55, (t) => update('WAK', e, won(66000, 'Cash'), t)); // 30 Nov, late evening
  at(26, 0, 25, (t) => update('WAK', e, { stage: 'Sample / Trial', note: 'reopened' }, t)); // 1 Dec, just after midnight
  at(29, 10, 0, (t) => update('WAK', e, won(70000, 'Credit'), t)); // 4 Dec
  // Won, then Rs. revised the same day.
  let f;
  at(20, 10, 0, (t) => { f = newSite('SM', { name: 'Wren Constructions', phone: phoneNo(), stage: 'Rate Quoted', value: 300000, terms: 'Credit' }, t).id; });
  at(21, 10, 0, (t) => update('SM', f, won(300000, 'Credit'), t));
  at(21, 15, 0, (t) => update('SM', f, won(280000, 'Cash'), t));
  // Repeat orders (+ New order): on the dealer's site is below; here on others, one just after midnight (1 Dec) and one on the last day.
  at(26, 0, 40, (t) => reorder('SM', f, t, 40000));
  at(34, 11, 0, (t) => reorder('SM', f, t, 55000));
  at(18, 11, 0, (t) => reorder('SJ', b, t, 25000));
  at(31, 11, 0, (t) => reorder('SH', a, t, 18000));
  // A site the Admin moves: Quote -> Won, and one he marks Lost.
  let g, h;
  at(12, 9, 0, (t) => { g = newSite('IB', { name: 'Xeno Hardware', phone: phoneNo(), stage: 'Rate Quoted', value: 85000, terms: 'Credit' }, t).id; });
  at(14, 20, 15, (t) => update('admin', g, won(85000, 'Credit'), t));
  at(13, 9, 0, (t) => { h = newSite('AR', { name: 'Yarrow Estate', phone: phoneNo(), stage: 'Sample / Trial', note: 'sample' }, t).id; });
  at(17, 20, 15, (t) => update('admin', h, { stage: 'Lost / Dead', lostReason: 'Other', note: 'client went elsewhere' }, t));
  // Snooze chains (4, 6, 9), empty updates (a date push only), Edit details and a new contact person.
  let n4, n9, empties, ed;
  at(1, 9, 10, (t) => { n4 = newSite('AUR', { name: 'Snooze Four', phone: phoneNo() }, t).id; });
  [2, 4, 6, 8].forEach((d) => at(d, 9, 20, (t) => snooze('AUR', n4, t)));
  at(1, 9, 11, (t) => { n9 = newSite('SH', { name: 'Snooze Nine', phone: phoneNo(), stage: 'Sample / Trial', note: 'sample out' }, t).id; });
  [3, 5, 7, 9, 11, 13, 15, 17, 19].forEach((d) => at(d, 9, 21, (t) => snooze('SH', n9, t)));
  at(1, 9, 12, (t) => { empties = newSite('IB', { name: 'Empty Pushes', phone: phoneNo() }, t).id; });
  at(2, 9, 22, (t) => update('IB', empties, { stage: 'Sample / Trial', note: 'sample' }, t));
  [4, 7, 9, 12].forEach((d, i) => at(d, 9, 22, (t) => update('IB', empties, { stage: 'Sample / Trial', followUp: pick(['3days', '1week']) }, t, false)));
  at(1, 9, 13, (t) => { ed = newSite('SJ', { name: 'Edit Me Ltd', phone: phoneNo(), contactName: 'Old Contact' }, t).id; });
  at(5, 14, 0, (t) => details('SJ', ed, { name: 'Edit Me Limited', phone: sites.get(ed).phone, contactName: 'Old Contact', area: 'DHA' }, t));
  at(9, 14, 0, (t) => update('SJ', ed, { stage: 'Visited / Lead', note: 'new engineer', contact: { name: 'New Engineer', phone: '923009990001' } }, t));
}
// L. The test salesman DSS: TEST sites that are migrated like any other.
{
  const dss = [];
  ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta'].forEach((n, i) => {
    at(1 + i, 8, 30, (t) => dss.push(newSite('DSS', { name: `TEST ${n}`, phone: `92300000010${i}` }, t).id));
  });
  at(10, 8, 40, (t) => update('DSS', dss[0], { stage: 'Rate Quoted', value: 1000, terms: 'Cash' }, t));
  at(11, 8, 40, (t) => update('DSS', dss[0], won(1000, 'Cash'), t));
  at(12, 8, 40, (t) => reorder('DSS', dss[0], t, 500));
  at(14, 8, 40, (t) => update('DSS', dss[1], { stage: 'Lost / Dead', lostReason: 'Other', note: 'test' }, t));
}

// ---- seeded random work around them ----
const REPS = TEAM.map(([rep]) => rep).filter((rep) => rep !== 'DSS');
const NAMES = ['Apex', 'Brook', 'Cedar', 'Dune', 'Ember', 'Fjord', 'Glen', 'Harbor', 'Iris', 'Jade', 'Kilo', 'Lumen', 'Mesa', 'Nova',
  'Onyx', 'Pine', 'Quill', 'Rune', 'Sage', 'Terra', 'Ultra', 'Vale', 'Wick', 'Xylo', 'Yule', 'Zinc'];
const KINDS = ['Builders', 'Traders', 'Enterprises', 'Heights', 'Plaza', 'Towers', 'Constructions', 'Hardware', 'Estate', 'Villas'];
const CONTACTS = ['Asif', 'Bilal', 'Chand', 'Danish', 'Ejaz', 'Faisal', 'Ghulam', 'Hassan', 'Imran', 'Junaid'];

function randomNewSite(rep, t) {
  const roll = rng();
  const input = {
    name: `${pick(NAMES)} ${pick(KINDS)}${chance(0.1) ? ' sb' : ''}`, phone: chance(0.9) ? phoneNo() : '',
    contactName: chance(0.8) ? pick(CONTACTS) : '', area: chance(0.7) ? pick(AREAS[regionOf[rep]]) : '',
    followUp: pick(['tomorrow', '3days', '1week']),
  };
  if (roll < 0.06 && input.phone) Object.assign(input, won(rs(), pick(['Cash', 'Credit'])));
  else if (roll < 0.11 && input.phone) Object.assign(input, { stage: 'Rate Quoted', value: rs(), terms: pick(['Cash', 'Credit']) });
  else if (roll < 0.17 && input.phone) Object.assign(input, { stage: 'Sample / Trial', note: 'sample' });
  newSite(rep, input, t, false, true);
}

function randomUpdate(rep, t) {
  const mine = [...sites.values()].filter((x) => x.rep === rep && x.random);
  if (!mine.length) return;
  const site = pick(mine);
  const money = () => ({ value: rs(), terms: pick(['Cash', 'Credit']) });
  const gate = site.phone ? {} : { phone: phoneNo() };
  const roll = rng();
  const open = !['Won (Order)', 'Lost / Dead'].includes(site.stage);
  if (open) {
    if (roll < 0.26) update(rep, site.id, { stage: 'Sample / Trial', note: 'sample', ...gate }, t, false);
    else if (roll < 0.46) update(rep, site.id, { stage: 'Rate Quoted', ...money(), note: chance(0.5) ? 'rate shared' : '', ...gate }, t, false);
    else if (roll < 0.58) update(rep, site.id, { stage: 'Won (Order)', ...money(), ...gate }, t, false);
    else if (roll < 0.68) update(rep, site.id, { stage: 'Lost / Dead', lostReason: pick(['Price Too High', 'Credit Terms', 'Site Delayed', 'Competitor Approved']) }, t, false);
    else if (roll < 0.9) update(rep, site.id, { stage: site.stage, note: pick(['Met', 'spoke to engineer', 'call back']), followUp: pick(['tomorrow', '3days', '1week']) }, t, false);
    else snooze(rep, site.id, t, false);
  } else if (site.stage === 'Won (Order)') {
    if (roll < 0.35) reorder(rep, site.id, t, rs(), false);
    else if (roll < 0.5) update(rep, site.id, { stage: pick(['Visited / Lead', 'Rate Quoted']), ...money(), note: 'reopened' }, t, false);
  } else if (roll < 0.4) {
    update(rep, site.id, { stage: pick(['Rate Quoted', 'Visited / Lead']), ...money(), note: 'back on', ...gate }, t, false);
  }
}

for (let day = 0; day <= LAST_OFFSET; day++) {
  const [y, m, d, weekday] = dayOf(day);
  const slots = script.filter((x) => x.day === day).map((x) => ({ t: x.hour * 60 + x.min, run: x.run }));
  if (weekday !== 0) {
    for (let i = 0; i < 18; i++) {
      const rep = pick(REPS);
      const t = int(9 * 60, 19 * 60);
      slots.push({ t, run: () => {
        const now = pk(y, m, d, Math.floor(t / 60), t % 60);
        if (chance(day < 3 ? 0.9 : 0.4)) randomNewSite(rep, now); else randomUpdate(rep, now);
      } });
    }
  }
  slots.sort((a, b) => a.t - b.t).forEach((slot) => slot.run());
}

// ---- write out ----
const snapshot = (name) => diary.getSheetByName(name)._snapshot().values;
const out = { Sites: snapshot('Sites'), Activity: snapshot('Activity'), Lists: snapshot('Lists'), Links: snapshot('Links') };
fs.writeFileSync(path.join(DIR, 'sheets.json'), encode(out));
const rows = (name) => out[name].length - 1;
console.log(`sites ${rows('Sites')}, activity ${rows('Activity')}, refused random saves ${stats.fails}`);
