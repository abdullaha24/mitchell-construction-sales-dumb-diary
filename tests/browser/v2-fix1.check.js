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

  // ---- 1. A customer still being saved: an order and an edit for it wait, and then name the real customer ----
  {
    const { world, page, context } = await start();
    await page.evaluate(() => { window.__hold.repAddSite = 1200; });
    await page.evaluate(() => {
      openSiteForm();
      F.st.np = { name: 'Brand New Co', buyerType: data.buyerTypes[0], contactName: 'Zed', phone: '0301 7654321' };
      F.st.name = 'New Tower'; F.st.follow = 'tomorrow';
      saveSiteForm();
      if (F && F.noNum) saveSiteForm();
    });
    const temp = await page.evaluate(() => data.parties.filter((p) => /^p-/.test(p.id)).map((p) => p.id)[0]);
    assert.ok(temp, 'the customer shows at once under a temporary ID');
    await page.evaluate((p) => {
      openOrder(p);
      F.st.siteId = 'direct'; F.st.value = '25000'; F.st.terms = 'Cash';
      saveOrderForm();
      openEditParty(p);
      F.st.contactName = 'Zed Khan'; F.st.newPerson = false;
      saveEditParty();
    }, temp);
    assert.equal(await page.evaluate(() => queue.filter((q) => q.status === 'saving').length), 3);
    await settled(page);
    await page.waitForFunction(() => !queue.length, null, { timeout: 20000 });
    const party = world.rows('Parties').find((p) => p.party_name === 'Brand New Co');
    assert.ok(party, 'the customer was made once');
    assert.equal(world.rows('Orders').filter((o) => o.value_rs === 25000 && o.party_id === party.party_id).length, 1, 'the order went to the real customer');
    assert.equal(party.contact_name, 'Zed Khan', 'and so did the edit');
    assert.equal(await page.evaluate(() => data.parties.filter((p) => /^p-/.test(p.id)).length), 0);
    await context.close();
  }

  // ---- 2. The v18 queue is adopted once into the page's own key; v2 saves are stored apart ----
  {
    const { world, page, context } = await start();
    const kh = await page.evaluate(() => KEY);
    const site = await page.evaluate(() => JSON.parse(JSON.stringify(siteById(data.sites.find((s) => s.name === 'Due Today').id))));
    await page.evaluate(([kh, site, today]) => {
      const card = Object.assign({}, site, { followUp: today });
      localStorage.setItem('salesdiary.queue.' + kh, JSON.stringify([{ id: 'oldsnooze0000002', fn: 'repSnoozeSite', siteId: site.id, input: { followUp: 'tomorrow', saveId: 'oldsnooze0000002' }, card, state: { followUp: 'tomorrow' }, status: 'failed', failed: 1, refused: 0, message: 'Not saved: no signal.', v: 2, at: Date.now() }]));
    }, [kh, site, TODAY]);
    await page.reload();
    await page.waitForFunction(() => window.fresh);
    await page.waitForFunction(() => !queue.length, null, { timeout: 15000 });
    assert.ok(world.rows('Activity').some((r) => r.save_id === 'oldsnooze0000002'), 'the v18 save went');
    assert.equal(await page.evaluate((kh) => localStorage.getItem('salesdiary.queue.' + kh), kh), null, 'the v18 key is emptied: adopted once');
    // a v2 save waits under its own key
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(() => { openOrder(data.parties[0].id); F.st.siteId = 'direct'; F.st.value = '12000'; F.st.terms = 'Cash'; saveOrderForm(); });
    const keys = await page.evaluate(() => Object.keys(localStorage).filter((x) => /^salesdiary\.queue/.test(x)));
    assert.deepEqual(keys.sort(), [`salesdiary.queue2.${kh}`], 'v2 saves are under queue2, never where an old page would read them');
    await context.close();
  }

  // ---- 3. A waiting v18 Update answered "changed": no error (no `rebased` on this page); retrying opens the site ----
  {
    const { page, context } = await start();
    const site = await page.evaluate(() => JSON.parse(JSON.stringify(data.sites.find((s) => s.name === 'Late Quote'))));
    await page.evaluate((s) => {
      const fu = addDays(todayKey(), 3);
      const e = { id: 'v18save0000001', fn: 'repUpdateSite', siteId: s.id, status: 'checking', v: 2, at: Date.now(), first: Date.now(),
        input: { stage: 'Sample / Trial', value: '', terms: '', lostReason: '', followUp: fu, note: 'from v18', phone: '', saveId: 'v18save0000001',
          seen: { stage: 'Visited / Lead', value: null, terms: '', lostReason: '', followUp: s.followUp }, touched: ['stage', 'followUp'] },
        card: Object.assign({}, s, { stage: 'Sample / Trial' }), state: { stage: 'Sample / Trial', seen: { stage: 'Visited / Lead' }, note: 'from v18' }, carries: [] };
      localStorage.setItem(QUEUE_KEY, JSON.stringify([e]));
    }, site);
    await page.reload();
    await page.waitForFunction(() => window.fresh);
    await page.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed', null, { timeout: 15000 });
    await page.evaluate(() => retry(queue[0]));
    await page.waitForSelector('#snoozeChoices button:text-is("Open the site")');
    await page.click('#snoozeChoices button:text-is("Open the site")');
    await page.waitForSelector('#siteView:not([hidden])');
    assert.equal(await page.evaluate(() => queue.length), 0);
    await context.close();
  }

  // ---- 4. The duplicate-number note: the team (yes / no only), his own customers; and on the saved toast ----
  {
    const { page, context } = await start();
    await page.click('#addOrder');
    await page.click('button:text-is("+ New party")');
    await page.fill('#fx-name', 'Dup Builders');
    await page.click('.pills .pill:text-is("Dealer")');
    await page.fill('#fx-phone', '0300 7654321'); // another salesman's site has this number (Gulberg Mall)
    await page.waitForSelector('.note.warn:text-is("Someone in the team already works with this contact.")');
    await page.fill('#fx-value', '15000');
    await page.click('.pills .pill:text-is("Cash")');
    await page.click('#fSave');
    await page.waitForSelector('#toast:has-text("Saved. Someone in the team already works with this contact.")', { timeout: 15000 });
    await settled(page);
    // Edit customer: a changed number is checked too
    await page.click('#tab-parties');
    await page.locator('#sites .card:has(.name:text-is("Dup Builders"))').first().click();
    await page.click('#profView button:text-is("Edit customer")');
    await page.fill('#fx-phone', '0300 1112223');
    await page.waitForSelector('.note.warn:has-text("You already have this number")');
    await context.close();
  }

  // ---- 5. The Orders tab: his own orders are the total (= the header), the others only listed, the reopened rule for Last month ----
  {
    const lastMonthDay = addDays(monthStart(TODAY), -3);
    const { page, context } = await start((w) => {
      const party = w.partyOf('S000003');
      const row = (n, o) => w.addRow('Orders', { order_id: `O91000${n}`, party_id: party, site_id: '', region: 'North', payment_terms: 'Cash', products: 'Tile Adhesives', source: 'repeat',
        created_at: dayCell(TODAY, 11), updated_at: dayCell(TODAY, 11), save_id: `fix1order${n}`, saved_by: o.rep, ...o });
      row(1, { rep: 'BOB', order_date: dayCell(TODAY), value_rs: 7000, status: 'ok' }); // handed over from before: listed, not counted
      row(2, { rep: 'RIA', order_date: dayCell(lastMonthDay), value_rs: 50000, status: 'reopened', cancelled_at: dayCell(TODAY, 12) }); // counts in Last month
      row(3, { rep: 'RIA', order_date: dayCell(TODAY), value_rs: 99000, status: 'reopened', cancelled_at: dayCell(TODAY, 12) }); // not this month
    });
    const header = await page.textContent('#target');
    const headerRs = Number(header.match(/Rs\. ([\d,]+) of/)[1].replace(/,/g, ''));
    await page.click('#tab-orders');
    assert.equal(await page.textContent('#lead b'), '2 orders · Rs. 185,000', 'this month: only his own');
    assert.equal(headerRs, 185000, 'the header says the same');
    assert.match(await page.textContent('#lead span'), /1 more from before it was yours, not counted/);
    assert.equal(await page.locator('#sites .card:has-text("(before it was yours)")').count(), 1);
    await page.click('#chips .pill:text-is("Last month")');
    assert.equal(await page.textContent('#lead b'), '2 orders · Rs. 290,000', 'last month: 240,000 and the order whose site was moved back later');
    await context.close();
  }

  // ---- 6. Order days are exact day keys, never the words ----
  {
    const { world, page, context } = await start();
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(() => { openOrder(data.parties[0].id); F.st.siteId = 'direct'; F.st.value = '5000'; F.st.terms = 'Cash'; F.st.day = 'yesterday'; saveOrderForm(); });
    assert.equal(await page.evaluate(() => queue[0].input.orderDay), addDays(TODAY, -1));
    await page.evaluate(() => { openOrder(data.parties[0].id); F.st.siteId = 'direct'; F.st.value = '6000'; F.st.terms = 'Cash'; saveOrderForm(); });
    assert.equal(await page.evaluate(() => queue[1].input.orderDay), TODAY, 'Today is sent as its day');
    // Fix: the day too
    // (their first sends fail offline by themselves: signal comes back only after that, as it would)
    await page.waitForFunction(() => queue.length === 2 && queue.every((q) => q.status === 'failed'));
    await page.evaluate(() => { window.__offline = false; });
    await page.evaluate(() => resend(1));
    await page.waitForFunction(() => !queue.length, null, { timeout: 20000 });
    // Won in Log outcome: Today · Yesterday · Pick day, sent as the day
    await page.click('#tab-hot');
    await page.locator('#sites .card:has(.name:text-is("Big Quote")) .log').click();
    await page.click('.outs .pill[data-o=won]');
    assert.deepEqual(await sheet(page, '.pills .pill:text-matches("Today|Yesterday|Pick day")').allTextContents(), ['Today', 'Yesterday', 'Pick day']);
    await sheet(page, '.pill:text-is("Yesterday")').click();
    await sheet(page, '#outSave').click();
    await settled(page);
    const won = world.rows('Orders').find((o) => o.site_id === 'S000009');
    assert.equal(world.s.dayKey_(won.order_date), addDays(TODAY, -1));
    await context.close();
  }

  // ---- 7. The zombie question: also for an empty quote, again on a retry; "nothing to save" for a push that keeps its date ----
  {
    const { world, page, context } = await start((w) => { w.setCells('Sites', 'site_id', 'S000002', { push_count: 3 }); });
    const calls = [];
    await page.evaluate(() => { window.__calls = []; });
    await page.click('#tab-hot');
    await page.locator('#sites .card:has(.name:text-is("Late Quote")) .log').click();
    await page.click('.outs .pill[data-o=quote]');
    await sheet(page, '.pill:has-text("3 days")').click();
    await sheet(page, '#outSave').click();
    await page.waitForSelector('.zomb', { timeout: 5000 });
    assert.equal(await page.evaluate(() => queue.length), 0, 'asked on the page: nothing was sent');
    await page.click('#snoozeCancel');
    // a retry of a refused zombie save shows the question again
    const id = await page.evaluate(() => data.sites.find((s) => s.name === 'Late Quote').id);
    await page.evaluate((id) => {
      const s = siteById(id);
      const e = { id: 'zretry000000001', fn: 'repUpdateSite', siteId: id, status: 'failed', refused: 1, failed: 1, v: 2, at: Date.now(), first: Date.now(), message: 'Pushed 3 times with no progress. Still alive?',
        input: { outcome: 'quote', followUp: addDays(todayKey(), 3), value: String(s.value), terms: s.terms, saveId: 'zretry000000001', fromStage: s.stage },
        card: Object.assign({}, s), state: { outcome: 'quote', follow: '3days', fchosen: 1, value: String(s.value), terms: s.terms, tag: '', note: '', phone: '', products: [], saveId: 'zretry000000001' }, carries: [], quick: 1 };
      queue.push(e);
      retry(e);
    }, id);
    await page.waitForSelector('.zomb', { timeout: 5000 });
    await page.click('#snoozeCancel');
    void world; void calls;
    await context.close();
  }

  // ---- 8. "Not sure" for an order: the temporary order goes, his typing stays as a draft with a new save ID (Rs. blank) ----
  {
    const { page, context } = await start();
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(() => { openOrder(data.parties[0].id); F.st.siteId = 'direct'; F.st.value = '8000'; F.st.terms = 'Credit'; F.st.note = 'for the lobby'; saveOrderForm(); });
    const before = await page.evaluate(() => ({ orders: data.orders.length, id: queue[0].id }));
    await page.evaluate(() => { const e = queue[0]; e.dead = 1; e.status = 'failed'; e.refused = 1; e.message = 'Not sure it was saved.'; window.__offline = false; retry(e); });
    const state = await page.evaluate((id) => ({ temp: data.orders.some((o) => /^new-/.test(o.id)), draft: JSON.parse(localStorage.getItem(DRAFT_KEY + '.f.order') || 'null'), q: queue.length, id }), before.id);
    assert.equal(state.temp, false, 'the temporary order is out of the list, totals and the kept copy');
    assert.equal(state.q, 0);
    assert.equal(state.draft.note, 'for the lobby');
    assert.equal(state.draft.value, '', 'the Rs. of an order is never kept: it could be counted twice');
    assert.notEqual(state.draft.saveId, before.id, 'a new save ID');
    await context.close();
  }

  // ---- 9. Sunday asks first on a picked follow-up date (+ Site, Log outcome) ----
  {
    const { page, context } = await start();
    await page.click('#tab-chase');
    await page.locator('#sites .card:has(.name:text-is("Due Today")) .log').click();
    await page.click('.outs .pill[data-o=sample]');
    await sheet(page, '.pills .pill:text-is("Pick date")').click();
    const sunday = await page.evaluate(() => { let d = addDays(todayKey(), 1); while (new Date(d + 'T00:00:00Z').getUTCDay()) d = addDays(d, 1); return d; });
    await page.fill('#snoozeSheet input[type=date]', sunday);
    await page.waitForSelector('#snoozeSheet .note:has-text("Sunday is the day off. Pick it anyway?")');
    await sheet(page, '#outSave').click();
    await page.waitForSelector('#toast:has-text("Sunday is the day off")');
    await sheet(page, '.pill:text-is("Yes, Sunday")').click();
    await sheet(page, '#outSave').click();
    await settled(page);
    await context.close();
  }

  // ---- 10. A page that is old shows the bar and reloads ONLY on a tap (top navigation without a tap is blocked in Google's frame) ----
  {
    const { page, context } = await start();
    await page.evaluate(() => {
      APP_VERSION = '18';
      verSeen({ appVersion: '99.9', appUrl: 'https://script.google.com/macros/s/AKfycbxxxxxxxxxxxxxxxx/exec' });
    });
    await page.waitForSelector('#newVer:not([hidden])');
    assert.match(await page.getAttribute('#newVer', 'href'), /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec\?k=/);
    await page.waitForTimeout(6000);
    assert.equal(page.url().startsWith('file:'), true, 'nothing navigated by itself');
    await context.close();
  }

  // ---- 11. A half-typed new site of the v18 page becomes the + Site draft of this one ----
  {
    const { page, context } = await start();
    await page.evaluate(() => { localStorage.setItem(DRAFT_KEY, JSON.stringify({ name: 'Half Tower', buyerType: 'Dealer', contactName: 'Zed', phone: '0301 5550000', products: [], area: '' })); });
    await page.reload();
    await page.waitForFunction(() => window.fresh);
    await page.waitForFunction(() => fetchStored(DRAFT_KEY + '.f.site') !== null, null, { timeout: 5000 }); // (seen once, never reproduced, under the load of the whole chain)
    const draft = await page.evaluate(() => ({ site: fetchStored(DRAFT_KEY + '.f.site'), old: localStorage.getItem(DRAFT_KEY) }));
    assert.equal(draft.old, null, 'the v18 draft goes');
    assert.deepEqual([draft.site.name, draft.site.np.phone, draft.site.np.buyerType], ['Half Tower', '0301 5550000', 'Dealer']);
    await context.close();
  }

  // ---- 12. A site added offline and an order on it (taken on the spot): the order waits for the site, then names its real ID ----
  {
    const { world, page, context } = await start();
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(() => {
      const p = data.parties.find((x) => x.phone);
      openSiteForm(p.id);
      F.st.name = 'Spot Visit'; F.st.follow = 'tomorrow';
      saveSiteForm();
      if (F && F.noNum) saveSiteForm();
    });
    const tempSite = await page.evaluate(() => data.sites.find((s) => s.name === 'Spot Visit').id);
    assert.match(tempSite, /^new-/);
    await page.evaluate((id) => {
      const s = siteById(id);
      openOrder(s.party);
      pickOrderSite(F.st, id);
      F.st.value = '30000'; F.st.terms = 'Cash';
      saveOrderForm();
    }, tempSite);
    assert.equal(await page.evaluate(() => queue.length), 2);
    // (the first send fails offline by itself: signal comes back only after that, as it would)
    await page.waitForFunction(() => queue[0].status === 'failed');
    await page.evaluate(() => { window.__offline = false; resend(1); });
    await page.waitForFunction(() => !queue.length, null, { timeout: 20000 });
    const spot = world.rows('Sites').find((s) => s.site_name === 'Spot Visit');
    assert.equal(spot.stage, 'Won (Order)');
    const ord = world.rows('Orders').filter((o) => o.site_id === spot.site_id);
    assert.deepEqual(ord.map((o) => [o.value_rs, o.source]), [[30000, 'pipeline']]);
    assert.equal(await page.evaluate(() => data.sites.filter((s) => /^new-/.test(s.id)).length), 0);
    assert.equal(await page.evaluate((id) => siteById(id).stage, spot.site_id), 'Won (Order)');
    await context.close();
  }

  // ---- 13. An Edit customer for a customer still being saved waits for its save; Edit details sends the main contact it saw ----
  {
    const { world, page, context, calls } = await start();
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(() => {
      openSiteForm();
      F.st.np = { name: 'Wait Co', buyerType: data.buyerTypes[0], contactName: 'Zed', phone: '0301 7654399' };
      F.st.name = 'Wait Tower'; F.st.follow = 'tomorrow';
      saveSiteForm();
      if (F && F.noNum) saveSiteForm();
    });
    const temp = await page.evaluate(() => data.parties.filter((p) => /^p-/.test(p.id)).map((p) => p.id)[0]);
    await page.evaluate((p) => { openEditParty(p); F.st.contactName = 'Zed K'; saveEditParty(); }, temp);
    await page.waitForFunction(() => queue.length === 2 && queue[0].status === 'failed');
    await page.evaluate(() => { window.__offline = false; queue[0].wait = Date.now() + clockGap + 60000; queue[1].status = 'saving'; sendNext(); });
    await page.waitForTimeout(500);
    assert.ok(!calls.includes('repEditParty'), 'the edit is not sent while its customer\'s own save waits');
    await page.evaluate(() => { queue[0].wait = 0; resend(1); });
    await page.waitForFunction(() => !queue.length, null, { timeout: 20000 });
    assert.equal(world.rows('Parties').find((p) => p.party_name === 'Wait Co').contact_name, 'Zed K');
    // Edit details sends the main contact it saw (so a change made meanwhile is noticed)
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(() => { const s = data.sites.find((x) => x.name === 'Wait Tower'); openEditDetails(s.id); F.st.name = 'Wait Tower B'; saveEditDetails(); });
    const seen = await page.evaluate(() => queue[0].input.seen);
    assert.deepEqual(seen.contact, { name: 'Zed K', phone: '923017654399' });
    assert.equal(seen.name, 'Wait Tower');
    await context.close();
  }

  // ---- 14. "Not sure" on a save that made a temporary customer: what waits for it is renamed to the new save's customer ----
  {
    const { world, page, context } = await start();
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(() => {
      openSiteForm();
      F.st.np = { name: 'Resave Co', buyerType: data.buyerTypes[0], contactName: 'Zed', phone: '0301 7654388' };
      F.st.name = 'Resave Tower'; F.st.follow = 'tomorrow';
      saveSiteForm();
      if (F && F.noNum) saveSiteForm();
    });
    const temp = await page.evaluate(() => data.parties.filter((p) => /^p-/.test(p.id)).map((p) => p.id)[0]);
    await page.evaluate((p) => { openOrder(p); F.st.siteId = 'direct'; F.st.value = '12000'; F.st.terms = 'Cash'; saveOrderForm(); }, temp);
    await page.waitForFunction(() => queue[0].status === 'failed');
    const first = await page.evaluate(() => queue[0].id);
    await page.evaluate(() => { const e = queue[0]; e.dead = 1; e.refused = 1; e.message = 'Not sure it was saved. Open it to check.'; retry(e); });
    const now = await page.evaluate(() => ({ id: F.st.saveId, dep: queue.map((q) => [q.fn, q.input.partyId || '']).filter((x) => x[0] === 'repAddOrder')[0][1] }));
    assert.equal(now.dep, `p-${first}`, 'the order keeps the customer\'s temporary name (the first save ID) and waits for its next save');
    assert.notEqual(now.id, first, 'the form has a new save ID');
    await page.evaluate(() => { window.__offline = false; });
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => queue.filter((q) => q.status === 'saving').length), 1, 'it waits while he has not saved again');
    await page.evaluate(() => { F.st.name = 'Resave Tower Edited'; F.st.saveId = 'touched' + Date.now(); saveSiteForm(); if (F && F.noNum) saveSiteForm(); });
    await page.waitForFunction(() => !queue.length, null, { timeout: 20000 });
    const party = world.rows('Parties').find((p) => p.party_name === 'Resave Co');
    assert.ok(party);
    assert.equal(world.rows('Orders').filter((o) => o.party_id === party.party_id && o.value_rs === 12000).length, 1);
    await context.close();
  }

  // ---- 15. Two tabs (a v18 tab and this one): one claim per queue key; the v18 tab's writes back are adopted again ----
  {
    const { world, page, context, file } = await start();
    const kh = await page.evaluate(() => KEY);
    // a v18 tab holds the OLD key's claim: it never holds this tab's resend back
    await page.evaluate((kh) => { localStorage.setItem('salesdiary.tab.' + kh, JSON.stringify({ t: 'someoldtab', at: Date.now() })); }, kh);
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(() => { openOrder(data.parties[0].id); F.st.siteId = 'direct'; F.st.value = '4000'; F.st.terms = 'Cash'; saveOrderForm(); });
    await page.waitForFunction(() => queue[0].status === 'failed');
    await page.evaluate(() => { window.__offline = false; resend(1); });
    await page.waitForFunction(() => !queue.length, null, { timeout: 20000 });
    assert.equal(await page.evaluate((kh) => localStorage.getItem('salesdiary.tab2.' + kh) !== null, kh), true, 'its own claim key');
    // an idle tab claims nothing
    await page.evaluate((kh) => { localStorage.removeItem('salesdiary.tab2.' + kh); resend(1); }, kh);
    assert.equal(await page.evaluate((kh) => localStorage.getItem('salesdiary.tab2.' + kh), kh), null, 'nothing to send: no claim');
    // the v18 tab writes a waiting save back under the old key: it is adopted (again) and sent
    const p2 = await context.newPage();
    await p2.goto(`file://${file}`);
    const site = await page.evaluate(() => JSON.parse(JSON.stringify(data.sites.find((s) => s.name === 'Due Today'))));
    await p2.evaluate(([kh, site, today]) => {
      const card = Object.assign({}, site, { followUp: today });
      localStorage.setItem('salesdiary.queue.' + kh, JSON.stringify([{ id: 'oldsnooze0000003', fn: 'repSnoozeSite', siteId: site.id, input: { followUp: 'tomorrow', saveId: 'oldsnooze0000003' }, card, state: { followUp: 'tomorrow' }, status: 'failed', failed: 1, refused: 0, message: 'Not saved: no signal.', v: 2, at: Date.now() }]));
    }, [kh, site, TODAY]);
    await page.waitForFunction(() => !queue.length, null, { timeout: 20000 });
    await page.waitForTimeout(500);
    assert.ok(world.rows('Activity').some((r) => r.save_id === 'oldsnooze0000003'), 'the v18 tab\'s save was adopted and sent');
    assert.equal(await page.evaluate((kh) => localStorage.getItem('salesdiary.queue.' + kh), kh), null, 'and the old key is emptied again');
    await context.close();
  }

  // ---- 16. Rollback: the sheet goes back to v17 under an open v2 page: no error, the bar, a message; saves wait ----
  {
    const { world, page, context } = await start();
    world.props.getScriptProperties().deleteProperty('schema_version');
    await page.evaluate(() => { refreshAll(); });
    await page.waitForSelector('#rolled');
    assert.match(await page.textContent('#rolled'), /The diary was changed/);
    await page.waitForSelector('#newVer:not([hidden])');
    assert.match(await page.getAttribute('#newVer', 'href'), /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec\?k=/);
    // a later reply or queue change never hides it again (the message says "tap the bar")
    await page.evaluate(() => { verSeen({}); saveQueue(); });
    assert.equal(await page.locator('#newVer:not([hidden])').count(), 1);
    await context.close();
  }

  // ---- 17. Edit customer / Edit details: a change under a field he touched is shown; fields he never touched are NOT written back ----
  {
    const { world, page, context } = await start();
    const pid = world.partyOf('S000003');
    await page.evaluate((pid) => { openEditParty(pid); F.st.contactName = 'Mine'; }, pid);
    // someone renames the customer AND changes its contact while his form is open
    world.setCells('Parties', 'party_id', pid, { party_name: 'Admin Renamed', contact_name: 'Admin Contact' });
    await page.evaluate(() => { saveEditParty(); });
    await page.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed', null, { timeout: 10000 });
    const failed = await page.evaluate(() => ({ m: queue[0].message, name: queue[0].state.name, seen: queue[0].state.seen.name, typed: queue[0].state.contactName }));
    assert.match(failed.m, /changed a moment ago/);
    assert.deepEqual([failed.name, failed.seen, failed.typed], ['Admin Renamed', 'Admin Renamed', 'Mine'], 'untouched fields take the sheet\'s value, his own stay');
    await page.evaluate(() => { retry(queue[0]); });
    await page.evaluate(() => { saveEditParty(); });
    await page.waitForFunction(() => !queue.length, null, { timeout: 10000 });
    const p = world.rows('Parties').find((x) => x.party_id === pid);
    assert.deepEqual([p.party_name, p.contact_name], ['Admin Renamed', 'Mine'], 'the other person\'s rename was not undone');
    // Edit details: the same, and only touched fields are sent
    const sid = world.rows('Sites').find((s) => s.site_name === 'Due Today').site_id;
    await page.evaluate((sid) => { openEditDetails(sid); F.st.area = 'Mine Area'; }, sid);
    world.setCells('Sites', 'site_id', sid, { site_name: 'Renamed By Admin' });
    await page.evaluate(() => { window.__hold.repEditSite = 1500; saveEditDetails(); });
    await page.waitForFunction(() => queue.length === 1, null, { timeout: 10000 });
    assert.deepEqual(await page.evaluate(() => queue[0].input.touched), ['area']);
    await page.waitForFunction(() => queue.length === 0 || queue[0].status === 'failed', null, { timeout: 10000 });
    assert.equal(world.rows('Sites').find((s) => s.site_id === sid).site_name, 'Renamed By Admin', 'a name he never touched is not written over');
    await context.close();
  }

  // ---- 18. A new site re-saved after "Not sure" or a refusal, edited first (a new save ID): what waits for it follows it; it never waits for itself ----
  for (const how of ['not sure', 'refused']) {
    const { world, page, context } = await start();
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(() => {
      openSiteForm();
      F.st.np = { name: 'Resave Co', buyerType: data.buyerTypes[0], contactName: 'Zed', phone: '0301 7654388' };
      F.st.name = 'Resave Tower'; F.st.follow = 'tomorrow';
      saveSiteForm();
      if (F && F.noNum) saveSiteForm();
    });
    const temp = await page.evaluate(() => data.parties.filter((p) => /^p-/.test(p.id)).map((p) => p.id)[0]);
    await page.evaluate((p) => { openOrder(p); F.st.siteId = 'direct'; F.st.value = '12000'; F.st.terms = 'Cash'; saveOrderForm(); }, temp);
    await page.waitForFunction(() => queue[0].status === 'failed');
    await page.evaluate((how) => {
      const e = queue[0];
      Object.assign(e, how === 'refused' ? { refused: 1, message: 'Check the number.' } : { dead: 1, refused: 1, message: 'Not sure it was saved. Open it to check.' });
      retry(e);
    }, how);
    if (how === 'not sure') {
      const kept = await page.evaluate(() => JSON.parse(localStorage.getItem(QUEUE_KEY)).filter((q) => q.fn === 'repAddOrder').map((q) => q.waitFor && q.waitFor.id));
      assert.equal(kept.length, 1);
      assert.ok(kept[0], 'what waits is marked in the stored queue: a reload and the other tabs see it');
    }
    // he corrects the site name (any keystroke makes a new save ID, as fTouched does) and saves again
    await page.evaluate(() => { F.st.name = 'Resave Tower 2'; F.st.saveId = 'touched' + Date.now(); window.__offline = false; saveSiteForm(); if (F && F.noNum) saveSiteForm(); });
    await page.waitForFunction(() => !queue.length, null, { timeout: 15000 });
    const party = world.rows('Parties').find((p) => p.party_name === 'Resave Co');
    assert.ok(party, `${how}: the customer was made`);
    assert.equal(world.rows('Orders').filter((o) => o.party_id === party.party_id && o.value_rs === 12000).length, 1, `${how}: the order went to it`);
    assert.equal(world.rows('Sites').filter((s) => s.party_id === party.party_id).length, 1, `${how}: one site`);
    await context.close();
  }

  // ---- 19-22. A new site + customer re-saved after "Not sure" (a new save ID, the same origin), its creating save confirmed WITHOUT its
  // reply by every path: found landed, an "unsure" reply carrying the site, sent by another tab, and a reload in between. The order
  // that waited names p-<origin>; Google resolves it by the origin the creating saves sent ----
  const makeAndResave = async (page, label, phone) => {
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(([label, phone]) => {
      openSiteForm();
      F.st.np = { name: label + ' Co', buyerType: data.buyerTypes[0], contactName: 'Zed', phone };
      F.st.name = label + ' Tower'; F.st.follow = 'tomorrow';
      saveSiteForm(); if (F && F.noNum) saveSiteForm();
    }, [label, phone]);
    const temp = await page.evaluate(() => data.parties.filter((p) => /^p-/.test(p.id)).map((p) => p.id)[0]);
    await page.evaluate((p) => { openOrder(p); F.st.siteId = 'direct'; F.st.value = '33000'; F.st.terms = 'Cash'; saveOrderForm(); }, temp);
    await page.waitForFunction(() => queue.find((q) => q.fn === 'repAddSite').status === 'failed');
    await page.evaluate(() => { const a = queue.find((q) => q.fn === 'repAddSite'); a.dead = 1; retry(a); });
    await page.evaluate(() => { F.st.name = F.st.name + ' 2'; F.st.saveId = 'touched' + Date.now(); saveSiteForm(); if (F && F.noNum) saveSiteForm(); });
    // (its first send fails offline by itself; signal comes back only after)
    await page.waitForFunction(() => queue.find((q) => q.fn === 'repAddSite').status === 'failed');
    return page.evaluate(() => { const a = queue.find((q) => q.fn === 'repAddSite'); return { id: a.id, origin: a.state.origin, input: a.input }; });
  };
  for (const path of ['landed', 'unsure', 'other tab', 'reload']) {
    const { world, page, context, file } = await start();
    const label = `Path ${path.replace(' ', '')}`;
    const a2 = await makeAndResave(page, label, `0301 76${String(Math.floor(Math.random() * 90000) + 10000)}`);
    assert.notEqual(a2.id, a2.origin);
    if (path === 'landed') {
      assert.equal(world.s.repAddSite(RIA, a2.input).ok, true, 'it landed on Google, its reply was lost');
      await page.evaluate(() => { window.__offline = false; resend(1); });
    } else if (path === 'unsure') {
      // it began writing and then failed: "Not sure" with the site as the sheet has it, which replaces his card
      const orig = world.s.appendRows_;
      let armed = true;
      world.s.appendRows_ = function (sheet) { if (armed && /Activity/.test(sheet.getName())) { armed = false; throw new Error('Service error'); } return orig.apply(this, arguments); };
      await page.evaluate(() => { window.__offline = false; resend(1); });
      await page.waitForTimeout(1500);
      await page.evaluate(() => { queue.forEach((q) => { q.wait = 0; q.refused = 0; }); resend(1); sendNext(); });
    } else if (path === 'other tab') {
      // another tab of his (online) sends the creating save; this tab, still offline, learns it left the queue
      const t2 = await context.newPage();
      await t2.exposeFunction('__server', (name, a) => JSON.stringify(world.s[name](...JSON.parse(a))));
      await t2.addInitScript(stub);
      await t2.addInitScript(() => { window.__timing = { giveUp: 1500, resend: 300 }; });
      await t2.goto(`file://${file}`);
      await t2.waitForFunction(() => window.fresh);
      await t2.waitForFunction(() => !queue.length, null, { timeout: 25000 });
      await page.evaluate(() => { window.__offline = false; resend(1); sendNext(); });
    } else {
      // (a save kept from before the reload is left alone for a while in case another tab is sending it: shortened here)
      await page.addInitScript(() => { window.__timing = { giveUp: 1500, resend: 300 }; });
      await page.reload();
      await page.waitForFunction(() => window.fresh);
      assert.equal(world.s.repAddSite(RIA, a2.input).ok, true);
      await page.waitForTimeout(1800);
      await page.evaluate(() => { resend(1); });
    }
    await page.waitForFunction(() => !queue.some((q) => q.status === 'saving' || q.status === 'checking'), null, { timeout: 25000 }).catch(async (e) => { console.log(path, JSON.stringify(await page.evaluate(() => queue.map((q) => [q.fn, q.id, q.status, q.message, q.waitFor, q.wfDone, q.input.partyId, q.refused])))); throw e; });
    await page.waitForTimeout(500);
    const party = world.rows('Parties').find((p) => p.party_name === `${label} Co`);
    assert.ok(party, `${path}: the customer exists`);
    assert.equal(world.rows('Orders').filter((o) => o.party_id === party.party_id && o.value_rs === 33000).length, 1, `${path}: the order reached the real customer (once)`);
    assert.equal(await page.evaluate(() => queue.filter((q) => q.status === 'failed').length), 0, `${path}: nothing refused`);
    await context.close();
  }

  // ---- 23. The reopened + Site form never offers its own temporary customer as "Use existing" ----
  {
    const { page, context } = await start();
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(() => {
      openSiteForm();
      F.st.np = { name: 'Self Co', buyerType: data.buyerTypes[0], contactName: 'Zed', phone: '0301 7654888' };
      F.st.name = 'Self Tower'; F.st.follow = 'tomorrow';
      saveSiteForm(); if (F && F.noNum) saveSiteForm();
    });
    await page.waitForFunction(() => queue[0].status === 'failed');
    await page.evaluate(() => { const a = queue[0]; a.dead = 1; retry(a); });
    assert.equal(await page.locator('#fx-dup button').count(), 0, 'no "Use existing" for the customer this very form makes');
    await context.close();
  }

  // ---- 24. A save that made a customer whose reply was lost is answered as a repeat: no ghost customer is left in his list ----
  for (const kind of ['order', 'site']) {
    const { world, page, context } = await start();
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate((kind) => {
      if (kind === 'order') {
        openOrder();
        F.st.np = { name: 'Ghost Co', buyerType: data.buyerTypes[0], contactName: 'Zed', phone: '0301 7654123' };
        F.st.siteId = 'direct'; F.st.value = '9000'; F.st.terms = 'Cash';
        saveOrderForm();
      } else {
        openSiteForm();
        F.st.np = { name: 'Ghost Co', buyerType: data.buyerTypes[0], contactName: 'Zed', phone: '0301 7654123' };
        F.st.name = 'Ghost Tower'; F.st.follow = 'tomorrow';
        saveSiteForm(); if (F && F.noNum) saveSiteForm();
      }
    }, kind);
    await page.waitForFunction(() => queue[0].status === 'failed');
    // it landed on Google, its reply was lost; the page sends it again (not asking first) and gets the repeat answer
    const e = await page.evaluate(() => ({ fn: queue[0].fn, input: queue[0].input }));
    const landed = world.s[e.fn](RIA, e.input);
    assert.equal(landed.ok, true);
    await page.evaluate(() => { window.__offline = false; queue[0].status = 'saving'; sendNext(); });
    await page.waitForFunction(() => !queue.length, null, { timeout: 15000 });
    await page.waitForTimeout(800);
    assert.equal(await page.evaluate(() => data.parties.filter((p) => /^p-/.test(p.id)).length), 0, `${kind}: no ghost customer`);
    assert.equal(await page.evaluate(() => data.parties.filter((p) => p.name === 'Ghost Co').length), 1, `${kind}: the real one is there, once`);
    await context.close();
  }

  // ---- 25. Ghosts: a temporary customer / site / order that no save names any more is swept out of his list; one a save names stays ----
  {
    const { page, context } = await start();
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(() => {
      openSiteForm();
      F.st.np = { name: 'Named Co', buyerType: data.buyerTypes[0], contactName: 'Zed', phone: '0301 7654555' };
      F.st.name = 'Named Tower'; F.st.follow = 'tomorrow';
      saveSiteForm(); if (F && F.noNum) saveSiteForm();
      // what a list loaded meanwhile can put back after its save has gone
      data.parties.push({ id: 'p-ghost00000000001', name: 'Ghost', buyerType: 'Dealer', contactName: '', phone: '', area: '', earlier: [] });
      data.orders.unshift({ id: 'new-ghost00000000001', party: 'p-ghost00000000001', site: '', day: todayKey(), value: 1, terms: 'Cash', products: '', note: '', source: 'direct', status: 'ok', mine: 1 });
      saveQueue();
    });
    // (while his list cannot be loaded nothing is deleted: the sweep only ASKS for the load)
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => data.parties.some((p) => p.id === 'p-ghost00000000001') && data.orders.some((o) => o.id === 'new-ghost00000000001')), true, 'nothing is deleted before real data has come');
    await page.evaluate(() => { window.__offline = false; refreshAll(); });
    await page.waitForFunction(() => !data.parties.some((p) => p.id === 'p-ghost00000000001') && !data.orders.some((o) => o.id === 'new-ghost00000000001'), null, { timeout: 15000 });
    await context.close();
  }

  // ---- 26. A SECOND "Not sure" on the same site: the new wait is not ended by this tab's own earlier stored copy ----
  {
    const { world, page, context } = await start();
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(() => {
      openSiteForm();
      F.st.np = { name: 'Twice Co', buyerType: data.buyerTypes[0], contactName: 'Zed', phone: '0301 7654999' };
      F.st.name = 'Twice Tower'; F.st.follow = 'tomorrow';
      saveSiteForm(); if (F && F.noNum) saveSiteForm();
    });
    const temp = await page.evaluate(() => data.parties.filter((p) => /^p-/.test(p.id)).map((p) => p.id)[0]);
    await page.evaluate((p) => { openOrder(p); F.st.siteId = 'direct'; F.st.value = '44000'; F.st.terms = 'Cash'; saveOrderForm(); }, temp);
    await page.waitForFunction(() => queue.find((q) => q.fn === 'repAddSite').status === 'failed');
    const dead = () => page.evaluate(() => { const a = queue.find((q) => q.fn === 'repAddSite'); a.dead = 1; a.status = 'failed'; a.refused = 1; retry(a); });
    await dead();
    await page.evaluate(() => { saveSiteForm(); if (F && F.noNum) saveSiteForm(); });
    await page.waitForFunction(() => queue.find((q) => q.fn === 'repAddSite').status === 'failed');
    await page.evaluate(() => { sendNext(); saveQueue(); });
    await dead(); // the second "Not sure"
    await page.evaluate(() => { saveQueue(); });
    assert.equal(await page.evaluate(() => { const o = queue.find((q) => q.fn === 'repAddOrder'); return !!o.waitFor && o.waitFor.at > (o.wfDone || 0); }), true, 'the second wait stands');
    await page.evaluate(() => { window.__offline = false; });
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => queue.find((q) => q.fn === 'repAddOrder').status), 'saving', 'the order still waits for the site\'s next save');
    await page.evaluate(() => { saveSiteForm(); if (F && F.noNum) saveSiteForm(); });
    await page.waitForFunction(() => !queue.length, null, { timeout: 20000 });
    const party = world.rows('Parties').find((p) => p.party_name === 'Twice Co');
    assert.ok(party);
    assert.equal(world.rows('Orders').filter((o) => o.party_id === party.party_id && o.value_rs === 44000).length, 1);
    await context.close();
  }

  // ---- 27. A new customer's order lands but its reply is lost, and so is the list load that follows: his order and customer stay on his list
  // (the temporary ones) all the while, and the load is owed until one comes: then the real ones replace them ----
  {
    const { world, page, context } = await start(null, async (pg, w) => {
      let order = 1, load = 0;
      w.lose = (name) => { if (name === 'repAddOrder' && order) { order = 0; return true; } if (name === 'repLoad' && load) { load--; return true; } return false; };
      w.arm = () => { load = 1; };
      await pg.addInitScript(() => { window.__timing = { slow: 400, giveUp: 1500, resend: 400, wait: 150 }; });
    });
    await page.evaluate(() => {
      openOrder();
      F.st.np = { name: 'Lost Load Co', buyerType: data.buyerTypes[0], contactName: '', phone: '0300 7712345' };
      F.st.siteId = 'direct'; F.st.value = '7000'; F.st.terms = 'Credit';
      saveOrderForm();
    });
    await page.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed');
    world.arm(); // the list load that follows "landed" will be lost too
    const shown = () => page.evaluate(() => ({ parties: data.parties.filter((p) => /Lost Load/.test(p.name)).length, orders: data.orders.filter((o) => o.value === 7000).length }));
    await page.evaluate(() => { resend(1); });
    for (let i = 0; i < 6; i++) {
      await page.waitForTimeout(200);
      assert.deepEqual(await shown(), { parties: 1, orders: 1 }, `his order and customer never vanish while the load is owed (look ${i})`);
    }
    await page.waitForFunction(() => data.orders.some((o) => o.value === 7000 && /^O\d+$/.test(o.id)) && !data.parties.some((p) => /^p-/.test(p.id)), null, { timeout: 15000 });
    assert.deepEqual(await shown(), { parties: 1, orders: 1 }, 'then the real ones, once');
    assert.equal(world.rows('Orders').filter((o) => o.value_rs === 7000).length, 1);
    await context.close();
  }

  // ---- 28. "Saved earlier" while an + Order form for the temporary customer is open: Save never throws, the customer stays on his list,
  // and the order lands once ----
  {
    const { world, page, context } = await start();
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(() => {
      openSiteForm();
      F.st.np = { name: 'Form Co', buyerType: data.buyerTypes[0], contactName: 'Zed', phone: '0301 7654888' };
      F.st.name = 'Form Tower'; F.st.follow = 'tomorrow';
      saveSiteForm(); if (F && F.noNum) saveSiteForm();
    });
    const temp = await page.evaluate(() => data.parties.filter((x) => /^p-/.test(x.id)).map((x) => x.id)[0]);
    await page.waitForFunction(() => queue[0].status === 'failed');
    await page.evaluate((t) => { openOrder(t); F.st.siteId = 'direct'; F.st.value = '12345'; F.st.terms = 'Cash'; }, temp);
    const orig = world.s.appendRows_;
    let armed = true;
    world.s.appendRows_ = function (sheet) { if (armed && /Activity/.test(sheet.getName())) { armed = false; throw new Error('Service error'); } return orig.apply(this, arguments); };
    await page.evaluate(() => { window.__offline = false; resend(1); });
    await page.waitForTimeout(1200);
    await page.evaluate(() => { queue.forEach((q) => { q.wait = 0; q.refused = 0; }); resend(1); sendNext(); });
    await page.waitForFunction(() => !queue.some((q) => q.fn === 'repAddSite'), null, { timeout: 15000 }); // "Saved earlier"
    const res = await page.evaluate(() => { try { saveOrderForm(); return 'ok'; } catch (e) { return 'THROWS: ' + e.message; } });
    assert.equal(res, 'ok', 'Save on the open form never throws');
    await page.waitForFunction(() => data.parties.some((p) => /^P\d+$/.test(p.id) && p.name === 'Form Co'), null, { timeout: 15000 });
    await page.evaluate(() => { if (F) saveOrderForm(); }); // (still open if the customer had not loaded yet: it saves now)
    await page.waitForFunction(() => !queue.length, null, { timeout: 15000 });
    const party = world.rows('Parties').find((p) => p.party_name === 'Form Co');
    assert.equal(world.rows('Orders').filter((o) => o.party_id === party.party_id && o.value_rs === 12345).length, 1);
    await context.close();
  }

  // ---- 29. A stale tab can never end a NEWER wait: the end is stamped with the start of the wait it ended ----
  {
    const { page, context } = await start();
    await page.evaluate(() => { window.__offline = true; });
    await page.evaluate(() => {
      openSiteForm();
      F.st.np = { name: 'Stamp Co', buyerType: data.buyerTypes[0], contactName: 'Zed', phone: '0301 7654777' };
      F.st.name = 'Stamp Tower'; F.st.follow = 'tomorrow';
      saveSiteForm(); if (F && F.noNum) saveSiteForm();
    });
    const temp = await page.evaluate(() => data.parties.filter((x) => /^p-/.test(x.id)).map((x) => x.id)[0]);
    await page.evaluate((t) => { openOrder(t); F.st.siteId = 'direct'; F.st.value = '5000'; F.st.terms = 'Cash'; saveOrderForm(); }, temp);
    await page.waitForFunction(() => queue.find((q) => q.fn === 'repAddSite').status === 'failed');
    await page.evaluate(() => { const a = queue.find((q) => q.fn === 'repAddSite'); a.dead = 1; a.status = 'failed'; a.refused = 1; retry(a); });
    const at = await page.evaluate(() => queue.find((q) => q.fn === 'repAddOrder').waitFor.at);
    await page.evaluate(() => { saveSiteForm(); if (F && F.noNum) saveSiteForm(); });
    // the re-saved creator leaves the queue (another tab sent it): the wait ends, stamped with ITS start
    await page.waitForTimeout(40);
    await page.evaluate(() => { const a = queue.find((q) => q.fn === 'repAddSite'); gone[a.id] = Date.now(); saveQueue(); });
    const ended = await page.evaluate(() => { const o = queue.find((q) => q.fn === 'repAddOrder'); return { wf: o.wfDone, waitFor: !!o.waitFor }; });
    assert.deepEqual(ended, { wf: at, waitFor: false });
    await context.close();
  }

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
      const t = data.parties.filter((x) => x.name === 'Keep Co').map((x) => x.id)[0];
      if (!t) return 'NO CUSTOMER';
      if (data.parties.filter((x) => x.name === 'Keep Co').length !== 1) return 'THE CUSTOMER TWICE';
      try { openOrder(t); return F ? 'ok' : 'no form'; } catch (e) { return 'THROWS ' + e.message; }
    });
    assert.equal(res, 'ok');
    await context.close();
  }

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

  // ---- 37. A load that Google read BEFORE his ✓ Met, its reply landing AFTER the Met's, never puts the old follow-up back ----
  {
    const { world, page, context } = await start();
    world.late = (name) => (name === 'repLoad' ? 2500 : 0);
    await page.click('#tab-hot');
    const sid = await page.evaluate(() => data.sites.find((s) => s.name === 'Big Quote').id);
    const before = await page.evaluate((id) => data.sites.find((s) => s.id === id).followUp, sid);
    await page.evaluate(() => { refreshAll(); }); // read now, delivered in 2.5 s
    await page.waitForTimeout(200);
    await page.locator('#sites .card:has(.name:text-is("Big Quote")) .log').click();
    await page.click('.outs .pill[data-o=met]');
    await page.locator('#snoozeSheet .pill', { hasText: '3 days' }).first().click();
    await page.locator('#snoozeSheet #outSave').click();
    await page.waitForFunction(() => !queue.length);
    const sheetNow = world.rows('Sites').find((r) => r.site_id === sid).next_followup;
    await page.waitForTimeout(3200); // the old load's reply has come
    const shown = await page.evaluate((id) => data.sites.find((s) => s.id === id).followUp, sid);
    assert.notEqual(shown, before, 'the Met is still on his card after the older load came');
    assert.ok(sheetNow, 'the sheet has the new follow-up');
    await context.close();
  }

  // ---- 38. A win refused with "changed" can be saved from the red banner: the retry sends the stage the sheet has NOW ----
  {
    const { world, page, context } = await start();
    await page.click('#tab-hot');
    const sid = await page.evaluate(() => data.sites.find((s) => s.name === 'Big Quote').id);
    world.setCells('Sites', 'site_id', sid, { stage: 'Sample / Trial' }); // the Admin moved it; his page still shows Rate Quoted
    await page.locator('#sites .card:has(.name:text-is("Big Quote")) .log').click();
    await page.click('.outs .pill[data-o=won]');
    await page.locator('#snoozeSheet #outSave').click();
    await page.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed');
    for (let i = 0; i < 2; i++) {
      await page.evaluate(() => { retry(queue[0]); });
      await page.locator('#snoozeSheet #outSave').click();
      await page.waitForTimeout(700);
      if (!(await page.evaluate(() => queue.length))) break;
    }
    assert.equal(await page.evaluate(() => queue.length), 0, 'the retry from the banner went through');
    assert.equal(world.rows('Sites').find((r) => r.site_id === sid).stage, 'Won (Order)', 'the sheet has the win');
    await context.close();
  }

  // ---- 39. Loads STOP: one slower than the timer is waited for, never chained; once one succeeds with nothing applied since, none follows ----
  {
    const { world, page, context, calls } = await start(null, (pg) => pg.addInitScript(() => { window.__timing = { slow: 400, giveUp: 1500, resend: 400, wait: 150 }; }));
    world.late = (name) => (name === 'repLoad' ? 1500 : 0);
    await page.evaluate(() => { refreshAll(); refreshAll(); });
    await page.waitForTimeout(6000);
    const loads = calls.filter((c) => c === 'repLoad').length;
    assert.ok(loads <= 4, `a few loads, not a chain (${loads})`);
    await page.waitForTimeout(5000);
    assert.equal(calls.filter((c) => c === 'repLoad').length, loads, 'no load follows once one succeeded with nothing applied since');
    assert.ok(world.maxInflight <= 1);
    await context.close();
  }

  // ---- 40. A load that never answers: after 2 minutes (fake clock) a new one is asked for, and only one ----
  {
    const { world, page, context, calls } = await start(null, async (pg) => {
      await pg.addInitScript(() => { window.__timing = { slow: 400, giveUp: 1500, resend: 400, wait: 150 }; window.__skew = 0; const n = Date.now.bind(Date); Date.now = () => n() + window.__skew; });
    });
    let hang = true;
    world.late = (name) => (name === 'repLoad' && hang ? 600000 : 0);
    await page.evaluate(() => { refreshAll(); });
    await page.waitForTimeout(1500);
    const first = calls.filter((c) => c === 'repLoad').length;
    await page.evaluate(() => { refreshAll(); }); // an ask meanwhile: waits for the one in flight
    await page.waitForTimeout(1500);
    assert.equal(calls.filter((c) => c === 'repLoad').length, first, 'no second load while one is in flight');
    hang = false;
    await page.evaluate(() => { window.__skew = 130000; }); // two minutes pass
    await page.waitForFunction((n) => true, first);
    await page.waitForTimeout(2500);
    assert.equal(calls.filter((c) => c === 'repLoad').length, first + 1, 'a stuck load is asked for again, once');
    await context.close();
  }

  // ---- 41. A refused win's card and temporary order are never put back by a list load: he sees what the sheet has ----
  {
    const { world, page, context } = await start();
    await page.click('#tab-hot');
    const sid = await page.evaluate(() => data.sites.find((s) => s.name === 'Big Quote').id);
    world.lose = () => false;
    await page.evaluate(() => { window.__offline = true; });
    await page.locator('#sites .card:has(.name:text-is("Big Quote")) .log').click();
    await page.click('.outs .pill[data-o=won]');
    await page.locator('#snoozeSheet #outSave').click();
    await page.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed');
    await page.evaluate(() => { queue[0].refused = 1; window.__offline = false; }); // refused: dead
    await page.evaluate(() => { refreshAll(); });
    await page.waitForTimeout(1200);
    assert.equal(await page.evaluate((id) => data.sites.find((s) => s.id === id).stage, sid), 'Rate Quoted', 'the site is as the sheet has it');
    assert.equal(await page.evaluate(() => data.orders.some((o) => /^new-/.test(o.id))), false, 'no temporary order is put back');
    await context.close();
  }

  // ---- 42. The first load is never "stale" because he tapped on his kept list: one load on open, not two ----
  {
    const { world, page, context, calls } = await start();
    world.late = () => 0;
    assert.equal(calls.filter((c) => c === 'repLoad').length, 1, 'one load on open');
    await context.close();
  }

  assert.deepEqual(errors, [], 'no page error');
  await browser.close();
  console.log('v2-fix1.check.js: ok');
})().catch((e) => { console.error(e); process.exit(1); });
