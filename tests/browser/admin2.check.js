'use strict';
// Spec 017 M4: the Admin's v2 screen end to end (real doGet + server code on a fake sheet migrated by runMigrationV2_), in
// Chromium at 390x844 (phone) and 1280x800 (laptop): the five tabs, Search with filters (names, phones incl. earlier
// contacts, Urdu), a customer with History, Edit customer / Edit details, Fix and Cancel of an order, every Red flags pill
// against the sheet, the Daily message, the Summary tab, and no sideways scrolling.
// Usage: node tests/browser/admin2.check.js [screenshot-folder]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { console.log('SKIPPED: Playwright is not installed here.'); process.exit(0); }

const { buildWorld, stub, ADMIN, RIA, TODAY, MONTH, short, dayKey } = require('./admin2-world');
const ADMIN_CALLS = ['adminPageLoad', 'adminPageUpdateSite', 'adminPageSaveStatus', 'adminPageSearchIndex', 'adminPageSiteHistory',
  'adminPagePartyHistory', 'adminPageEditSite', 'adminPageEditParty', 'adminPageFixOrder', 'adminPageCancelOrder', 'adminPageSummary', 'adminPageDaily', 'adminPageReview', 'adminPageReviewCode'];

async function run(browser, view, shots) {
  const label = `${view.width}px`;
  const world = buildWorld();
  const html = world.s.doGet({ parameter: { k: ADMIN } }).getContent();
  assert.ok(html.includes('id="partyView"'), 'the owner link gets the v2 page once the sheet is on v2');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'salesdiary-'));
  const file = path.join(dir, 'admin2.html');
  fs.writeFileSync(file, html);
  const context = await browser.newContext({ viewport: view, deviceScaleFactor: view.width < 600 ? 2 : 1, hasTouch: view.width < 600 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.exposeFunction('__server', (name, argsJson) => {
    if (!ADMIN_CALLS.includes(name)) throw new Error(`page called ${name}`);
    return JSON.stringify(world.s[name](...JSON.parse(argsJson)));
  });
  await page.addInitScript(stub);
  await page.goto(`file://${file}`);
  await page.waitForFunction(() => window.fresh);
  await page.waitForSelector('#adminTabs');
  const texts = (sel) => page.$$eval(sel, (els) => els.map((e) => e.textContent));
  const tab = (name) => page.click(`#atab-${name}`);
  const noSideways = async (what) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), view.width, `no sideways scrolling: ${what} (${label})`);
  const shot = (name) => shots && page.screenshot({ path: path.join(shots, `${name}-${view.width}.png`), fullPage: true });
  const rowsOf = (tabName) => {
    const values = world.diary.getSheetByName(tabName).getDataRange().getValues();
    return values.slice(1).map((r) => Object.fromEntries(values[0].map((h, i) => [h, r[i]])));
  };

  // ---- The top and the tabs ----
  assert.equal(await page.textContent('#who'), 'Admin');
  assert.deepEqual((await texts('#adminTabs .tab')).map((t) => t.replace(/\d+$/, '')), ['Today', 'Search', 'Red flags', 'Team', 'Summary']);
  assert.ok(!/owner/i.test(await page.evaluate(() => document.body.innerText)), 'the word on screen is Admin');
  assert.equal(await page.isHidden('#newSite'), true);
  await noSideways('Today');

  // ---- Today: real work split from snoozes, the idle banner, the feed with orders ----
  assert.equal(await page.textContent('#idleBanner'), 'Everyone has logged real work today.');
  assert.deepEqual(await texts('#sites .rep-row'), ['RIA2 real saves (1 new site, 1 update) · 2 snoozes', 'AUR4 real saves (4 new sites)', 'SH1 real save (1 update) · 3 snoozes']);
  assert.equal((await texts('#sites .feed')).filter((t) => /Snoozed to/.test(t)).length, 5);
  // the feed is one list, newest first across everyone (not grouped by salesman)
  const times = (await texts('#sites .feed .when')).map((t) => t.slice(0, 5));
  assert.ok(times.length >= 8, 'a feed of several salesmen');
  assert.deepEqual(times, times.slice().sort().reverse(), `feed newest first: ${times}`);
  assert.ok(new Set((await texts('#sites .feed .when')).map((t) => t.split(' · ')[1])).size >= 3, 'three salesmen share the one list');
  await shot('today');

  // ---- Red flags: every pill, its number against the sheet ----
  await tab('flags');
  assert.deepEqual(await texts('.pills .pill'), ['Late 2', 'Going cold 2', 'Zombies 1', 'Habits 2', 'Clashes & missing 3']);
  assert.deepEqual(await texts('#sites .card .name'), ['Late Quote', 'Old Lead'], 'late: oldest first');
  await shot('flags-late');
  await page.click('#flag-cold');
  assert.deepEqual(await texts('#sites .card .name'), ['Big Cold', 'Late Quote'], 'going cold: biggest Rs. first');
  await page.click('#flag-zombie');
  assert.deepEqual(await texts('#sites .card .name'), ['Zombie Site']);
  assert.match(await page.textContent('#sites .card'), /Pushed 3 times/);
  await shot('flags-zombies');
  await page.click('#flag-habits');
  assert.deepEqual(await texts('.card.habit .a-line'), ['4 of 4 orders (100%) went straight to Won, with no sample or quote first.', '3 snoozes against 2 real updates this month.']);
  assert.match(await page.textContent('#sites'), /Nothing to flag: RIA/);
  await shot('flags-habits');
  await page.click('#flag-clash');
  assert.deepEqual(await texts('.card.clash .big-name'), ['0300 1110001 · AUR and RIA', '0333 1112222 · AUR and SH']);
  assert.ok((await texts('.card.clash')).some((t) => /Big Cold.*\(earlier contact\)/.test(t)), 'an earlier contact clashes too');
  assert.deepEqual(await texts('#sites .card.sc .name'), ['Fresh Lead'], 'open sites with no number');
  await shot('flags-clashes');
  await noSideways('Red flags');

  // ---- Search ----
  await tab('search');
  await page.waitForSelector('#flt-rep');
  const type = async (text) => { await page.fill('#search', text); await page.waitForTimeout(250); };
  await type('late');
  assert.deepEqual(await texts('#sites .a-sub'), ['Customers · 1', 'Sites · 1']);
  assert.ok((await texts('#sites .srow mark')).some((m) => /^late$/i.test(m)), 'the matched text is marked');
  assert.match(await page.textContent('#sites .srow[data-site] .l2'), /^RIA/, 'a site row: salesman · customer');
  assert.ok(await page.locator('#sites .srow[data-site] .fu.late').count() > 0, 'a late follow-up is in red');
  await type('00923001110001');
  assert.ok((await texts('#sites .srow .nm')).includes('Late Quote'), '0092… finds the 03… number');
  await type('+92 300 1110001');
  assert.ok((await texts('#sites .srow .nm')).includes('Late Quote'), '+92… too');
  await type('0333 111 2222');
  assert.ok((await texts('#sites .srow .nm')).includes('Big Cold'), 'an earlier contact\'s number finds the site');
  assert.ok((await texts('#sites .srow .nm')).includes('Old Lead'));
  await type('گلبرگ');
  assert.ok((await texts('#sites .srow .nm')).includes('گلبرگ مال'), 'Urdu text');
  await type('');
  await page.selectOption('#flt-rep', 'AUR');
  assert.match(await page.textContent('#sites .a-sub'), /^Customers · 6$/, 'AUR has 6 customers');
  await shot('search-filter');
  // compact scan rows: no buttons in a result, at least 8 rows in one screen, the found text marked
  assert.equal(await page.locator('#sites .srow button, #sites .srow a').count(), 0, 'no Call / WhatsApp buttons in the results');
  assert.equal(await page.locator('#sites .card').count(), 0, 'results are rows, not cards');
  const seen = await page.evaluate(() => {
    const first = document.querySelector('.slist');
    scrollTo(0, first.getBoundingClientRect().top + scrollY - document.querySelector('.top').getBoundingClientRect().height - 36);
    const top = document.querySelector('.top').getBoundingClientRect().bottom;
    return [...document.querySelectorAll('.srow')].filter((r) => { const b = r.getBoundingClientRect(); return b.top >= top - 1 && b.bottom <= innerHeight; }).length;
  });
  assert.ok(seen >= 8, `at least 8 result rows in one screen (${label}): ${seen}`);
  await page.evaluate(() => scrollTo(0, 0));
  const row1 = await page.textContent('#sites .srow[data-party]');
  assert.match(row1, /^.+ · .*(AUR)/, `a customer row says its salesman: ${row1}`);
  assert.match(await page.textContent('#sites .srow[data-party] .l2'), /^AUR · [\w ]*· \d{4} …\d{4} · \d+ orders?( · Rs\. [\d,]+)?$|^AUR · [\w ]*· no number · \d+ orders?/, 'Name line 2: salesman · region · masked number · orders · Rs.');
  await page.selectOption('#flt-stage', 'Won (Order)');
  assert.deepEqual((await texts('#sites .a-sub')).slice(0, 2), ['Customers · 4', 'Sites · 4']);
  await page.selectOption('#flt-stage', '');
  await page.selectOption('#flt-rep', '');
  await page.selectOption('#flt-region', 'Center');
  await page.selectOption('#flt-product', 'Tile Grouts');
  assert.deepEqual(await texts('#sites .srow .nm').then((n) => n.filter((x) => x === 'Big Cold')), ['Big Cold', 'Big Cold']);
  await page.selectOption('#flt-region', '');
  await page.selectOption('#flt-product', '');
  await shot('search');
  await noSideways('Search');

  // ---- A customer: its sites, orders, History, Edit, Fix, Cancel ----
  await type('Won Mall');
  await page.click('.srow[data-party]');
  assert.equal(await page.textContent('#partyHead h2'), 'Won Mall');
  assert.deepEqual(await texts('#partyBody .a-sub'), ['Open sites · 0', 'Orders · 2 · Rs. 540,000', 'Closed sites · 1']);
  assert.equal(await page.locator('#partyBody .card.order').count(), 2);
  await shot('party');
  await page.click('#partyHist');
  await page.waitForSelector('#ahistBody .card');
  const hist = await texts('#ahistBody .card');
  assert.ok(hist.some((t) => /SH · Order Rs. 40,000 Cash/.test(t)) && hist.some((t) => /SH · Rate Quoted → Won \(Order\)/.test(t)), `history lines: ${hist}`);
  await shot('history');
  await page.click('#ahistBack');
  // Fix the repeat order: Rs. and Cash / Credit.
  await page.locator('#partyBody .card.order', { hasText: 'Rs. 40,000' }).locator('button:text-is("Fix")').click();
  assert.equal(await page.getAttribute('#aff-value', 'inputmode'), 'numeric');
  await page.fill('#aff-value', '');
  await page.locator('#aff-value').pressSequentially('1250000');
  assert.equal(await page.inputValue('#aff-value'), '1,250,000', 'thousands separators while typing');
  await page.fill('#aff-value', '45,000');
  await page.click('#aformBody .pill:text-is("Credit")');
  await shot('fix');
  await page.click('#aformSave');
  await page.waitForSelector('#partyView:not([hidden])');
  assert.ok((await texts('#partyBody .card.order .value')).some((t) => t.startsWith('Rs. 45,000 Credit')));
  const fixed = rowsOf('Activity').filter((r) => r.action === 'order_edited');
  assert.equal(fixed.length, 1);
  assert.equal(fixed[0].rep, 'admin');
  // Cancel it.
  await page.locator('#partyBody .card.order', { hasText: 'Rs. 45,000' }).locator('button:has-text("Cancel order")').click();
  await page.click('#snoozeChoices .big');
  await page.waitForFunction(() => /Cancelled/.test(document.querySelector('#partyBody').textContent));
  assert.equal(rowsOf('Orders').filter((o) => o.status === 'cancelled').length, 1);
  assert.deepEqual(await texts('#partyBody .a-sub').then((t) => t[1]), 'Orders · 1 · Rs. 500,000');
  // Edit customer.
  await page.click('#editParty');
  await page.fill('#aff-contactName', 'Rafiq Sb');
  await page.click('#aformSave');
  await page.waitForSelector('#partyView:not([hidden])');
  assert.match(await page.textContent('#partyHead'), /Rafiq Sb/);
  const party = rowsOf('Parties').find((p) => p.party_name === 'Won Mall');
  assert.equal(party.contact_name, 'Rafiq Sb');
  const pe = rowsOf('Activity').filter((r) => r.action === 'party_edited');
  assert.deepEqual([pe.length, pe[0].rep, pe[0].party_id], [1, 'admin', party.party_id]);
  // Edit customer's buyer type reaches the customer's sites, on the sheet AND in his search index (fix round 3)
  await page.click('#editParty');
  await page.locator('.pills .pill', { hasText: 'Consultant' }).first().click();
  await page.click('#aformSave');
  await page.waitForSelector('#partyView:not([hidden])');
  const partyId = rowsOf('Parties').find((p) => p.party_name === 'Won Mall').party_id;
  const mine = rowsOf('Sites').filter((s) => s.party_id === partyId);
  assert.ok(mine.length > 0 && mine.every((s) => s.buyer_type === 'Consultant'), 'the sheet: every site of the customer');
  assert.deepEqual(await page.evaluate((pid) => A.idx.sites.filter((s) => s.party === pid).map((s) => s.buyerType), partyId), mine.map(() => 'Consultant'), 'his search index too');
  // Edit details of a site from its screen: never worked_at.
  await page.click('#partyBody .card.sc');
  const workedBefore = rowsOf('Sites').find((s) => s.site_id === 'S000004').worked_at.getTime();
  await page.click('#editDetails');
  await page.fill('#aff-name', 'Won Mall Annex');
  await page.click('#aformSave');
  await page.waitForSelector('#siteView:not([hidden])');
  assert.equal(await page.textContent('#siteHead h2'), 'Won Mall Annex');
  const edited = rowsOf('Sites').find((s) => s.site_id === 'S000004');
  assert.equal(edited.site_name, 'Won Mall Annex');
  assert.equal(edited.worked_at.getTime(), workedBefore, 'the Admin never touches worked_at');
  assert.ok(rowsOf('Activity').some((r) => r.action === 'details' && r.rep === 'admin' && r.site_id === 'S000004'));
  // Back: customer, then Search.
  await page.click('#cancel');
  await page.waitForSelector('#partyView:not([hidden])');
  await page.click('#partyBack');
  await page.waitForSelector('#listView:not([hidden])');
  await noSideways('Party and forms');

  // ---- Team: targets, stages, repeat orders, last save ----
  await tab('team');
  assert.match(await page.textContent('#teamAll .a-line'), new RegExp(`^${MONTH} target Rs\\. 3,500,000 · Won Rs\\. 946,000 \\(27%\\) logged, not invoiced$`));
  assert.match(await page.textContent('.card.team[data-rep="SH"] .last'), /^Last saved /);
  assert.ok((await texts('.card.team[data-rep="SH"] .chip')).includes('Won 1'));
  await shot('team');
  await noSideways('Team');

  // ---- The Daily message and the Summary tab ----
  await tab('today');
  await page.click('#dailyOpen');
  await page.waitForSelector('#dailyText:not([hidden])');
  assert.match(await page.textContent('#dailyText'), /\S/);
  await page.click('#dailyBack');
  const wide = view.width >= 900;
  await tab('sum');
  if (wide) {
    // a wide screen: the Review (its own check: review.check.js); the phone's Summary screen is not shown
    await page.waitForSelector('#rvRoot .rv-kpis');
    assert.equal(await page.isHidden('#sumView'), true);
    assert.equal(await page.isVisible('#adminTabs'), true, 'the tabs stay on the Review');
    await shot('review');
    await tab('today');
    await page.waitForSelector('#listView:not([hidden])');
  } else {
    await page.waitForSelector('#sumBody:not([hidden])');
    assert.equal(await page.isVisible('#sumWa'), true);
    await shot('summary');
    await page.click('#sumBack');
    await page.waitForSelector('#adminTabs:not([hidden])');
    assert.equal(await page.evaluate(() => !!document.getElementById('rvDrawer') && 1), false, 'a phone never loads the Review');
    assert.equal((await page.evaluate(() => window.__calls)).filter((c) => /^adminPageReview/.test(c)).length, 0, 'a phone never asks for the Review or its code');
  }
  assert.deepEqual(errors, [], `no page errors (${label})`);
  await context.close();
  console.log(`admin2 check ok at ${label}`);
}

let browser;
(async () => {
  const shots = process.argv[2];
  if (shots) fs.mkdirSync(shots, { recursive: true });
  browser = await chromium.launch();
  await run(browser, { width: 390, height: 844 }, shots);
  await run(browser, { width: 1280, height: 800 }, shots);
  await browser.close();
})().catch(async (e) => { console.error(e); if (browser) await browser.close(); process.exit(1); });
