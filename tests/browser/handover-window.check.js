'use strict';
// Drives dist/HandOver.html (built from client/handover/) in a real browser (Chromium via Playwright), with a stand-in
// for Google's google.script.run: From / To lists, all his customers or ticked ones, the confirm step (the first tap
// only asks), one run ID per choice, the result line, and text from the sheet never becoming HTML.
// Usage: node tests/browser/handover-window.check.js

const assert = require('node:assert/strict');
const path = require('node:path');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch (e) {
  console.log('SKIPPED: Playwright is not installed here.');
  process.exit(0);
}

const { ensureBuilt } = require('../helpers/dist');
const PAGE = `file://${path.join(ensureBuilt(), 'HandOver.html')}`;
const OPTIONS = {
  ok: true,
  from: [
    { rep: 'RIA', label: 'RIA: 2 customers, 3 sites' },
    { rep: 'GONE', label: 'GONE (not in the list now): 1 customers, 1 sites' },
  ],
  to: [{ rep: 'RIA', region: 'North', label: 'RIA (North)' }, { rep: 'AUR', region: 'South', label: 'AUR (South)' }],
};
const LIST = {
  ok: true,
  parties: [
    { id: 'P000001', name: 'Askari Homes', area: 'DHA', phone: '…567', openSites: 2, orders: 1 },
    { id: 'P000002', name: '<img src=x onerror="window.__xss=1">', area: '', phone: '(no number)', openSites: 0, orders: 0 },
  ],
};

function stub({ options, list }) {
  window.__calls = [];
  window.__fail = null;
  window.__answer = (name) => (name === 'ownerHandOverOptions' ? options : name === 'ownerHandOverList' ? list
    : { ok: true, parties: 1, sites: 2, message: 'Done: 1 customer(s), 2 site(s) now with AUR. Their past orders stay with RIA.' });
  function runner(success, failure) {
    return new Proxy({}, {
      get(_, prop) {
        if (prop === 'withSuccessHandler') return (fn) => runner(fn, failure);
        if (prop === 'withFailureHandler') return (fn) => runner(success, fn);
        return (...args) => {
          window.__calls.push([prop, ...args]);
          setTimeout(() => {
            if (window.__fail) failure && failure(window.__fail);
            else success && success(window.__answer(prop));
          }, 30);
        };
      },
    });
  }
  window.google = { script: { get run() { return runner(null, null); } } };
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 760, height: 640 }, deviceScaleFactor: 1 });
  await page.addInitScript(stub, { options: OPTIONS, list: LIST });
  await page.goto(PAGE);
  await page.waitForSelector('#from option:nth-child(3)', { state: 'attached' });
  assert.deepEqual(await page.$$eval('#from option', (els) => els.map((e) => e.textContent)),
    ['Pick a salesman…', OPTIONS.from[0].label, OPTIONS.from[1].label]);
  assert.deepEqual(await page.$$eval('#to option', (els) => els.map((e) => e.value)), ['', 'RIA', 'AUR']);
  assert.equal(await page.isDisabled('#go'), true, 'nothing picked yet');
  assert.equal(await page.isHidden('#what'), true);

  // From picked: his customers are listed (as text only), with the choice All / tick.
  await page.selectOption('#from', 'RIA');
  await page.waitForSelector('.customer');
  assert.deepEqual((await page.evaluate(() => window.__calls)).slice(-1), [['ownerHandOverList', 'RIA']]);
  assert.equal(await page.$$eval('#customers img', (els) => els.length), 0);
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  assert.match(await page.locator('.customer:nth-child(1) .meta').textContent(), /DHA · …567 · 2 open sites · 1 orders/);
  assert.equal(await page.isDisabled('#go'), true, 'no To yet');
  await page.selectOption('#to', 'RIA');
  assert.equal(await page.isDisabled('#go'), true, 'the same salesman twice');
  await page.selectOption('#to', 'AUR');
  assert.equal(await page.isDisabled('#go'), false);

  // The first tap only asks; nothing is sent.
  const sent = (await page.evaluate(() => window.__calls)).length;
  await page.click('#go');
  assert.equal(await page.textContent('#go'), 'Tap again: hand 2 customer(s) from RIA to AUR');
  assert.equal((await page.evaluate(() => window.__calls)).length, sent, 'the first tap must not call the server');
  await page.click('#go');
  await page.waitForSelector('#status:has-text("Done: 1 customer(s)")');
  await page.waitForFunction(() => document.getElementById('from').value === '' && document.getElementById('to').value === '', null, { timeout: 5000 });
  const call = (await page.evaluate(() => window.__calls)).find((c) => c[0] === 'ownerHandOver');
  assert.deepEqual(call.slice(0, 4), ['ownerHandOver', 'RIA', 'AUR', null]);
  assert.match(call[4], /^ho-[a-z0-9]+-[a-z0-9]+$/, 'one run ID for the tap');

  // Ticked customers only: nothing ticked is refused on the page; ticked ones go as a list of IDs.
  await page.selectOption('#from', 'RIA');
  await page.waitForSelector('.customer');
  await page.selectOption('#to', 'AUR');
  await page.check('input[value=some]');
  await page.click('#go');
  await page.waitForSelector('#status.error:has-text("Tick at least one")');
  await page.check('.customer:nth-child(2) input');
  await page.click('#go');
  assert.equal(await page.textContent('#go'), 'Tap again: hand 1 customer(s) from RIA to AUR');
  await page.click('#go');
  await page.waitForSelector('#status:has-text("Done")');
  await page.waitForFunction(() => document.getElementById('from').value === '' && document.getElementById('to').value === '', null, { timeout: 5000 });
  const last = (await page.evaluate(() => window.__calls)).filter((c) => c[0] === 'ownerHandOver').at(-1);
  assert.deepEqual(last.slice(1, 4), ['RIA', 'AUR', ['P000002']]);

  // A refusal shows in red, and the next tap asks again.
  await page.selectOption('#from', 'RIA');
  await page.waitForSelector('.customer');
  await page.selectOption('#to', 'AUR');
  await page.check('input[value=all]');
  await page.evaluate(() => { window.__fail = { message: 'Only the admin can do this, from the Sales Diary menu.' }; });
  await page.click('#go');
  await page.click('#go');
  await page.waitForSelector('#status.error:has-text("Only the admin")');
  const failedId = (await page.evaluate(() => window.__calls)).filter((c) => c[0] === 'ownerHandOver').at(-1)[4];
  await page.evaluate(() => { window.__calls.length = 0; });
  await page.click('#go');
  assert.equal((await page.evaluate(() => window.__calls)).length, 0, 'a single tap after a failure only asks again');

  // The run goes again after a failure (the run was cut off after its Activity rows): the SAME run ID, so no handover row twice.
  await page.evaluate(() => { window.__fail = null; });
  await page.click('#go');
  await page.waitForSelector('#status:has-text("Done")');
  const again = (await page.evaluate(() => window.__calls)).filter((c) => c[0] === 'ownerHandOver').at(-1);
  assert.equal(again[4], failedId, 'a retry after a failure keeps its run ID');

  // A refusal ("not his any more") makes a new run and reads the customers again.
  await page.selectOption('#from', 'RIA');
  await page.waitForSelector('.customer');
  await page.selectOption('#to', 'AUR');
  await page.evaluate(() => { window.__answer = ((was) => (name) => (name === 'ownerHandOver' ? { ok: false, message: 'Customer P000002 is not with RIA.' } : was(name)))(window.__answer); window.__calls.length = 0; });
  await page.click('#go');
  await page.click('#go');
  await page.waitForSelector('#status.error:has-text("is not with RIA")');
  const calls = (await page.evaluate(() => window.__calls)).map((c) => c[0]);
  assert.deepEqual(calls, ['ownerHandOver', 'ownerHandOverList'], 'the list is read again after a refusal');
  const refusedId = (await page.evaluate(() => window.__calls))[0][4];
  await page.click('#go');
  await page.click('#go');
  await page.waitForSelector('#status.error:has-text("is not with RIA")');
  const next = (await page.evaluate(() => window.__calls)).filter((c) => c[0] === 'ownerHandOver').at(-1)[4];
  assert.notEqual(next, refusedId, 'after a refusal the next run is a new one');

  await browser.close();
  console.log('hand-over window: OK');
})().catch((e) => { console.error(e); process.exit(1); });
