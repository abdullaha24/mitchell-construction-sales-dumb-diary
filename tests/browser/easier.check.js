'use strict';
// Spec 015 (an easier diary) end to end: the light first page and the list kept on the phone (greyed,
// saves wait, wiped only when this code no longer works), the scoreboard, ✓ Met / No answer, the red
// banner and saves going again by themselves, the phone's Back on every screen, due today, History,
// + New order, notes that grow, Sundays, the New Site form (order, area picker, Clear form, Open
// buttons for his own number), weekday dates, and the admin's Today feed with an order. Real doGet
// and server code on fake sheets; Chromium at 360 x 740 (and the admin at 1280).
// Run: npm run check:browser. `node tests/browser/easier.check.js <dir>` also saves screenshots.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch (e) {
  console.log('SKIPPED: Playwright is not installed here.');
  process.exit(0);
}

const { loadSrc } = require('../helpers/load-src');
const {
  makeSpreadsheet, makeSpreadsheetApp, makeUtilities, makeLockService, makeHtmlService, makeCacheService,
  makePropertiesService,
} = require('../helpers/fakes');
const { META_TIME_ZONE, metaDataTabs } = require('../fixtures/meta-data');

const META_DATA_ID = '11rcjx1eZA9BqwSTIoK66hrs7M8rYisL12GirSzLyrkc';
const SALES_DIARY_ID = '1tuyVPDB33x1Vw8JQYashM4PRQSjGjQq8MBs7l4cJn5Y';
const SITES = ['site_id', 'rep', 'region', 'site_name', 'buyer_type', 'area', 'contact_name',
  'contact_phone', 'products', 'stage', 'value_rs', 'payment_terms', 'lost_reason',
  'next_followup', 'last_note', 'created_at', 'updated_at', 'worked_at', 'note_at', 'earlier_contacts', 'orders', 'orders_rs', 'no_answer_at'];
const ACTIVITY = ['activity_id', 'timestamp', 'rep', 'site_id', 'action', 'from_stage', 'to_stage',
  'value_rs', 'payment_terms', 'lost_reason', 'note', 'next_followup', 'save_id'];
const RIA = 'a'.repeat(64);
const ADMIN = 'c'.repeat(64);
const DAY = 24 * 60 * 60 * 1000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const dayKey = (offset) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date(Date.now() + offset * DAY));
const dayCell = (key, hours = 0) => { const [y, m, d] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d) - 5 * 3600000 + hours * 3600000); };
const weekday = (key) => new Date(`${key}T00:00:00Z`).getUTCDay();
const addDays = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const workDay = (key) => (weekday(key) ? key : addDays(key, 1));
const short = (key) => `${DAYS[weekday(key)]} ${Number(key.slice(8))} ${MONTHS[Number(key.slice(5, 7)) - 1]}`;
const TODAY = dayKey(0);
/** The last three working days before today on which the team (him) worked: his streak. */
const worked = [];
for (let d = addDays(TODAY, -1); worked.length < 3; d = addDays(d, -1)) if (weekday(d)) worked.push(d);

function buildWorld() {
  const site = (o) => SITES.map((h) => ({ rep: 'RIA', region: 'North', buyer_type: 'Dealer', products: 'Tile Adhesives',
    contact_name: 'Asif', created_at: dayCell('2026-10-01', 10), updated_at: dayCell('2026-10-01', 10), ...o })[h] ?? '');
  const lists = [['list', 'value', 'region', 'added_by', 'active', 'sort']];
  ['Tile Adhesives', 'Tile Grouts'].forEach((v, i) => lists.push(['product_category', v, '', 'owner', true, (i + 1) * 10]));
  ['Dealer', 'Consultant'].forEach((v, i) => lists.push(['buyer_type', v, '', 'owner', true, (i + 1) * 10]));
  ['Price Too High', 'Other'].forEach((v, i) => lists.push(['lost_reason', v, '', 'owner', true, (i + 1) * 10]));
  ['DHA', 'Bahria', 'Gulberg', 'Saddar', 'F-10', 'Askari', 'Clifton', 'Defence'].forEach((v, i) => lists.push(['area', v, 'North', 'RIA', true, (i + 1) * 10]));
  const diary = makeSpreadsheet({
    Sites: [SITES,
      site({ site_id: 'S000001', site_name: 'Due Today', area: 'DHA', contact_phone: '923001234567', stage: 'Visited / Lead',
        next_followup: dayCell(TODAY), last_note: 'first visit', note_at: dayCell('2026-11-20', 10), worked_at: dayCell('2026-11-20', 10) }),
      site({ site_id: 'S000002', site_name: 'Late Quote', area: 'DHA', contact_phone: '923331112222', stage: 'Rate Quoted', value_rs: 450000,
        payment_terms: 'Credit', next_followup: dayCell(addDays(TODAY, -2)), last_note: 'rate zyada hai', note_at: dayCell('2026-11-25', 10),
        worked_at: dayCell('2026-11-25', 10) }),
      site({ site_id: 'S000003', site_name: 'Won Site', area: 'Bahria', contact_phone: '923451234000', stage: 'Won (Order)', value_rs: 100000,
        payment_terms: 'Cash', worked_at: dayCell(worked[0], 10) }),
      site({ site_id: 'S000004', site_name: 'Lost Site', area: 'Gulberg', contact_phone: '923211234567', stage: 'Lost / Dead',
        lost_reason: 'Price Too High', worked_at: dayCell('2026-11-01', 10) }),
      site({ site_id: 'S000005', site_name: 'Later Site', area: 'DHA', contact_phone: '923001112223', stage: 'Visited / Lead',
        next_followup: dayCell(addDays(TODAY, 5)), worked_at: dayCell('2026-11-02', 10) }),
      site({ site_id: 'S000007', site_name: 'Due Two', contact_phone: '923001112224', stage: 'Visited / Lead',
        next_followup: dayCell(TODAY), created_at: dayCell('2026-09-01', 10), worked_at: dayCell('2026-10-15', 10) }),
      site({ site_id: 'S000006', rep: 'AUR', site_name: 'Gulberg Mall', area: 'Gulberg', contact_phone: '923007654321', stage: 'Rate Quoted' })],
    Activity: [ACTIVITY,
      ['A0000001', dayCell('2026-10-01', 10), 'AUR', 'S000002', 'created', '', 'Visited / Lead', '', '', '', 'met him first', '', ''],
      ['A0000002', dayCell('2026-11-25', 10), 'AUR', 'S000002', 'stage_change', 'Visited / Lead', 'Rate Quoted', 450000, 'Credit', '', 'rate zyada hai', '', ''],
      ['A0000003', dayCell('2026-11-26', 10), 'admin', 'S000002', 'update', '', '', '', '', '', 'Admin: call the consultant', '', ''],
      ...worked.slice().reverse().map((d, i) => [`A000001${i}`, dayCell(d, 10 + i), 'RIA', 'S000003', i ? 'update' : 'stage_change',
        i ? '' : 'Rate Quoted', i ? '' : 'Won (Order)', i ? '' : 100000, i ? '' : 'Cash', '', '', '', ''])],
    Lists: lists,
    Links: [['role', 'rep', 'token', 'active', 'issued_at'], ['rep', 'RIA', RIA, true, dayCell('2026-10-01')], ['owner', '', ADMIN, true, dayCell('2026-10-01')]],
  }, { name: 'Sales Diary' });
  const metaData = makeSpreadsheet(metaDataTabs(), { readOnly: true, timeZone: META_TIME_ZONE, name: 'Meta-Data' });
  const src = loadSrc({
    PropertiesService: makePropertiesService(),
    SpreadsheetApp: makeSpreadsheetApp({ byId: { [SALES_DIARY_ID]: diary, [META_DATA_ID]: metaData } }),
    Utilities: makeUtilities(), LockService: makeLockService(), HtmlService: makeHtmlService(), CacheService: makeCacheService(),
  });
  return { s: src.sandbox, diary };
}

// google.script.run → the real server code. __offline: no signal. __hold[name]: that call's reply waits (ms).
function stub() {
  window.__calls = [];
  window.__hold = {};
  function runner(success, failure) {
    return new Proxy({}, {
      get(_, prop) {
        if (prop === 'withSuccessHandler') return (fn) => runner(fn, failure);
        if (prop === 'withFailureHandler') return (fn) => runner(success, fn);
        return (...args) => {
          window.__calls.push(prop);
          if (window.__offline) return setTimeout(() => failure && failure({ message: 'NetworkError: Connection failure due to HTTP 0' }), 20);
          // __refuse: Google refuses the next Update (its own message)
          if (window.__refuse && prop === 'repUpdateSite') return setTimeout(() => failure && failure({ message: "That site isn't in your list." }), 20);
          const go = () => window.__server(prop, JSON.stringify(args)).then((json) => success && success(JSON.parse(json)),
            (error) => failure && failure({ message: String(error.message || error).replace(/^Error: /, '') }));
          if (window.__hold[prop]) setTimeout(go, window.__hold[prop]); else go();
        };
      },
    });
  }
  // Apps Script's google.script.history, on the page's own history (the phone's Back is history.back()).
  window.google = { script: { get run() { return runner(null, null); }, history: { push: (s) => history.pushState(s, ''),
    replace: (s) => history.replaceState(s, ''), setChangeHandler: (f) => addEventListener('popstate', (e) => f({ state: e.state })) } } };
}

(async () => {
  const shots = process.argv[2];
  const world = buildWorld();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'salesdiary-'));
  fs.writeFileSync(path.join(dir, 'app.html'), world.s.doGet({ parameter: { k: RIA } }).getContent());
  fs.writeFileSync(path.join(dir, 'admin.html'), world.s.doGet({ parameter: { k: ADMIN } }).getContent());
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1, hasTouch: true });
  const page = await context.newPage();
  await page.exposeFunction('__server', (name, argsJson) => JSON.stringify(world.s[name](...JSON.parse(argsJson))));
  await page.addInitScript(stub);
  const errors = [];
  page.on('pageerror', (e) => { errors.push(e.message); console.error('page error:', e.message); });
  const shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, `easier-${name}.png`) }); };
  const sheet = (name, headers) => world.diary.getSheetByName(name).getDataRange().getValues().slice(1)
    .map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i]])));
  const siteRow = (id) => sheet('Sites', SITES).find((r) => r.site_id === id);
  const activity = () => sheet('Activity', ACTIVITY);
  const card = (name) => page.locator(`#sites .card:has(.name:text-is("${name}"))`);
  const names = () => page.$$eval('#sites .card .name', (els) => els.map((e) => e.textContent));
  const settled = () => page.waitForFunction(() => !queue.some((q) => q.status !== 'failed'));
  const depth = () => page.evaluate(() => nav.d);
  const noSideways = async (what) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360, `no sideways scrolling: ${what}`);

  // ---- 1. The light first page: the logo and "Opening your diary…" before his list (ADR-0014). ----
  await page.addInitScript(() => { window.__hold = { repLoad: 700 }; });
  await page.goto(`file://${path.join(dir, 'app.html')}`);
  await page.waitForSelector('#opening:has-text("Opening your diary…")');
  assert.equal(await page.isVisible('.logo img'), true, 'the logo strip at once');
  assert.equal(await page.locator('#sites .card').count(), 0);
  await shot('opening');
  await page.waitForFunction(() => window.fresh);
  assert.equal(await page.isHidden('#opening'), true);
  assert.deepEqual(await names(), ['Late Quote', 'Due Today', 'Due Two'], "Today's Chase");

  // ---- 2. His scoreboard: his month's won Rs. against his target, and his streak. ----
  await page.waitForSelector('#target:has-text("Worked 3 days in a row")');
  const target = await page.textContent('#target');
  assert.match(target, new RegExp(`^[A-Z][a-z]+: Rs\\. 100,000 of [\\d,]+ \\(\\d+%\\)Worked 3 days in a row$`), target);
  assert.equal(await page.locator('#target .meter i').count(), 1, 'a thin bar');
  await noSideways('the scoreboard');
  await shot('list');

  // ---- 3. Weekday dates on cards; ✓ Met and No answer beside Snooze. ----
  assert.equal(await card('Late Quote').locator('.meta.late').textContent(), `Follow up: ${short(addDays(TODAY, -2))} · 2 days late`);
  assert.deepEqual(await card('Due Today').locator('.quick > *').allTextContents(), ['✓ Met', 'No answer', 'Snooze']);
  // Refused: orange; tapping it opens the Update with Met and its date filled in.
  await page.evaluate(() => { window.__refuse = 1; });
  await card('Due Today').locator('button.met').click();
  const metDay = workDay(addDays(TODAY, 3));
  await page.waitForSelector(`#toast:has-text("Met · next ${short(metDay)}")`);
  await page.waitForSelector('#sites .card.failed');
  assert.ok((await card('Due Today').textContent()).includes("That site isn't in your list."));
  assert.equal(await page.textContent('#unsent'), '1 not saved. Tap to see.');
  await page.evaluate(() => { window.__refuse = 0; });
  await card('Due Today').locator('.name').click();
  assert.equal(await page.inputValue('#u-note'), 'Met');
  assert.equal(await page.getAttribute('#u-follow .pill:has-text("Pick date")', 'aria-pressed'), 'true');
  assert.equal(await page.inputValue('#u-date'), metDay);
  await page.click('#save');
  await page.waitForSelector('#toast:has-text("Saved")');
  assert.deepEqual(await names(), ['Late Quote', 'Due Two'], 'out of Today\'s Chase');
  assert.equal(await page.isHidden('#unsent'), true);
  await settled();
  let row = siteRow('S000001');
  assert.deepEqual([row.last_note, row.next_followup.getTime()], ['Met', dayCell(metDay).getTime()], 'the exact date shown');
  assert.equal(activity().slice(-1)[0].note, 'Met');

  // No answer: the real last note stays, with "Tried … · no answer" under it.
  await card('Late Quote').locator('button.noans').click();
  const naDay = workDay(addDays(TODAY, 1));
  await page.waitForSelector(`#toast:has-text("No answer · next ${short(naDay)}")`);
  await settled();
  await page.click('#tab-all');
  assert.ok((await card('Late Quote').locator('.said').textContent()).endsWith('rate zyada hai'));
  assert.equal(await card('Late Quote').locator('.tried').textContent(), `Tried ${short(TODAY)} · no answer`);
  row = siteRow('S000002');
  assert.deepEqual([row.last_note, row.next_followup.getTime(), row.no_answer_at !== ''], ['rate zyada hai', dayCell(naDay).getTime(), true]);
  await page.waitForSelector('#target:has-text("Worked 4 days in a row")');

  // ---- 4. All My Parties: open first (last worked on top), then Closed; the lost reason on the card. ----
  assert.deepEqual(await names(), ['Late Quote', 'Due Today', 'Later Site', 'Due Two', 'Won Site', 'Lost Site']);
  assert.equal(await page.textContent('.closed-h'), 'Closed');
  assert.equal(await card('Lost Site').locator('.tag').first().textContent(), 'Lost · Price Too High');

  // ---- 5. No signal: the red banner (only after a failure), its list, Back, and it goes by itself. ----
  await page.evaluate(() => { window.__offline = true; });
  await card('Later Site').locator('.name').click();
  await page.click('#u-follow .pill:has-text("1 week")');
  await page.fill('#u-note', 'called from the road');
  await page.click('#save');
  await page.waitForSelector('#unsent:not([hidden])');
  assert.equal(await page.textContent('#unsent'), "1 not sent yet. They'll go when you have signal.");
  await shot('banner');
  assert.equal(await page.locator('.card.failed .quick').count(), 0, 'no Met / No answer on a card with a save waiting');
  await page.click('#unsent');
  assert.deepEqual(await names(), ['Later Site'], 'the banner lists those sites');
  assert.equal(await depth(), 1);
  await card('Later Site').locator('.name').click();
  assert.equal(await page.inputValue('#u-note'), 'called from the road', 'the save as he left it');
  assert.equal(await depth(), 2);
  await page.click('#cancel');
  assert.deepEqual(await names(), ['Later Site'], "Back: the banner's list again");
  assert.equal(await depth(), 1);
  await page.goBack();
  await page.waitForFunction(() => nav.d === 0 && document.querySelectorAll('#sites .card').length === 6);
  await page.evaluate(() => { window.__offline = false; window.dispatchEvent(new Event('online')); });
  await page.waitForSelector('#unsent', { state: 'hidden' });
  assert.equal(siteRow('S000005').last_note, 'called from the road', 'sent again by itself, once');
  assert.equal(activity().filter((a) => a.note === 'called from the road').length, 1);

  // ---- 6. The phone's Back: one screen at a time; the main list one Back from leaving. ----
  await card('Late Quote').locator('.name').click();
  assert.equal(await depth(), 1);
  await page.click('#editDetails');
  assert.equal(await depth(), 2);
  await page.goBack();
  await page.waitForSelector('#siteView:not([hidden])');
  await page.goBack();
  await page.waitForSelector('#listView:not([hidden])');
  assert.equal(await depth(), 0);
  await card('Late Quote').locator('.name').click();
  await page.click('#cancel');
  assert.equal(await depth(), 0, 'Cancel steps the history back too');
  await page.click('#summary');
  await page.waitForSelector('#sumBody:not([hidden])');
  await page.click('#sumBody .tile:nth-child(2)');
  assert.equal(await depth(), 2);
  await page.goBack();
  await page.waitForFunction(() => !sum.l && screen === 'summary');
  await page.goBack();
  await page.waitForSelector('#listView:not([hidden])');
  assert.equal(await depth(), 0);
  assert.ok(page.url().startsWith('file://'), 'the address stays the page (the code kept with it in Google\'s frame)');

  // ---- 7. History: who did what, newest first; Back to the site. ----
  await card('Late Quote').locator('.name').click();
  await page.evaluate(() => { window.__hold.repSiteHistory = 400; });
  await page.click('#history');
  await page.waitForSelector('#histMsg:has-text("Loading history…")');
  await page.waitForSelector('#histList div');
  const lines = await page.$$eval('#histList div', (els) => els.map((e) => e.textContent));
  assert.match(lines[0], new RegExp(`^${short(TODAY)} · No answer$`));
  assert.ok(lines.includes(`${short('2026-11-26')} · call the consultant · by Admin`), lines.join(' | '));
  assert.ok(lines.includes(`${short('2026-11-25')} · Rate Quoted Rs. 450,000 Credit · rate zyada hai · by AUR`));
  assert.equal(lines[lines.length - 1], `${short('2026-10-01')} · New site · met him first · by AUR`, 'the handed-over site\'s full past');
  assert.equal(await page.isHidden('#histMore'), true, 'no more');
  await shot('history');
  await page.goBack();
  await page.waitForSelector('#siteView:not([hidden])');
  assert.equal(await depth(), 1);

  // ---- 8. Due today: nothing pre-picked, no Keep; Save asks for a day. Notes grow; 500 letters. ----
  await page.click('#cancel');
  await page.click('#tab-chase');
  await page.evaluate(() => { window.__hold.repSiteHistory = 0; });
  await page.click('#tab-all');
  await card('Due Two').locator('.name').click();
  assert.equal(await page.locator('#u-follow .pill[aria-pressed=true]').count(), 0, 'nothing pre-picked');
  assert.equal(await page.locator('#u-follow .pill:has-text("Keep")').count(), 0, 'no Keep for today');
  assert.match(await page.textContent('#u-follow .pill:nth-child(1)'), new RegExp(`^Tomorrow · ${short(workDay(addDays(TODAY, 1)))}$`));
  const h1 = await page.evaluate(() => document.getElementById('u-note').offsetHeight);
  await page.fill('#u-note', `${'a'.repeat(300)}\n${'b'.repeat(169)}`);
  assert.equal(await page.inputValue('#u-note'), `${'a'.repeat(300)} ${'b'.repeat(169)}`, 'a line break is a space');
  assert.equal(await page.textContent('#u-noteN'), '470 / 500');
  assert.ok(await page.evaluate(() => document.getElementById('u-note').offsetHeight) > h1, 'the box grows');
  await page.click('#save');
  assert.equal(await page.textContent('#u-problem'), 'Pick when to follow up');
  // Pick date on a Sunday asks first.
  await page.click('#u-follow .pill:has-text("Pick date")');
  let sunday = addDays(TODAY, 1);
  while (weekday(sunday)) sunday = addDays(sunday, 1);
  await page.fill('#u-date', sunday);
  await page.waitForSelector('#snoozeSheet:not([hidden])');
  assert.equal(await page.textContent('#snoozeTitle'), 'Sunday is the day off. Pick it anyway?');
  await page.click('#snoozeChoices button:has-text("Pick another")');
  assert.equal(await page.inputValue('#u-date'), '');
  await page.fill('#u-date', sunday);
  await page.click('#snoozeChoices button:has-text("Yes")');
  await page.click('#save');
  await page.waitForSelector('#toast:has-text("Saved")');
  row = siteRow('S000007');
  assert.equal(row.next_followup.getTime(), dayCell(sunday).getTime());
  assert.equal(row.last_note.length, 470);

  // ---- 9. + New order on a Won site: the card says "2 orders · Rs. 115,000". ----
  await card('Won Site').locator('.name').click();
  assert.equal(await page.isVisible('#newOrder'), true);
  assert.equal(await page.isVisible('#orderHint'), true, 'the hint under the Won Rs. box');
  assert.equal(await page.textContent('#orderHint'), 'Another order? Use + New order.');
  await page.click('#newOrder');
  assert.equal(await page.textContent('#orderTitle'), 'New order · Won Site');
  await page.click('#save');
  assert.equal(await page.textContent('#o-problem'), 'Type the Rs. of this order.');
  await page.fill('#o-value', '15,000');
  await page.click('#o-terms .pill:has-text("Cash")');
  await page.fill('#o-note', 'second lot');
  await shot('order');
  await page.click('#save');
  await page.waitForSelector('#toast:has-text("Saved")');
  assert.equal(await card('Won Site').locator('.value').textContent(), '2 orders · Rs. 115,000');
  row = siteRow('S000003');
  assert.deepEqual([row.stage, row.value_rs, row.orders, row.orders_rs, row.last_note], ['Won (Order)', 100000, 1, 15000, 'second lot']);
  await page.waitForSelector('#target:has-text("Rs. 115,000")');
  await card('Late Quote').locator('.name').click();
  assert.equal(await page.isHidden('#newOrder'), true, 'only on a Won site');
  await page.click('#cancel');

  // ---- 10. New Site: the order of the form, the area picker, Clear form, his own number. ----
  await page.click('#newSite');
  const order = await page.$$eval('#formView label, #formView .label', (els) => els.filter((e) => e.offsetParent).map((e) => e.textContent.replace(/ \(.*\)$/, '')));
  assert.deepEqual(order.slice(0, 6), ['Site / party name', 'Contact name', 'Contact phone', 'Stage', 'Next follow-up', 'Area']);
  assert.deepEqual(await page.$$eval('#f-areas .pill', (els) => els.map((e) => e.textContent)), ['DHA', 'Bahria', 'Gulberg', 'All areas'],
    'his most-used areas (his own sites), then All areas');
  await page.fill('#f-newarea', 'cli');
  assert.deepEqual(await page.$$eval('#f-areas .pill', (els) => els.map((e) => e.textContent)), ['Clifton', 'All areas'], 'search');
  await page.fill('#f-newarea', '');
  await page.click('#allAreas');
  assert.deepEqual(await page.$$eval('#areaAll .pill', (els) => els.map((e) => e.textContent)),
    ['Askari', 'Bahria', 'Clifton', 'Defence', 'DHA', 'F-10', 'Gulberg', 'Saddar'], 'A–Z');
  await page.click('#areaAll .pill:has-text("Saddar")');
  await page.waitForSelector('#formView:not([hidden])');
  assert.equal(await page.getAttribute('#f-areas .pill:has-text("Saddar")', 'aria-pressed'), 'true');
  await page.fill('#f-name', 'Second Site');
  await page.click('#clearForm');
  assert.equal(await page.textContent('#snoozeTitle'), 'Clear everything you typed?');
  await page.click('#snoozeChoices button:has-text("Yes, clear it")');
  assert.equal(await page.inputValue('#f-name'), '');
  await page.fill('#f-name', 'Second Site');
  await page.click('#f-buyer .pill:has-text("Dealer")');
  await page.fill('#f-phone', '0345 9998888');
  assert.equal(await page.locator('#dupes button').count(), 0);
  await page.fill('#f-phone', '0300 1234567');
  assert.deepEqual(await page.$$eval('#dupes button', (els) => els.map((e) => e.textContent)), ['Open Due Today']);
  await shot('dupes');
  await page.click('#dupes button');
  await page.waitForSelector('#siteView:not([hidden])');
  assert.equal(await page.textContent('#siteHead h2'), 'Due Today');
  await page.goBack();
  await page.waitForSelector('#formView:not([hidden])');
  assert.equal(await page.inputValue('#f-name'), 'Second Site', 'the draft kept');
  await page.click('#save');
  assert.equal(await page.textContent('#snoozeTitle'), 'You already have this number on Due Today. Add a second site anyway?');
  await page.click('#snoozeChoices button:has-text("Yes, add it")');
  await page.waitForSelector('#toast:has-text("Saved")');
  assert.equal(await depth(), 0);
  assert.ok(sheet('Sites', SITES).some((r) => r.site_name === 'Second Site'));

  // ---- 11. The list kept on the phone: greyed at once on the next open; nothing saves until fresh. ----
  await page.evaluate(() => { window.__hold.repLoad = 1500; });
  await page.addInitScript(() => { window.__hold = { repLoad: 1500 }; });
  await page.reload();
  await page.waitForSelector('#who:has-text("RIA")');
  await page.click('#tab-all');
  assert.ok((await names()).length >= 6, 'his whole list, from the phone');
  assert.equal(await page.getAttribute('body', 'class'), 'stale');
  assert.equal(await page.textContent('#loadMsg'), 'Updating…');
  assert.equal(await page.evaluate(() => window.fresh), false);
  await shot('kept');
  await card('Late Quote').locator('.name').click();
  await page.fill('#u-note', 'wait');
  await page.click('#save');
  assert.equal(await page.textContent('#toast'), 'One moment, updating…');
  await page.waitForFunction(() => window.fresh);
  assert.equal(await page.getAttribute('body', 'class'), '');
  await page.click('#cancel');

  // ---- 12. This code no longer works: the phone forgets what it kept for it (only for it). ----
  await page.evaluate(() => localStorage.setItem('salesdiary.list.someoneelse', '{}'));
  const links = world.diary.getSheetByName('Links');
  links.getRange(2, 4).setValues([[false]]);
  await page.addInitScript(() => { window.__hold = {}; });
  await page.reload();
  await page.waitForSelector('#gone');
  assert.equal(await page.textContent('#gone'), "This link doesn't work. Ask the admin for a new one.");
  const keys = await page.evaluate(() => Object.keys(localStorage));
  assert.deepEqual(keys.filter((x) => x.indexOf('salesdiary.') === 0 && x !== 'salesdiary.list.someoneelse' && !/^salesdiary\.(test|daily)$/.test(x)), [],
    'his list, drafts and waiting saves for this code are gone');
  assert.ok(keys.includes('salesdiary.list.someoneelse'), 'another code\'s are not');
  await shot('gone');
  links.getRange(2, 4).setValues([[true]]);

  // ---- 13. The admin's Today: "Order Rs. 15,000 Cash" and "1 order". ----
  const wide = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const admin = await wide.newPage();
  await admin.exposeFunction('__server', (name, argsJson) => JSON.stringify(world.s[name](...JSON.parse(argsJson))));
  await admin.addInitScript(stub);
  await admin.goto(`file://${path.join(dir, 'admin.html')}`);
  await admin.waitForFunction(() => window.fresh);
  const feed = await admin.$$eval('#sites .feed .what', (els) => els.map((e) => e.textContent));
  assert.ok(feed.includes('Order Rs. 15,000 Cash'), feed.join(' | '));
  assert.match(await admin.textContent('#sites .rep-row[aria-pressed]:has(.code:text-is("RIA")) .what'), /1 order/);
  if (shots) await admin.screenshot({ path: path.join(shots, 'easier-admin.png') });
  await admin.click('#atab-month');
  assert.match(await admin.textContent('#sites .a-sub'), /^Repeat orders · 1 · Rs\. 15,000$/);
  assert.ok((await admin.textContent('#sites')).includes('Repeat order Rs. 15,000'));
  await wide.close();

  assert.deepEqual(errors, [], 'no script error on the page');
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('PASS: the easier diary behaves as spec 015 says.');
})().catch((error) => {
  console.error('FAIL:', error.message);
  process.exit(1);
});
