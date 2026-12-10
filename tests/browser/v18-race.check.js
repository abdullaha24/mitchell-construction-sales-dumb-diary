'use strict';
// Spec 017 M3 fix round 7 (PRINCIPLE): the LIVE v18 salesman's page behaves as it always did. No signal: he taps Met on a card (it waits)
// and a list load fails meanwhile; signal back ('online'): the save is sent and the load a v2 page would owe is NOT started by the
// v18 page, so a load read on Google before the save wrote can never put the old follow-up back. Run: npm run check:browser.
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
const W = require('./easier-world');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v18race-'));
  const browser = await chromium.launch();
  const world = W.buildWorld();
  const file = path.join(dir, 'a.html');
  fs.writeFileSync(file, world.s.doGet({ parameter: { k: W.RIA } }).getContent());
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const calls = [];
  await page.exposeFunction('__server', (n, a) => { calls.push(n); return JSON.stringify(world.s[n](...JSON.parse(a))); });
  await page.addInitScript(W.stub);
  await page.addInitScript(() => { window.__timing = { slow: 400, giveUp: 1500, resend: 60000, wait: 150 }; });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`file://${file}`);
  await page.waitForFunction(() => window.fresh);
  assert.equal(await page.evaluate(() => (typeof APP_VERSION === 'undefined' ? '18' : APP_VERSION)), '18', 'the real v18 page');
  await page.evaluate(() => {
    const run = window.__server;
    window.__late = 0;
    // (the load is read on Google at once; its reply comes late)
    window.__server = async (n, a) => {
      const r = await run(n, a);
      if (n === 'repLoad' && window.__late) await new Promise((ok) => setTimeout(ok, window.__late));
      return r;
    };
    window.__offline = true;
  });
  const before = await page.evaluate(() => data.sites.map((s) => [s.id, s.followUp]));
  await (await page.$$('#sites .card .quick .met'))[0].click();
  await page.evaluate(() => refreshAll()); // fails: no signal
  await page.waitForTimeout(1500);
  const loadsBefore = calls.filter((c) => c === 'repLoad').length;
  await page.evaluate(() => {
    window.__offline = false;
    window.__late = 2500;
    window.dispatchEvent(new Event('online'));
  });
  await page.waitForTimeout(4500);
  const sheet = JSON.parse(JSON.stringify(world.s.repLoad(W.RIA))).sites.map((s) => [s.id, s.followUp]);
  const now = await page.evaluate(() => data.sites.map((s) => [s.id, s.followUp]));
  assert.notDeepEqual(sheet, before, 'the Met moved a follow-up on the sheet');
  assert.deepEqual(now, sheet, 'his card keeps the new follow-up: nothing put the old one back');
  assert.equal(calls.filter((c) => c === 'repLoad').length, loadsBefore, 'the v18 page starts no load of its own after "online"');
  assert.deepEqual(errors, []);
  await browser.close();
  console.log('v18-race.check.js: ok');
})().catch((e) => { console.error(e); process.exit(1); });
