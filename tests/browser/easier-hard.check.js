'use strict';
// Spec 015, the hard cases two cold reviews found (fix round 1), each in its own world: two tabs of his
// on one phone sharing the waiting saves; a save older than 5 hours sent again after the 6-hour memory
// is gone (and one past 14 days: "Not sure"); a link the admin made again taking over the saves and
// drafts kept for his old one; a waiting New Site with no kept list; + New Site / Summary before any
// data; the admin's tapped list and Back; the phone's Back after the page was opened again; no answer
// at all to the opening or to "which already landed"; exact follow-up dates in what is sent; the
// Sunday question; Clear form; the red banner's list emptied; a site gone from his list; storage
// blocked; the version before's keys forgotten with a dead link.
// Fix round 2: History's More past 6,000 rows; a dead link with a second tab open; a link made again
// after the old one's save was refused; a slow save never sent twice by another tab; a late answer to
// an old "which landed"; saves on the kept list counted once the opening fails; the built styles.
// Real doGet and server code on fake sheets; Chromium at 360 x 740.
// Run: npm run check:browser. ONLY=<case> runs one case (e.g. ONLY=tabs).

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

const { SITES, ACTIVITY, RIA, ADMIN, TODAY, addDays, weekday, buildWorld, stub } = require('./easier-world');

const RIA2 = 'b'.repeat(64);
const HOUR = 3600 * 1000;
const want = (name) => !process.env.ONLY || process.env.ONLY.split(',').includes(name);

(async () => {
  const browser = await chromium.launch();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'salesdiary-'));

  // A fresh world, its served pages, and a phone (one browser context: its tabs share storage).
  async function phone() {
    const world = buildWorld();
    const file = (k, name) => { fs.writeFileSync(path.join(dir, name), world.s.doGet({ parameter: { k } }).getContent()); return `file://${path.join(dir, name)}`; };
    const url = file(RIA, 'app.html');
    const adminUrl = file(ADMIN, 'admin.html');
    const context = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1, hasTouch: true });
    const errors = [];
    async function tab(init, at = url) {
      const page = await context.newPage();
      await page.exposeFunction('__server', (name, argsJson) => JSON.stringify(world.s[name](...JSON.parse(argsJson))));
      await page.addInitScript(stub);
      if (init) await page.addInitScript(init);
      page.on('pageerror', (e) => { errors.push(e.message); console.error('page error:', e.message); });
      await page.goto('about:blank');
      await page.goto(at);
      return page;
    }
    const sheet = (name, headers) => world.diary.getSheetByName(name).getDataRange().getValues().slice(1)
      .map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i]])));
    const site = (name) => sheet('Sites', SITES).find((r) => r.site_name === name);
    const rowsOf = (saveId) => sheet('Activity', ACTIVITY).filter((a) => a.save_id === saveId).length;
    const until = async (what, test, ms = 15000) => {
      for (const end = Date.now() + ms; Date.now() < end;) { if (await test()) return; await new Promise((r) => setTimeout(r, 50)); }
      assert.fail(`timed out: ${what}`);
    };
    const card = (page, name) => page.locator(`#sites .card:has(.name:text-is("${name}"))`);
    const done = async () => { assert.deepEqual(errors, [], 'no script error'); await context.close(); };
    return { world, url, adminUrl, file, context, tab, sheet, site, rowsOf, until, card, done, errors };
  }
  const FAST = () => { window.__timing = { resend: 400 }; };
  const OFF = () => { window.__offline = true; };
  // An Update with a note and "3 days", on the site screen.
  async function update(page, P, name, note) {
    await page.click('#tab-all');
    await P.card(page, name).locator('.name').click();
    await page.click('#u-follow .pill:has-text("3 days")');
    await page.fill('#u-note', note);
    await page.click('#save');
  }

  if (want('tabs')) {
    // P1 (review e5): two tabs of his, no signal. B saves; A saves (writing the stored queue); B is
    // closed. B's save is kept in the stored queue and sent, once, when A has signal again.
    console.error('case tabs');
    const P = await phone();
    const A = await P.tab(FAST);
    await A.waitForFunction(() => window.fresh);
    const B = await P.tab(FAST);
    await B.waitForFunction(() => window.fresh);
    await A.evaluate(() => { window.__offline = true; });
    await B.evaluate(() => { window.__offline = true; });
    await update(B, P, 'Later Site', 'from tab B');
    await B.waitForSelector('#unsent:not([hidden])');
    const bId = await B.evaluate(() => queue[0].id);
    await A.click('#tab-chase');
    await P.card(A, 'Due Two').locator('button.met').click();
    await A.waitForFunction(() => queue.some((e) => e.status === 'failed' && e.quick));
    assert.deepEqual(await A.evaluate(() => JSON.parse(localStorage.getItem(QUEUE_KEY)).length), 2, "the stored queue holds both tabs' saves");
    await B.close({ runBeforeUnload: true });
    await A.evaluate(() => { window.__offline = false; window.dispatchEvent(new Event('online')); });
    await P.until("B's save sent by A", () => P.site('Later Site').last_note === 'from tab B' && P.site('Due Two').last_note === 'Met');
    await A.waitForFunction(() => !queue.length);
    assert.equal(P.rowsOf(bId), 1, 'written once');
    // A third tab opened now has nothing waiting (none brought back).
    const C = await P.tab(FAST);
    await C.waitForFunction(() => window.fresh);
    await C.waitForTimeout(600);
    assert.equal(await C.evaluate(() => queue.length), 0);
    // Both tabs save with no signal, then both get it back: every save lands once, and neither tab
    // brings back one the other sent (deletions win).
    await A.evaluate(() => { window.__offline = true; });
    await C.evaluate(() => { window.__offline = true; });
    await update(A, P, 'Due Today', 'tab A again');
    await update(C, P, 'Late Quote', 'tab C again');
    await A.waitForFunction(() => queue.length === 2 && queue.every((e) => e.status === 'failed'));
    await C.waitForFunction(() => queue.length === 2 && queue.every((e) => e.status === 'failed'));
    const ids = await A.evaluate(() => queue.map((e) => e.id));
    await A.evaluate(() => { window.__offline = false; window.dispatchEvent(new Event('online')); });
    await C.evaluate(() => { window.__offline = false; window.dispatchEvent(new Event('online')); });
    await P.until('both landed', () => P.site('Due Today').last_note === 'tab A again' && P.site('Late Quote').last_note === 'tab C again');
    const dump = () => JSON.stringify([queue.map((e) => [e.id, e.status, e.message]), gone, localStorage.getItem(GONE_KEY), JSON.parse(localStorage.getItem(QUEUE_KEY)).map((e) => e.id), asking, sending, lastAsk, Date.now()]);
    await P.until('both tabs empty', async () => !(await A.evaluate(() => queue.length)) && !(await C.evaluate(() => queue.length))).catch(async (e) => {
      console.error('A', await A.evaluate(dump), '\nC', await C.evaluate(dump), ids);
      throw e;
    });
    await A.waitForTimeout(1200);
    for (const id of ids) assert.equal(P.rowsOf(id), 1, `${id} written once`);
    assert.equal(await A.evaluate(() => queue.length + JSON.parse(localStorage.getItem(QUEUE_KEY)).length), 0, 'none brought back');
    assert.equal(await A.isHidden('#unsent'), true);
    await P.done();
  }

  if (want('old')) {
    // P2 / S1 (review e1): a save that failed 6 hours ago, the 6-hour memory gone: Google looks it up in
    // its history and it goes again (never "Not sure"); one from 15 days ago is looked up the same way (whole column) and goes again; one from 35 days ago is "Not sure".
    console.error('case old');
    const P = await phone();
    let page = await P.tab();
    const aged = async (name, note, ms) => {
      await page.waitForFunction(() => window.fresh);
      await page.evaluate(() => { window.__offline = true; });
      await update(page, P, name, note);
      await page.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed');
      await page.evaluate((t) => { queue[0].at -= t; queue[0].first -= t; saveQueue(); }, ms);
      await page.close();
      P.world.cache._store.clear();
      page = await P.tab();
      await page.waitForFunction(() => window.fresh);
    };
    await aged('Later Site', 'six hours ago', 6 * HOUR);
    await P.until('the 6-hour-old save landed', () => P.site('Later Site').last_note === 'six hours ago');
    await page.waitForFunction(() => !queue.length);
    // Fix round 4: Google answers "which landed" for certain only within the life of its pending entries (30 days, less a day):
    // a save older than that is "Not sure" (15 days ago is still looked up and goes again).
    await aged('Due Today', 'fifteen days ago', 15 * 24 * HOUR);
    await P.until('the 15-day-old save, known not landed, went', () => P.site('Due Today').last_note === 'fifteen days ago');
    await page.waitForFunction(() => !queue.length);
    await aged('Due Two', 'thirty-five days ago', 35 * 24 * HOUR);
    await page.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed' && /^Not sure/.test(queue[0].message));
    assert.equal(await page.evaluate(() => queue[0].message), 'Not sure it was saved. Open it to check.');
    assert.equal(P.site('Due Two').last_note === 'thirty-five days ago', false, 'never sent by itself');
    // He checks it and saves it himself.
    await page.click('#tab-all');
    await P.card(page, 'Due Two').locator('.name').click();
    await page.click('#save');
    await P.until('he saved it', () => P.site('Due Two').last_note === 'thirty-five days ago');
    await P.done();
  }

  if (want('halfmade')) {
    // Spec 017 fix rounds 4-6: a save Google began and then failed (its pending entry is there, no Activity row) is never run
    // again under that save ID. The page shows the SHEET's site (its note, not his unsaved one), "Not sure", and keeps what he
    // typed in the Update form for the site screen. Both ways it is found: sent at once, or (older than 5 hours) asked about first.
    console.error('case halfmade');
    for (const aged of [false, true]) {
      const P = await phone();
      const page = await P.tab(FAST);
      await page.waitForFunction(() => window.fresh);
      await page.evaluate(OFF);
      await update(page, P, 'Due Today', 'half made note');
      await page.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed');
      const oldId = await page.evaluate(() => queue[0].id);
      if (aged) await page.evaluate(() => { queue[0].at -= 6 * 3600 * 1000; queue[0].first -= 6 * 3600 * 1000; saveQueue(); });
      P.world.props._store.set(`pending:RIA:${oldId}`, JSON.stringify({ at: Date.now() - 10 * 60 * 1000, siteId: 'S000001', ids: [] }));
      await page.evaluate(() => { window.__offline = false; });
      await page.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed' && /^Not sure/.test(queue[0].message), null, { timeout: 15000 });
      assert.equal(await page.evaluate(() => queue[0].dead), 1, 'that save ID is dead');
      assert.equal(P.site('Due Today').last_note, 'first visit', 'never run again');
      assert.equal(P.rowsOf(oldId), 0);
      // Tapping it: the SITE screen as the sheet has it (no form), the dead save gone, the plain line.
      await P.card(page, 'Due Today').locator('.name').click();
      await page.waitForFunction(() => screen === 'site');
      assert.equal(await page.evaluate(() => queue.length), 0, 'the dead save is gone');
      assert.equal(await page.textContent('#u-problem'), 'Not sure it was saved. Check the site, then save again if needed.');
      assert.equal(await page.isHidden('#unsent'), true, 'no banner');
      const said = await page.textContent('#siteHead .said');
      assert.ok(said.includes('first visit') && !said.includes('half made note'), `the screen shows the sheet's note: ${said}`);
      assert.equal(await page.inputValue('#u-note'), 'half made note', 'his typing is in the Update form');
      assert.notEqual(await page.evaluate(() => upd.saveId), oldId, 'under a new save ID');
      await page.click('#u-follow .pill:has-text("3 days")');
      await page.click('#save');
      await P.until('he saved it again', () => P.site('Due Today').last_note === 'half made note');
      await P.done();
    }
  }

  if (want('halfsite')) {
    // Spec 017 fix round 5: a NEW site Google began and failed. (a) The row landed: after signal it is his one real card,
    // "Saved earlier", no banner, no ghost, no second site. (b) The row never landed: a dead entry; opening it gives the
    // form a new save ID and the temporary card goes; Save makes exactly one site.
    console.error('case halfsite');
    for (const landed of [true, false]) {
      const P = await phone();
      const page = await P.tab(FAST);
      await page.waitForFunction(() => window.fresh);
      await page.evaluate(OFF);
      await page.click('#newSite');
      await page.fill('#f-name', landed ? 'Half Made' : 'Never Landed');
      await page.click('#f-buyer .pill:has-text("Dealer")');
      await page.fill('#f-phone', '0345 7776655');
      await page.click('#f-follow .pill:has-text("Tomorrow")').catch(() => {});
      await page.click('#save');
      await page.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed');
      const oldId = await page.evaluate(() => queue[0].id);
      const siteId = landed ? 'S000050' : 'S000051';
      if (landed) {
        const sites = P.world.diary.getSheetByName('Sites');
        const row = SITES.map((h) => ({ site_id: siteId, rep: 'RIA', region: 'North', site_name: 'Half Made', buyer_type: 'Dealer', contact_phone: '923457776655',
          stage: 'Visited / Lead', created_at: new Date(), updated_at: new Date(), worked_at: new Date() })[h] ?? '');
        sites.getRange(sites.getLastRow() + 1, 1, 1, row.length).setValues([row]);
      }
      P.world.props._store.set(`pending:RIA:${oldId}`, JSON.stringify({ at: Date.now() - 10 * 60 * 1000, siteId, ids: [] }));
      await page.evaluate(() => { window.__offline = false; });
      if (landed) {
        await page.waitForFunction(() => queue.length === 0, null, { timeout: 15000 });
        await page.waitForSelector('#sites .card:has(.name:text-is("Half Made"))');
        assert.equal(await page.locator('#sites .card:has(.name:text-is("Half Made"))').count(), 1, 'one real card, no ghost');
        assert.equal(await page.isHidden('#unsent'), true, 'no banner');
        assert.equal(P.sheet('Sites', SITES).filter((r) => r.site_name === 'Half Made').length, 1);
      } else {
        await page.waitForFunction(() => queue.length === 1 && queue[0].dead === 1, null, { timeout: 15000 });
        await P.card(page, 'Never Landed').locator('.name').click();
        const renewed = await page.evaluate(() => queue[0].state.saveId);
        assert.notEqual(renewed, oldId, 'a new save ID');
        // Back (without saving): the list and the banner agree: one card, one "not saved"
        await page.click('#cancel');
        assert.equal(await page.locator('#sites .card:has(.name:text-is("Never Landed"))').count(), 1, 'its card stays, under the new ID');
        assert.equal(await page.isHidden('#unsent'), false);
        await P.card(page, 'Never Landed').locator('.name').click();
        await page.click('#save');
        await P.until('made once', () => P.sheet('Sites', SITES).filter((r) => r.site_name === 'Never Landed').length === 1);
        await page.waitForFunction(() => !queue.length);
        assert.equal(P.sheet('Sites', SITES).filter((r) => r.site_name === 'Never Landed').length, 1);
      }
      await P.done();
    }
  }

  if (want('relink')) {
    // S5 / P4: the admin made his link again. On the new link's first good open, the saves waiting and
    // the drafts kept for the old one (same salesman) move over and go; the old link's keys are gone.
    console.error('case relink');
    const P = await phone();
    let page = await P.tab();
    await page.waitForFunction(() => window.fresh);
    await page.evaluate(() => { window.__offline = true; });
    await update(page, P, 'Later Site', 'on the old link');
    await page.waitForSelector('#unsent:not([hidden])');
    await page.click('#newSite');
    await page.fill('#f-name', 'Half Typed');
    await page.click('#cancel');
    const oldHash = await page.evaluate(() => KEY);
    await page.close();
    const links = P.world.diary.getSheetByName('Links');
    links.getRange(2, 3).setValues([[RIA2]]);
    page = await P.tab(null, P.file(RIA2, 'app2.html'));
    await page.waitForFunction(() => window.fresh);
    await P.until('the old link\'s save sent', () => P.site('Later Site').last_note === 'on the old link');
    await page.waitForFunction(() => !queue.length);
    const keys = await page.evaluate(() => Object.keys(localStorage));
    assert.deepEqual(keys.filter((x) => x.includes(oldHash)), [`salesdiary.dead.${oldHash}`], 'the old link\'s keys are gone (its open tabs told)');
    await page.click('#newSite');
    assert.equal(await page.inputValue('#f-name'), 'Half Typed', 'his draft moved over');
    await P.done();
  }

  if (want('nolist')) {
    // P5 (review e2): a New Site waiting in the queue, but no kept list (storage full): the page opens.
    console.error('case nolist');
    const P = await phone();
    let page = await P.tab();
    await page.waitForFunction(() => window.fresh);
    await page.evaluate(() => { window.__offline = true; });
    await page.click('#newSite');
    await page.fill('#f-name', 'Offline Site');
    await page.click('#f-buyer .pill:has-text("Dealer")');
    await page.fill('#f-phone', '0345 9998888');
    await page.click('#f-follow .pill:has-text("Tomorrow")').catch(() => {});
    await page.click('#save');
    // (not sent: one still on its way when the app closes waits up to 2 minutes, Build note 26)
    await page.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed');
    await page.evaluate(() => { localStorage.removeItem(listKey()); });
    await page.close();
    page = await P.tab();
    await page.waitForFunction(() => window.fresh);
    await P.until('the new site saved', () => !!P.site('Offline Site'));
    await P.done();
  }

  if (want('nodata')) {
    // P6 (review e10): first open with no signal: no + New Site or Summary to tap before his data.
    console.error('case nodata');
    const P = await phone();
    const page = await P.tab(OFF);
    await page.waitForSelector('#loadRetry:not([hidden])');
    assert.equal(await page.textContent('#loadMsg'), "Couldn't open your diary: no signal.");
    assert.equal(await page.isVisible('#newSite'), false);
    assert.equal(await page.isVisible('#summary'), false);
    await page.evaluate(() => { document.getElementById('newSite').click(); document.getElementById('summary').click(); });
    assert.deepEqual(await page.evaluate(() => [screen, nav.d]), ['list', 0], 'nothing opened, no step on Back');
    await page.evaluate(() => { window.__offline = false; });
    await page.click('#loadRetry');
    await page.waitForFunction(() => window.fresh);
    assert.equal(await page.isVisible('#newSite'), true);
    await P.done();
  }

  if (want('admin')) {
    // P7 (review e8): the admin's tapped list → a site → Cancel: back on the tapped list, one step
    // deep (the phone's Back closes it, still in the app); a tab tapped from a tapped list: none.
    console.error('case admin');
    const P = await phone();
    const page = await P.tab(null, P.adminUrl);
    await page.waitForFunction(() => window.fresh);
    await page.click('#atab-team');
    await page.locator('.card.team[data-rep="RIA"] .chip').first().click();
    await page.locator('#sites .card .name').first().click();
    await page.click('#cancel');
    assert.deepEqual(await page.evaluate(() => [!!A.drill, nav.d]), [true, 1], 'back on the tapped list');
    await page.goBack();
    await page.waitForFunction(() => !A.drill);
    assert.equal(await page.evaluate(() => nav.d), 0);
    assert.ok(page.url().endsWith('admin.html'), 'still in the app');
    await page.locator('.card.team[data-rep="RIA"] .chip').first().click();
    await page.locator('#sites .card .name').first().click();
    await page.fill('#u-note', 'admin note');
    await page.click('#u-follow .pill:has-text("3 days")');
    await page.click('#save');
    await page.waitForSelector('#toast:has-text("Saved")');
    assert.deepEqual(await page.evaluate(() => [!!A.drill, nav.d]), [true, 1], 'Save: back on the tapped list too');
    await page.click('#atab-today');
    await page.waitForTimeout(300);
    assert.deepEqual(await page.evaluate(() => [nav.d, history.state && history.state.d]), [0, 0], 'a tab from a tapped list: no step left');
    await P.done();
  }

  if (want('reload')) {
    // P8 (review e4): the page opened again while two screens deep: the phone's Back still works (the
    // steps left from before are passed over, never a Back that does nothing twice).
    console.error('case reload');
    const P = await phone();
    const page = await P.tab();
    await page.waitForFunction(() => window.fresh);
    await page.click('#tab-all');
    await P.card(page, 'Late Quote').locator('.name').click();
    await page.click('#editDetails');
    assert.equal(await page.evaluate(() => nav.d), 2);
    await page.reload();
    await page.waitForFunction(() => window.fresh);
    await page.click('#tab-all');
    await P.card(page, 'Late Quote').locator('.name').click();
    await page.goBack();
    await page.waitForFunction(() => screen === 'list');
    await page.goBack();
    await page.waitForTimeout(300);
    await page.goBack().catch(() => {});
    await page.waitForTimeout(300);
    assert.equal(page.url(), 'about:blank', 'the third Back leaves (the list was the first page)');
    // Two steps back at once ("Is this a new person?" → Yes) leaves nothing stale: the next Back works.
    const p2 = await P.tab();
    await p2.waitForFunction(() => window.fresh);
    await p2.click('#tab-all');
    await P.card(p2, 'Later Site').locator('.name').click();
    await p2.click('#editDetails');
    await p2.fill('#f-phone', '0345 1112223');
    await p2.click('#save');
    await p2.waitForSelector('#snoozeSheet:not([hidden])');
    await p2.click('#snoozeChoices button:has-text("Yes")');
    await p2.waitForTimeout(400);
    assert.deepEqual(await p2.evaluate(() => [nav.d, history.state.d]), [await p2.evaluate(() => nav.d), await p2.evaluate(() => nav.d)]);
    await p2.waitForFunction(() => screen === 'list' || screen === 'site');
    if (await p2.evaluate(() => screen === 'site')) {
      await p2.goBack();
      await p2.waitForFunction(() => screen === 'list');
    }
    await P.card(p2, 'Due Today').locator('.name').click();
    await p2.goBack();
    await p2.waitForFunction(() => screen === 'list');
    assert.ok(p2.url().endsWith('app.html'), 'Back closed the site, in the app');
    await P.done();
  }

  if (want('giveup')) {
    // P9: no answer at all to the opening: given up on like a save (Try again), a late reply still
    // counts; no answer to "which already landed": given up on, asked again later.
    console.error('case giveup');
    const P = await phone();
    let page = await P.tab(() => { window.__timing = { giveUp: 800, resend: 400 }; window.__hold = { repLoad: 2500 }; });
    await page.waitForSelector('#loadRetry:not([hidden])', { timeout: 2000 });
    assert.equal(await page.textContent('#loadMsg'), "Couldn't open your diary: no signal.");
    await page.waitForFunction(() => window.fresh);
    assert.equal(await page.isHidden('#loadRetry'), true, 'the late reply counts');
    await page.evaluate(() => { window.__offline = true; });
    await update(page, P, 'Later Site', 'asked again');
    await page.waitForFunction(() => queue.length && queue[0].status === 'failed');
    // (the first ask's answer comes 1.2 s late: after it was given up on at 0.8 s)
    const first = await page.evaluate(() => { window.__offline = false; window.__hold.repSaveStatus = 1200; lastAsk = 0; window.dispatchEvent(new Event('online')); return Date.now(); });
    await page.waitForFunction(() => asking);
    await page.waitForFunction(() => !asking, null, { timeout: 2000 });
    // Fix round 2 (R8): asked again while the first answer is still on its way; the first, late,
    // never ends the second ask (nor sends anything).
    await page.evaluate(() => { window.__hold.repSaveStatus = 5000; lastAsk = 0; window.__calls.length = 0; window.dispatchEvent(new Event('online')); });
    await page.waitForFunction(() => asking);
    const second = await page.evaluate(() => asking);
    await page.waitForFunction((t) => Date.now() > t + 1350, first);
    assert.equal(await page.evaluate(() => asking), second, 'the late first answer is ignored');
    assert.deepEqual(await page.evaluate(() => window.__calls.filter((c) => c === 'repUpdateSite')), [], 'nothing sent on it');
    await page.waitForFunction(() => !asking);
    await page.evaluate(() => { window.__hold.repSaveStatus = 0; lastAsk = 0; window.dispatchEvent(new Event('online')); });
    await P.until('asked again and sent', () => P.site('Later Site').last_note === 'asked again');
    await P.done();
  }

  if (want('dates')) {
    // P10: Update, Snooze and New Site send the exact day the button showed, so a late resend keeps it.
    console.error('case dates');
    const P = await phone();
    const page = await P.tab();
    await page.waitForFunction(() => window.fresh);
    await page.evaluate(() => { window.__offline = true; });
    await update(page, P, 'Later Site', 'dated');
    await page.click('#tab-chase');
    await P.card(page, 'Due Today').locator('.snooze').click();
    await page.click('#snoozeChoices .big >> nth=0');
    await page.click('#newSite');
    await page.fill('#f-name', 'Dated Site');
    await page.click('#f-buyer .pill:has-text("Dealer")');
    await page.fill('#f-phone', '0345 9998877');
    await page.click('#save');
    await page.waitForFunction(() => queue.length === 3 && queue.every((e) => e.status === 'failed'));
    const sent = await page.evaluate(() => queue.map((e) => [e.fn, e.input.followUp]));
    for (const [fn, f] of sent) assert.match(f, /^\d{4}-\d{2}-\d{2}$/, `${fn} sends a date, not "${f}"`);
    assert.ok(sent[0][1] > TODAY && weekday(sent[0][1]) !== 0, 'Update: 3 days, never a Sunday');
    assert.equal(sent[1][1], (() => { const d = addDays(TODAY, 1); return weekday(d) ? d : addDays(d, 1); })(), 'Snooze: tomorrow');
    await page.evaluate(() => { window.__offline = false; window.dispatchEvent(new Event('online')); });
    await page.waitForFunction(() => !queue.length);
    await P.done();
  }

  if (want('nits')) {
    console.error('case nits');
    const P = await phone();
    const page = await P.tab();
    await page.waitForFunction(() => window.fresh);
    // The Sunday question (review e9): Back (or Pick another) leaves the box empty, Yes keeps Sunday.
    await page.click('#tab-all');
    await P.card(page, 'Later Site').locator('.name').click();
    await page.click('#u-follow .pill:has-text("Pick date")');
    let sunday = addDays(TODAY, 1);
    while (weekday(sunday)) sunday = addDays(sunday, 1);
    await page.fill('#u-date', sunday);
    await page.waitForSelector('#snoozeSheet:not([hidden])');
    assert.equal(await page.inputValue('#u-date'), '', 'empty while he is asked');
    await page.goBack();
    await page.waitForSelector('#snoozeSheet', { state: 'hidden' });
    assert.deepEqual([await page.inputValue('#u-date'), await page.evaluate(() => upd.date)], ['', ''], 'Back: no Sunday left in the box');
    await page.fill('#u-date', sunday);
    await page.click('#snoozeChoices button:has-text("Yes")');
    assert.deepEqual([await page.inputValue('#u-date'), await page.evaluate(() => upd.date)], [sunday, sunday], 'Yes: Sunday');
    await page.click('#cancel');
    // Clear form: "Save without a number?" and the phone note go too.
    await page.click('#newSite');
    await page.fill('#f-name', 'No Number');
    await page.click('#f-buyer .pill:has-text("Dealer")');
    await page.click('#save');
    assert.equal(await page.textContent('#save'), 'Save without a number?');
    await page.click('#clearForm');
    await page.click('#snoozeChoices button:has-text("Yes, clear it")');
    assert.equal(await page.textContent('#save'), 'Save');
    assert.equal(await page.evaluate(() => confirmNoNumber), false);
    await page.click('#cancel');
    // The red banner's list: when its last save goes, the list as it was (search and areas back).
    await page.evaluate(() => { window.__refuse = true; });
    await page.click('#tab-all');
    await P.card(page, 'Due Two').locator('.name').click();
    await page.click('#u-follow .pill:has-text("3 days")');
    await page.click('#save');
    await page.waitForSelector('#unsent:not([hidden])');
    await page.click('#unsent');
    assert.equal(await page.isHidden('#searchBox'), true, 'no search on the banner\'s list');
    await page.evaluate(() => { window.__refuse = false; });
    await page.locator('#sites .card.failed .name').click();
    await page.click('#save');
    await page.waitForSelector('#toast:has-text("Saved")');
    await page.waitForFunction(() => !banList);
    assert.equal(await page.locator('#sites .card').count() > 1, true, 'his list as it was');
    // A site that left his list while its Update was open: a plain word, back to the list.
    await P.card(page, 'Later Site').locator('.name').click();
    await page.evaluate(() => { data.sites = data.sites.filter((x) => x.name !== 'Later Site'); });
    await page.click('#save');
    assert.equal(await page.textContent('#toast'), "That site isn't in your list any more.");
    assert.equal(await page.evaluate(() => screen), 'list');
    await P.done();
  }

  if (want('blocked')) {
    // Storage blocked: Open <site> from the New Site form and Back keeps the form (in the page).
    console.error('case blocked');
    const P = await phone();
    const page = await P.tab(() => {
      Storage.prototype.setItem = function () { throw new Error('blocked'); };
    });
    await page.waitForFunction(() => window.fresh);
    await page.click('#newSite');
    await page.fill('#f-name', 'Kept In Page');
    await page.fill('#f-phone', '0300 1234567');
    await page.click('#dupes button');
    await page.waitForSelector('#siteView:not([hidden])');
    await page.goBack();
    await page.waitForSelector('#formView:not([hidden])');
    assert.equal(await page.inputValue('#f-name'), 'Kept In Page');
    await P.done();
  }

  if (want('css')) {
    // ADR-0017: the built (minified) styles are the same styles as the readable ones. The salesman's and
    // the admin's pages, the Links window and the error page, each built both ways: every element's
    // computed style the same, all screens shown (scripts removed, [hidden] forced off), at a phone's
    // width and at the laptop's (the wide layout, 900 px and over).
    console.error('case css');
    const world = buildWorld();
    const { build } = require('../../scripts/build');
    const { DIST_DIR } = require('../helpers/dist');
    const readableDir = fs.mkdtempSync(path.join(os.tmpdir(), 'salesdiary-readable-'));
    build({ outDir: path.join(readableDir, 'out'), minify: false });
    const readable = (name) => fs.readFileSync(path.join(readableDir, 'out', `${name}.html`), 'utf8');
    const built = (name) => fs.readFileSync(path.join(DIST_DIR, `${name}.html`), 'utf8');
    const still = (html) => html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '').replace('</head>', '<style>[hidden]{display:block!important}</style></head>');
    const computed = () => [...document.querySelectorAll('*')].map((n) => { const c = getComputedStyle(n); return [...c].map((p) => c.getPropertyValue(p)).join('|'); });
    const pages = [];
    for (const [k, name] of [[RIA, 'RepPage'], [ADMIN, 'AdminPage']]) {
      const served = world.s.doGet({ parameter: { k } }).getContent();
      const data = /<div id="data" hidden>[^<]*<\/div>/.exec(served)[0];
      assert.ok(served.includes(built(name).slice(0, 300).replace('<?= data ?>', '')), `${name}: doGet serves the built page`);
      pages.push([name, still(served), still(readable(name).replace(/<div id="data" hidden><\?= data \?><\/div>/, data))]);
    }
    for (const name of ['Links', 'Page']) pages.push([name, still(built(name)), still(readable(name))]);
    let compared = 0;
    for (const width of [360, 1280]) {
      const context = await browser.newContext({ viewport: { width, height: 740 } });
      const page = await context.newPage();
      for (const [name, tight, plain] of pages) {
        assert.ok(plain.length > tight.length, `${name}: the built page is smaller`);
        await page.setContent(tight);
        const a = await page.evaluate(computed);
        await page.setContent(plain);
        const b = await page.evaluate(computed);
        assert.ok(a.length > 5 && a.length === b.length, `${name}: same elements`);
        for (let i = 0; i < a.length; i++) assert.equal(a[i], b[i], `${name} at ${width} px: element ${i} styled differently`);
        compared += a.length;
      }
      await context.close();
    }
    assert.ok(compared > 600, `${compared} elements compared`);
    fs.rmSync(readableDir, { recursive: true, force: true });
  }

  if (want('gone')) {
    // Fix round 2 (R4, review n6): a mistyped or dead link with no kept list never wipes anything but
    // its own: what the version before kept under a salesman code stays for his first good open. With
    // his kept list (it says whose), those keys of his go too; another link's and the admin's never.
    console.error('case gone');
    const P = await phone();
    const seed = () => {
      if (location.protocol === 'file:' && !localStorage.getItem('seeded')) {
        localStorage.setItem('seeded', '1');
        localStorage.setItem('salesdiary.queue.RIA', '[]');
        localStorage.setItem('salesdiary.draft.RIA.update.S000001', '{}');
        localStorage.setItem('salesdiary.queue.AUR', '[]');
        localStorage.setItem('salesdiary.list.' + 'd'.repeat(32), '{}');
        localStorage.setItem('salesdiary.draft.admin', '{}');
      }
    };
    const typo = await P.tab(seed, P.file('e'.repeat(64), 'typo.html'));
    await typo.waitForSelector('#gone');
    const mine = async (p) => (await p.evaluate(() => Object.keys(localStorage))).filter((x) => x.startsWith('salesdiary.') && !x.startsWith('salesdiary.dead.')).sort();
    assert.deepEqual(await mine(typo), ['salesdiary.draft.RIA.update.S000001', 'salesdiary.draft.admin', `salesdiary.list.${'d'.repeat(32)}`,
      'salesdiary.queue.AUR', 'salesdiary.queue.RIA'], 'a mistyped link wipes nothing');
    await typo.close();
    // His own link, opened once (his kept list), then cancelled.
    const page = await P.tab();
    await page.waitForFunction(() => window.fresh);
    await page.evaluate(() => {
      localStorage.setItem('salesdiary.queue.RIA', '[]');
      localStorage.setItem('salesdiary.draft.RIA.update.S000001', '{}');
      localStorage.setItem('salesdiary.queue.AUR', '[]');
      localStorage.setItem('salesdiary.list.' + 'd'.repeat(32), '{}');
      localStorage.setItem('salesdiary.draft.admin', '{}');
    });
    P.world.diary.getSheetByName('Links').getRange(2, 4).setValues([[false]]);
    await page.reload();
    await page.waitForSelector('#gone');
    assert.deepEqual(await mine(page), ['salesdiary.draft.admin', `salesdiary.list.${'d'.repeat(32)}`, 'salesdiary.queue.AUR']);
    await P.done();
  }

  if (want('deadtabs')) {
    // Fix round 2 (R5, review n5): a dead link with a second tab of it open (a save waiting in it): the
    // wipe sticks; the other tab forgets too and writes nothing back.
    console.error('case deadtabs');
    const P = await phone();
    const B = await P.tab(() => { window.__timing = { resend: 400 }; });
    await B.waitForFunction(() => window.fresh);
    await B.evaluate(() => { window.__offline = true; });
    await update(B, P, 'Later Site', 'private note');
    await B.waitForSelector('#unsent:not([hidden])');
    const hash = await B.evaluate(() => KEY);
    P.world.diary.getSheetByName('Links').getRange(2, 4).setValues([[false]]);
    const A = await P.tab(() => { window.__timing = { resend: 400 }; });
    await A.waitForSelector('#gone');
    await B.waitForSelector('#gone');
    await A.waitForTimeout(1500);
    const left = await A.evaluate(() => Object.keys(localStorage).map((x) => [x, localStorage.getItem(x)]));
    assert.deepEqual(left.filter(([x]) => x.includes(hash)).map(([x]) => x), [`salesdiary.dead.${hash}`], 'only the mark is left');
    assert.ok(!left.some(([, v]) => v.includes('private note')), 'his note is gone from the phone');
    await B.close({ runBeforeUnload: true });
    const after = await A.evaluate(() => Object.keys(localStorage).filter((x) => x.startsWith('salesdiary.')));
    assert.deepEqual(after.filter((x) => x.includes(hash)), [`salesdiary.dead.${hash}`], 'closing the other tab writes nothing back');
    // The admin turns it on again: the next open works and the mark goes.
    P.world.diary.getSheetByName('Links').getRange(2, 4).setValues([[true]]);
    const C = await P.tab();
    await C.waitForFunction(() => window.fresh);
    assert.equal(await C.evaluate(() => localStorage.getItem(DEAD_KEY)), null);
    await P.done();
  }

  if (want('relink2')) {
    // Fix round 2 (R6, review n3): the old link was cancelled while its tab was open; its waiting save
    // was refused ("This link doesn't work"). The new link takes it over and sends it normally; the
    // old tab stops and never writes the old keys back.
    console.error('case relink2');
    const P = await phone();
    const A = await P.tab(() => { window.__timing = { resend: 400 }; });
    await A.waitForFunction(() => window.fresh);
    const oldHash = await A.evaluate(() => KEY);
    P.world.diary.getSheetByName('Links').getRange(2, 3).setValues([[RIA2]]);
    await update(A, P, 'Later Site', 'old link save');
    await A.waitForFunction(() => queue.length && queue[0].refused && /doesn't work/.test(queue[0].message));
    const B = await P.tab(null, P.file(RIA2, 'app2.html'));
    await B.waitForFunction(() => window.fresh);
    await P.until('the old link\'s save sent', () => P.site('Later Site').last_note === 'old link save');
    await B.waitForFunction(() => !queue.length);
    assert.equal(await B.isHidden('#unsent'), true, 'not shown as refused');
    await A.waitForSelector('#gone');
    await A.waitForTimeout(1200);
    const keys = await B.evaluate(() => Object.keys(localStorage));
    assert.deepEqual(keys.filter((x) => x.includes(oldHash)), [`salesdiary.dead.${oldHash}`], 'the old tab wrote nothing back');
    await P.done();
  }

  if (want('slow')) {
    // Fix round 2 (R7, review n4): two tabs with signal; B's save is slow. A (the sender) hears of it
    // and leaves it to B: sent once, written once.
    console.error('case slow');
    const P = await phone();
    const A = await P.tab(FAST);
    await A.waitForFunction(() => window.fresh);
    const B = await P.tab(FAST);
    await B.waitForFunction(() => window.fresh);
    await A.evaluate(() => { lastAsk = 0; sender(); window.__calls.length = 0; });
    await B.evaluate(() => { window.__hold.repUpdateSite = 4000; window.__calls.length = 0; });
    await update(B, P, 'Later Site', 'slow save');
    await P.until('written', () => P.site('Later Site').last_note === 'slow save', 10000);
    await A.waitForTimeout(1500);
    const calls = async (p) => (await p.evaluate(() => window.__calls)).filter((c) => c === 'repUpdateSite').length;
    assert.deepEqual([await calls(A), await calls(B)], [0, 1], 'sent once, by B');
    assert.equal(P.sheet('Activity', ACTIVITY).filter((a) => a.note === 'slow save').length, 1);
    await P.until('both queues empty', async () => !(await A.evaluate(() => queue.length)) && !(await B.evaluate(() => queue.length)));
    await P.done();
  }

  if (want('refusedtabs')) {
    // Fix round 2 (R8): a refusal in one tab counts in the other: A's save, not sent (no signal), is
    // sent by B (the sender then) and refused; B is closed; A, the sender now, never sends it by itself.
    console.error('case refusedtabs');
    const P = await phone();
    const A = await P.tab(FAST);
    await A.waitForFunction(() => window.fresh);
    const B = await P.tab(FAST);
    await B.waitForFunction(() => window.fresh);
    await A.evaluate(() => { window.__offline = true; });
    await B.evaluate(() => { window.__offline = true; });
    await update(A, P, 'Later Site', 'refused in B');
    await A.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed');
    const id = await A.evaluate(() => queue[0].id);
    await B.waitForFunction((x) => queue.some((e) => e.id === x), id);
    await B.evaluate(() => { localStorage.setItem(TAB_KEY, JSON.stringify({ t: TAB, at: Date.now() })); window.__refuse = true;
      window.__offline = false; lastAsk = 0; window.dispatchEvent(new Event('online')); });
    await B.waitForFunction((x) => queue.some((e) => e.id === x && e.refused), id);
    await A.waitForFunction((x) => queue.some((e) => e.id === x && e.refused), id, { timeout: 5000 });
    await B.close({ runBeforeUnload: true });
    await A.evaluate(() => { window.__calls.length = 0; window.__offline = false; queue.forEach((e) => { e.wait = 0; }); lastAsk = 0;
      window.dispatchEvent(new Event('online')); });
    await A.waitForTimeout(1500);
    assert.deepEqual(await A.evaluate(() => window.__calls.filter((c) => c === 'repUpdateSite')), [], 'never sent again by itself');
    assert.equal(await A.textContent('#unsent'), '1 not saved. Tap to see.');
    await P.done();
  }

  if (want('clock')) {
    // Fix round 3 (T4, review n8): a phone clock 3 hours slow or fast. A save was on its way when the
    // app closed (no kept list; the admin's page keeps none): opened again with signal, it goes as
    // soon as its hands-off time (here 1.5 s) is over in Google's time, never hours later.
    console.error('case clock');
    for (const [who, skew] of [['salesman', -3], ['salesman', 3], ['admin', -3], ['admin', 3]]) {
      const P = await phone();
      const init = `(() => { const real = Date.now; Date.now = () => real() + ${skew * HOUR}; window.__timing = { resend: 300, giveUp: 1500 }; })()`;
      const at = who === 'admin' ? P.adminUrl : P.url;
      let page = await P.tab(init, at);
      await page.waitForFunction(() => window.fresh);
      await page.evaluate(() => { window.__hold.repUpdateSite = window.__hold.adminPageUpdateSite = 600000; });
      if (who === 'admin') {
        await page.click('#atab-team');
        await page.locator('.card.team[data-rep="RIA"] .chip').first().click();
        await page.locator('#sites .card .name').first().click();
      } else {
        await page.click('#tab-all');
        await P.card(page, 'Later Site').locator('.name').click();
      }
      await page.click('#u-follow .pill:has-text("3 days")');
      await page.fill('#u-note', `killed mid-send ${who} ${skew}`);
      await page.click('#save');
      await page.waitForFunction(() => queue.length === 1 && queue[0].status === 'saving');
      if (who === 'salesman') await page.evaluate(() => localStorage.removeItem(listKey()));
      await page.close();
      page = await P.tab(init, at);
      await page.waitForFunction(() => window.fresh);
      await P.until(`${who}, clock ${skew} h: sent within seconds`,
        () => P.sheet('Activity', ACTIVITY).some((a) => a.note === (who === 'admin' ? 'Admin: ' : '') + `killed mid-send ${who} ${skew}`), 25000); // (a bound, not a wait: it is sent in about 2 s; a loaded machine took more than 8)
      await P.done();
    }
  }

  if (want('deaf')) {
    // Fix round 3 (T5, review n7b): a tab of the old link that missed the mark (no storage event)
    // learns of it at its next write: it stops quietly (no script error), keeps nothing he types.
    console.error('case deaf');
    const P = await phone();
    const A = await P.tab(() => { window.addEventListener('storage', (e) => { if (window.__deaf) e.stopImmediatePropagation(); }, true); });
    await A.waitForFunction(() => window.fresh);
    await A.evaluate(() => { window.__deaf = 1; });
    P.world.diary.getSheetByName('Links').getRange(2, 3).setValues([[RIA2]]);
    const B = await P.tab(null, P.file(RIA2, 'app2.html'));
    await B.waitForFunction(() => window.fresh);
    await B.waitForTimeout(300);
    await A.evaluate(() => { window.__offline = true; });
    await A.click('#tab-all');
    await P.card(A, 'Later Site').locator('.name').click();
    await A.click('#u-follow .pill:has-text("3 days")');
    await A.waitForSelector('#gone');
    // (what he types or taps next, on screens now hidden, ends quietly too)
    await A.evaluate(() => {
      const n = document.getElementById('u-note');
      n.value = 'typed in the old tab';
      n.dispatchEvent(new Event('input'));
      document.getElementById('save').click();
    });
    await A.waitForTimeout(300);
    assert.deepEqual(await B.evaluate(() => Object.keys(localStorage).filter((x) => (localStorage.getItem(x) || '').includes('typed in the old tab'))), []);
    await P.done();
  }

  if (want('deadback')) {
    // Fix round 4 (U1, review n9): a tab that dies on a site screen stays dead: the phone's Back, a
    // Save of what he typed: only the message shows, no cards, nothing queued or kept.
    console.error('case deadback');
    const P = await phone();
    const A = await P.tab();
    await A.waitForFunction(() => window.fresh);
    await A.click('#tab-all');
    await P.card(A, 'Later Site').locator('.name').click();
    await A.click('#u-follow .pill:has-text("3 days")');
    await A.fill('#u-note', 'into the void');
    // Fix round 5 (review n11): two more tabs of the old link, one with the Snooze sheet open, one
    // with a question open ("You already have this number…").
    const C = await P.tab();
    await C.waitForFunction(() => window.fresh);
    await C.click('#tab-chase');
    await C.locator('#sites .card .snooze').first().click();
    await C.waitForSelector('#snoozeSheet:not([hidden])');
    const D = await P.tab();
    await D.waitForFunction(() => window.fresh);
    await D.click('#newSite');
    await D.fill('#f-name', 'Second Of Due');
    await D.click('#f-buyer .pill:has-text("Dealer")');
    await D.fill('#f-phone', '0300 1234567');
    await D.click('#save');
    await D.waitForSelector('#snoozeSheet:not([hidden])');
    P.world.diary.getSheetByName('Links').getRange(2, 3).setValues([[RIA2]]);
    const B = await P.tab(null, P.file(RIA2, 'app2.html'));
    await B.waitForFunction(() => window.fresh);
    await A.waitForSelector('#gone');
    for (const [name, t] of [['Snooze', C], ['question', D]]) {
      await t.waitForSelector('#gone');
      assert.equal(await t.isVisible('#snoozeSheet'), false, `${name}: the sheet goes`);
      await t.evaluate(() => { const b = document.querySelector('#snoozeChoices button'); if (b) b.click(); });
      await t.waitForTimeout(200);
      assert.deepEqual([await t.isVisible('#toast'), await t.evaluate(() => queue.length), await t.isVisible('#gone')], [false, 0, true],
        `${name}: a tap on it shows nothing, queues nothing`);
    }
    const shown = () => A.evaluate(() => ({ gone: !!document.getElementById('gone') && !document.getElementById('gone').hidden,
      cards: [...document.querySelectorAll('#sites .card')].filter((n) => n.offsetParent).length,
      mains: [...document.querySelectorAll('main')].filter((m) => !m.hidden && m.id !== 'gone').length, queue: queue.length }));
    await A.evaluate(() => document.getElementById('save').click());
    await A.waitForTimeout(200);
    assert.deepEqual(await shown(), { gone: true, cards: 0, mains: 0, queue: 0 }, 'Save on the dead screen');
    await A.goBack();
    await A.waitForTimeout(400);
    assert.deepEqual(await shown(), { gone: true, cards: 0, mains: 0, queue: 0 }, 'the phone\'s Back');
    await A.evaluate(() => { const c = document.querySelector('#sites .card'); if (c) c.click(); document.getElementById('save').click(); });
    await A.waitForTimeout(200);
    assert.deepEqual(await shown(), { gone: true, cards: 0, mains: 0, queue: 0 }, 'a tap on a hidden card');
    // (typed while the link still worked, it was a draft: the new link took it over; nothing of it is
    // kept under the dead link)
    const deadHash = await A.evaluate(() => KEY);
    const held = await B.evaluate(() => Object.keys(localStorage).filter((x) => (localStorage.getItem(x) || '').includes('into the void')));
    assert.deepEqual(held.filter((x) => x.includes(deadHash)), []);
    assert.deepEqual(held, [await B.evaluate(() => DRAFT_KEY + '.update.S000005')], 'his draft moved to the new link');
    await P.done();
  }

  if (want('deadlate')) {
    // Fix round 4 (U2): the opening's answer, on its way when the mark came, arrives later: the tab
    // stays dead (the mark stays; his list is not written back).
    console.error('case deadlate');
    const P = await phone();
    const B = await P.tab();
    await B.waitForFunction(() => window.fresh);
    const A = await P.tab(() => { window.__hold = { repLoad: 2500 }; });
    await A.waitForSelector('#opening, #loadMsg');
    await B.evaluate(() => { localStorage.removeItem(listKey()); localStorage.setItem(DEAD_KEY, JSON.stringify({ m: "This link doesn't work. Ask the admin for a new one." })); });
    await A.waitForSelector('#gone');
    await A.waitForTimeout(3000);
    assert.equal(await A.evaluate(() => window.fresh), false, 'not revived');
    const keys = await A.evaluate(() => Object.keys(localStorage));
    assert.ok(keys.includes(await A.evaluate(() => DEAD_KEY)), 'the mark stays');
    assert.ok(!keys.includes(await A.evaluate(() => listKey())), 'his list is not written back');
    assert.equal(await A.evaluate(() => [...document.querySelectorAll('#sites .card')].filter((n) => n.offsetParent).length), 0);
    await P.done();
  }

  if (want('twolinks')) {
    // Fix round 3 (T6): two working links of his on one phone: opening one never takes over or stops
    // the other (only a link Google no longer names as his).
    console.error('case twolinks');
    const P = await phone();
    const links = P.world.diary.getSheetByName('Links');
    links.insertRowsAfter(links.getMaxRows(), 1);
    links.getRange(links.getLastRow() + 1, 1, 1, 5).setValues([['rep', 'RIA', RIA2, true, new Date()]]);
    const A = await P.tab();
    await A.waitForFunction(() => window.fresh);
    await A.click('#newSite');
    await A.fill('#f-name', 'Draft On A');
    await A.click('#cancel');
    const hashA = await A.evaluate(() => KEY);
    const B = await P.tab(null, P.file(RIA2, 'app2.html'));
    await B.waitForFunction(() => window.fresh);
    await B.waitForTimeout(500);
    const keys = await B.evaluate(() => Object.keys(localStorage));
    assert.ok(!keys.includes(`salesdiary.dead.${hashA}`), 'the other working link is not stopped');
    assert.ok(keys.includes(`salesdiary.list.${hashA}`) && keys.includes(`salesdiary.draft.${hashA}`), 'nor emptied');
    assert.equal(await A.isVisible('#gone'), false);
    await A.click('#newSite');
    assert.equal(await A.inputValue('#f-name'), 'Draft On A');
    await P.done();
  }

  if (want('kept')) {
    // Fix round 2 (R8): saves made on the kept list while the opening keeps failing count in the red
    // banner as not sent yet; they go once it opens.
    console.error('case kept');
    const P = await phone();
    let page = await P.tab();
    await page.waitForFunction(() => window.fresh);
    await page.close();
    page = await P.tab(OFF);
    await page.waitForSelector('#loadRetry:not([hidden])');
    await page.click('#tab-chase');
    await P.card(page, 'Due Today').locator('button.met').click();
    assert.equal(await page.textContent('#unsent'), "1 not sent yet. They'll go when you have signal.");
    await page.evaluate(() => { window.__offline = false; });
    await page.click('#loadRetry');
    await P.until('sent', () => P.site('Due Today').last_note === 'Met');
    await page.waitForFunction(() => !queue.length);
    assert.equal(await page.isHidden('#unsent'), true);
    await P.done();
  }

  if (want('history')) {
    // Fix round 2 (R1): his site's rows above 6,500 newer rows of another site: More reaches all of
    // them, each once, and ends.
    console.error('case history');
    const P = await phone();
    const tab = P.world.diary.getSheetByName('Activity');
    const at = (d, n) => new Date(Date.UTC(2026, 9, d, 5, n));
    const rows = [];
    for (let i = 0; i < 15; i++) rows.push(ACTIVITY.map((h) => ({ activity_id: `A${1000000 + i}`, timestamp: at(2, i), rep: 'RIA', site_id: 'S000005',
      action: 'update', note: `old visit ${i}` })[h] ?? ''));
    for (let i = 0; i < 6500; i++) rows.push(ACTIVITY.map((h) => ({ activity_id: `A${1000015 + i}`, timestamp: at(3, i), rep: 'RIA', site_id: 'S000001',
      action: 'update', note: `busy ${i}` })[h] ?? ''));
    tab.insertRowsAfter(tab.getMaxRows(), Math.max(0, tab.getLastRow() + rows.length - tab.getMaxRows()));
    tab.getRange(tab.getLastRow() + 1, 1, rows.length, ACTIVITY.length).setValues(rows);
    const page = await P.tab();
    await page.waitForFunction(() => window.fresh);
    await page.click('#tab-all');
    await P.card(page, 'Later Site').locator('.name').click();
    await page.click('#history');
    for (let n = 0; n < 10; n++) {
      await page.waitForFunction(() => !HS.busy);
      if (await page.isHidden('#histMore')) break;
      await page.click('#histMore');
    }
    const lines = await page.$$eval('#histList div', (els) => els.map((e) => e.textContent));
    assert.equal(lines.length, 15, lines.join(' | '));
    assert.equal(new Set(lines).size, 15, 'none twice');
    assert.equal(await page.isHidden('#histMore'), true, 'it ends');
    await P.done();
  }

  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('PASS: spec 015\'s hard cases (fix rounds 1 to 5) behave as the spec says.');
})().catch((error) => {
  console.error('FAIL:', error.message);
  process.exit(1);
});
