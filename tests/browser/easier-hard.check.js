'use strict';
// Spec 015, the hard cases two cold reviews found (fix round 1), each in its own world: two tabs of his
// on one phone sharing the waiting saves; a save older than 5 hours sent again after the 6-hour memory
// is gone (and one past 14 days: "Not sure"); a link the admin made again taking over the saves and
// drafts kept for his old one; a waiting New Site with no kept list; + New Site / Summary before any
// data; the admin's tapped list and Back; the phone's Back after the page was opened again; no answer
// at all to the opening or to "which already landed"; exact follow-up dates in what is sent; the
// Sunday question; Clear form; the red banner's list emptied; a site gone from his list; storage
// blocked; the version before's keys forgotten with a dead link.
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
const want = (name) => !process.env.ONLY || process.env.ONLY === name;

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
    // its history and it goes again (never "Not sure"); one from 15 days ago is "Not sure" (too old to look up).
    console.error('case old');
    const P = await phone();
    let page = await P.tab();
    const aged = async (name, note, ms) => {
      await page.waitForFunction(() => window.fresh);
      await page.evaluate(() => { window.__offline = true; });
      await update(page, P, name, note);
      await page.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed');
      await page.evaluate((t) => { queue[0].at -= t; saveQueue(); }, ms);
      await page.close();
      P.world.cache._store.clear();
      page = await P.tab();
      await page.waitForFunction(() => window.fresh);
    };
    await aged('Later Site', 'six hours ago', 6 * HOUR);
    await P.until('the 6-hour-old save landed', () => P.site('Later Site').last_note === 'six hours ago');
    await page.waitForFunction(() => !queue.length);
    await aged('Due Today', 'fifteen days ago', 15 * 24 * HOUR);
    await page.waitForFunction(() => queue.length === 1 && queue[0].status === 'failed' && /^Not sure/.test(queue[0].message));
    assert.equal(await page.evaluate(() => queue[0].message), 'Not sure it was saved. Open it to check.');
    assert.equal(P.site('Due Today').last_note === 'fifteen days ago', false, 'never sent by itself');
    // He checks it and saves it himself.
    await page.click('#tab-all');
    await P.card(page, 'Due Today').locator('.name').click();
    await page.click('#save');
    await P.until('he saved it', () => P.site('Due Today').last_note === 'fifteen days ago');
    await P.done();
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
    assert.deepEqual(keys.filter((x) => x.includes(oldHash)), [], 'the old link\'s keys are gone');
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
    await page.waitForFunction(() => queue.length === 1);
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
    await page.evaluate(() => { window.__offline = false; window.__hold.repSaveStatus = 60000; lastAsk = 0; window.dispatchEvent(new Event('online')); });
    await page.waitForFunction(() => asking === 1);
    await page.waitForFunction(() => asking === 0, null, { timeout: 2000 });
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

  if (want('gone')) {
    // A dead link on a phone with no kept list: what the version before kept under a salesman code is
    // forgotten too; another link's (hashed) keys and the admin's are not.
    console.error('case gone');
    const P = await phone();
    P.world.diary.getSheetByName('Links').getRange(2, 4).setValues([[false]]);
    const page = await P.tab(() => {
      if (location.protocol === 'file:' && !localStorage.getItem('seeded')) {
        localStorage.setItem('seeded', '1');
        localStorage.setItem('salesdiary.queue.RIA', '[]');
        localStorage.setItem('salesdiary.draft.RIA.update.S000001', '{}');
        localStorage.setItem('salesdiary.list.' + 'd'.repeat(32), '{}');
        localStorage.setItem('salesdiary.draft.admin', '{}');
      }
    });
    await page.waitForSelector('#gone');
    const keys = (await page.evaluate(() => Object.keys(localStorage))).filter((x) => x.startsWith('salesdiary.')).sort();
    assert.deepEqual(keys, ['salesdiary.draft.admin', `salesdiary.list.${'d'.repeat(32)}`]);
    await P.done();
  }

  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('PASS: spec 015\'s hard cases (fix round 1) behave as the spec says.');
})().catch((error) => {
  console.error('FAIL:', error.message);
  process.exit(1);
});
