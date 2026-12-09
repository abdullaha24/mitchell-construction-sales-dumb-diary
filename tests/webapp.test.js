'use strict';
// Spec 002 → "Opening a link"; spec 003 → a salesman's link opens his app.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSrc } = require('./helpers/load-src');
const {
  makeSpreadsheet, makeSpreadsheetApp, makeUtilities, makeLockService, makeHtmlService, makeCacheService,
  makePropertiesService,
} = require('./helpers/fakes');
const { META_TIME_ZONE, metaDataTabs } = require('./fixtures/meta-data');

const META_DATA_ID = '11rcjx1eZA9BqwSTIoK66hrs7M8rYisL12GirSzLyrkc';
const SALES_DIARY_ID = '1tuyVPDB33x1Vw8JQYashM4PRQSjGjQq8MBs7l4cJn5Y';
const LINKS = ['role', 'rep', 'token', 'active', 'issued_at'];
const SITES = ['site_id', 'rep', 'region', 'site_name', 'buyer_type', 'area', 'contact_name',
  'contact_phone', 'products', 'stage', 'value_rs', 'payment_terms', 'lost_reason',
  'next_followup', 'last_note', 'created_at', 'updated_at', 'worked_at', 'note_at', 'earlier_contacts', 'orders', 'orders_rs', 'no_answer_at'];
const LISTS = ['list', 'value', 'region', 'added_by', 'active', 'sort'];
const siteRow = (id, rep, name, phone) => [id, rep, 'North', name, 'Dealer', 'DHA', `${name} contact`, phone,
  '', 'Visited / Lead', '', '', '', NOW, '', NOW, NOW];
const NOW = new Date('2026-11-04T09:00:00Z');
const RIA_CODE = 'a'.repeat(64);
const OWNER_CODE = 'b'.repeat(64);
const CANCELLED_CODE = 'c'.repeat(64);
const ODD_CODE = 'd'.repeat(64);

function world({ links, metaTabs = metaDataTabs(), diaryOpens = true, sites } = {}) {
  const diary = makeSpreadsheet({
    Sites: sites || [SITES, siteRow('S000001', 'RIA', 'F-11 Tower', '923001234567'), siteRow('S000002', 'SH', 'Gulberg Mall', '923007654321')],
    Lists: [LISTS, ['buyer_type', 'Dealer', '', 'owner', true, 10], ['area', 'DHA', 'North', 'RIA', true, 10]],
    Activity: [['activity_id', 'timestamp', 'rep', 'site_id', 'action', 'from_stage', 'to_stage', 'value_rs',
      'payment_terms', 'lost_reason', 'note', 'next_followup', 'save_id']],
    Links: links || [
      LINKS,
      ['rep', 'RIA', RIA_CODE, true, NOW],
      ['owner', '', OWNER_CODE, true, NOW],
      ['rep', 'SH', CANCELLED_CODE, false, NOW],
    ],
  }, { name: 'Sales Diary' });
  const byId = {};
  if (diaryOpens) byId[SALES_DIARY_ID] = diary;
  if (metaTabs) {
    byId[META_DATA_ID] = makeSpreadsheet(metaTabs, { readOnly: true, timeZone: META_TIME_ZONE, name: 'Meta-Data' });
  }
  const app = makeSpreadsheetApp({ byId });
  const opened = [];
  const src = loadSrc({
    PropertiesService: makePropertiesService(),
    SpreadsheetApp: { ...app, openById(id) { opened.push(id); return app.openById(id); } },
    Utilities: makeUtilities(),
    LockService: makeLockService(),
    CacheService: makeCacheService(),
    HtmlService: makeHtmlService(),
  });
  return { doGet: (e) => src.sandbox.doGet(e), opened, diary, s: src.sandbox };
}

const visit = (w, k) => w.doGet({ parameter: k === undefined ? {} : { k } });
// Google's template may print the apostrophe as &#39;; the browser shows it the same.
const NO_LINK = /This link doesn(?:'|&#39;)t work\./;

function assertSafePage(page) {
  assert.equal(page.getTitle(), 'Sales Diary');
  assert.deepEqual(JSON.parse(JSON.stringify(page._metaTags)), [
    { name: 'viewport', content: 'width=device-width, initial-scale=1' },
  ]);
  const html = page.getContent();
  for (const secret of [RIA_CODE, OWNER_CODE, CANCELLED_CODE, ODD_CODE]) {
    assert.ok(!html.includes(secret), 'a link code is in the page');
  }
  assert.ok(!/<script/i.test(html), 'no scripts');
  assert.ok(!html.includes('google.script'), 'no server calls');
  return html;
}

/** The page data a page carries, decoded as the browser would (spec 015: the light page's). */
function appData(page) {
  const match = /<div id="data" hidden>([^<]*)<\/div>/.exec(page.getContent());
  assert.ok(match, 'the app page carries its data');
  const decoded = match[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return JSON.parse(decoded);
}
const crypto = require('node:crypto');
const scramble = (code) => crypto.createHash('sha256').update(code).digest('hex').slice(0, 32);
const thrown = (fn) => { try { fn(); } catch (e) { return e.message; } return 'nothing thrown'; };
const DOESNT_WORK = "This link doesn't work. Ask the admin for a new one.";

test("spec 015: a salesman's link opens his app LIGHT: his own code and its scramble, no data; repLoad brings his own sites only", () => {
  const w = world();
  const page = visit(w, RIA_CODE);
  assert.equal(page.getTitle(), 'Sales Diary');
  const html = page.getContent();
  assert.ok(html.includes('+ New Site'));
  assert.ok(html.includes('Opening your diary…'), 'the logo strip and "Opening your diary…" show at once');
  assert.deepEqual(appData(page), { k: RIA_CODE, kh: scramble(RIA_CODE) }, 'no data: it comes with repLoad');
  for (const secret of ['F-11 Tower', 'Gulberg Mall', '923007654321', OWNER_CODE, CANCELLED_CODE, ODD_CODE]) {
    assert.ok(!html.includes(secret), `the page leaks ${secret}`);
  }
  const data = JSON.parse(JSON.stringify(w.s.repLoad(RIA_CODE)));
  assert.equal(data.rep, 'RIA');
  assert.deepEqual(data.sites.map((x) => x.name), ['F-11 Tower']);
  assert.ok(!JSON.stringify(data).includes('Gulberg Mall'));
});

test("a salesman's link writes nothing when the page opens", () => {
  const w = world();
  visit(w, RIA_CODE);
  w.s.repLoad(RIA_CODE);
  assert.deepEqual(w.diary._writes(), []);
});

test("the owner's link opens the admin screen light (spec 008, 015): his own code only; adminPageLoad brings everyone's sites", () => {
  const w = world();
  const page = visit(w, OWNER_CODE);
  assert.equal(page.getTitle(), 'Sales Diary · Admin');
  const html = page.getContent();
  assert.deepEqual(appData(page), { k: OWNER_CODE, admin: true });
  // The page is built (minified, ADR-0017): its function names are gone, its element ids and words are not.
  assert.ok(html.includes('id="dailyView"') && html.includes('Late & cold'), "the admin's part is in his page");
  assert.ok(!html.includes('id="histView"') && !html.includes('Clear everything you typed?'), "the salesman's own part is not");
  for (const secret of [RIA_CODE, CANCELLED_CODE, ODD_CODE, 'F-11 Tower']) assert.ok(!html.includes(secret), 'no other link code, no data');
  const data = JSON.parse(JSON.stringify(w.s.adminPageLoad(OWNER_CODE)));
  assert.deepEqual(data.sites.map((x) => `${x.rep} ${x.name}`).sort(), ['RIA F-11 Tower', 'SH Gulberg Mall']);
  assert.deepEqual(w.diary._writes(), []);
});

test("a salesman's page never carries the admin's part; it carries his own (RepPage)", () => {
  const html = visit(world(), RIA_CODE).getContent();
  assert.ok(!html.includes('id="dailyView"'));
  assert.ok(!html.includes('Late & cold'));
  assert.ok(html.includes('id="histView"') && html.includes('Clear everything you typed?'), 'his own part: History and Clear form');
  assert.ok(!html.includes('<?'), 'no template code left over');
});

test('badly shaped or missing codes all get the same "doesn\'t work" page, with no script and no sheet opened', () => {
  const w = world();
  const pages = [
    visit(w, 'hello'), visit(w, `${RIA_CODE}a`), visit(w, RIA_CODE.toUpperCase()), visit(w, ''), visit(w, undefined),
    w.doGet({}), w.doGet(undefined),
  ].map((page) => assertSafePage(page));
  for (const html of pages) {
    assert.match(html, NO_LINK);
    assert.ok(html.includes('Ask the admin for a new one.'));
    assert.equal(html, pages[0]);
  }
  assert.deepEqual(w.opened, []);
});

test('spec 015: cancelled and unknown codes get the same light page as a working one; repLoad refuses them (that wipes the phone)', () => {
  const w = world();
  const light = (code) => visit(w, code).getContent().replace(code, 'K').replace(scramble(code), 'H');
  assert.equal(light(CANCELLED_CODE), light(ODD_CODE), 'nothing hints whether a link existed');
  assert.equal(light(CANCELLED_CODE), light(RIA_CODE), 'the same page as a working link: only its own code differs');
  for (const code of [CANCELLED_CODE, ODD_CODE]) {
    assert.deepEqual(appData(visit(w, code)), { k: code, kh: scramble(code) });
    assert.equal(thrown(() => w.s.repLoad(code)), DOESNT_WORK);
  }
});

test('junk codes open no sheet at all', () => {
  const w = world();
  visit(w, 'hello');
  visit(w, undefined);
  w.doGet(undefined);
  assert.deepEqual(w.opened, []);
});

test('a salesman removed from Rep_Mapping: his page refuses him ("doesn\'t work")', () => {
  const tabs = metaDataTabs();
  tabs.Rep_Mapping = tabs.Rep_Mapping.filter((row) => row[0] !== 'RIA');
  const w = world({ metaTabs: tabs });
  assert.deepEqual(appData(visit(w, RIA_CODE)), { k: RIA_CODE, kh: scramble(RIA_CODE) });
  assert.equal(thrown(() => w.s.repLoad(RIA_CODE)), DOESNT_WORK);
});

test('Google failing gives "Something went wrong", never "doesn\'t work", and no code', () => {
  for (const w of [
    world({ diaryOpens: false }), // Sales Diary can't be opened
    world({ metaTabs: null }), // Meta-Data can't be opened (salesman link)
    world({ links: [['role', 'rep']] }), // Links tab broken
  ]) {
    const html = assertSafePage(visit(w, RIA_CODE));
    assert.ok(html.includes('Something went wrong.'), html);
    assert.ok(html.includes('Try again in a minute.'));
    assert.doesNotMatch(html, NO_LINK);
  }
});

test('page loads never write to any sheet', () => {
  const w = world();
  for (const k of [RIA_CODE, OWNER_CODE, CANCELLED_CODE, ODD_CODE, 'x']) visit(w, k);
  assert.deepEqual(w.diary._writes(), []);
});

test('whatever is in the sheet never reaches the page itself; it arrives intact as data', () => {
  const evil = '<img src=x onerror=alert(1)></div><script>alert(2)</script>';
  const w = world({ sites: [SITES, siteRow('S000001', 'RIA', evil, '')] });
  const page = visit(w, RIA_CODE);
  const html = page.getContent();
  assert.deepEqual(html.match(/<img[^>]*?src="[^"]{0,22}/gi), ['<img alt="Mitchell Construction Chemicals" src="data:image/png;base64,'],
    'no raw <img>: the only one is the logo (spec 011)');
  assert.equal((html.match(/<script>/g) || []).length, 1, "only the page's own script (ADR-0017: one built script)");
  assert.equal(JSON.parse(JSON.stringify(w.s.repLoad(RIA_CODE))).sites[0].name, evil, 'the name arrives intact, as text');
});
