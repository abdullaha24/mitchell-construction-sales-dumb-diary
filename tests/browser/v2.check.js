'use strict';
// Spec 017 M3: the salesman's v2 page at 390 x 844, against the real doGet and server code on fake sheets that the real
// migration moved to v2 (v2-world.js): the four tabs (Chase has no area filter; Hot with its pill; Parties search and
// chips; Orders by month), a customer's profile, Log outcome (every outcome, an empty push saved as a Snooze, the zombie
// prompt), + Order (a customer's direct order, order day Yesterday, a site that wins, a new customer), + Site with "Use
// existing", fixing and cancelling an order, the list kept by the v18 page and its waiting save (upgrade), the "New
// version" bar, and the phone's Back. Run: npm run check:browser. `node tests/browser/v2.check.js <dir>` saves screenshots.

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
const { RIA, TODAY, addDays, short, buildV2World, stub } = W;

(async () => {
  const shots = process.argv[2];
  const world = buildV2World();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'salesdiary2-'));
  fs.writeFileSync(path.join(dir, 'app.html'), world.s.doGet({ parameter: { k: RIA } }).getContent());
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1, hasTouch: true });
  const page = await context.newPage();
  let stamp = null;
  await page.exposeFunction('__server', (name, argsJson) => {
    const r = world.s[name](...JSON.parse(argsJson));
    if (stamp && r && typeof r === 'object') r.appVersion = stamp;
    return JSON.stringify(r);
  });
  await page.addInitScript(stub);
  const errors = [];
  page.on('pageerror', (e) => { errors.push(e.message); console.error('page error:', e.message); });
  const shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, `m3-${name}.png`) }); };
  const settled = () => page.waitForFunction(() => !queue.some((q) => q.status !== 'failed'));
  const card = (name) => page.locator(`#sites .card:has(.name:text-is("${name}"))`);
  const names = () => page.$$eval('#sites .card .name', (els) => els.map((e) => e.textContent));
  const site = (id) => world.rows('Sites').find((r) => r.site_id === id);
  const orders = () => world.rows('Orders');
  // nothing in a card clips: every button, chip and card fits its own width
  const noClip = async (what) => {
    const bad = await page.$$eval('#sites .card, #sites .card button, #sites .card a, #sites .tag, #chips .pill, #profView .card button', (els) => els
      .filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.slice(0, 30)));
    assert.deepEqual(bad, [], `no clipped text: ${what}`);
  };
  const noSideways = async (what) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390, `no sideways scrolling: ${what}`);
  const open = async () => { await page.goto(`file://${path.join(dir, 'app.html')}`); await page.waitForFunction(() => window.fresh); };
  const sheet = (sel) => page.locator(`#snoozeSheet ${sel}`);
  const out = (o) => page.click(`.outs .pill[data-o=${o}]`);
  const tag = (t) => sheet(`.pill:text-is("${t}")`).click();
  const follow = (label) => sheet(`.pill:has-text("${label}")`).click();

  // ---- 1. The four tabs ----
  await open();
  assert.deepEqual(await page.$$eval('#tabs .tab', (els) => els.map((e) => e.firstChild.textContent)), ['Chase', 'Hot', 'Parties', 'Orders']);
  assert.deepEqual(await page.$$eval('#tabs .tab .count', (els) => els.map((e) => e.textContent)), ['3', '3', '9', '2']);
  assert.deepEqual(await names(), ['Late Quote', 'Due Today', 'Due Two'], 'Chase: overdue (oldest first), then due today');
  assert.deepEqual(await page.$$eval('.closed-h', (els) => els.map((e) => e.textContent)), ['Overdue · 1', 'Due today · 2']);
  assert.equal(await page.locator('#chips .pill, #areaRow').count(), 0, 'no area filter on Chase (S17-4)');
  assert.equal(await card('Late Quote').locator('.meta.late').textContent(), `2 days late · was ${short(addDays(TODAY, -2))}`);
  assert.equal(await card('Late Quote').locator('.value').textContent(), 'Quoted Rs. 450,000 · Credit');
  assert.deepEqual(await card('Late Quote').locator('.btnrow button, .btnrow a').allTextContents(), ['Log outcome', 'Call', 'WhatsApp', 'Snooze'], 'ONE action row');
  assert.equal(await card('Late Quote').locator('.btnrow').count(), 1);
  assert.equal(await card('Late Quote').locator('.chips .tag').count(), 2, 'stage and going cold in one chips line');
  // dense cards: at least 3 whole cards in the first 844 px
  const whole = await page.$$eval('#sites .card', (els) => els.filter((e) => e.getBoundingClientRect().bottom <= 844).length);
  assert.ok(whole >= 3, `Chase shows ${whole} whole cards in the first screen; at least 3 wanted`);
  assert.equal(await card('Due Two').locator('.tag.push').textContent(), 'Pushed 3×');
  assert.match(await page.textContent('#target'), /Worked 3 days in a row/);
  await noSideways('Chase');
  await shot('chase');

  await page.click('#tab-hot');
  assert.deepEqual(await names(), ['Big Quote', 'Late Quote', 'Sample Site'], 'Hot: biggest quote first, then samples');
  assert.equal(await page.textContent('#lead b'), 'Hot'.length && '3 sites · Rs. 1,650,000 quoted');
  assert.equal(await page.textContent('#lead span'), 'Samples & quotes');
  await noSideways('Hot');
  await shot('hot');

  await page.click('#tab-parties');
  await noClip('Parties');
  assert.equal(await page.locator('#sites .card').count(), 9);
  assert.deepEqual(await page.$$eval('#chips .pill', (els) => els.map((e) => e.textContent)), ['All', 'Contractors', 'Dealers', 'Consultants', 'Owners']);
  await page.click('#chips .pill:text-is("Consultants")');
  assert.deepEqual(await names(), ['Big Quote']);
  await page.click('#chips .pill:text-is("All")');
  await page.fill('#search', 'bahria');
  await page.waitForFunction(() => document.querySelectorAll('#sites .card').length === 2);
  assert.deepEqual((await names()).sort(), ['Sample Site', 'Won Site'], "a customer is found by its sites' areas");
  await page.fill('#search', '0345 1110008');
  await page.waitForFunction(() => document.querySelectorAll('#sites .card').length === 1);
  assert.deepEqual(await names(), ['Sample Site'], 'a number however he types it');
  await page.fill('#search', 'tile grouts');
  await page.waitForFunction(() => document.querySelectorAll('#sites .card').length <= 1);
  await page.click('#clearSearch');
  assert.match(await card('Won Site').locator('.value').textContent(), /^3 orders · Rs\. 425,000$/);
  assert.deepEqual(await card('Won Site').locator('.btnrow button, .btnrow a').allTextContents(), ['Call', 'WhatsApp', '+ Order']);
  await noSideways('Parties');
  await shot('parties');

  await page.click('#tab-orders');
  assert.equal(await page.textContent('#lead b'), '2 orders · Rs. 185,000', 'this month');
  assert.deepEqual(await page.$$eval('#chips .pill', (els) => els.map((e) => e.textContent)), ['This month', 'Last month', 'All']);
  await page.click('#chips .pill:text-is("Last month")');
  assert.equal(await page.textContent('#lead b'), '1 order · Rs. 240,000');
  await page.click('#chips .pill:text-is("All")');
  assert.equal(await page.textContent('#lead b'), '3 orders · Rs. 425,000');
  await page.fill('#search', 'grouts');
  await page.waitForFunction(() => document.querySelectorAll('#sites .card').length === 1);
  await page.fill('#search', '');
  await page.click('#chips .pill:text-is("This month")');
  await shot('orders');

  // ---- 2. A customer's profile, and the phone's Back ----
  await card('Won Site').first().click();
  await page.waitForSelector('#profView:not([hidden])');
  assert.equal(await page.locator('#profView h2').first().textContent(), 'Won Site');
  assert.deepEqual(await page.$$eval('#profView .section', (els) => els.map((e) => e.textContent)), ['Open sites (0)', 'Orders (3)', 'Closed sites (1)']);
  assert.deepEqual(await page.$$eval('#profView .btnrow:not(.stack) > button', (els) => els.map((e) => e.textContent).slice(0, 4)), ['+ Order', '+ Site', 'Edit customer', 'History']);
  assert.equal(await page.locator('#profView .card.oc button').count(), 3, 'one small Fix on each order');
  assert.equal(await page.locator('#profView .card.oc button:text-is("Cancel order")').count(), 0, 'Cancel is inside Fix');
  assert.ok((await page.locator('#profView .card.oc').first().boundingBox()).height <= 64, 'an order is one compact row');
  assert.equal(await page.locator('#profView .card.closed .log').count(), 1, 'a Won site has + Order');
  assert.equal(await page.locator('#profView .card.closed .log').textContent(), '+ Order');
  assert.equal(await page.locator('#profView .card.closed button:text-is("Log outcome")').count(), 0, 'no Log outcome on a Won site');
  await noClip('profile');
  await shot('profile');
  assert.equal(await page.evaluate(() => nav.d), 1);
  await page.goBack();
  await page.waitForSelector('#listView:not([hidden])');
  assert.equal(await page.evaluate(() => nav.d), 0, "the phone's Back is one step");
  await noSideways('profile');

  // ---- 3. Log outcome ----
  await page.click('#tab-chase');
  await card('Late Quote').locator('.log').click();
  await page.waitForSelector('#snoozeSheet:not([hidden])');
  assert.deepEqual(await sheet('.outs .pill').allTextContents(), ['✓ Met / Progress', 'Sample sent', 'Rate quoted', '★ Won order', 'No answer', '✕ Lost']);
  // an empty date push (no tag, no note): saved as a Snooze, and he is told
  await out('met');
  await follow('3 days');
  await sheet('#outSave').click();
  await page.waitForSelector('#toast:has-text("Saved as Snooze")');
  await settled();
  let row = site('S000002');
  assert.equal(row.push_count, 1);
  assert.equal(world.rows('Activity').slice(-1)[0].action, 'snooze');
  assert.equal(await page.evaluate(() => siteById('S000002').pushes), 1);
  // (a site due today has no date picked for him: see below)
  await page.click('#tab-hot');
  await card('Sample Site').locator('.log').click();
  await out('met');
  await tag('Met on site');
  assert.equal(await sheet('.pill:has-text("Keep")').getAttribute('aria-pressed'), 'true', 'a future follow-up is kept unless he picks another');
  await sheet('#outSave').click();
  await page.waitForSelector('#snoozeSheet', { state: 'hidden' });
  await settled();
  row = site('S000008');
  assert.deepEqual([row.last_outcome, row.push_count === '' || row.push_count === 0], ['Met on site', true]);
  assert.equal(world.rows('Activity').slice(-1)[0].outcome_tag, 'Met on site');
  // Sample sent on a lead, with a note
  await page.click('#tab-chase');
  await card('Due Today').locator('.log').click();
  await out('sample');
  await sheet('#outSave').click();
  await page.waitForSelector('#toast:has-text("Pick when to follow up")');
  await follow('1 week');
  await page.fill('#o-note', 'sample for the lobby');
  await sheet('#outSave').click();
  await settled();
  row = site('S000001');
  assert.deepEqual([row.stage, row.last_note], ['Sample / Trial', 'sample for the lobby']);
  // No answer: tomorrow by itself
  await page.click('#tab-hot');
  await card('Big Quote').locator('.log').click();
  await out('noanswer');
  await sheet('#outSave').click();
  await page.waitForSelector(`#toast:has-text("No answer · next")`);
  await settled();
  assert.ok(site('S000009').no_answer_at !== '');
  // Rate quoted needs Rs. and Cash / Credit
  await page.click('#tab-parties');
  await page.fill('#search', 'Later');
  await card('Later Site').locator('.pc, .name').first().click();
  await page.locator('#profView .log').first().click();
  await out('quote');
  await sheet('#outSave').click();
  await page.waitForSelector('#toast:has-text("Type the total Rs. value")');
  await sheet('input[inputmode=numeric]').fill('300,000');
  await sheet('.pill:text-is("Cash")').click();
  await follow('3 days');
  await sheet('#outSave').click();
  await settled();
  row = site('S000005');
  assert.deepEqual([row.stage, row.value_rs, row.payment_terms], ['Rate Quoted', 300000, 'Cash']);
  await page.goBack();
  // Won: an order is made, the site closes, and Orders has it
  await page.click('#tab-chase');
  await page.click('#tab-hot');
  await card('Big Quote').locator('.log').click();
  await out('won');
  assert.equal(await sheet('input[inputmode=numeric]').inputValue(), '1,200,000', 'the quote prefilled, with separators');
  await shot('outcome-won');
  await sheet('#outSave').click();
  await settled();
  assert.equal(site('S000009').stage, 'Won (Order)');
  assert.equal(orders().filter((o) => o.site_id === 'S000009' && o.source === 'pipeline').length, 1);
  await page.waitForFunction(() => data.orders.some((o) => o.site === 'S000009'));
  // Lost: a reason, and Other needs a note
  await page.click('#tab-parties');
  await page.fill('#search', 'Contractor Lead');
  await card('Contractor Lead').click();
  await page.locator('#profView .log').first().click();
  await out('lost');
  await sheet('.pill:text-is("Other")').click();
  await sheet('#outSave').click();
  await page.waitForSelector('#toast:has-text("Write a short note for Other")');
  await sheet('.pill:text-is("Price Too High")').click();
  await sheet('#outSave').click();
  await settled();
  assert.deepEqual([site('S000010').stage, site('S000010').lost_reason], ['Lost / Dead', 'Price Too High']);
  await page.goBack();
  await page.click('#clearSearch');

  // ---- 4. The zombie prompt: Snooze on a site pushed 3 times ----
  await page.click('#tab-chase');
  await card('Due Two').locator('.snooze').click();
  await page.waitForSelector('.zomb');
  assert.match(await page.textContent('.zomb'), /Pushed 3 times with no progress\.Still alive\?/);
  assert.equal(await sheet('#outSave').count(), 0, 'no way to save before he answers');
  await shot('zombie');
  await sheet('.zomb button:has-text("Still alive")').click();
  await follow('3 days');
  await sheet('#outSave').click();
  await page.waitForSelector('#toast:has-text("Tap a tag to show it is still alive")');
  await tag('Decision pending');
  await sheet('#outSave').click();
  await settled();
  row = site('S000007');
  assert.deepEqual([row.last_outcome, row.push_count === '' || row.push_count === 0], ['Decision pending', true]);
  assert.equal(await page.evaluate(() => siteById('S000007').pushes), undefined);
  // Mark Lost from the prompt
  world.setCells('Sites', 'site_id', 'S000001', { push_count: 3, next_followup: world.s.dayStart_(TODAY) });
  await page.evaluate(() => refreshAll());
  await page.waitForFunction(() => siteById('S000001').pushes === 3);
  await card('Due Today').locator('.snooze').click();
  await sheet('.zomb button:has-text("Mark Lost")').click();
  assert.equal(await sheet('.outs .pill[aria-pressed=true]').textContent(), '✕ Lost');
  await page.click('#snoozeCancel');

  // ---- 5. + Order ----
  await page.click('#addOrder');
  await page.waitForSelector('#formView:not([hidden])');
  assert.equal(await page.locator('#fSave').isHidden(), true, 'step 1: pick the customer');
  await shot('order-1');
  await page.fill('#fx-q', 'Won');
  await page.locator('.pk:has(.name:text-is("Won Site"))').click();
  await shot('order-2');
  assert.equal(await page.locator('.pill[aria-pressed=true]:text-is("Tile Adhesives")').count(), 1, 'products from its last order');
  await page.click('#fSave');
  await page.waitForSelector('#toast:has-text("Type the Rs. of this order")');
  await page.fill('#fx-value', '45,000');
  await page.click('.pills .pill:text-is("Yesterday")');
  await page.fill('#f-note', 'repeat from the site');
  await page.click('#fSave');
  await page.waitForSelector('#listView:not([hidden])');
  await settled();
  let o = orders().slice(-1)[0];
  assert.deepEqual([o.value_rs, o.source, o.site_id, world.s.dayKey_(o.order_date)], [45000, 'repeat', '', addDays(TODAY, -1)]);
  assert.equal(await page.evaluate(() => tab), 'orders');
  assert.equal(await page.textContent('#lead b'), '4 orders · Rs. 1,430,000', 'this month: 85,000 + 100,000 + the 1,200,000 won above + the 45,000 of yesterday');
  // a customer with open sites asks which site won; Direct / repeat is a choice
  await page.click('#addOrder');
  await page.fill('#fx-q', 'Due Two');
  await page.locator('.pk').first().click();
  await page.waitForSelector('.sitepick');
  await page.click('#fSave');
  await page.waitForSelector('#toast:has-text("Tap which site won")');
  await page.click('.sitepick .pill:has-text("Due Two")');
  await page.fill('#fx-value', '70,000');
  await page.click('.pills .pill:text-is("Credit")');
  await page.click('#fSave');
  await settled();
  o = orders().slice(-1)[0];
  assert.deepEqual([o.value_rs, o.source, o.site_id], [70000, 'pipeline', 'S000007']);
  assert.equal(site('S000007').stage, 'Won (Order)');
  // a new customer: its number is checked against his own at once
  await page.click('#addOrder');
  await page.click('button:text-is("+ New party")');
  await page.fill('#fx-name', 'Brand New Builders');
  await page.fill('#fx-phone', '0345 1234000');
  await page.waitForSelector('#fx-dup button:has-text("Use existing: Won Site")');
  await page.fill('#fx-phone', '0300 9998877');
  await page.waitForSelector('#fx-dup:empty', { state: 'attached' });
  await page.click('.pills .pill:text-is("Dealer")');
  await page.fill('#fx-value', '20000');
  await page.click('.pills .pill:text-is("Cash")');
  await page.click('#fSave');
  await settled();
  o = orders().slice(-1)[0];
  assert.deepEqual([o.value_rs, o.source], [20000, 'direct']);
  assert.ok(world.rows('Parties').some((p) => p.party_name === 'Brand New Builders'));
  await page.waitForFunction(() => data.parties.some((p) => p.name === 'Brand New Builders' && /^P\d+$/.test(p.id)));

  // ---- 6. + Site, with "Use existing" ----
  await page.click('#addSite');
  await page.click('button:text-is("+ New party")');
  await page.fill('#fx-name', 'Whoever');
  await page.fill('#fx-phone', '0345 1110008');
  await page.click('#fx-dup button:has-text("Use existing: Sample Site")');
  assert.equal(await page.locator('.phead b').textContent(), 'Sample Site');
  await page.fill('#fx-name', 'Sample Site Two');
  await page.click('#fSave');
  await settled();
  const two = world.rows('Sites').find((r) => r.site_name === 'Sample Site Two');
  assert.equal(two.party_id, world.partyOf('S000008'), 'joined the customer it already had');
  assert.equal(await page.evaluate(() => tab), 'chase');

  // ---- 7. Fix and cancel an order ----
  await page.click('#tab-orders');
  await page.fill('#search', 'Won Site');
  await card('Won Site').first().click();
  await page.waitForSelector('#profView:not([hidden])');
  const before = orders().length;
  await page.locator('#profView .card:has-text("Rs. 85,000") button:text-is("Fix")').click();
  await page.fill('#fx-value', '90,000');
  await page.click('#fSave');
  await settled();
  assert.equal(orders().find((x) => x.order_id === 'O900001').value_rs, 90000);
  await page.waitForSelector('#profView .card:has-text("Rs. 90,000")');
  await page.locator('#profView .card:has-text("Rs. 90,000") button:text-is("Fix")').click();
  assert.equal(await page.inputValue('#fx-value'), '90,000', 'Rs. shown with thousands separators');
  await page.fill('#fx-value', '');
  await page.type('#fx-value', '1234567');
  assert.equal(await page.inputValue('#fx-value'), '1,234,567', 'separators while typing');
  await page.click('button:text-is("Cancel this order")');
  await page.click('#snoozeChoices button:text-is("No, keep it")');
  await page.waitForSelector('#formView:not([hidden])');
  await page.click('button:text-is("Cancel this order")');
  await page.click('#snoozeChoices button:text-is("Yes, cancel it")');
  await page.waitForSelector('#profView:not([hidden])');
  await settled();
  assert.equal(orders().find((x) => x.order_id === 'O900001').status, 'cancelled');
  assert.equal(await page.locator('#profView .card:has-text("Rs. 90,000")').count(), 0);
  assert.equal(orders().length, before);
  await page.goBack();

  // ---- 8. History, Edit customer ----
  await card('Won Site').first().click();
  await page.click('#profView button:text-is("History")');
  await page.waitForSelector('#histList div');
  assert.ok((await page.textContent('#histList')).includes('Order'));
  await page.goBack();
  await page.click('#profView button:text-is("Edit customer")');
  await page.fill('#fx-name', 'Won Site Traders');
  await page.click('#fSave');
  await settled();
  assert.ok(world.rows('Parties').some((p) => p.party_name === 'Won Site Traders'));
  await page.waitForSelector('#profView h2:text-is("Won Site Traders")');

  // ---- 9. Nothing may scroll sideways, and every tap target is big ----
  await page.goto('about:blank');
  await open();
  for (const t of ['chase', 'hot', 'parties', 'orders']) {
    await page.click(`#tab-${t}`);
    const small = await page.$$eval('#sites button, #sites a, #tabs .tab, #addOrder, #addSite', (els) => els.filter((e) => e.offsetParent && e.getBoundingClientRect().height < 40).map((e) => e.textContent));
    assert.deepEqual(small, [], `${t}: tap targets are at least 40 px high`);
    await noSideways(t);
  }
  for (const w of [390, 360, 320]) {
    await page.setViewportSize({ width: w, height: 800 });
    for (const t of ['chase', 'hot', 'parties', 'orders']) {
      await page.click(`#tab-${t}`);
      await noClip(`${t} at ${w} px`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= w, `no sideways scrolling at ${w} px (${t})`);
    }
  }
  await page.click('#tab-parties');
  const rowsTop = await page.$$eval('#chips .pill', (els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().top)))].length);
  assert.ok(rowsTop <= 2, 'the customer chips wrap to at most two lines');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setViewportSize({ width: 390, height: 844 });

  // ---- 10. The list the v18 page kept, and its waiting save, move to the v2 page (same kh) ----
  const w2 = buildV2World();
  fs.writeFileSync(path.join(dir, 'app2.html'), w2.s.doGet({ parameter: { k: RIA } }).getContent());
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const p2 = await ctx2.newPage();
  await p2.exposeFunction('__server', (name, argsJson) => JSON.stringify(w2.s[name](...JSON.parse(argsJson))));
  await p2.addInitScript(stub);
  p2.on('pageerror', (e) => { errors.push(e.message); console.error('page error:', e.message); });
  await p2.goto(`file://${path.join(dir, 'app2.html')}`);
  await p2.waitForFunction(() => window.fresh);
  const kh = await p2.evaluate(() => KEY);
  await p2.evaluate(([kh, today]) => {
    // what the v18 page left: its list (no customers), and a snooze of Due Today waiting (a v17-shaped save)
    localStorage.setItem('salesdiary.list.' + kh, JSON.stringify({ d: { ok: true, rep: 'RIA', sites: [{ id: 'S000001', name: 'Due Today', stage: 'Visited / Lead', followUp: today }], rules: {}, today }, g: 0 }));
    const card = JSON.parse(JSON.stringify(window.siteById('S000001')));
    card.followUp = today;
    localStorage.setItem('salesdiary.queue.' + kh, JSON.stringify([{ id: 'oldsnooze0000001', fn: 'repSnoozeSite', siteId: 'S000001', input: { followUp: 'tomorrow', saveId: 'oldsnooze0000001' }, card, state: { followUp: 'tomorrow' }, status: 'failed', failed: 1, refused: 0, message: 'Not saved: no signal.', v: 2, at: Date.now() }]));
  }, [kh, TODAY]);
  await p2.reload();
  await p2.waitForFunction(() => window.fresh);
  await p2.waitForFunction(() => !queue.length, null, { timeout: 15000 });
  assert.ok(w2.rows('Activity').some((r) => r.save_id === 'oldsnooze0000001' && r.action === 'snooze'), 'the v17-shaped save went and landed');
  assert.equal(await p2.locator('#tab-parties .count').textContent(), '9', 'the v2 page took his data, not the v18 list');
  await ctx2.close();

  // ---- 11. "New version — tap to reload": only once nothing waits to be saved ----
  stamp = '99.9';
  await page.goto('about:blank');
  await page.evaluate(() => {});
  await open();
  await page.waitForSelector('#newVer:not([hidden])');
  assert.match(await page.getAttribute('#newVer', 'href'), /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec\?k=a{64}$/);
  assert.equal(await page.getAttribute('#newVer', 'target'), '_top');
  await shot('new-version');
  stamp = null;
  assert.deepEqual(errors, []);
  await browser.close();
  console.log('v2.check.js: ok');
})().catch((e) => { console.error(e); process.exit(1); });
