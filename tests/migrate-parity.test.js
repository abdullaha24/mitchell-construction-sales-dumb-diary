'use strict';
// Spec 017 M2 (ADR-0018): the migration gate. The live-shaped fixture (tests/fixtures/live-shaped) is run through
// menuMigrateV2's code; every figure about won Rs. and wins (every salesman x week and month, the team and region
// views, the scoreboard, the Daily message of every day) must then be exactly what the v17 code showed
// (v17-expected.json, made once by the pre-M2 code). Also: exact rupee parity per salesman per month, the counts
// the migration makes, that a second run changes nothing, and that a run cut off anywhere finishes when run again.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadWorld, readSheets, DIR } = require('./fixtures/live-shaped/world');
const { extract, NOW } = require('./fixtures/live-shaped/parity');

const SRC = path.join(__dirname, '..', 'src');
const expected = JSON.parse(fs.readFileSync(path.join(DIR, 'v17-expected.json'), 'utf8'));
const plain = (x) => JSON.parse(JSON.stringify(x));
const prop = (w, key) => w.props.getScriptProperties().getProperty(key);
const world = () => loadWorld(SRC, readSheets());
const tab = (w, name) => {
  const values = w.diary.getSheetByName(name).getDataRange().getValues();
  return values.slice(1).map((line) => Object.fromEntries(values[0].map((h, i) => [h, line[i]])));
};
const sameFigures = (actual) => {
  for (const section of Object.keys(expected)) {
    assert.deepEqual(Object.keys(actual[section]), Object.keys(expected[section]), section);
    for (const key of Object.keys(expected[section])) {
      assert.deepEqual(actual[section][key], expected[section][key], `${section} ${key}`);
    }
  }
};

test('the fixture, before the migration, still shows exactly the v17 figures (the gate works)', () => {
  const w = world();
  sameFigures(plain(extract(w)));
});

test('migrating the fixture: the counts, the checks, and every figure the same as v17', () => {
  const w = world();
  const plan = w.s.planMigration_(w.diary, NOW);
  assert.deepEqual(plain(plan.differences), [], 'won Rs. and wins per salesman per month, before and after');
  assert.ok(plan.before.size >= 8, 'there are figures to compare');
  assert.equal(plan.blank, 306);
  assert.equal(plan.grouped.drafts.length, 287, 'customers');
  assert.equal(plan.orders.length, 94);
  const by = (key) => plan.orders.reduce((m, o) => ({ ...m, [o[key]]: (m[o[key]] || 0) + 1 }), {});
  assert.deepEqual(by('source'), { pipeline: plan.orders.filter((o) => o.source === 'pipeline').length,
    direct: plan.orders.filter((o) => o.source === 'direct').length, repeat: plan.orders.filter((o) => o.source === 'repeat').length });
  assert.ok(plan.orders.some((o) => o.status === 'reopened'), 'a site moved back from Won makes a reopened order');
  assert.ok(plan.orders.some((o) => o.source === 'repeat') && plan.orders.some((o) => o.source === 'direct'));

  const before = w.diary._snapshot();
  const result = plain(w.s.runMigrationV2_(w.diary, NOW));
  assert.deepEqual(result, { ok: true, already: false, parties: 287, linked: 306, joined: 0, orders: 94, reconciled: 0, voided: 0,
    pushCounts: plan.pushCounts.size, backups: ['Backup_Sites_v1', 'Backup_Activity_v1'] });
  assert.equal(prop(w, 'schema_version'), '2');

  // Sites and Activity: nothing but the new columns changed; the copies are the old ones.
  const sites = tab(w, 'Sites');
  const old = new Map(before.sheets.find((s) => s.name === 'Sites').values.slice(1).map((r) => [r[0], r]));
  assert.equal(sites.length, 306);
  const oldHeader = before.sheets.find((s) => s.name === 'Sites').values[0];
  for (const s of sites) {
    const was = old.get(s.site_id);
    oldHeader.forEach((h, i) => assert.deepEqual(s[h], was[i], `${s.site_id}.${h}`));
    assert.match(s.party_id, /^P\d{6}$/);
  }
  const parties = tab(w, 'Parties');
  assert.equal(parties.length, 287);
  assert.equal(new Set(parties.map((p) => p.party_id)).size, 287);
  assert.deepEqual([...new Set(sites.map((s) => s.party_id))].sort(), parties.map((p) => p.party_id).sort());
  assert.equal(sites.filter((s) => s.push_count !== '').length, plan.pushCounts.size);
  for (const p of parties) {
    const mine = sites.filter((s) => s.party_id === p.party_id);
    assert.ok(mine.length && mine.every((s) => s.rep === p.rep), 'a party is one salesman\'s');
  }
  const orders = tab(w, 'Orders');
  assert.equal(orders.length, 94);
  assert.equal(new Set(orders.map((o) => o.save_id)).size, 94);
  assert.ok(orders.every((o) => /^O\d{6}$/.test(o.order_id) && /^P\d{6}$/.test(o.party_id)));
  const active = (name) => before.sheets.find((s) => s.name === name).values;
  assert.deepEqual(w.diary.getSheetByName('Backup_Sites_v1').getDataRange().getValues(), active('Sites'));
  assert.deepEqual(w.diary.getSheetByName('Backup_Activity_v1').getDataRange().getValues(), active('Activity'));
  assert.deepEqual(JSON.parse(prop(w, 'id_counters')).P, 287);
  assert.deepEqual(JSON.parse(prop(w, 'id_counters')).O, 94);

  sameFigures(plain(extract(w)));
});

test('a second run does nothing at all, and the dry run writes only its own tab', () => {
  const w = world();
  const dry = w.s.migrationPreviewRows_(w.s.planMigration_(w.diary, NOW));
  assert.deepEqual(w.diary._writes(), [], 'planning writes nothing');
  const text = dry.map((r) => r.join(' ')).join('\n');
  assert.doesNotMatch(text, /92\d{9,}/, 'no full phone number in the preview');
  assert.match(text, /Joined by name and a near number/);
  assert.match(text, /Same name, different numbers: NOT merged/);
  w.s.runMigrationV2_(w.diary, NOW);
  const after = JSON.stringify(w.diary._snapshot());
  const writes = w.diary._writes().length;
  assert.deepEqual(plain(w.s.runMigrationV2_(w.diary, NOW)), { ok: true, already: true, parties: 0, linked: 0, joined: 0, orders: 0, reconciled: 0, voided: 0, pushCounts: 0, backups: [] });
  assert.equal(w.diary._writes().length, writes);
  assert.equal(JSON.stringify(w.diary._snapshot()), after);
});

test('the menus: the preview writes only its own tab; Move to v2 asks once, only a Yes migrates, and it says when it is done', () => {
  const w = world();
  const sheetsBefore = JSON.stringify(w.diary._snapshot().sheets);
  w.s.menuPreviewV2();
  assert.equal(prop(w, 'schema_version'), null);
  assert.ok(w.diary.getSheetByName('Migration_Preview'));
  assert.equal(w.diary.getSheetByName('Parties'), null, 'the preview wrote nothing but its own tab');
  assert.equal(JSON.stringify(w.diary._snapshot().sheets.filter((s) => s.name !== 'Migration_Preview')), JSON.stringify(JSON.parse(sheetsBefore)));
  const shown = w.ui.alerts[0].args[1];
  assert.match(shown, /Customers to create: 287/);
  assert.match(shown, /exactly the same before and after/);
  assert.match(shown, /Won sites with no win in Activity/);
  assert.match(shown, /Weeks where won Rs. would change/);
  w.ui._alertAnswers.push('NO');
  w.s.menuMigrateV2();
  assert.equal(prop(w, 'schema_version'), null);
  assert.equal(w.diary.getSheetByName('Parties'), null, 'saying No wrote nothing');
  assert.equal(w.ui.alerts.filter((a) => a.args[2] === 'YES_NO').length, 1, 'one Yes / No');
  w.ui._alertAnswers.push('YES', 'OK');
  w.s.menuMigrateV2();
  assert.equal(prop(w, 'schema_version'), '2');
  assert.match(w.ui.alerts.at(-1).args[1], /Orders made: 94/);
  w.s.menuMigrateV2();
  assert.match(w.ui.alerts.at(-1).args[1], /already on the new model/);
  w.s.menuPreviewV2();
  assert.match(w.ui.alerts.at(-1).args[1], /already on the new model/);
});

test('a run cut off anywhere is finished by running it again: no duplicate, nothing lost, v17 figures all along', () => {
  const total = (() => {
    const w = world();
    w.s.runMigrationV2_(w.diary, NOW);
    return w.diary._writes().length;
  })();
  assert.ok(total > 10);
  const cuts = [0, 1, 2, 3, 5, 8, Math.floor(total / 2), total - 4, total - 3, total - 2, total - 1];
  let compared = 0;
  for (const cut of cuts) {
    const w = world();
    w.diary._failAfterWrites(cut);
    assert.throws(() => w.s.runMigrationV2_(w.diary, NOW), /cut off/, `cut after ${cut} writes`);
    assert.equal(prop(w, 'schema_version'), null, 'not switched on');
    if (cut === 8 || cut === total - 4) {
      sameFigures(plain(extract(w))); // half-migrated: the v17 rules still count
      compared++;
    }
    w.diary._failAfterWrites(Infinity);
    const done = plain(w.s.runMigrationV2_(w.diary, NOW));
    assert.equal(done.ok, true, `cut after ${cut}: ${done.message || ''}`);
    assert.equal(prop(w, 'schema_version'), '2');
    const sites = tab(w, 'Sites');
    const parties = tab(w, 'Parties');
    const orders = tab(w, 'Orders');
    assert.equal(parties.length, 287, `cut ${cut}`);
    assert.equal(orders.length, 94, `cut ${cut}`);
    assert.equal(new Set(orders.map((o) => o.save_id)).size, 94, `cut ${cut}`);
    assert.equal(new Set(orders.map((o) => o.order_id)).size, 94, `cut ${cut}`);
    assert.equal(new Set(parties.map((p) => p.party_id)).size, 287, `cut ${cut}`);
    assert.deepEqual([...new Set(sites.map((s) => s.party_id))].sort(), parties.map((p) => p.party_id).sort(), `cut ${cut}`);
    assert.equal(w.diary.getSheetByName('Backup_Sites_v1').getLastRow(), 307, `cut ${cut}`);
    assert.equal(w.diary.getSheetByName('Backup_Activity_v1').getLastRow(), 593, `cut ${cut}`);
    // A cut between copying a tab and naming it leaves a "Copy of …" behind: it is never taken for the backup.
    assert.ok(w.diary.getSheets().filter((s) => /^Copy of/.test(s.getName())).length <= 2, `cut ${cut}`);
    assert.deepEqual(plain(w.s.planMigration_(w.diary, NOW).differences), [], `cut ${cut}`);
    if (cut === 1 || cut === total - 2) sameFigures(plain(extract(w)));
  }
  assert.equal(compared, 2);
});
