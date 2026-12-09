// @ts-check
// ID numbers for new rows (spec 017 M1, §2.2 and §8.2.2). A save used to read every ID of a whole tab
// to find the highest (nextId_). Now the highest number given out per kind lives in Script Properties
// (`id_counters`: { S, A }) and is only ever moved up, inside the script lock:
//   next = max(the counter, the highest ID among the rows at the bottom of the tab) + 1
// so a row somebody added or restored by hand at the bottom, with a higher ID, is never reused. A
// missing (or damaged) counter is made once from a single-column read of the ID column(s). Site IDs
// stay unique across `Sites` and `Activity`, as nextId_ made them: a new site's S ID is the highest of the
// counter, every site ID in `Sites` (the save has read that tab whole anyway) and the bottom of `Activity`;
// a missing S counter is seeded by reading Activity's site_id column (one column).
// Never reads a whole tab.

/** The Script Properties key holding the counters. */
const ID_COUNTERS_KEY = 'id_counters';

/**
 * One kind of ID to hand out.
 * @typedef {{
 *   prefix: string, digits: number, count: number, nearby: any[], seed: () => any[],
 * }} IdWant
 * `nearby`: IDs the caller already holds from the bottom of the tab (and any others it has in memory);
 * `seed`: reads the ID column(s) in full (one column each), only called when there is no counter.
 */

/**
 * The counters as kept (a number per prefix); anything damaged is left out, so it is made again.
 * @param {GoogleAppsScript.Properties.Properties} props
 * @returns {Object<string, number>}
 */
function readCounters_(props) {
  try {
    const kept = JSON.parse(props.getProperty(ID_COUNTERS_KEY) || '{}');
    /** @type {Object<string, number>} */
    const counters = {};
    if (kept && typeof kept === 'object') {
      for (const [prefix, value] of Object.entries(kept)) if (typeof value === 'number' && isFinite(value) && value >= 0) counters[prefix] = value;
    }
    return counters;
  } catch (e) {
    return {};
  }
}

/**
 * Hands out the next IDs, in the order asked, and remembers them as used **before** the caller writes
 * any row (a save that fails leaves a gap, never a reused ID). Call it inside the script lock only.
 * @param {IdWant[]} wants
 * @returns {string[][]} the new IDs per want, e.g. [['A0000651', 'A0000652']]
 */
function allocateIds_(wants) {
  const props = PropertiesService.getScriptProperties();
  const counters = readCounters_(props);
  /** @type {string[][]} */
  const given = [];
  for (const want of wants) {
    const kept = counters[want.prefix];
    const base = typeof kept === 'number' ? kept : highestId_(want.seed(), want.prefix);
    const high = Math.max(base, highestId_(want.nearby, want.prefix));
    const ids = [];
    for (let i = 1; i <= want.count; i++) ids.push(`${want.prefix}${String(high + i).padStart(want.digits, '0')}`);
    counters[want.prefix] = high + want.count;
    given.push(ids);
  }
  props.setProperty(ID_COUNTERS_KEY, JSON.stringify(counters));
  return given;
}

/**
 * One column of a tab, below its header, in a single read (what a missing counter is made from).
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {number} column 0-based
 * @returns {any[]}
 */
function columnValues_(sheet, column) {
  const last = sheet.getLastRow();
  return last < 2 ? [] : sheet.getRange(2, column + 1, last - 1, 1).getValues().map((line) => line[0]);
}
