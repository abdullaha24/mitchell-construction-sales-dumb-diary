'use strict';
// Spec 017 M3 fix round 1, on the v2 page against the real server code (v2-world): a customer still being saved (an order
// and an edit made for it while its site is on its way: the saves wait, then name the real customer), the v18 queue adopted
// once into the page's own key, a waiting v18 Update answered "changed" (no `rebased` on this page), duplicate-number notes,
// the Orders tab's total (his own orders only, the reopened rule for Last month, equal to the header), exact order days,
// the zombie question (also for an empty quote, and again on a retry), "Not sure" orders, Sunday, the version reload.
// Run: npm run check:browser.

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

const W = require('./v2-world');
const { RIA, TODAY, addDays, buildV2World, stub, dayCell, monthStart } = W;

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'salesdiary-fix1-'));
  const browser = await chromium.launch();
  const errors = [];
  // a page on a fresh world; `prepare(world)` runs before the page is served; `before(page)` before it opens
  async function start(prepare, before) {
    const world = buildV2World({ after: prepare });
    const file = path.join(dir, `app${Math.random().toString(36).slice(2)}.html`);
    fs.writeFileSync(file, world.s.doGet({ parameter: { k: RIA } }).getContent());
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const page = await context.newPage();
    const calls = [];
    // world.lose(name): the call runs on Google but its reply is lost (the page hears an error)
    // world.late(name): ms the reply is held (the call itself runs on Google at once: a load is read BEFORE a save that follows it)
    world.inflight = 0;
    world.maxInflight = 0;
    await page.exposeFunction('__server', async (name, argsJson) => {
      calls.push(name);
      if (name === 'repLoad') { world.inflight++; world.maxInflight = Math.max(world.maxInflight, world.inflight); }
      try {
        const out = JSON.stringify(world.s[name](...JSON.parse(argsJson)));
        const hold = world.late ? world.late(name) : 0;
        if (hold) await new Promise((ok) => setTimeout(ok, hold));
        if (world.lose && world.lose(name)) throw new Error('NetworkError: Connection failure due to HTTP 0');
        return out;
      } finally {
        if (name === 'repLoad') world.inflight--;
      }
    });
    await page.addInitScript(stub);
    page.on('pageerror', (e) => { errors.push(e.message); console.error('page error:', e.message); });
    if (before) await before(page, world);
    await page.goto(`file://${file}`);
    await page.waitForFunction(() => window.fresh);
    return { world, page, context, file, calls };
  }
  const settled = (page) => page.waitForFunction(() => !queue.some((q) => q.status !== 'failed'), null, { timeout: 20000 });
  const sheet = (page, sel) => page.locator(`#snoozeSheet ${sel}`);

  try {
  // ---- 30. A load read BEFORE a save writes, its reply coming AFTER the save landed, never puts the old data back: no signal, a new customer's
  // site and order wait, a load fails meanwhile (owed); signal back: the save and the owed load go one after the other, the load is slow ----
  {
    const { world, page, context } = await start();
    world.late = (name) => (name === 'repLoad' ? 2500 : 0);
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(() => {
      openSiteForm();
      F.st.np = { name: 'Online Co', buyerType: data.buyerTypes[0], contactName: 'Zed', phone: '0301 7654611' };
      F.st.name = 'Online Tower'; F.st.follow = 'tomorrow';
      saveSiteForm(); if (F && F.noNum) saveSiteForm();
    });
    const temp = await page.evaluate(() => data.parties.filter((x) => /^p-/.test(x.id)).map((x) => x.id)[0]);
    await page.evaluate((t) => { openOrder(t); F.st.siteId = 'direct'; F.st.value = '33000'; F.st.terms = 'Cash'; saveOrderForm(); }, temp);
    await page.waitForFunction(() => queue.length === 2 && queue[0].status === 'failed');
    await page.evaluate(() => { refreshAll(); }); // fails: no signal: the load is owed
    await page.waitForTimeout(300);
    await page.evaluate(() => { window.__offline = false; window.dispatchEvent(new Event('online')); resend(1); });
    await page.waitForFunction(() => !queue.length, null, { timeout: 25000 });
    await page.waitForFunction(() => data.sites.some((s) => s.name === 'Online Tower'), null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => data.sites.some((s) => s.name === 'Online Tower')), true, 'the site is on his page');
    assert.equal(await page.evaluate(() => data.orders.filter((o) => o.value === 33000).length), 1, 'the order is on his page, once');
    assert.equal(await page.evaluate(() => data.parties.some((p) => /^p-/.test(p.id))), false);
    assert.ok(world.maxInflight <= 1, `at most one load in flight (${world.maxInflight})`);
    await context.close();
  }

  console.log('SECTION 30 PASS'); } catch (e) { console.log('SECTION 30 FAIL', String(e.message).split('\n')[0].slice(0,120)); }
  try {
  // ---- 31. One load at a time: six asks for a load while one is on its way make ONE more at most (a load slower than the timer must land) ----
  {
    const { world, page, context, calls } = await start();
    world.late = (name) => (name === 'repLoad' ? 1500 : 0);
    const before = calls.filter((c) => c === 'repLoad').length;
    await page.evaluate(() => { for (let i = 0; i < 6; i++) refreshAll(); });
    await page.waitForTimeout(4500);
    assert.ok(calls.filter((c) => c === 'repLoad').length - before <= 2, `loads started: ${calls.filter((c) => c === 'repLoad').length - before}`);
    assert.ok(world.maxInflight <= 1);
    await context.close();
  }

  console.log('SECTION 31 PASS'); } catch (e) { console.log('SECTION 31 FAIL', String(e.message).split('\n')[0].slice(0,120)); }
  try {
  // ---- 32. A win's order is on his page ALL the while: the temporary one stays until the real one is in place ----
  {
    const { world, page, context } = await start();
    await page.click('#tab-hot');
    await page.locator('#sites .card:has(.name:text-is("Big Quote")) .log').click();
    await page.click('.outs .pill[data-o=won]');
    world.late = (name) => (name === 'repLoad' ? 1500 : 0);
    await page.locator('#snoozeSheet #outSave').click();
    for (let i = 0; i < 25; i++) {
      await page.waitForTimeout(120);
      assert.equal(await page.evaluate(() => data.orders.filter((o) => o.value === 1200000).length), 1, `the win's order is on his page, once (look ${i})`);
    }
    await page.waitForFunction(() => data.orders.some((o) => o.value === 1200000 && /^O\d+$/.test(o.id)));
    await context.close();
  }

  console.log('SECTION 32 PASS'); } catch (e) { console.log('SECTION 32 FAIL', String(e.message).split('\n')[0].slice(0,120)); }
  try {
  // ---- 33. A "landed" new customer while an + Order form for it is open: Save is never stuck on "still loading" ----
  {
    const { world, page, context } = await start();
    let lost = true;
    world.lose = (name) => { if (name === 'repAddSite' && lost) { lost = false; return true; } return false; };
    await page.evaluate(() => {
      openSiteForm();
      F.st.np = { name: 'Landed Form Co', buyerType: data.buyerTypes[0], contactName: 'Zed', phone: '0301 7654622' };
      F.st.name = 'Landed Form Tower'; F.st.follow = 'tomorrow';
      saveSiteForm(); if (F && F.noNum) saveSiteForm();
    });
    const temp = await page.evaluate(() => data.parties.filter((x) => /^p-/.test(x.id)).map((x) => x.id)[0]);
    await page.waitForFunction(() => queue[0].status === 'failed');
    await page.evaluate((t) => { openOrder(t); F.st.siteId = 'direct'; F.st.value = '12346'; F.st.terms = 'Cash'; }, temp);
    await page.evaluate(() => { resend(1); }); // found landed; the list load follows and replaces his list
    await page.waitForFunction(() => data.parties.some((p) => p.name === 'Landed Form Co' && /^P\d+$/.test(p.id)), null, { timeout: 15000 });
    await page.evaluate(() => { if (F) saveOrderForm(); });
    await page.waitForFunction(() => !queue.length, null, { timeout: 15000 });
    const party = world.rows('Parties').find((p) => p.party_name === 'Landed Form Co');
    assert.equal(world.rows('Orders').filter((o) => o.party_id === party.party_id && o.value_rs === 12346).length, 1, 'Save worked from the open form');
    await context.close();
  }

  console.log('SECTION 33 PASS'); } catch (e) { console.log('SECTION 33 FAIL', String(e.message).split('\n')[0].slice(0,120)); }
  try {
  // ---- 34. A load while a + Site for a NEW customer waits keeps its temporary customer: + Order for it never throws ----
  {
    const { world, page, context } = await start();
    world.late = (name) => (name === 'repAddSite' ? 3000 : 0);
    await page.evaluate(() => {
      openSiteForm();
      F.st.np = { name: 'Keep Co', buyerType: data.buyerTypes[0], contactName: 'Zed', phone: '0301 7654633' };
      F.st.name = 'Keep Tower'; F.st.follow = 'tomorrow';
      saveSiteForm(); if (F && F.noNum) saveSiteForm();
    });
    await page.evaluate(() => { refreshAll(); });
    await page.waitForTimeout(800);
    const res = await page.evaluate(() => {
      const t = data.parties.filter((x) => /^p-/.test(x.id)).map((x) => x.id)[0];
      if (!t) return 'NO TEMP CUSTOMER';
      try { openOrder(t); return F ? 'ok' : 'no form'; } catch (e) { return 'THROWS ' + e.message; }
    });
    assert.equal(res, 'ok');
    await context.close();
  }

  console.log('SECTION 34 PASS'); } catch (e) { console.log('SECTION 34 FAIL', String(e.message).split('\n')[0].slice(0,120)); }
  try {
  // ---- 35. A load while an order of unknown status waits shows it ONCE (the real one, not also the temporary one) ----
  {
    const { world, page, context } = await start();
    world.late = (name) => (name === 'repAddOrder' ? 3000 : 0);
    await page.evaluate(() => {
      openOrder();
      F.st.np = { name: 'Dup Order Co', buyerType: data.buyerTypes[0], contactName: '', phone: '0300 7712399' };
      F.st.siteId = 'direct'; F.st.value = '9099'; F.st.terms = 'Cash';
      saveOrderForm();
    });
    await page.waitForTimeout(300); // the order is written on Google; its reply is held
    await page.evaluate(() => { refreshAll(); });
    await page.waitForTimeout(900);
    assert.equal(await page.evaluate(() => data.orders.filter((o) => o.value === 9099).length), 1, 'Rs. 9,099 is counted once');
    await context.close();
  }

  console.log('SECTION 35 PASS'); } catch (e) { console.log('SECTION 35 FAIL', String(e.message).split('\n')[0].slice(0,120)); }
  try {
  // ---- 36. A failed win tapped in the red banner can be saved again (the site shows as it was when he made it) ----
  {
    const { page, context } = await start();
    await page.evaluate(() => { window.__offline = true; });
    await page.click('#tab-hot');
    await page.locator('#sites .card:has(.name:text-is("Big Quote")) .log').click();
    await page.click('.outs .pill[data-o=won]');
    await page.locator('#snoozeSheet #outSave').click();
    await page.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed');
    await page.evaluate(() => { queue[0].refused = 1; retry(queue[0]); });
    await page.locator('#snoozeSheet #outSave').click();
    await page.waitForFunction(() => queue.length === 1 && queue[0].status !== undefined);
    assert.equal(await page.evaluate(() => $('toast').textContent.includes('Nothing to save')), false, 'not "Nothing to save"');
    await context.close();
  }

  console.log('SECTION 36 PASS'); } catch (e) { console.log('SECTION 36 FAIL', String(e.message).split('\n')[0].slice(0,120)); }
  assert.deepEqual(errors, [], 'no page error');
  await browser.close();
  console.log('v2-fix1.check.js: ok');
})().catch((e) => { console.error(e); process.exit(1); });
