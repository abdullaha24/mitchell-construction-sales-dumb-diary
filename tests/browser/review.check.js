'use strict';
// Spec 017 M5: the Admin's laptop Review in Chromium at 1280x800 and 1440x900 (real doGet + server code on the migrated fake sheet):
// every block, its numbers against the phone Summary's (same period, same scope), the scorecard's sorting, scope and Prev / Next,
// the slide-over drawer (a list, a site with its timeline, the customer; Esc, ✕ and the browser's Back close it; the page keeps its scroll),
// Edit details from the drawer and coming back to it. Usage: node tests/browser/review.check.js [screenshot-folder]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { console.log('SKIPPED: Playwright is not installed here.'); process.exit(0); }
const { buildWorld, stub, ADMIN } = require('./admin2-world');

async function run(browser, view, shots) {
  const label = `${view.width}px`;
  const world = buildWorld();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'salesdiary-'));
  const file = path.join(dir, 'admin2.html');
  fs.writeFileSync(file, world.s.doGet({ parameter: { k: ADMIN } }).getContent());
  const page = await (await browser.newContext({ viewport: view })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.exposeFunction('__server', (name, argsJson) => JSON.stringify(world.s[name](...JSON.parse(argsJson))));
  await page.addInitScript(stub);
  await page.goto(`file://${file}`);
  await page.waitForFunction(() => window.fresh);
  const texts = (sel) => page.$$eval(sel, (els) => els.map((e) => e.textContent));
  const shot = (name) => shots && page.screenshot({ path: path.join(shots, `${name}-${view.width}.png`), fullPage: name.endsWith('-full') });
  const kpi = async (name) => (await page.textContent(`.rv-tile[data-kpi=${name}] b`)).trim();

  // ---- Opening: the code comes only now, then the numbers ----
  assert.equal((await page.evaluate(() => window.__calls)).filter((c) => /^adminPageReview/.test(c)).length, 0, 'nothing of the Review before it is wanted');
  await page.click('#atab-sum');
  await page.waitForSelector('#rvRoot .rv-kpis');
  const calls = await page.evaluate(() => window.__calls);
  assert.ok(calls.includes('adminPageReviewCode') && calls.includes('adminPageReview'), `the code and the numbers were asked for: ${calls}`);
  assert.equal(await page.isHidden('#sumView'), true);
  assert.equal(await page.getAttribute('#atab-sum', 'aria-selected'), 'true');
  assert.match(await page.textContent('.rv-head h2'), /^Review · This week so far$/);
  assert.deepEqual(await texts('.rv-seg button'), ['This week', 'Last week', 'This month', 'Last month']);
  assert.deepEqual(await texts('.rv-pills .pill'), ['Team', 'North', 'Center', 'South']);
  assert.deepEqual(await texts('.rv-tile .rv-cap'), ['Worked', 'New sites', 'Samples', 'Quoted', 'Won', 'Lost']);
  assert.deepEqual(await page.$$eval('.rv-card h3', (els) => els.map((e) => e.firstChild.textContent)), ['Salesmen', 'Conversion funnel', 'Product mix', 'Lost reasons']);
  assert.equal((await page.textContent('#rvTable tr.region[data-row=North] td[data-col=days]')).trim(), '—', 'days worked of a region or the team is not a figure');
  assert.equal((await page.textContent('#rvTable tr.rep[data-row=RIA] td[data-col=days]')).trim(), '1');
  assert.ok(await page.locator('.rv-tile[data-kpi=lost] .rv-d.new.down').count() === 1, 'a new Lost is red, not green');
  assert.match(await page.textContent('#rvProducts'), /Orders with several products show under each\./);
  await page.waitForFunction(() => !document.getElementById('rvWa').hasAttribute('aria-disabled'));
  assert.match(await page.getAttribute('#rvWa', 'href'), /^https:\/\/wa\.me\/\?text=/);
  await shot('review-full');
  // Pace to date (owner 2026-12-10): a week shows this month's pace, the column is Pace %.
  assert.equal((await page.textContent('#rvTable th[data-col=tgt]')).replace(/[ ▲▼]/g, ''), 'Pace%');
  assert.match(await page.textContent('#rvPace'), /^(December pace \d+%Won Rs\. [\d,]+ of Rs\. [\d,]+ expected by today · \d+ of \d+ working days · target Rs\. [\d,]+|No December target in this scope, so no pace\.)$/);
  // Live 2026-12-10: Google turns a null into undefined ("undefined%" in Target % on a week). No period may show either.
  for (const label3 of ['This week', 'Last week', 'This month', 'Last month', 'This week']) {
    await page.click(`.rv-seg button:has-text("${label3}")`);
    await page.waitForTimeout(600);
    const shown = await page.evaluate(() => document.body.innerText);
    assert.ok(!/undefined|NaN/.test(shown), `${label3}: ${(shown.match(/.{0,40}(undefined|NaN).{0,20}/) || [''])[0]}`);
  }

  // ---- Numbers equal the phone Summary's for each period and scope ----
  const tileOf = (view2, label2) => view2.tiles.find((t) => t.l === label2);
  async function same(period, scope, v) {
    const map = { worked: 'Sites worked', created: 'New sites', samples: 'Samples', quotes: 'Quotes', won: 'Won', lost: 'Lost' };
    for (const [key, name] of Object.entries(map)) {
      assert.equal(await kpi(key), tileOf(v, name).n, `${period} ${scope} ${key}`);
    }
    const won = tileOf(v, 'Won').rs;
    const shown = (await page.textContent('.rv-tile[data-kpi=won] .rs')).replace(/\s*(▲|▼|new|no change).*$/, '').trim();
    assert.equal(shown, won || '', `${period} ${scope} won Rs.`);
  }
  for (const [period, label2] of [['this-week', 'This week'], ['last-week', 'Last week'], ['this-month', 'This month'], ['last-month', 'Last month']]) {
    await page.click(`.rv-seg button[data-period=${period}]`);
    await page.waitForFunction((p) => document.querySelector(`.rv-seg button[data-period=${p}]`).getAttribute('aria-pressed') === 'true' && document.querySelector('.rv-kpis') && !document.querySelector('.rv-msg'), period);
    await page.waitForFunction(() => !document.getElementById('rvWa').hasAttribute('aria-disabled'));
    const s = world.s.adminPageSummary(ADMIN, period);
    await same(period, 'team', JSON.parse(JSON.stringify(s)));
    for (const scope of ['North', 'Center']) {
      await page.click(`.rv-pills .pill[data-scope=${scope}]`);
      await same(period, scope, JSON.parse(JSON.stringify(s.regions.find((x) => x.reg === scope))));
    }
    await page.selectOption('#rvRep', 'AUR');
    await same(period, 'AUR', JSON.parse(JSON.stringify(s.salesmen.find((x) => x.rep === 'AUR'))));
    await page.click('.rv-pills .pill[data-scope=team]');
    assert.equal(await page.getAttribute('#rvWa', 'href'), 'https://wa.me/?text=' + encodeURIComponent(s.text).replace(/%20/g, '%20'), `${label2}: Share is the summary's own text`);
  }
  await page.click('.rv-seg button[data-period=this-week]');
  await page.waitForFunction(() => document.querySelector('.rv-seg button[data-period=this-week]').getAttribute('aria-pressed') === 'true' && document.querySelector('.rv-kpis'));

  // ---- Scope: Prev / Next through the salesmen ----
  await page.click('.rv-pills .pill[data-scope=North]');
  assert.equal(await page.textContent('#rvNext'), 'RIA ›');
  await page.click('#rvNext');
  assert.equal(await page.inputValue('#rvRep'), 'RIA');
  assert.equal(await page.textContent('#rvNext'), 'AUR ›');
  assert.equal(await page.isDisabled('#rvPrev'), true);
  await page.click('#rvNext');
  assert.equal(await page.textContent('#rvPrev'), '‹ RIA');
  await page.click('.rv-pills .pill[data-scope=team]');

  // ---- The scorecard: grouped by region, sortable ----
  const names = () => texts('#rvTable tbody tr td:first-child');
  assert.deepEqual(await names(), ['North', 'RIA', 'AUR', 'Center', 'SH', 'South', 'Team']);
  await page.click('#rvTable th[data-col=wonRs]');
  assert.deepEqual(await names(), ['North', 'AUR', 'RIA', 'Center', 'SH', 'South', 'Team'], 'biggest Won Rs. first inside each region; subtotals stay on top of their salesmen');
  await page.click('#rvTable th[data-col=wonRs]');
  assert.deepEqual(await names(), ['North', 'RIA', 'AUR', 'Center', 'SH', 'South', 'Team'], 'a second tap reverses');
  await page.click('#rvTable th[data-col=name]');
  assert.deepEqual(await names(), ['North', 'AUR', 'RIA', 'Center', 'SH', 'South', 'Team'], 'by name');
  assert.match(await page.textContent('#rvTable tr.rep[data-row=SH] td[data-col=snoozes]'), /^3 \/ 2$/, 'snoozes against real updates');
  assert.equal((await page.textContent('#rvTable tr.team td[data-col=zombies]')).trim(), '1');

  // ---- The drawer: a list; the page keeps its place ----
  await page.evaluate(() => scrollTo(0, 150));
  const y0 = await page.evaluate(() => scrollY);
  assert.ok(y0 > 100 && y0 < 200, 'the page is scrolled');
  await page.click('.rv-tile[data-kpi=won]');
  await page.waitForSelector('#rvDrawer.open');
  assert.equal(await page.evaluate(() => scrollY), y0, 'the left side did not move');
  assert.match(await page.textContent('#rvDTitle'), /^Team · Won$/);
  assert.ok(await page.locator('#rvDBody .rv-row').count() >= Number(await kpi('won')), 'every site won is listed');
  assert.match(await page.textContent('#rvDBody .rv-info'), /^\d+ sites?/);
  await shot('drawer-list');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#rvDrawer.open'));
  assert.equal(await page.evaluate(() => scrollY), y0);
  // a funnel step, a product, a lost reason, a scorecard cell
  await page.$eval('.rv-row[data-step=made]', (e) => e.click());
  assert.match(await page.textContent('#rvDTitle'), /New sites/);
  await page.click('#rvDClose');
  await page.$eval('.rv-row[data-product="Tile Adhesives"]', (e) => e.click());
  assert.match(await page.textContent('#rvDBody'), /Open quotes now/);
  assert.match(await page.textContent('#rvDBody'), /Orders with several products show under each\./);
  await page.click('#rvDClose');
  await page.$eval('.rv-row[data-reason="Price Too High"]', (e) => e.click());
  assert.match(await page.textContent('#rvDTitle'), /Lost · Price Too High/);
  assert.equal(await page.locator('#rvDBody .rv-row').count(), 1);
  await page.click('#rvDClose');
  await page.$eval('#rvTable tr.rep[data-row=SH] td[data-col=zombies]', (e) => e.click()); // a tap where it is: no scrolling to it
  assert.match(await page.textContent('#rvDTitle'), /^SH · Zombies$/);
  assert.match(await page.textContent('#rvDBody'), /Zombie Site/);
  // a site: facts, History (everyone's rows), the customer and its other sites and orders, Edit details
  await page.$eval('#rvDBody .rv-row', (e) => e.click());
  await page.waitForSelector('#rvTimeline .rv-tl');
  assert.match(await page.textContent('#rvDTitle'), /Zombie Site/);
  assert.match(await page.textContent('#rvDBody .rv-info'), /Pushed 3 times/);
  assert.ok(await page.locator('#rvDBody [data-act=edit]').count() === 1);
  assert.equal(await page.evaluate(() => scrollY), y0);
  await shot('drawer-site');
  await page.click('#rvDBack');
  assert.match(await page.textContent('#rvDTitle'), /Zombies/);
  await page.click('#rvDClose');
  // the browser's Back closes the drawer, then the Review
  await page.click('.rv-tile[data-kpi=lost]');
  await page.waitForSelector('#rvDrawer.open');
  await page.goBack();
  await page.waitForFunction(() => !document.querySelector('#rvDrawer.open'));
  assert.equal(await page.isVisible('#reviewView'), true, 'Back closed the drawer only');
  // Edit details from the drawer and back to it
  await page.$eval('#rvTable tr.rep[data-row=SH] td[data-col=zombies]', (e) => e.click()); // a tap where it is: no scrolling to it
  await page.click('#rvDBody .rv-row');
  await page.waitForSelector('#rvDBody [data-act=edit]');
  await page.click('#rvDBody [data-act=edit]');
  await page.waitForSelector('#aformView:not([hidden])');
  await page.fill('#aff-name', 'Zombie Site 2');
  await page.click('#aformSave');
  await page.waitForSelector('#reviewView:not([hidden])');
  await page.waitForSelector('#rvDrawer.open');
  assert.match(await page.textContent('#rvDTitle'), /Zombie Site 2/, 'the drawer is back, on the record as it is now');
  assert.equal(await page.evaluate(() => scrollY), y0, 'and the page where it was');
  await page.click('#rvDClose');
  await page.goBack().catch(() => {});
  await page.goto(`file://${file}`);
  await page.waitForFunction(() => window.fresh);
  assert.deepEqual(errors, [], `no page errors (${label})`);
  await page.close();
  console.log(`review check ok at ${label}`);
}

let browser;
(async () => {
  const shots = process.argv[2];
  if (shots) fs.mkdirSync(shots, { recursive: true });
  browser = await chromium.launch();
  await run(browser, { width: 1280, height: 800 }, shots);
  await run(browser, { width: 1440, height: 900 }, shots);
  await browser.close();
})().catch(async (e) => { console.error(e); if (browser) await browser.close(); process.exit(1); });
