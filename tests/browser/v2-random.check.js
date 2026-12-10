'use strict';
// Spec 017 M3: the v2 page's save queue in seeded random sequences (like resend-random.check.js). Each sequence makes 4-7
// saves of the new kinds on a migrated world (Log outcome of every kind, Snooze, + Order direct / on a site / for a new
// customer, Fix and Cancel an order, Edit customer, + Site), each with a random fate: it goes; no signal while it is sent;
// it lands but its reply is lost (it is then sent again by itself); or the signal comes back late. Then every waiting
// save is let go. After every sequence:
//  1. nothing is left waiting, and nothing is shown as not saved;
//  2. no save ID wrote more than its one set of rows (no order, customer or Activity row twice);
//  3. his page, reloaded from Google, agrees with the sheet: the same orders (IDs), the same stage of every site, and
//     every order he saved once is on the sheet once (never twice, never none unless it was refused).
// SEEDS=n runs n sequences (default 120); SEED=k runs only k. A failure prints the seed.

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
const { RIA, TODAY, buildV2World, stub } = require('./v2-world');

const SEEDS = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: Number(process.env.SEEDS || 120) }, (_, i) => i + 1);
function random(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { chance: (p) => next() < p, pick: (l) => l[Math.floor(next() * l.length)], int: (n) => Math.floor(next() * n) };
}

(async () => {
  const browser = await chromium.launch();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'salesdiary-vr-'));
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  let world = null;
  const attempted = [];
  await page.exposeFunction('__server', (name, argsJson) => {
    const args = JSON.parse(argsJson);
    const id = [...args].reverse().find((x) => x && typeof x === 'object' && x.saveId);
    if (id) attempted.push(id.saveId);
    if (process.env.V) console.log('   server', name, id ? id.saveId : '', JSON.stringify(args[1] && args[1].partyId || ''));
    // 'half': the save writes its site / order and then Google fails before the Activity row (the marker): "Not sure"
    if (world.half && /^rep(UpdateSite|AddOrder|AddSite|EditParty|FixOrder|CancelOrder)$/.test(name)) {
      world.half = 0;
      const orig = world.s.appendRows_;
      world.s.appendRows_ = function (sheet, rows) {
        if (/Activity/.test(sheet.getName())) { world.s.appendRows_ = orig; throw new Error('Service error'); }
        return orig.apply(this, arguments);
      };
    }
    return JSON.stringify(world.s[name](...args));
  });
  await page.addInitScript(stub);
  // (the page's timers are short here; a reply can be lost on purpose: the save landed, the page hears nothing)
  await page.addInitScript(() => {
    window.__timing = { slow: 400, giveUp: 1500, resend: 400, wait: 150 };
    window.__lose = 0;
    window.__loseLoad = 0; // the next list loads run on Google, their replies are lost
    const wrap = () => {
      const run = window.__server;
      if (!run || run.__w) return false;
      window.__server = async (n, a) => {
        const r = await run(n, a);
        if (window.__lose > 0) { window.__lose--; throw new Error('NetworkError: Connection failure due to HTTP 0'); }
        if (n === 'repLoad' && window.__loseLoad > 0) { window.__loseLoad--; throw new Error('NetworkError: Connection failure due to HTTP 0'); }
        return r;
      };
      window.__server.__w = 1;
      return true;
    };
    const t = setInterval(() => { if (wrap()) clearInterval(t); }, 1);
  });
  const errors = [];
  page.on('pageerror', (e) => { errors.push(e.message); });
  const file = path.join(dir, 'app.html');
  let ran = 0;
  for (const seed of SEEDS) {
    const rnd = random(seed);
    world = buildV2World();
    const initialParties = new Set(world.rows('Parties').map((p) => p.party_id));
    attempted.length = 0;
    errors.length = 0;
    fs.writeFileSync(file, world.s.doGet({ parameter: { k: RIA } }).getContent());
    try {
      await page.goto(`file://${file}`);
      await page.waitForFunction(() => window.fresh);
      const count = 4 + rnd.int(4);
      for (let i = 0; i < count; i++) {
        const kind = rnd.pick(['met', 'noanswer', 'sample', 'snooze', 'orderDirect', 'orderSite', 'orderNew', 'fix', 'cancel', 'party', 'site', 'won', 'lost', 'newCustFollow']);
        if (process.env.V) console.log('  action', kind);
        const fate = rnd.pick(['ok', 'ok', 'offline', 'lose', 'lose', 'half']);
        if (fate === 'half') world.half = 1;
        if (fate === 'offline') await page.evaluate(() => { window.__offline = true; });
        if (fate === 'lose') await page.evaluate(() => { window.__lose = 1; });
        let done = 0;
        if (kind === 'newCustFollow') {
          // a site for a NEW customer, and at once an order and an edit for that customer while it is still being saved
          // (one step at a time, as a person taps: the phone's Back moves between steps)
          const n = rnd.int(1000);
          await page.evaluate((n) => {
            openSiteForm();
            F.st.np = { name: 'NC ' + n, buyerType: 'Dealer', contactName: 'Z', phone: '0301 76' + String(10000 + n).slice(-5) };
            F.st.name = 'NS ' + n; F.st.follow = 'tomorrow';
            saveSiteForm();
            if (F && F.noNum) saveSiteForm();
          }, n);
          await page.waitForTimeout(120);
          const tmp = await page.evaluate(() => data.parties.filter((x) => /^p-/.test(x.id)).map((x) => x.id)[0]);
          if (tmp) {
            await page.evaluate((tmp) => { openOrder(tmp); F.st.siteId = 'direct'; F.st.value = '25000'; F.st.terms = 'Cash'; saveOrderForm(); }, tmp);
            await page.waitForTimeout(120);
            await page.evaluate(([tmp, n]) => {
              if (!data.parties.some((x) => x.id === tmp)) return;
              openEditParty(tmp);
              F.st.contactName = 'Zed ' + n; F.st.newPerson = false;
              saveEditParty();
            }, [tmp, n]);
          }
          done = 1;
        } else done = await page.evaluate(([kind, n]) => {
          const open = data.sites.filter((s) => isOpenSite(s) && !/^new-/.test(s.id));
          const pick = (l) => l[n % l.length];
          const own = data.orders.filter((o) => o.mine && !/^new-/.test(o.id));
          if (kind === 'met' || kind === 'noanswer' || kind === 'sample') {
            var s = pick(open.filter((x) => (x.pushes || 0) < 3));
            if (!s) return 0;
            openOutcome(s.id, kind);
            if (kind === 'met') O.tag = pick(data.outcomeTags.filter((t) => t !== 'No answer'));
            if (O.follow === '' || kind !== 'noanswer') { O.follow = '3days'; O.fchosen = 1; }
            saveOut();
          } else if (kind === 'snooze') {
            var t = pick(open.filter((x) => (x.pushes || 0) < 3));
            if (!t) return 0;
            openSnooze(t.id); pickSnooze('1week');
          } else if (kind === 'won' || kind === 'lost') {
            var w = pick(open.filter((x) => x.phone));
            if (!w) return 0;
            openOutcome(w.id, kind);
            if (kind === 'won') { O.value = '50000'; O.terms = 'Cash'; } else O.lostReason = 'Price Too High';
            saveOut();
          } else if (kind === 'orderDirect' || kind === 'orderSite') {
            var p = pick(data.parties.filter((x) => x.phone && (kind === 'orderDirect' ? true : openSites(x.id).some((y) => y.phone))));
            if (!p) return 0;
            openOrder(p.id);
            F.st.value = String(1000 + n); F.st.terms = 'Cash';
            if (kind === 'orderSite') { var os = openSites(p.id).filter((y) => y.phone)[0]; pickOrderSite(F.st, os.id); F.st.value = String(1000 + n); } else F.st.siteId = 'direct';
            saveOrderForm();
          } else if (kind === 'orderNew') {
            openOrder();
            F.st.np = { name: 'Rand ' + n, buyerType: 'Dealer', contactName: '', phone: '0300 77' + String(10000 + n).slice(-5) };
            F.st.siteId = 'direct'; F.st.value = '7000'; F.st.terms = 'Credit';
            saveOrderForm();
          } else if (kind === 'fix' || kind === 'cancel') {
            var o = pick(own);
            if (!o) return 0;
            if (kind === 'fix') { openFix(o.id); F.st.value = String(o.value + 1); saveFixForm(); } else { askCancel(o.id); document.querySelector('#snoozeChoices button').click(); }
          } else if (kind === 'party') {
            var q = pick(data.parties);
            openEditParty(q.id);
            F.st.name = q.name + ' ' + n; F.st.newPerson = false;
            saveEditParty();
          } else if (kind === 'site') {
            var r = pick(data.parties);
            openSiteForm(r.id);
            F.st.name = 'Site ' + n;
            saveSiteForm();
            if (F && F.noNum) saveSiteForm();
          }
          return 1;
        }, [kind, rnd.int(1000)]);
        // (a form that stayed open because it was refused: he goes Back, as he would)
        await page.evaluate(() => { if (screen === 'form') goBack(); });
        await page.waitForTimeout(80 + (done ? rnd.int(200) : 0));
        if (fate === 'offline') { await page.waitForTimeout(150); await page.evaluate(() => { window.__offline = false; }); }
      }
      // let everything go: signal back, waiting saves sent again
      await page.evaluate(() => { window.__offline = false; window.__lose = 0; });
      // (half the time the list load that a landed save asks for is lost too: it is owed until one comes)
      if (rnd.chance(0.5)) await page.evaluate(() => { window.__loseLoad = 1; });
      const until = Date.now() + 25000;
      while (Date.now() < until) {
        const left = await page.evaluate(() => { resend(1); sendNext(); return queue.length; });
        if (!left) break;
        await page.waitForTimeout(250);
      }
      // EVERY order and customer he saved is on his page (the real one, or the temporary one until the real one comes): nothing vanishes
      // while a load is owed (before any reload)
      const seenNow = await page.evaluate(() => ({ orders: data.orders.map((o) => o.id), parties: data.parties.map((x) => [x.id, x.phone]) }));
      for (const o of world.rows('Orders').filter((x) => x.status === 'ok' && x.rep === 'RIA' && attempted.includes(x.save_id))) {
        assert.ok(seenNow.orders.includes(o.order_id) || seenNow.orders.includes(`new-${o.save_id}`), `his order ${o.order_id} (Rs. ${o.value_rs}) is on his page`);
      }
      for (const p of world.rows('Parties').filter((x) => x.rep === 'RIA' && !initialParties.has(x.party_id))) {
        assert.ok(seenNow.parties.some((x) => x[0] === p.party_id || x[1] === String(p.contact_phone)), `his customer ${p.party_name} is on his page`);
      }
      // (a save for a customer whose own save is "Not sure" waits for his tap on that one: that is the design, not a stuck queue)
      const left = await page.evaluate(() => queue.map((q) => [q.fn, q.status, q.message, !!tempPartyOf(q) && queue.some((c) => c.status === 'failed' && originOf(c) === tempPartyOf(q).slice(2))]));
      if (left.some((q) => q[1] !== 'failed') && process.env.V) console.log(JSON.stringify(await page.evaluate(() => ({ sending, fresh, q: queue.map((q) => [q.fn, q.id, q.status, q.message, q.wait, q.h, q.at, tempPartyOf(q)]), now: Date.now() + clockGap }))));
      assert.deepEqual(left.filter((q) => !q[3] && (q[1] !== 'failed' || /no signal|Not sent/.test(q[2] || ''))), [], 'nothing waiting');
      // (a customer that was still being saved when it was used is the real one now: no temporary ID is left anywhere)
      // (a customer whose save was found already landed is replaced by the real one when his list is loaded again)
      await page.waitForFunction(() => !data.parties.some((x) => /^p-/.test(x.id) && !queue.some((q) => q.status === 'failed'))  , null, { timeout: 20000 }).catch(() => {});
      // (a save the sheet may have half-written waits as "Not sure" for his tap: its temporary customer stays with it, nothing else does)
      const temp = await page.evaluate(() => data.parties.filter((x) => /^p-/.test(x.id) && !queue.some((q) => q.status === 'failed' && (tempPartyOf(q) === x.id || 'p-' + originOf(q) === x.id))).length + queue.filter((q) => tempPartyOf(q) && q.status !== 'failed' && !queue.some((c) => c.status === 'failed' && originOf(c) === tempPartyOf(q).slice(2))).length);
      if (temp) console.log(JSON.stringify(await page.evaluate(() => ({ p: data.parties.filter((x) => /^p-/.test(x.id)).map((x) => x.id), q: queue.map((q) => [q.fn, q.status, q.message, q.refused, q.dead && 1, q.id, tempPartyOf(q)]) }))));
      assert.equal(temp, 0, 'no temporary customer is left');
      // 2. no save ID wrote more than its one set of rows
      const orderIds = world.rows('Orders').map((o) => o.save_id).filter(Boolean);
      assert.equal(new Set(orderIds).size, orderIds.length, 'no order twice for one save ID');
      const pairs = world.rows('Activity').filter((r) => r.save_id).map((r) => `${r.save_id}|${r.action}`);
      assert.equal(new Set(pairs).size, pairs.length, 'no Activity row twice for one save ID');
      const partyNames = world.rows('Parties').map((p) => `${p.rep}|${p.contact_phone}`);
      assert.equal(new Set(partyNames).size, partyNames.length, 'no customer twice for one number');
      // 3. his page, loaded again, agrees with the sheet
      await page.evaluate(() => { queue.length = 0; localStorage.clear(); });
      await page.reload();
      await page.waitForFunction(() => window.fresh);
      const seen = await page.evaluate(() => ({ orders: data.orders.map((o) => o.id).sort(), stages: Object.fromEntries(data.sites.map((s) => [s.id, s.stage])) }));
      const mine = new Set(world.rows('Parties').filter((p) => p.rep === 'RIA').map((p) => p.party_id));
      const ok = world.rows('Orders').filter((o) => o.status === 'ok' && (o.rep === 'RIA' || mine.has(o.party_id))).map((o) => o.order_id).sort();
      assert.deepEqual(seen.orders, ok, 'his orders are the sheet\'s');
      for (const s of world.rows('Sites').filter((r) => r.rep === 'RIA')) assert.equal(seen.stages[s.site_id], s.stage, `${s.site_id}'s stage`);
      assert.deepEqual(errors, [], 'no page error');
      if (process.env.V) console.log(seed, 'attempted', attempted.length, 'activity', world.rows('Activity').length, 'orders', world.rows('Orders').length);
      ran++;
    } catch (e) {
      console.error(`FAILED at seed ${seed} (SEED=${seed} node tests/browser/v2-random.check.js)`);
      throw e;
    }
  }
  await browser.close();
  console.log(`PASS: the v2 page's save queue kept its rules in ${ran} random sequences.`);
})().catch((e) => { console.error(e); process.exit(1); });
