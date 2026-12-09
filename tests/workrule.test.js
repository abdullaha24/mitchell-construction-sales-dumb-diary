'use strict';
// Spec 017 §4.2, M3 fix round 1 (#3): the page and the server share ONE honest-work rule (real work, an empty push, "nothing to
// save", "Still alive?"). The page's copy is the BEGIN / END block of client/shared/work-rule.js, loaded as it is; the server's is
// workVerdict_ (src/outcome.js). They are compared over a table of inputs, and the page's answer is checked against what the
// real saveOutcome_ does with the same input.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const W = require('./browser/v2-world');
const { plain } = require('./helpers/load-src');

const FILE = fs.readFileSync(path.join(__dirname, '..', 'client', 'shared', 'work-rule.js'), 'utf8');
const block = FILE.slice(FILE.indexOf('// ---- BEGIN work rule'), FILE.indexOf('// ---- END work rule'));
const pageRule = new Function(`${block}; return workVerdict;`)();
const R = { valueStages: ['Rate Quoted', 'Won (Order)'], closedStages: ['Won (Order)', 'Lost / Dead'], zombiePushes: 3, noAnswerResets: true };
const STAGES = ['Visited / Lead', 'Sample / Trial', 'Rate Quoted', 'Won (Order)', 'Lost / Dead'];

test('the page rule and the server rule agree over a table of inputs', () => {
  const w = W.buildV2World();
  const serverRule = w.s.workVerdict_;
  let n = 0;
  for (const noAnswerResets of [true, false]) for (const bStage of STAGES) for (const wStage of STAGES) for (const outcome of ['met', 'noanswer', 'sample', 'quote', 'won', 'lost'])
    for (const value of [null, 450000, 1000]) for (const terms of ['', 'Cash', 'Credit']) for (const tag of ['', 'Rate shared'])
      for (const note of ['', 'hello']) for (const phone of ['', '923001234567']) for (const pushes of [0, 3]) for (const alive of [false, true])
        for (const followUp of ['', '2026-12-10', '2026-12-12']) {
          const b = { stage: bStage, value: R.valueStages.includes(bStage) ? 450000 : null, terms: R.valueStages.includes(bStage) ? 'Credit' : '', followUp: '2026-12-10', pushes };
          const x = { outcome, stage: wStage, value, terms, followUp, tag, note, phone, alive };
          const rule = { ...R, noAnswerResets };
          assert.deepEqual(plain(pageRule(rule, b, x)), plain(serverRule(rule, b, x)), JSON.stringify([rule, b, x]));
          n++;
        }
  assert.ok(n > 200000);
});

test('a blank Rs. on the stage a site is at means "unchanged", never 0', () => {
  const b = { stage: 'Rate Quoted', value: 450000, terms: 'Credit', followUp: '2026-12-10', pushes: 0 };
  const v = pageRule(R, b, { outcome: 'met', stage: 'Rate Quoted', value: null, terms: '', followUp: '2026-12-10', tag: '', note: '', phone: '', alive: false });
  assert.deepEqual(plain(v), { stageChanged: false, money: false, real: false, zombie: false, nothing: true, push: false });
});

test('the page rule says what the real save does (empty push, nothing to save, real work, zombie)', () => {
  const rules = plain(W.buildV2World().s.repLoad(W.RIA).rules);
  const r = { valueStages: rules.valueStages, closedStages: rules.closedStages, zombiePushes: rules.zombiePushes, noAnswerResets: rules.noAnswerResets };
  const stageOf = { met: '', noanswer: '', sample: 'Sample / Trial', quote: 'Rate Quoted', won: 'Won (Order)' };
  let compared = 0;
  for (const outcome of ['met', 'noanswer', 'sample', 'quote', 'won']) for (const value of ['', '450000', '600000']) for (const tag of ['', 'Rate shared'])
    for (const note of ['', 'talked']) for (const same of [true, false]) for (const pushes of [0, 3]) for (const alive of [false, true]) {
      if ((outcome === 'quote' || outcome === 'won') && value === '') continue;
      if ((outcome !== 'quote' && outcome !== 'won') && value !== '') continue;
      const w = W.buildV2World();
      const row = w.rows('Sites').find((s) => s.site_id === 'S000002'); // Rate Quoted, Rs. 450,000 Credit
      const was = w.s.dayKey_(row.next_followup);
      const to = same ? was : W.addDays(was, 3);
      w.setCells('Sites', 'site_id', 'S000002', { push_count: pushes });
      const input = { outcome, tag, note, followUp: to, alive, fromStage: 'Rate Quoted', saveId: `wr${compared}`.padEnd(16, 'x') };
      if (value) Object.assign(input, { value, terms: 'Credit' });
      if (outcome === 'won') input.products = [];
      const stage = stageOf[outcome] || 'Rate Quoted';
      const verdict = pageRule(r, { stage: 'Rate Quoted', value: 450000, terms: 'Credit', followUp: was, pushes }, {
        outcome, stage, value: value ? Number(value) : null, terms: value ? 'Credit' : '', followUp: stage === 'Won (Order)' ? '' : to, tag, note, phone: '', alive });
      const res = plain(w.s.repUpdateSite(W.RIA, 'S000002', input));
      if (res.ok === false && /Tap a tag/.test(res.message)) { assert.ok(alive && !tag && pushes >= 3, 'only a "still alive" without a tag'); compared++; continue; }
      const got = res.zombie ? 'zombie' : res.nothing || (res.ok === false && /^Nothing to save/.test(res.message)) ? 'nothing' : res.demoted ? 'demoted' : res.ok ? 'real' : `fail: ${res.message}`;
      const want = verdict.zombie ? 'zombie' : verdict.nothing ? 'nothing' : verdict.real ? 'real' : 'demoted';
      assert.equal(got, want, JSON.stringify(input));
      compared++;
    }
  assert.ok(compared > 200, `${compared} compared`);
});

test('whether a bare No answer resets the push count is ONE switch: the server sends it, both rules read it', () => {
  const w = W.buildV2World();
  assert.equal(plain(w.s.repLoad(W.RIA)).rules.noAnswerResets, false, 'the owner: work, not progress (S17-13)');
  const b = { stage: 'Visited / Lead', value: null, terms: '', followUp: '2026-12-10', pushes: 3 };
  const x = { outcome: 'noanswer', stage: 'Visited / Lead', value: null, terms: '', followUp: '2026-12-11', tag: '', note: '', phone: '', alive: false };
  assert.equal(pageRule({ ...R, noAnswerResets: true }, b, x).zombie, false, 'resets: a No answer is progress');
  const off = pageRule({ ...R, noAnswerResets: false }, b, x);
  assert.deepEqual([off.zombie, off.push, off.real], [true, true, true], 'does not reset: one more push, and the zombie question');
  assert.deepEqual(plain(w.s.workVerdict_({ ...R, noAnswerResets: false }, b, x)), plain(off));
});

test('S17-13: a No answer is a day worked but adds one push; the third in a row meets "Still alive?"', () => {
  const w = W.buildV2World();
  const day = (n) => W.addDays(W.TODAY, n);
  w.setCells('Sites', 'site_id', 'S000002', { push_count: 2 });
  const before = w.rows('Sites').find((s) => s.site_id === 'S000002');
  let r = plain(w.s.repUpdateSite(W.RIA, 'S000002', { outcome: 'noanswer', followUp: day(1), saveId: 'na0000000000001' }));
  assert.equal(r.ok, true, r.message);
  const row = w.rows('Sites').find((s) => s.site_id === 'S000002');
  assert.equal(row.push_count, 3, 'one more push');
  assert.ok(row.no_answer_at !== '' && row.worked_at.getTime() > before.worked_at.getTime(), 'and still a day worked');
  r = plain(w.s.repUpdateSite(W.RIA, 'S000002', { outcome: 'noanswer', followUp: day(2), saveId: 'na0000000000002' }));
  assert.deepEqual([r.ok, r.zombie], [false, true]);
});
