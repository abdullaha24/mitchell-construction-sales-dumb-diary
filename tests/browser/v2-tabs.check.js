'use strict';
// Spec 017 M3 fix round 3 (#2): a REAL v18 page (the built RepPage on a v17 sheet) and a v2 page open together on one phone
// (same storage), the v18 tab holding a waiting save: they never write phone storage in a loop (the v18 tab writes its queue
// back whenever it differs; the v2 page adopts it ONCE). Counts the storage events seen in 2 s. Run: npm run check:browser.
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { console.log('SKIPPED: Playwright is not installed here.'); process.exit(0); }
const W = require('./v2-world');
const base = require('./easier-world');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-tabs-'));
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const w1 = base.buildWorld();
  const f1 = path.join(dir, 'v18.html');
  fs.writeFileSync(f1, w1.s.doGet({ parameter: { k: base.RIA } }).getContent());
  const w2 = W.buildV2World();
  const f2 = path.join(dir, 'v2.html');
  fs.writeFileSync(f2, w2.s.doGet({ parameter: { k: base.RIA } }).getContent());
  const errors = [];
  async function open(file, world, offline) {
    const page = await context.newPage();
    await page.exposeFunction('__server', (name, a) => JSON.stringify(world.s[name](...JSON.parse(a))));
    await page.addInitScript(base.stub);
    await page.addInitScript(() => { window.__ev = 0; addEventListener('storage', () => { window.__ev++; }); });
    if (offline) await page.addInitScript(() => { window.__offline = true; });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`file://${file}`);
    return page;
  }
  const p1 = await open(f1, w1, false);
  await p1.waitForFunction(() => window.fresh);
  assert.equal(await p1.evaluate(() => typeof APP_VERSION === 'undefined' ? '18' : APP_VERSION), '18', 'the real v18 page');
  await p1.evaluate(() => { window.__offline = true; });
  await p1.evaluate(() => {
    const s = data.sites.find((x) => x.name === 'Due Today');
    queue.push({ id: 'snz00000000000001', fn: 'repSnoozeSite', siteId: s.id, input: { followUp: 'tomorrow', saveId: 'snz00000000000001' }, card: Object.assign({}, s),
      state: { followUp: 'tomorrow' }, carries: [], status: 'failed', failed: 1, refused: 0, message: 'Not saved: no signal.', v: 2, at: Date.now() });
    saveQueue();
  });
  await p1.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed');
  const p2 = await open(f2, w2, true);
  await p2.waitForFunction(() => queue.length === 1);
  await p2.waitForTimeout(500);
  const a = [await p1.evaluate(() => window.__ev), await p2.evaluate(() => window.__ev)];
  await p2.waitForTimeout(2000);
  const b = [await p1.evaluate(() => window.__ev), await p2.evaluate(() => window.__ev)];
  assert.ok(b[0] - a[0] <= 10 && b[1] - a[1] <= 10, `storage events in 2 s: v18 tab ${b[0] - a[0]}, v2 tab ${b[1] - a[1]} (a loop writes thousands)`);
  assert.deepEqual(errors, []);
  await browser.close();
  console.log('v2-tabs.check.js: ok');
})().catch((e) => { console.error(e); process.exit(1); });
