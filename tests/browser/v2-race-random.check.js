'use strict';
// Spec 017 M3 fix round 7: the v2 page's list loads and saves RACE, in seeded random sequences. Unlike v2-random.check.js (replies come in
// order, one at a time), here every reply is held for a random 0-900 ms AFTER the call ran on Google, so replies come REORDERED: a list
// load read before a save can arrive after that save's reply, and refreshAll() is called at random meanwhile. After every step and at the end:
//  1. at most ONE list load is in flight (a burst of asks never makes a pile of loads);
//  2. no order is on his page twice (no repeated ID, never a temporary order beside the real one of the same save): no Rs. counted twice;
//  3. once everything is let go, his page agrees with what Google would send him now WITHOUT reloading: every site's stage and follow-up
//     (a load that is older than a save never put the old data back), every order of his, every customer he saved.
// SEEDS=n runs n sequences (default 60); SEED=k runs only k. A failure prints the seed.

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

const SEEDS = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: Number(process.env.SEEDS || 60) }, (_, i) => i + 1);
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
  // every reply is held for a random time AFTER the call ran on Google (a load is read BEFORE a save that follows it, and may be delivered after it)
  let rr = random(1);
  let inflight = 0;
  let gen = 0;
  let loadCount = 0;
  let hangStarted = 0;
  let hangLoad = 0; // the next list load never answers (20 s, then dropped)
  let maxInflight = 0;
  await page.exposeFunction('__server', async (name, argsJson) => {
    const args = JSON.parse(argsJson);
    const g = gen; // (loads of a page of an earlier sequence are not counted)
    if (name === 'repLoad' && g === gen) { loadCount++; inflight++; maxInflight = Math.max(maxInflight, inflight); }
    try {
      return await run(name, args);
    } finally {
      if (name === 'repLoad' && g === gen) inflight--;
    }
  });
  async function run(name, args) {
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
    const out = JSON.stringify(world.s[name](...args));
    if (name === 'repLoad' && hangLoad) { hangLoad = 0; hangStarted = 1; await new Promise((ok) => setTimeout(ok, 20000).unref()); throw new Error('NetworkError: Connection failure due to HTTP 0'); }
    const hold = rr.chance(0.5) ? rr.int(900) : rr.int(60);
    if (hold) await new Promise((ok) => setTimeout(ok, hold));
    return out;
  }
  await page.addInitScript(stub);
  // (the page's timers are short here; a reply can be lost on purpose: the save landed, the page hears nothing)
  await page.addInitScript(() => {
    window.__timing = { slow: 400, giveUp: 1500, resend: 400, wait: 150 };
    window.__skew = 0; // (a fake clock: a load that hangs is 2 minutes old after the skew)
    const realNow = Date.now.bind(Date);
    Date.now = () => realNow() + window.__skew;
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
  let hungFlag = 0;
  const hungNow = () => hungFlag;
  async function stepChecks(step) {
    assert.ok(maxInflight <= (hungNow() ? 2 : 1), `at most one list load in flight (step ${step}: ${maxInflight})`);
    const ids = await page.evaluate(() => ({ o: data.orders.map((o) => o.id), sid: data.orders.map((o) => o.sid).filter(Boolean) }));
    assert.equal(new Set(ids.o).size, ids.o.length, `no order twice on his page (step ${step})`);
    for (const s of ids.sid) assert.ok(!ids.o.includes(`new-${s}`), `a win's temporary order is not beside its real one (step ${step})`);
  }
  for (const seed of SEEDS) {
    const rnd = random(seed);
    world = buildV2World();
    rr = random(seed * 7919);
    const initialParties = new Set(world.rows('Parties').map((p) => p.party_id));
    attempted.length = 0;
    errors.length = 0;
    fs.writeFileSync(file, world.s.doGet({ parameter: { k: RIA } }).getContent());
    try {
      await page.goto(`file://${file}`);
      await page.evaluate(() => localStorage.clear());
      await page.goto(`file://${file}`);
      await page.waitForFunction(() => window.fresh);
      hangLoad = 0;
      let hung = 0;
      hungFlag = 0;
      const manual = rnd.chance(0.5); // (half the sequences are driven by the page's own timer only: no manual resend / sendNext)
      gen++; // (loads of the page of the last sequence, still on their way here, are not counted)
      inflight = 0;
      maxInflight = 0;
      const count = 4 + rnd.int(4);
      for (let i = 0; i < count; i++) {
        const kind = rnd.pick(['met', 'noanswer', 'sample', 'snooze', 'orderDirect', 'orderSite', 'orderNew', 'fix', 'cancel', 'party', 'site', 'won', 'lost', 'newCustFollow']);
        if (process.env.V) console.log('  action', kind);
        const fate = rnd.pick(['ok', 'ok', 'offline', 'lose', 'lose', 'half']);
        if (fate === 'half') world.half = 1;
        if (fate === 'offline') await page.evaluate(() => { window.__offline = true; });
        if (fate === 'lose') await page.evaluate(() => { window.__lose = 1; });
        let done = 0;
        if (rnd.chance(0.4)) await page.evaluate(() => { refreshAll(); });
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
        if (rnd.chance(0.3)) await page.evaluate(() => { refreshAll(); });
        await page.waitForTimeout(20 + (done ? rnd.int(160) : 0));
        await stepChecks(i);
        if (fate === 'offline') { await page.waitForTimeout(150); await page.evaluate(() => { window.__offline = false; }); }
      }
      // let everything go: signal back, waiting saves sent again
      await page.evaluate(() => { window.__offline = false; window.__lose = 0; });
      // (one sequence in five: a list load hangs, and two minutes pass on the fake clock: a new one must be asked for)
      if (rnd.chance(0.2)) {
        hangLoad = 1; hung = 1; hungFlag = 1;
        hangStarted = 0;
        await page.evaluate(() => { refreshAll(); });
        for (let w = 0; w < 100 && !hangStarted; w++) { await page.evaluate(() => { refreshAll(); }); await page.waitForTimeout(100); } // (a load already in flight comes first, then the next one hangs)
        assert.ok(hangStarted, 'a load hung');
        await page.evaluate(() => { window.__skew += 130000; });
      }
      // (half the time the list load that a landed save asks for is lost too: it is owed until one comes)
      if (rnd.chance(0.5)) await page.evaluate(() => { window.__loseLoad = 1; });
      const until = Date.now() + 25000;
      while (Date.now() < until) {
        const left = await page.evaluate((manual) => { if (manual) { resend(1); sendNext(); } return queue.filter((q) => q.status !== 'failed' && !queue.some((c) => c.status === 'failed' && originOf(c) === (tempPartyOf(q) || '').slice(2))).length; }, manual);
        if (!left) break;
        await page.waitForTimeout(250);
      }
      await stepChecks('end');
      // 3. what is on his page is what Google would send him now, with no reload (an older load never put old data back; owed loads came)
      // (a save that stays "Not sure" waits for his tap, and the saves of its customer wait behind it: what they touch is left out)
      // (a save still waiting, or "Not sure" with others behind it, shows its own card: what it touches is left out. A DEAD one (refused or
      // "Not sure") is not: its site and order show what the sheet has, like every other card)
      const unsure = await page.evaluate(() => queue.filter((q) => !(q.dead || q.refused)).map((q) => ({ id: q.id, site: q.siteId || '', temp: tempPartyOf(q) || 'p-' + originOf(q) })));
      const skipOrder = (id, sid) => unsure.some((u) => id === `new-${u.id}` || sid === u.id || id === u.site);
      const skipSite = (id) => unsure.some((u) => u.site === id || (u.temp && id === u.id));
      const truth = () => {
        const r = JSON.parse(JSON.stringify(world.s.repLoad(RIA)));
        return { sites: r.sites.filter((s) => !skipSite(s.id)).map((s) => [s.id, s.stage, s.followUp, s.value]).sort(), orders: r.orders.filter((o) => o.mine !== 0 && !skipOrder(o.id, o.sid)).map((o) => o.id).sort(), parties: r.parties.map((p) => p.id).sort().filter((x) => !unsure.some((u) => u.temp === x)) };
      };
      const mineNow = () => page.evaluate(([unsure]) => {
        const skipOrder = (id, sid) => unsure.some((u) => id === `new-${u.id}` || sid === u.id || id === u.site);
        const skipSite = (id) => unsure.some((u) => u.site === id);
        return { sites: data.sites.filter((s) => !/^new-/.test(s.id) && !skipSite(s.id)).map((s) => [s.id, s.stage, s.followUp, s.value]).sort(), orders: data.orders.filter((o) => !skipOrder(o.id, o.sid)).map((o) => o.id).sort(), parties: data.parties.map((p) => p.id).filter((x) => !unsure.some((u) => u.temp === x)).sort() };
      }, [unsure]);
      let want = truth();
      let got = await mineNow();
      const until2 = Date.now() + 20000;
      while (Date.now() < until2 && JSON.stringify(got) !== JSON.stringify(want)) {
        if (manual) await page.evaluate(() => { sendNext(); });
        await page.waitForTimeout(300);
        want = truth();
        got = await mineNow();
      }
      if (JSON.stringify(got.sites) !== JSON.stringify(want.sites)) {
        const bad = want.sites.filter((w, i) => JSON.stringify(w) !== JSON.stringify(got.sites[i])).map((w) => w[0]);
        console.log('DIAG', JSON.stringify({ bad, want: want.sites.filter((w) => bad.includes(w[0])), got: got.sites.filter((w) => bad.includes(w[0])), state: await page.evaluate(() => ({ owed: loadOwed, again: loadAgain, busy: loadBusy, q: queue.map((q) => [q.fn, q.id.slice(0, 5), q.siteId, q.status, q.dead, q.refused]) })), activity: world.rows('Activity').filter((r) => bad.includes(r.site_id)).map((r) => [r.action, r.save_id.slice(0, 5), r.value_rs, r.timestamp.slice(14, 23)]) }));
      }
      assert.deepEqual(got.sites, want.sites, 'every site on his page is as Google has it (no older data put back)');
      assert.deepEqual(got.orders, want.orders, 'his orders are Google\'s (once each)');
      assert.deepEqual(got.parties, want.parties, 'his customers are Google\'s');
      if (!unsure.length) {
        const total = await page.evaluate(() => data.orders.filter((o) => o.mine && o.status === 'ok').reduce((n, o) => n + o.value, 0));
        assert.equal(total, world.rows('Orders').filter((o) => o.status === 'ok' && o.rep === 'RIA').reduce((n, o) => n + o.value_rs, 0), 'Rs. counted once');
      }
      assert.ok(maxInflight <= (hung ? 2 : 1), 'at most one list load in flight');
      // loads STOP: nothing is owed any more, so the timer asks for no further load
      // (loads that were already owed may still come: a stale reply, then its follow-up. Once none is in flight and none has started for
      // 1.5 s, no more may start for 2 s: that is five timer ticks)
      let calmSince = Date.now();
      let seenCount = loadCount;
      const patience = Date.now() + 20000;
      while (Date.now() - calmSince < 1500 && Date.now() < patience) {
        await page.waitForTimeout(100);
        if (inflight > 0 || loadCount !== seenCount) { calmSince = Date.now(); seenCount = loadCount; }
      }
      const stopped = loadCount;
      await page.waitForTimeout(2000);
      assert.equal(loadCount, stopped, `no list load follows once one has succeeded with nothing applied since (${JSON.stringify(await page.evaluate(() => ({ owed: loadOwed, again: loadAgain, busy: loadBusy, q: queue.map((q) => [q.fn, q.status, q.dead, q.refused, q.wait && q.wait - Date.now()]) })))} hung ${hung} manual ${manual})`);
      assert.deepEqual(errors, [], 'no page error');
      if (process.env.V) console.log(seed, 'attempted', attempted.length, 'activity', world.rows('Activity').length, 'orders', world.rows('Orders').length);
      await page.evaluate(() => { queue.length = 0; localStorage.clear(); }); // (nothing of this sequence is left for the next)
      ran++;
    } catch (e) {
      console.error(`FAILED at seed ${seed} (SEED=${seed} node tests/browser/v2-race-random.check.js)`);
      throw e;
    }
  }
  await browser.close();
  console.log(`PASS: the v2 page's loads and saves kept their rules (replies reordered) in ${ran} random sequences.`);
})().catch((e) => { console.error(e); process.exit(1); });
