'use strict';
// Spec 015 (ADR-0014) → saves that go again by themselves, and the list kept on the phone, tried at
// random. Each seed drives the real salesman's page (served by the real doGet) in Chromium against the
// real server code on fake sheets, with save replies the test holds and lands with a random fate (saved;
// no signal; saved but the reply lost; Busy; "Something went wrong"; refused), signal coming and going,
// ✓ Met / No answer / Snooze / Update taps, his own retries, the app closed and opened again (his
// list kept on the phone, shown greyed while Google's data is on its way), and (fix rounds 1 and 2) a
// second tab of his open over several steps (its own taps, its replies landing or refused while this
// tab sends by itself, closed or killed without a word), time passing (the waits after "Something went
// wrong" over) and his waiting saves growing 6 hours old with Google's 6-hour memory gone.
// After every step:
//   1. no script error;
//   2. no save is written twice in the sheet;
//   3. a save Google refused is never sent again by itself (only when he taps it and saves again);
//   4. the red banner counts exactly the saves that failed at least once (refused · not sent yet);
//   5. ✓ Met / No answer never show on a card with a save of its own waiting or failed;
//   6. until Google's data has come, the list is greyed and nothing he taps is sent;
//   7. the phone's storage never holds his link code;
//   8. no save is ever "Not sure it was saved" (Google can always look these up);
// and at the end, with signal for good: every save not refused has landed, once, and is gone from the
// page; only refused ones stay (orange), none of them "Not sure".
// A failure prints the seed: SEED=<n> node tests/browser/resend-random.check.js runs just that one;
// SEEDS=<n> runs more (default 120).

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

const { loadSrc } = require('../helpers/load-src');
const {
  makeSpreadsheet, makeSpreadsheetApp, makeUtilities, makeLockService, makeHtmlService, makeCacheService,
  makePropertiesService,
} = require('../helpers/fakes');
const { META_TIME_ZONE, metaDataTabs } = require('../fixtures/meta-data');

const META_DATA_ID = '11rcjx1eZA9BqwSTIoK66hrs7M8rYisL12GirSzLyrkc';
const SALES_DIARY_ID = '1tuyVPDB33x1Vw8JQYashM4PRQSjGjQq8MBs7l4cJn5Y';
const SITES = ['site_id', 'rep', 'region', 'site_name', 'buyer_type', 'area', 'contact_name',
  'contact_phone', 'products', 'stage', 'value_rs', 'payment_terms', 'lost_reason',
  'next_followup', 'last_note', 'created_at', 'updated_at', 'worked_at', 'note_at', 'earlier_contacts', 'orders', 'orders_rs', 'no_answer_at'];
const ACTIVITY = ['activity_id', 'timestamp', 'rep', 'site_id', 'action', 'from_stage', 'to_stage',
  'value_rs', 'payment_terms', 'lost_reason', 'note', 'next_followup', 'save_id'];
const RIA = 'a'.repeat(64);
const SEEDS = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: Number(process.env.SEEDS || 120) }, (_, i) => i + 1);
const SAVES = ['repUpdateSite', 'repSnoozeSite', 'repAddSite', 'repEditSite'];

function random(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { chance: (p) => next() < p, pick: (list) => list[Math.floor(next() * list.length)], int: (n) => Math.floor(next() * n) };
}

function buildWorld() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
  const [y, m, d] = today.split('-').map(Number);
  const due = new Date(Date.UTC(y, m - 1, d) - 5 * 3600000);
  const old = new Date(Date.UTC(2026, 9, 1, 5));
  const site = (i) => SITES.map((h) => ({ site_id: `S00000${i}`, rep: 'RIA', region: 'North', site_name: `Site ${i}`, buyer_type: 'Dealer',
    contact_phone: `92300111222${i}`, stage: 'Visited / Lead', next_followup: due, last_note: 'old note', created_at: old, updated_at: old, worked_at: old })[h] ?? '');
  const lists = [['list', 'value', 'region', 'added_by', 'active', 'sort'], ['buyer_type', 'Dealer', '', 'owner', true, 10],
    ['lost_reason', 'Other', '', 'owner', true, 10]];
  const diary = makeSpreadsheet({
    Sites: [SITES, site(1), site(2), site(3), site(4)], Activity: [ACTIVITY], Lists: lists,
    Links: [['role', 'rep', 'token', 'active', 'issued_at'], ['rep', 'RIA', RIA, true, old]],
  }, { name: 'Sales Diary' });
  const metaData = makeSpreadsheet(metaDataTabs(), { readOnly: true, timeZone: META_TIME_ZONE, name: 'Meta-Data' });
  const cache = makeCacheService();
  const src = loadSrc({
    PropertiesService: makePropertiesService(),
    SpreadsheetApp: makeSpreadsheetApp({ byId: { [SALES_DIARY_ID]: diary, [META_DATA_ID]: metaData } }),
    Utilities: makeUtilities(), LockService: makeLockService(), HtmlService: makeHtmlService(), CacheService: cache,
  });
  return { s: src.sandbox, diary, cache };
}

// google.script.run → the real server. Saves are held until the test lands them with a fate; everything
// else answers at once. __offline: no signal at all.
function stub() {
  window.__calls = [];
  window.__held = [];
  const NET = { message: 'NetworkError: Connection failure due to HTTP 0' };
  const SAVE = ['repUpdateSite', 'repSnoozeSite', 'repAddSite', 'repEditSite'];
  function runner(success, failure) {
    return new Proxy({}, {
      get(_, prop) {
        if (prop === 'withSuccessHandler') return (fn) => runner(fn, failure);
        if (prop === 'withFailureHandler') return (fn) => runner(success, fn);
        return (...args) => {
          const input = args[args.length - 1];
          window.__calls.push({ fn: prop, saveId: input && input.saveId, stale: !window.fresh });
          if (window.__offline) return setTimeout(() => failure && failure(NET), 0);
          const call = (fate) => window.__server(prop, JSON.stringify(args)).then(
            (json) => (fate === 'lost' ? failure && failure(NET) : success && success(JSON.parse(json))),
            (e) => failure && failure({ message: String(e.message || e).replace(/^Error: /, '') }));
          if (!SAVE.includes(prop)) return call('ok');
          window.__held.push({ fn: prop, saveId: input && input.saveId, land(fate) {
            if (fate === 'nosignal') return failure && failure(NET);
            if (fate === 'busy') return failure && failure({ message: 'Busy right now. Try again in a moment.' });
            if (fate === 'oops') return failure && failure({ message: 'Something went wrong. Try again in a minute.' });
            if (fate === 'refuse') return failure && failure({ message: "That site isn't in your list." });
            return call(fate);
          } });
        };
      },
    });
  }
  window.google = { script: { get run() { return runner(null, null); }, history: { push: (s) => history.pushState(s, ''),
    replace: (s) => history.replaceState(s, ''), setChangeHandler: (f) => addEventListener('popstate', (e) => f({ state: e.state })) } } };
}

// What the page shows and holds, for the checks.
function look() {
  const cards = [...document.querySelectorAll('#sites .card')].map((c) => ({ name: c.querySelector('.name').textContent,
    quick: !!c.querySelector('.quick'), failed: c.classList.contains('failed') }));
  return {
    fresh: !!window.fresh, stale: document.body.className === 'stale', screen, retry: !document.getElementById('loadRetry').hidden,
    banner: document.getElementById('unsent').hidden ? '' : document.getElementById('unsent').textContent,
    queue: queue.map((e) => ({ id: e.id, status: e.status, refused: e.refused, failed: e.failed, site: e.card.id, name: e.card.name, message: e.message })),
    cards, held: window.__held.map((h) => h.saveId),
    storage: Object.keys(localStorage).map((k) => k + '=' + localStorage.getItem(k)).join('\n'),
  };
}

(async () => {
  const world0 = buildWorld();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'salesdiary-'));
  const file = path.join(dir, 'app.html');
  fs.writeFileSync(file, world0.s.doGet({ parameter: { k: RIA } }).getContent());
  const browser = await chromium.launch();
  let failures = 0;
  for (const seed of SEEDS) {
    const rnd = random(seed);
    const world = buildWorld();
    const context = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 });
    let page = null;
    let B = null; // his second tab, while open
    const errors = [];
    const steps = [];
    const refused = new Set(); // save IDs Google refused (orange)
    const retried = new Set(); // ... he opened and saved again himself
    const newTab = async (hold) => {
      const p = await context.newPage();
      p.on('pageerror', (e) => errors.push(e.message));
      await p.exposeFunction('__server', (fn, argsJson) => JSON.stringify(world.s[fn](...JSON.parse(argsJson))));
      await p.addInitScript(stub);
      await p.addInitScript(() => { window.__timing = { giveUp: 600000 }; });
      if (hold) await p.addInitScript(() => { window.__offline = true; });
      await p.goto(`file://${file}`);
      await p.waitForFunction(() => window.fresh || !document.getElementById('loadRetry').hidden);
      return p;
    };
    const open = async ({ hold } = {}) => {
      if (page) await page.close();
      page = await newTab(hold);
    };
    // Rules 3 and 6 for what a page sent.
    const sentRules = (sent, s) => {
      for (const c of sent) {
        if (SAVES.includes(c.fn) && refused.has(c.saveId) && !retried.has(c.saveId)) assert.fail(why(`3. refused ${c.saveId} sent again by itself`, s));
        if (SAVES.includes(c.fn) && c.stale) assert.fail(why('6. a save sent before Google\'s data came', s));
      }
    };
    const why = (what, s) => `seed ${seed}: ${what}\n  steps: ${steps.join(' · ')}\n  page: ${JSON.stringify(s ? { ...s, storage: undefined } : null)}`;
    const check = async (where) => {
      const s = await page.evaluate(look);
      assert.deepEqual(errors, [], why(`1. a script error (${where})`, s));
      const counts = {};
      for (const a of world.diary.getSheetByName('Activity').getDataRange().getValues().slice(1)) {
        const id = String(a[ACTIVITY.indexOf('save_id')]);
        counts[id] = (counts[id] || 0) + 1;
        assert.ok(counts[id] === 1, why(`2. ${id} written twice: ${JSON.stringify(world.diary.getSheetByName('Activity').getDataRange().getValues().filter((r) => String(r[12]) === id))}`, s));
      }
      // (what was sent since the last check, against the refusals known then: a send this check's
      // refusal answered is not "again")
      const sb = B && await B.evaluate(look);
      if (B) sentRules(await B.evaluate(() => window.__calls.splice(0)), sb);
      sentRules(await page.evaluate(() => window.__calls.splice(0)), s);
      for (const e of s.queue.concat(sb ? sb.queue : [])) if (e.refused && e.status === 'failed') refused.add(e.id);
      for (const e of s.queue) if (/^Not sure/.test(e.message || '')) assert.fail(why(`8. ${e.id} "Not sure" though Google can look it up`, s));
      // (fix round 2: once the opening has failed, saves made on the kept list count too)
      const no = s.queue.filter((e) => (e.failed || s.retry) && e.refused && e.status === 'failed').length;
      const yet = s.queue.filter((e) => (e.failed || s.retry) && !(e.refused && e.status === 'failed')).length;
      const banner = no ? `${no} not saved${yet ? ` · ${yet} not sent yet` : ''}. Tap to see.` : yet ? `${yet} not sent yet. They'll go when you have signal.` : '';
      assert.equal(s.banner, banner, why('4. the banner counts', s));
      for (const c of s.cards) {
        const waiting = s.queue.some((e) => e.name === c.name);
        if (c.quick && waiting) assert.fail(why(`5. Met / No answer on ${c.name} with a save waiting`, s));
      }
      if (!s.fresh && s.cards.length) assert.ok(s.stale, why('6. a kept list is greyed', s));
      assert.ok(!s.storage.includes(RIA), why('7. his link code in the phone\'s storage', s));
      return s;
    };
    try {
      await open();
      await page.click('#tab-chase');
      await check('opened');
      const total = 8 + rnd.int(10);
      for (let i = 0; i < total; i++) {
        const s = await page.evaluate(look);
        const what = rnd.pick(['met', 'met', 'noans', 'snooze', 'update', 'edit', 'land', 'land', 'land', 'signal', 'retry', 'reopen', 'online',
          'tab2', 'b-tap', 'b-land', 'b-land', 'b-close', 'time', 'age']);
        steps.push(what);
        if (what === 'met' || what === 'noans' || what === 'snooze') {
          const quick = await page.$$('#sites .card .quick');
          if (!quick.length) continue;
          const row = rnd.pick(quick);
          if (what === 'snooze') {
            await row.$eval('.snooze', (b) => b.click());
            if (await page.isVisible('#snoozeSheet')) await page.evaluate(() => document.querySelector('#snoozeChoices .big').click());
          } else await row.$eval(what === 'met' ? '.met' : '.noans', (b) => b.click());
        } else if (what === 'update') {
          const names = s.cards.filter((c) => !c.failed).map((c) => c.name);
          if (!names.length || s.screen !== 'list') continue;
          await page.evaluate((n) => [...document.querySelectorAll('#sites .card .name')].find((x) => x.textContent === n).click(), rnd.pick(names));
          await page.evaluate(() => {
            document.getElementById('u-note').value = 'random visit';
            document.getElementById('u-note').dispatchEvent(new Event('input'));
            if (!upd.followUp) upd.followUp = 'tomorrow';
            document.getElementById('save').click();
          });
          if (await page.evaluate(() => screen !== 'list')) await page.evaluate(() => document.getElementById('cancel').click());
        } else if (what === 'edit') {
          // Edit details: its card stays on Today's Chase while the save waits.
          const names = s.cards.filter((c) => !c.failed).map((c) => c.name);
          if (!names.length || s.screen !== 'list') continue;
          await page.evaluate((n) => [...document.querySelectorAll('#sites .card .name')].find((x) => x.textContent === n).click(), rnd.pick(names));
          await page.evaluate(() => {
            document.getElementById('editDetails').click();
            const name = document.getElementById('f-name');
            name.value += ' B';
            name.dispatchEvent(new Event('input'));
            document.getElementById('save').click();
          });
          while (await page.evaluate(() => screen !== 'list')) await page.evaluate(() => document.getElementById('cancel').click());
        } else if (what === 'land') {
          const held = await page.evaluate(() => window.__held.length);
          for (let n = rnd.int(held + 1); n > 0; n--) {
            const fate = rnd.pick(['ok', 'ok', 'ok', 'nosignal', 'lost', 'busy', 'oops', 'refuse']);
            steps.push(fate);
            await page.evaluate((f) => window.__held.shift().land(f), fate);
            await page.waitForTimeout(5);
          }
        } else if (what === 'signal') {
          await page.evaluate(() => { window.__offline = !window.__offline; });
        } else if (what === 'online') {
          await page.evaluate(() => { window.__offline = false; window.dispatchEvent(new Event('online')); });
        } else if (what === 'retry') {
          const failed = s.queue.filter((e) => e.status === 'failed' && e.site.startsWith('S'));
          if (!failed.length || s.screen !== 'list' || !s.fresh) continue;
          const e = rnd.pick(failed);
          retried.add(e.id);
          await page.evaluate((id) => { const q = queue.find((x) => x.id === id); if (q) retry(q); }, e.id);
          await page.evaluate(() => {
            if (screen === 'site' && !upd.followUp) upd.followUp = 'tomorrow';
            if (screen === 'site' || screen === 'form') document.getElementById('save').click();
            else if (!document.getElementById('snoozeSheet').hidden) document.querySelector('#snoozeChoices .big').click();
          });
          if (await page.evaluate(() => screen !== 'list')) await page.evaluate(() => document.getElementById('cancel').click());
        } else if (what === 'tab2') {
          // A second tab of his opens (maybe with no signal) and stays open over the next steps.
          if (!B) {
            B = await newTab(rnd.chance(0.3));
            await B.click('#tab-chase');
          }
        } else if (what === 'b-tap') {
          // It saves (✓ Met or No answer) while this one sends by itself.
          if (B) await B.evaluate((met) => { const b = document.querySelector(met ? '#sites .card .met' : '#sites .card .noans'); if (b) b.click(); }, rnd.chance(0.5));
        } else if (what === 'b-land') {
          // Some of its replies land; Google may refuse one there while this tab is the sender.
          for (let n = rnd.int(3); B && n > 0 && await B.evaluate(() => window.__held.length); n--) {
            const fate = rnd.pick(['ok', 'nosignal', 'lost', 'busy', 'refuse']);
            steps.push(`B:${fate}`);
            await B.evaluate((f) => window.__held.shift().land(f), fate);
            await B.waitForTimeout(5);
          }
        } else if (what === 'b-close') {
          // It is closed (what it had on its way: no reply), or killed without a word (no pagehide).
          if (B) {
            const kill = rnd.chance(0.5);
            steps.push(kill ? 'B:killed' : 'B:closed');
            await check('before B goes');
            if (kill) await B.evaluate(() => addEventListener('pagehide', (e) => e.stopImmediatePropagation(), true));
            await B.close({ runBeforeUnload: !kill });
            B = null;
            await page.waitForTimeout(20);
          }
        } else if (what === 'time') {
          // Minutes pass: the waits after "Something went wrong" are over.
          await page.evaluate(() => { queue.forEach((e) => { e.wait = 0; e.h = 0; }); });
        } else if (what === 'age') {
          // Hours pass: his waiting saves are 6 hours old (in both tabs) and Google's 6-hour memory is gone.
          for (const p of [page, B].filter(Boolean)) await p.evaluate(() => { queue.forEach((e) => { e.at -= 6 * 3600 * 1000; e.first -= 6 * 3600 * 1000; }); saveQueue(); });
          world.cache._store.clear();
        } else if (what === 'reopen') {
          // The app closed (what was on its way: no reply) and opened again, maybe with no signal at first.
          await open({ hold: rnd.chance(0.5) });
          await page.click('#tab-chase');
          if (await page.evaluate(() => !window.fresh)) {
            const s2 = await check('kept list');
            assert.ok(s2.stale && s2.cards.length >= 0, why('the kept list shows greyed', s2));
            await page.evaluate(() => { document.querySelector('#sites .card .met') && document.querySelector('#sites .card .met').click(); });
            await page.evaluate(() => { window.__offline = false; window.dispatchEvent(new Event('online')); });
            await page.waitForFunction(() => window.fresh);
          }
        }
        await page.waitForTimeout(10);
        await check(what);
      }
      // His second tab is closed; then signal for good: everything held lands, saves go again by
      // themselves until nothing moves.
      if (B) {
        await check('before B goes');
        await B.close({ runBeforeUnload: true });
        B = null;
      }
      await page.evaluate(() => { window.__offline = false; });
      for (let round = 0; round < 8; round++) {
        // (minutes pass: the waits are over, and a closed or killed tab's claim to send has run out)
        await page.evaluate(() => { queue.forEach((e) => { e.wait = 0; e.h = 0; }); if ((fetchStored(TAB_KEY) || {}).t !== TAB) localStorage.removeItem(TAB_KEY);
          lastAsk = 0; window.dispatchEvent(new Event('online')); });
        await page.waitForTimeout(20);
        while (await page.evaluate(() => window.__held.length)) {
          await page.evaluate(() => window.__held.shift().land('ok'));
          await page.waitForTimeout(5);
        }
        await check(`final ${round}`);
      }
      const s = await check('end');
      for (const e of s.queue) assert.ok(e.refused && e.status === 'failed', why(`${e.id} left ${e.status} though not refused`, s));
      // (the stored queue his tabs share holds the same, and nothing that went)
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem(QUEUE_KEY)).map((e) => e.id).sort());
      assert.deepEqual(stored, s.queue.map((e) => e.id).sort(), why('the stored queue disagrees with the page', s));
    } catch (error) {
      B = null;
      failures++;
      console.error(`FAIL: ${error.message}`);
      if (process.env.SEED) throw error;
    }
    await context.close();
  }
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
  if (failures) {
    console.error(`FAIL: ${failures} of ${SEEDS.length} random sequences broke a rule.`);
    process.exit(1);
  }
  console.log(`PASS: saves going again by themselves and the kept list kept their rules in ${SEEDS.length} random sequences.`);
})().catch((error) => {
  console.error('FAIL:', error.message);
  process.exit(1);
});
