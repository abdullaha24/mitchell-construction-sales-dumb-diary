'use strict';
// The world of spec 017 M3's browser checks: spec 015's fake sheets (easier-world) with a few more sites added, then MOVED TO
// v2 by the real migration (runMigrationV2_: Parties, Orders, party_id, push_count, the schema flag), served through the
// real doGet and server code, with a zombie site and repeat orders on top. google.script.run / history are stubbed by
// easier-world's `stub`. All names, phones and Rs. are made up.

const base = require('./easier-world');
const { dayCell, addDays, TODAY, RIA } = base;

/** Sets cells (by header) of the row where `idHeader` = `id`. */
function setCells(diary, tab, idHeader, id, values) {
  const sheet = diary.getSheetByName(tab);
  const grid = sheet.getDataRange().getValues();
  const head = grid[0];
  const row = grid.findIndex((line, i) => i > 0 && String(line[head.indexOf(idHeader)]) === id);
  if (row < 1) throw new Error(`no ${id} in ${tab}`);
  for (const [name, value] of Object.entries(values)) sheet.getRange(row + 1, head.indexOf(name) + 1).setValues([[value]]);
}

/** Appends a row (as { header: value }) to a tab. */
function addRow(diary, tab, values) {
  const sheet = diary.getSheetByName(tab);
  const head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, head.length).setValues([head.map((h) => (h in values ? values[h] : ''))]);
}

function rows(diary, tab) {
  const grid = diary.getSheetByName(tab).getDataRange().getValues();
  return grid.slice(1).map((r) => Object.fromEntries(grid[0].map((h, i) => [h, r[i]])));
}

const monthStart = (key) => `${key.slice(0, 8)}01`;

/**
 * @param {{ before?: (world: any) => void, after?: (world: any) => void, plain?: boolean }} [options] `plain`: just the
 *   easier-world sites (no extras); `before` runs before the migration (v17 rows), `after` after it
 * @returns the easier-world plus { rows(tab), addRow(tab, values), setCells(tab, idHeader, id, values), partyOf(siteId) }
 */
function buildV2World(options = {}) {
  const world = base.buildWorld();
  const { s, diary } = world;
  world.rows = (tab) => rows(diary, tab);
  world.addRow = (tab, values) => addRow(diary, tab, values);
  world.setCells = (tab, idHeader, id, values) => setCells(diary, tab, idHeader, id, values);
  world.partyOf = (siteId) => rows(diary, 'Sites').find((x) => x.site_id === siteId).party_id;
  if (!options.plain) {
    const site = (o) => addRow(diary, 'Sites', { rep: 'RIA', region: 'North', buyer_type: 'Dealer', contact_name: 'Asif', products: 'Tile Adhesives',
      created_at: dayCell('2026-10-01', 10), updated_at: dayCell('2026-10-01', 10), ...o });
    site({ site_id: 'S000008', site_name: 'Sample Site', area: 'Bahria', contact_phone: '923451110008', stage: 'Sample / Trial', contact_name: 'Bilal',
      next_followup: dayCell(addDays(TODAY, 3)), worked_at: dayCell(addDays(TODAY, -4), 10), last_note: 'sample sent', note_at: dayCell(addDays(TODAY, -4), 10) });
    site({ site_id: 'S000009', site_name: 'Big Quote', area: 'Clifton', contact_phone: '923331110009', stage: 'Rate Quoted', value_rs: 1200000, payment_terms: 'Credit',
      buyer_type: 'Consultant', next_followup: dayCell(addDays(TODAY, 1)), worked_at: dayCell(addDays(TODAY, -2), 10), last_note: 'waiting for the consultant',
      note_at: dayCell(addDays(TODAY, -2), 10) });
    site({ site_id: 'S000010', site_name: 'Contractor Lead', area: 'Askari', contact_phone: '923211110010', buyer_type: 'Contractor / Applicator',
      stage: 'Visited / Lead', next_followup: dayCell(addDays(TODAY, 6)), worked_at: dayCell(addDays(TODAY, -1), 10) });
  }
  if (options.before) options.before(world);
  const done = s.runMigrationV2_(diary, new Date());
  if (!done.ok) throw new Error(`migration: ${JSON.stringify(done)}`);
  world.migrated = done;
  if (!options.plain) {
    // a zombie site (pushed 3 times) and the outcome tags
    setCells(diary, 'Sites', 'site_id', 'S000007', { push_count: 3 });
    // repeat orders of the Won Site's customer: one 3 days ago, one last month
    const wonParty = world.partyOf('S000003');
    const order = (n, day, value, terms, products) => addRow(diary, 'Orders', { order_id: `O90000${n}`, party_id: wonParty, site_id: '', rep: 'RIA', region: 'North',
      order_date: dayCell(day), value_rs: value, payment_terms: terms, products, source: 'repeat', status: 'ok', created_at: dayCell(day, 11), updated_at: dayCell(day, 11),
      save_id: `seedorder${n}`, saved_by: 'RIA' });
    order(1, addDays(TODAY, -3), 85000, 'Cash', 'Tile Adhesives | Tile Grouts');
    order(2, addDays(monthStart(TODAY), -5), 240000, 'Credit', 'Tile Adhesives');
  }
  if (options.after) options.after(world);
  return world;
}

module.exports = { ...base, buildV2World, setCells, addRow, rows, monthStart };
