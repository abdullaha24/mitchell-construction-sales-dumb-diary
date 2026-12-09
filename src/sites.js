// @ts-check
// Reading and saving sites in the Sales Diary sheet (spec 003). Everything here works on one
// salesman at a time; only phoneOwners_ looks across salesmen, and it answers yes/no for
// everyone else (ADR-0004).

/**
 * A Sales Diary tab, read by header name.
 * @typedef {{
 *   sheet: GoogleAppsScript.Spreadsheet.Sheet,
 *   columns: Object<string, number>,
 *   rows: Array<Object<string, any>>,
 * }} Tab
 */
/**
 * One site as the salesman's page shows it. Plain values only (no Dates). `worked` is the day
 * it was last really worked (added or updated, spec 007: drives going cold); `noteDay` the day
 * its note was written ('' if unknown). `earlier`: the earlier contacts, newest first, only when
 * there are any (spec 011; a salesman only ever gets his own sites' cards, ADR-0004). Spec 015:
 * `orders` / `ordersRs` the repeat orders' count and Rs. (only when there are any, ADR-0016);
 * `tried` the day of the last No answer (only while it is set).
 * @typedef {CurrentSite & { id: string, note: string, created: string, worked: string, noteDay: string,
 *   earlier?: Array<{ name: string, phone: string, till: string }>, orders?: number, ordersRs?: number,
 *   tried?: string }} SiteCard
 */

/**
 * Reads a Sales Diary tab: every non-blank row as { header: value }, plus `_row` (its row
 * number). Throws if the tab or one of its data-model headers is missing (no code or data in
 * the message).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {string} tabName
 * @returns {Tab}
 */
function readTab_(diary, tabName) {
  const sheet = diary.getSheetByName(tabName);
  if (!sheet) throw new Error(`The Sales Diary sheet has no '${tabName}' tab. Run Check setup.`);
  const values = sheet.getDataRange().getValues();
  const found = findColumns_(values, DIARY_HEADERS[tabName], tabName);
  if (!found.ok) throw new Error(found.message);
  const columns = found.columns;
  addV2Columns_(values[0] || [], tabName, columns);
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    if (values[i].every(isBlank_)) continue;
    /** @type {Object<string, any>} */
    const row = { _row: i + 1 };
    for (const [name, index] of Object.entries(columns)) row[name] = values[i][index];
    // The whole row as read, every column (a hidden property: writeRowPatch_ writes back what it didn't change).
    Object.defineProperty(row, '_raw', { value: values[i] });
    rows.push(row);
  }
  return { sheet, columns, rows };
}

/**
 * Adds the v2 columns (DIARY_V2_COLUMNS: `party_id`, `order_id`, ...) the tab has to `columns`. Not required: a sheet
 * that hasn't been given them yet (the v17 shape) reads exactly as before.
 * @param {any[]} header row 1
 * @param {string} tabName
 * @param {Object<string, number>} columns changed in place
 */
function addV2Columns_(header, tabName, columns) {
  const loose = header.map(looseText_);
  for (const name of DIARY_V2_COLUMNS[tabName] || []) {
    const at = loose.indexOf(looseText_(name));
    if (at >= 0) columns[name] = at;
  }
}

/** Rows read per block of an `Activity` tail, from the bottom: a small first one, then larger. */
const TAIL_BLOCKS = [60, 200, 500];
/** A save reads one block of this many rows at the bottom of `Activity` (the ID guard of allocateIds_), no more. */
const SAVE_TAIL_ROWS = 60;

/**
 * The bottom of `Activity` as a Tab (spec 017 M1, §8.2.1): rows read **from the bottom up** in blocks
 * (the first small) until a block whose NEWEST time is from more than ACTIVITY_SKEW_MS before `fromMs`
 * (so one old or hand-added row at the bottom doesn't stop it), or `limit` rows are read (the last
 * block is cut so never more than `limit` rows come in). Never the whole tab. A save reads just its
 * last SAVE_TAIL_ROWS rows (`fromMs` = Infinity): the highest activity IDs for allocateIds_; its `sheet`
 * and `columns` are the tab's, to append to. A save's one-time ID is NOT looked for here (savedRows_).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {number} fromMs
 * @param {number} [limit]
 * @returns {Tab}
 */
function readActivityTail_(diary, fromMs, limit = SAVE_TAIL_ROWS) {
  const { sheet, columns, width } = activityHead_(diary);
  /** @type {Array<Object<string, any>>} */
  let rows = [];
  let readRows = 0;
  for (let bottom = sheet.getLastRow(), block = 0; bottom >= 2 && readRows < limit; block++) {
    const size = Math.min(TAIL_BLOCKS[Math.min(block, TAIL_BLOCKS.length - 1)], limit - readRows);
    const top = Math.max(2, bottom - size + 1);
    const values = sheet.getRange(top, 1, bottom - top + 1, width).getValues();
    /** @type {Array<Object<string, any>>} */
    const part = [];
    let newest = -Infinity;
    for (let i = 0; i < values.length; i++) {
      const line = values[i];
      if (line.every(isBlank_)) continue;
      part.push(activityRowOf_(columns, line, top + i));
      const when = line[columns.timestamp];
      if (isDate_(when) && !isNaN(when.getTime())) newest = Math.max(newest, when.getTime());
    }
    rows = part.concat(rows);
    readRows += values.length;
    // (a block with no valid time at all reads on)
    if (newest > -Infinity && newest < fromMs - ACTIVITY_SKEW_MS) break;
    bottom = top - 1;
  }
  return { sheet, columns, rows };
}

/**
 * `Activity`'s sheet and its columns by header (only the header row is read).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 */
function activityHead_(diary) {
  const tabName = DIARY_TABS.activity;
  const sheet = diary.getSheetByName(tabName);
  if (!sheet) throw new Error(`The Sales Diary sheet has no '${tabName}' tab. Run Check setup.`);
  const width = Math.max(sheet.getLastColumn(), 1);
  const header = sheet.getRange(1, 1, 1, width).getValues();
  const found = findColumns_(header, DIARY_HEADERS[tabName], tabName);
  if (!found.ok) throw new Error(found.message);
  addV2Columns_(header[0], tabName, found.columns);
  return { sheet, columns: found.columns, width };
}

/**
 * Which of these one-time save IDs `who` has a row for in `Activity`, wherever the rows are (spec 017 fix
 * round 3: the `save_id` column, then the `rep` column only if some ID is there; never the whole tab).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {string} who
 * @param {string[]} saveIds
 * @returns {Set<string>}
 */
function landedIds_(diary, who, saveIds) {
  const { sheet, columns } = activityHead_(diary);
  const last = sheet.getLastRow();
  /** @type {Set<string>} */
  const landed = new Set();
  if (last < 2 || saveIds.length === 0) return landed;
  const wanted = new Set(saveIds);
  const ids = sheet.getRange(2, columns.save_id + 1, last - 1, 1).getValues();
  const at = [];
  for (let i = 0; i < ids.length; i++) if (wanted.has(text_(ids[i][0]))) at.push(i);
  if (at.length === 0) return landed;
  const reps = sheet.getRange(2, columns.rep + 1, last - 1, 1).getValues();
  for (const i of at) if (actorOf_(reps[i][0]) === who) landed.add(text_(ids[i][0]));
  return landed;
}

/**
 * One `Activity` row as { header: value } plus `_row`.
 * @param {Object<string, number>} columns
 * @param {any[]} line
 * @param {number} at the row number
 */
function activityRowOf_(columns, line, at) {
  /** @type {Object<string, any>} */
  const row = { _row: at };
  for (const [name, index] of Object.entries(columns)) row[name] = line[index];
  return row;
}

/**
 * The `Activity` rows a save with this one-time ID wrote under `who` (spec 017 fix round 2): found by
 * reading **only the `save_id` column** (one single-column read, rows 2 to the last), wherever the rows
 * are, so a tab the owner sorted still finds a late resend; then only the matched rows are read in full.
 * Never the whole tab, never any other column. Returns a Tab holding just those rows.
 * @param {Tab} activity (readActivityTail_: its sheet and columns)
 * @param {string} who a salesman's code or the admin's key
 * @param {string | undefined} saveId
 * @returns {Tab}
 */
function savedRows_(activity, who, saveId) {
  /** @type {Array<Object<string, any>>} */
  const rows = [];
  const sheet = activity.sheet;
  const last = sheet.getLastRow();
  if (saveId && last >= 2) {
    const width = Math.max(sheet.getLastColumn(), 1);
    const ids = sheet.getRange(2, activity.columns.save_id + 1, last - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (text_(ids[i][0]) !== saveId) continue;
      const row = activityRowOf_(activity.columns, sheet.getRange(i + 2, 1, 1, width).getValues()[0], i + 2);
      if (actorOf_(row.rep) === who) rows.push(row);
    }
  }
  return { sheet, columns: activity.columns, rows };
}

/**
 * Text that Google Sheets must store exactly as it is. A leading apostrophe makes the cell
 * plain text (the apostrophe is hidden and not read back), so '=…' never becomes a formula
 * (formula injection: a formula could read other tabs, e.g. everyone's link codes) and '0300'
 * never becomes the number 300. Use it for every typed or picked text written to a
 * normal-format cell.
 * @param {string} text
 */
function asText_(text) {
  return text === '' ? '' : `'${text}`;
}

/**
 * A row built from { header: value }, as wide as the tab's known columns.
 * @param {Object<string, number>} columns
 * @param {Object<string, any>} values
 */
function rowFor_(columns, values) {
  const row = new Array(Math.max(...Object.values(columns)) + 1).fill('');
  for (const [name, value] of Object.entries(values)) row[columns[name]] = value;
  return row;
}

/**
 * The active pick-list values for a salesman: buyer types and product categories, and the
 * areas of his region (plus any with no region). Sorted by `sort`, then sheet order.
 * @param {Tab} lists
 * @param {string} region
 * @returns {{ buyerTypes: string[], categories: string[], areas: string[], lostReasons: string[] }}
 */
function choicesFor_(lists, region) {
  /** @param {string} list @param {(row: Object<string, any>) => boolean} [keep] */
  const values = (list, keep = () => true) => lists.rows
    .filter((r) => looseText_(r.list) === list && isActiveCell_(r.active) && !isBlank_(r.value) && keep(r))
    .map((r, i) => ({ value: String(r.value).trim(), sort: Number(r.sort), i }))
    .sort((a, b) => (isFinite(a.sort) ? a.sort : Infinity) - (isFinite(b.sort) ? b.sort : Infinity) || a.i - b.i)
    .map((r) => r.value)
    .filter((v, i, all) => all.indexOf(v) === i);
  return {
    buyerTypes: values('buyer_type'),
    categories: values('product_category'),
    areas: values('area', (r) => isBlank_(r.region) || looseText_(r.region) === looseText_(region)),
    lostReasons: values('lost_reason'),
  };
}

/**
 * A cell as trimmed text ('' for blank).
 * @param {any} value
 */
function text_(value) {
  return isBlank_(value) ? '' : String(value).trim();
}

/**
 * A `Sites` row as it is now, the way the update rules see it.
 * @param {Object<string, any>} r
 * @returns {CurrentSite}
 */
function currentSiteOf_(r) {
  const value = parseRs_(typeof r.value_rs === 'number' ? r.value_rs : text_(r.value_rs));
  return {
    stage: text_(r.stage),
    value: value !== null && value > 0 ? value : null,
    terms: text_(r.payment_terms),
    lostReason: text_(r.lost_reason),
    followUp: dayText_(r.next_followup),
    phone: phoneText_(r.contact_phone),
    name: text_(r.site_name),
    buyerType: text_(r.buyer_type),
    contactName: text_(r.contact_name),
    products: text_(r.products) ? text_(r.products).split(PRODUCTS_SEPARATOR.trim()).map((p) => p.trim()).filter(Boolean) : [],
    area: text_(r.area),
  };
}

/**
 * His row for a site: found by its ID **and** his code, so nobody can reach another
 * salesman's site by guessing an ID. Null if it isn't his.
 * @param {Tab} sites
 * @param {any} siteId
 * @param {string} rep
 */
function findHisRow_(sites, siteId, rep) {
  if (typeof siteId !== 'string' || !/^S\d{6,}$/.test(siteId)) return null;
  return sites.rows.find((r) => text_(r.site_id) === siteId && tidyCode_(r.rep) === rep) || null;
}

/**
 * Writes only the given cells of one row (never the whole row: the owner may have added columns,
 * and may have put a formula in a cell). Columns in `textHeaders` (the phone) are set to plain text
 * first (one call). Cells next to each other go in one `setValues`. Two runs of changed cells are
 * joined into one write (spec 017 §2.2.3, fix round 1) only when every cell between them is a KNOWN
 * app column that was read as a number, a Date or blank, is not the phone, and holds no formula (one
 * read of the span's formulas): such a cell is written back exactly as it was. A text, a column the
 * app doesn't know (the owner's, maybe a spill of an ARRAYFORMULA), the phone (its leading zero lives
 * only in a text cell) or any formula between, and the runs stay separate `setValues` calls: nothing
 * the app didn't change is ever touched then.
 * @param {Tab} tab
 * @param {Object<string, any>} row the row as read (readTab_)
 * @param {Object<string, any>} values { header: value }
 * @param {string[]} [textHeaders]
 */
function writeRowPatch_(tab, row, values, textHeaders = []) {
  const sheet = tab.sheet;
  const at = /** @type {number} */ (row._row);
  const changed = Object.keys(values).map((header) => ({ header, column: tab.columns[header] })).sort((a, b) => a.column - b.column);
  if (changed.length === 0) return;
  for (const { header, column } of changed) {
    if (textHeaders.includes(header)) sheet.getRange(at, column + 1).setNumberFormat('@');
  }
  /** @type {Array<{ start: number, end: number }>} */
  const runs = [];
  for (const { column } of changed) {
    const last = runs[runs.length - 1];
    if (last && column === last.end + 1) last.end = column;
    else runs.push({ start: column, end: column });
  }
  const mine = new Map(changed.map((c) => [c.column, values[c.header]]));
  const known = new Map(Object.entries(tab.columns).map(([header, column]) => [column, header]));
  // (a row without its `_raw` — not read by readTab_ — never bridges anything: nothing is known about what is between)
  const raw = /** @type {any[] | undefined} */ (row._raw);
  /** @param {number} c */
  const was = (c) => (!raw || raw[c] === undefined || raw[c] === null ? '' : raw[c]);
  /** Can this untouched cell be written back as it was? (a known column, not the phone, a number, a Date or blank) */
  const plain = (/** @type {number} */ c) => {
    const header = known.get(c);
    const v = was(c);
    return !!raw && !!header && header !== 'contact_phone' && (v === '' || typeof v === 'number' || isDate_(v));
  };
  /** @type {Array<{ start: number, end: number }>} */
  const joined = [];
  let formulas = /** @type {string[] | null} */ (null);
  const lo = runs[0].start;
  const hi = runs[runs.length - 1].end;
  for (const run of runs) {
    const last = joined[joined.length - 1];
    let bridge = !!last;
    if (last) {
      for (let c = last.end + 1; c < run.start && bridge; c++) bridge = plain(c);
    }
    if (last && bridge && last.end + 1 < run.start) {
      // (read once, for the whole span, and only when there is a gap that could be bridged)
      if (!formulas) formulas = sheet.getRange(at, lo + 1, 1, hi - lo + 1).getFormulas()[0];
      for (let c = last.end + 1; c < run.start && bridge; c++) bridge = formulas[c - lo] === '';
    }
    if (last && bridge) last.end = run.end;
    else joined.push({ start: run.start, end: run.end });
  }
  for (const run of joined) {
    const line = [];
    for (let c = run.start; c <= run.end; c++) line.push(mine.has(c) ? mine.get(c) : was(c));
    sheet.getRange(at, run.start + 1, 1, line.length).setValues([line]);
  }
}

/**
 * An area to save: an existing one of his region if it is the same (someone may have added it
 * a moment ago), otherwise added to `Lists` for his region.
 * @param {Tab} lists
 * @param {{ rep: string, region: string }} salesman
 * @param {string} area
 * @param {boolean} newArea
 * @returns {string} the area name to store
 */
function saveArea_(lists, salesman, area, newArea) {
  if (!newArea) return area;
  const same = areaMatches_(area, choicesFor_(lists, salesman.region).areas).same;
  if (same) return same;
  const sorts = lists.rows.filter((r) => looseText_(r.list) === 'area').map((r) => Number(r.sort)).filter(isFinite);
  appendRows_(lists.sheet, [rowFor_(lists.columns, {
    list: 'area', value: asText_(area), region: asText_(salesman.region), added_by: asText_(salesman.rep), active: true,
    sort: (sorts.length ? Math.max(...sorts) : 0) + LIST_SORT_STEP,
  })]);
  return area;
}

/**
 * A date cell as yyyy-MM-dd in Pakistan time, or '' if it isn't a date.
 * @param {any} value
 */
function dayText_(value) {
  return isDate_(value) && !isNaN(value.getTime()) ? dayKey_(value) : '';
}

/**
 * A phone cell in tidy form, or '' if it isn't a real number (blank, or junk typed by hand such
 * as "-" or "n/a"): such a site has "No number yet" and must get one before Sample / Trial,
 * Rate Quoted or Won (owner P3-4).
 * @param {any} value
 */
function phoneText_(value) {
  const tidy = tidyPhone_(value);
  return tidy.ok ? tidy.phone : '';
}

/**
 * A `Sites` row as the card his page shows (plain values only).
 * @param {Object<string, any>} r
 * @returns {SiteCard}
 */
function cardOf_(r) {
  const earlier = earlierContacts_(r.earlier_contacts).map((e) => ({ name: e.name, phone: e.phone, till: e.till }));
  // Repeat orders show on a Won site only (spec 015: a site reopened later is quoted again).
  const orders = text_(r.stage) === CLOSED_STAGES.filter((s) => s !== LOST_STAGE)[0] ? countOf_(r.orders) : 0;
  const tried = dayText_(r.no_answer_at);
  return {
    id: text_(r.site_id), ...currentSiteOf_(r), note: text_(r.last_note), created: dayText_(r.created_at),
    // A row without worked_at (typed by hand) goes cold from the day it was added (spec 007).
    worked: dayText_(r.worked_at) || dayText_(r.created_at),
    noteDay: dayText_(r.note_at),
    ...(earlier.length ? { earlier } : {}),
    ...(orders ? { orders, ordersRs: countOf_(r.orders_rs) } : {}),
    ...(tried ? { tried } : {}),
  };
}

/**
 * A site's card for a SALESMAN's page (spec 017 M3): the card, plus (only when the row has them) his customer's ID, the empty
 * pushes since the last real work (`pushes`) and the last context tag (`tag`). The admin's cards (and so every figure the
 * migration proves unchanged) keep the plain `cardOf_`.
 * @param {Object<string, any>} r
 */
function repCardOf_(r) {
  const party = text_(r.party_id);
  const pushes = countOf_(r.push_count);
  const tag = text_(r.last_outcome);
  return { ...cardOf_(r), ...(party ? { party } : {}), ...(pushes ? { pushes } : {}), ...(tag ? { tag } : {}) };
}

/**
 * A count or Rs. total cell (`Sites.orders`, `Sites.orders_rs`, spec 015): a whole number, blank
 * (or anything else typed by hand) = 0.
 * @param {any} value
 */
function countOf_(value) {
  return parseRs_(typeof value === 'number' ? value : text_(value)) || 0;
}

/**
 * Who an `Activity.rep` cell names: a salesman's code, or the admin's key.
 * @param {any} cell
 */
function actorOf_(cell) {
  return looseText_(cell) === ADMIN_ACTOR ? ADMIN_ACTOR : tidyCode_(cell);
}

/**
 * The first `Activity` row a save with this one-time ID wrote (spec 015, ADR-0014: every save
 * writes its `save_id` on every row), by `who` (a salesman's code or the admin's key), or null. A
 * save found here is never run again, however late it is sent again (the 6-hour memory may be
 * gone).
 * @param {Tab} activity
 * @param {string} who
 * @param {string | undefined} saveId
 */
function savedRow_(activity, who, saveId) {
  if (!saveId) return null;
  return activity.rows.find((r) => text_(r.save_id) === saveId && actorOf_(r.rep) === who) || null;
}

/** A reply's "no duplicate number" warning. */
function noWarning_() {
  return { team: false, mine: /** @type {string[]} */ ([]) };
}

/**
 * One salesman's sites as cards, newest first. Only his rows; nobody else's.
 * @param {Tab} sites
 * @param {string} rep
 * @returns {SiteCard[]}
 */
function sitesOf_(sites, rep) {
  return sites.rows
    .filter((r) => tidyCode_(r.rep) === rep)
    .map((r) => ({ card: repCardOf_(r), when: isDate_(r.created_at) ? r.created_at.getTime() : 0, row: r._row }))
    .sort((a, b) => b.when - a.when || b.row - a.row)
    .map((x) => x.card);
}

/**
 * Values ready to write: every text as plain text (asText_, no formulas), except the phone,
 * whose cell is plain-text formatted already (an apostrophe there would be kept).
 * @param {Object<string, any>} values
 * @returns {Object<string, any>}
 */
function textify_(values) {
  /** @type {Object<string, any>} */
  const out = {};
  for (const [key, value] of Object.entries(values)) {
    out[key] = key !== 'contact_phone' && typeof value === 'string' ? asText_(value) : value;
  }
  return out;
}

/**
 * Who has a tidy phone number, as a main or an earlier contact (spec 011). For everyone else, only
 * yes/no (ADR-0004); for him, the names of his own sites with it ("(earlier contact)" when only an
 * earlier contact has it). The site being changed (`skipId`) is never matched.
 * @param {Tab} sites
 * @param {string} phone tidy form, not blank
 * @param {string} rep
 * @param {string} [skipId]
 * @returns {{ team: boolean, mine: string[] }}
 */
function phoneOwners_(sites, phone, rep, skipId = '') {
  let team = false;
  /** @type {string[]} */
  const mine = [];
  for (const r of sites.rows) {
    if (skipId && text_(r.site_id) === skipId) continue;
    const tidy = tidyPhone_(r.contact_phone);
    const main = tidy.ok && tidy.phone === phone;
    if (!main && !earlierContacts_(r.earlier_contacts).some((e) => e.phone === phone)) continue;
    const name = isBlank_(r.site_name) ? String(r.site_id) : String(r.site_name);
    if (tidyCode_(r.rep) === rep) mine.push(main ? name : `${name} (earlier contact)`);
    else team = true;
  }
  return { team, mine };
}

/**
 * The Check setup lines on sites with no phone number (spec 003, owner P3-4): each current
 * salesman with at least one site, North, Center, South, as "RIA  2 of 5".
 * @param {Tab} sites
 * @param {Salesman[]} salesmen
 * @returns {string[]}
 */
function noNumberLines_(sites, salesmen) {
  const ordered = REGIONS.flatMap((region) => salesmen.filter((s) => s.region === region));
  const counts = ordered
    .map((s) => {
      const his = sites.rows.filter((r) => tidyCode_(r.rep) === s.rep);
      return { rep: s.rep, total: his.length, none: his.filter((r) => !phoneText_(r.contact_phone)).length };
    })
    .filter((c) => c.total > 0);
  if (counts.length === 0) return ['Sites with no phone number: no sites yet.'];
  const width = Math.max(...counts.map((c) => c.rep.length)) + 2;
  return ['Sites with no phone number'].concat(
    counts.map((c) => `  ${padRight_(c.rep, width)}${c.none} of ${c.total}`));
}

/** How long a save's one-time ID is remembered (6 hours, Google's longest). */
const SAVE_ID_SECONDS = 21600;

/**
 * Checks and saves a new site (spec 003) **inside the lock**: reads `Sites`, `Activity` and
 * `Lists` once, checks what the page sent, writes the `Sites` row, the `created` row and a new
 * area if any. The result carries only the new site's card (spec 005).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {{ rep: string, region: string }} salesman
 * @param {any} input what the page sent
 * @param {Date} now
 * @param {string} [saveId]
 * @returns {SaveOutcome} result: { ok: true, site, warning, areas? } or { ok: false, message }
 */
function saveNewSite_(diary, salesman, input, now, saveId) {
  return oncePerSave_(salesman.rep, saveId, fingerprintOf_('', input), 'report', (_redo, gate) => {
    const sites = readTab_(diary, DIARY_TABS.sites);
    const activity = readActivityTail_(diary, Infinity);
    const lists = readTab_(diary, DIARY_TABS.lists);
    const done = savedRow_(savedRows_(activity, salesman.rep, saveId), salesman.rep, saveId);
    if (done) return { ok: true, site: repCardOf_(hisRow_(sites, text_(done.site_id), salesman.rep)), warning: noWarning_() };
    const unsure = unsureReply_(gate, false, () => {
      const made = sites.rows.find((r) => text_(r.site_id) === (gate.pending || {}).siteId && tidyCode_(r.rep) === salesman.rep);
      return made ? repCardOf_(made) : undefined;
    });
    if (unsure) return unsure;
    const checked = checkNewSite_(input, choicesFor_(lists, salesman.region), dayKey_(now));
    if (!checked.ok) return checked;
    const site = checked.site;
    const warning = site.phone ? phoneOwners_(sites, site.phone, salesman.rep) : { team: false, mine: [] };

    // Spec 017 M2: on the v2 sheet the site gets its party (and a site added at Won its order): every read, check and
    // ID (P, O too) is done here, before the gate and the first write.
    const v2 = schemaV2_(diary) ? v2PlanNewSite_(diary, salesman, site, activity, now, saveId || '', input, sites) : null;
    if (v2 && !v2.ok) return v2;
    const [[siteId], [activityId, ...extraIds]] = allocateIds_([
      { prefix: 'S', digits: 6, count: 1, nearby: sites.rows.map((r) => r.site_id).concat(activity.rows.map((r) => r.site_id)),
        seed: () => columnValues_(activity.sheet, activity.columns.site_id) },
      { prefix: 'A', digits: 7, count: 1 + (v2 ? v2.extra : 0), nearby: activity.rows.map((r) => r.activity_id),
        seed: () => columnValues_(activity.sheet, activity.columns.activity_id) },
    ]);
    const area = saveArea_(lists, salesman, site.area, site.newArea);
    const followUp = site.followUp ? dayStart_(site.followUp) : '';
    const valueStage = VALUE_STAGES.includes(site.stage);
    const row = {
      site_id: siteId, rep: salesman.rep, region: salesman.region, site_name: site.name,
      buyer_type: site.buyerType, area, contact_name: site.contactName, contact_phone: site.phone,
      products: site.products.join(PRODUCTS_SEPARATOR), stage: site.stage,
      value_rs: valueStage && site.value !== null ? site.value : '', payment_terms: valueStage ? site.terms : '',
      lost_reason: site.lostReason, next_followup: followUp, last_note: site.note,
      created_at: now, updated_at: now, worked_at: now, note_at: site.note ? now : '',
      ...(v2 ? v2.siteCells : {}),
    };
    const created = [rowFor_(activity.columns, textify_({
      activity_id: activityId, timestamp: now,
      rep: salesman.rep, site_id: siteId, action: 'created', to_stage: site.stage,
      value_rs: row.value_rs, payment_terms: row.payment_terms, lost_reason: site.lostReason,
      note: site.note, next_followup: followUp, save_id: saveId || '', ...(v2 ? v2.activity : {}),
    }))].concat(v2 ? v2.extraRows(extraIds, salesman.rep, siteId) : []);
    // Spec 017 M2 write order: the party row, the site, the order, and the Activity rows LAST (the marker: found = all landed).
    noteOrigin_(salesman.rep, input && input.origin, { s: siteId, ...(v2 && v2.siteCells.party_id ? { p: String(v2.siteCells.party_id) } : {}) });
    gate.begin({ siteId, ids: [activityId, ...extraIds] });
    writesV2_(v2, siteId, () => appendRows_(sites.sheet, [rowFor_(sites.columns, textify_(row))], [sites.columns.contact_phone]));
    appendRows_(activity.sheet, created);
    return { ok: true, site: repCardOf_(row), warning, ...(v2 && v2.party ? { party: v2.party } : {}), ...(site.newArea ? { areas: areasAfter_(lists, salesman, area) } : {}) };
  });
}

/**
 * His region's areas after one was added (so his page can show the new one).
 * @param {Tab} lists read before the area was added
 * @param {{ region: string }} salesman
 * @param {string} added
 */
function areasAfter_(lists, salesman, added) {
  const areas = choicesFor_(lists, salesman.region).areas;
  return areas.includes(added) ? areas : areas.concat([added]);
}





/**
 * What oncePerSave_ did: `repeat` when this one-time save ID was already saved; `changed` when
 * the repeat carried different content (then `redo` ran the work again, `report` didn't).
 * @typedef {{ repeat: boolean, changed: boolean, result: any }} SaveOutcome
 */

/**
 * What a save gets to guard against a half-done write (spec 017 fix rounds 4-5: never guess what landed).
 * Right before its first write a save calls `begin({ siteId, ids })`: a **durable** Script Property
 * `pending:<who>:<saveId>` (time, site and `Activity` IDs; a few dozen bytes). It stays on ANY failure after
 * that (Sheets can throw after a write was applied) and is deleted only when the save is done. A retry that
 * finds it and no `Activity` row of the save is never run again under that save ID: unsureReply_ answers
 * with the site as the sheet has it, and he saves again (with a new ID) if needed.
 * @typedef {{ siteId: string, ids?: string[] }} PendingPlan
 * @typedef {{ pending: Object<string, any> | null, begin: (plan: PendingPlan) => void, began: boolean }} Gate
 */

/** The reply to a save that may be half done: the page shows it as "not saved" and the site as it is. */
const NOT_SURE_MESSAGE = 'Not sure it was saved. Open it to check.';
/** A pending entry is kept this long, then purged (once a day). */
const PENDING_KEEP_MS = 30 * 24 * 60 * 60 * 1000;
/** Script Properties holds 9 KB a value: the entry is far smaller, and cut to this many UTF-8 bytes just in case. */
const PENDING_MAX_BYTES = 8000;

/**
 * The size of a text in UTF-8 bytes.
 * @param {string} text
 */
function utf8Bytes_(text) {
  let n = 0;
  for (const ch of text) {
    const c = /** @type {number} */ (ch.codePointAt(0));
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

/**
 * A pending entry as stored.
 * @param {PendingPlan} plan
 * @param {number} nowMs
 */
function pendingText_(plan, nowMs) {
  const text = JSON.stringify({ at: nowMs, siteId: plan.siteId, ids: (plan.ids || []).filter(Boolean) });
  return utf8Bytes_(text) <= PENDING_MAX_BYTES ? text : JSON.stringify({ at: nowMs });
}

/** How long a form's origin (its first save ID) is remembered: what it made (customer, site) is found by it for this long. */
const ORIGIN_KEEP_MS = 30 * 86400000;

/**
 * Notes, inside the lock and before the first write, what a creating save makes under the ORIGIN its form sent (the form's first
 * save ID; every re-save of the form carries it): `p` the customer, `s` the site. A later save that names the temporary
 * `p-<origin>` / `new-<origin>` (an order taken while the site was being saved) is found by it, however many times the form was
 * saved again under new save IDs and whichever page, tab or reload sent it. A Script Property (durable, like `pending:`): his own
 * code is in the key, so a salesman only ever resolves his own origins (ADR-0004).
 * @param {string} rep
 * @param {any} origin
 * @param {{ p?: string, s?: string }} made
 */
function noteOrigin_(rep, origin, made) {
  if (typeof origin !== 'string' || !/^[A-Za-z0-9_-]{8,40}$/.test(origin)) return;
  const props = PropertiesService.getScriptProperties();
  const key = `origin:${rep}:${origin}`;
  /** @type {any} */
  let was = {};
  try { was = JSON.parse(props.getProperty(key) || '{}'); } catch (e) { was = {}; }
  props.setProperty(key, JSON.stringify({ ...was, ...made, at: Date.now() }));
}

/**
 * What the creating saves of this origin made (see noteOrigin_), or {}.
 * @param {string} rep
 * @param {string} origin
 * @returns {{ p?: string, s?: string }}
 */
function madeByOrigin_(rep, origin) {
  /** @type {any} */
  let got = {};
  try { got = JSON.parse(PropertiesService.getScriptProperties().getProperty(`origin:${rep}:${origin}`) || '{}'); } catch (e) { got = {}; }
  return got && typeof got === 'object' ? got : {};
}

/**
 * Deletes pending entries older than PENDING_KEEP_MS (a save that never came back), and origin notes older than ORIGIN_KEEP_MS, but only once a day:
 * the day it last ran is kept in `pending_purged`.
 * @param {GoogleAppsScript.Properties.Properties} props
 * @param {number} nowMs
 */
function purgePending_(props, nowMs) {
  const day = String(Math.floor(nowMs / 86400000));
  if (props.getProperty('pending_purged') === day) return;
  // (all the properties are read ONCE: a getProperty call per key, inside the lock, cost 400 calls with 400 notes on the first save of the day)
  const all = props.getProperties();
  for (const key of Object.keys(all)) {
    const isOrigin = key.startsWith('origin:');
    if (!key.startsWith('pending:') && !isOrigin) continue;
    let at = 0;
    try { at = Number(JSON.parse(all[key] || '{}').at) || 0; } catch (e) { at = 0; }
    if (nowMs - at > (isOrigin ? ORIGIN_KEEP_MS : PENDING_KEEP_MS)) props.deleteProperty(key);
  }
  props.setProperty('pending_purged', day);
}

/**
 * The writes of a save, in the v2 order (spec 017): the party row (and a lone site's number moving its customer's),
 * the site, the order; the caller then appends the `Activity` rows LAST (the marker: found = everything landed).
 * Any throw after `gate.begin` leaves the entry: the retry is told "Not sure" (M1 fix round 5).
 * @param {V2Plan | null} v2
 * @param {string} siteId
 * @param {() => void} writeSite
 */
function writesV2_(v2, siteId, writeSite) {
  if (v2) v2.writeFirst(siteId);
  writeSite();
  if (v2) v2.writeLast(siteId);
}

/**
 * The reply of a retry whose save began writing but left no `Activity` row (gate.pending), or null to go
 * on normally. Call under the lock, after the check for the save's own `Activity` rows. It never runs the
 * save again: `site` is the site as the sheet has it now (if there is one that is his), so his page shows
 * the truth, and `unsure: true` tells the page this save ID is dead.
 * @param {Gate} gate
 * @param {boolean} redo the 6-hour memory has this save: its pending entry is old news
 * @param {() => any} card the site's card now, or undefined
 */
function unsureReply_(gate, redo, card) {
  if (redo || !gate.pending) return null;
  const site = card();
  return { ok: false, unsure: true, message: NOT_SURE_MESSAGE, ...(site ? { site } : {}) };
}

/**
 * Runs a save inside the script lock, once per one-time save ID: if a save with this ID already
 * went through (the reply was lost and he tapped Save again), it isn't done twice. A failure
 * ({ ok: false }) is never remembered, so he can fix it and save again.
 * @param {string} rep
 * @param {string | undefined} saveId
 * @param {string[]} fingerprint what was sent (fingerprintOf_: as now, and as the version before wrote it)
 * @param {'redo' | 'report'} ifChanged a repeat with different content: run again (updates
 *   just set the latest state) or only report it (a new site must not be made twice)
 * @param {(redo: boolean, gate: Gate) => any} work `redo`: the 6-hour memory has this save, and it runs again
 *   with changed content (so `Activity`'s record of it is no reason to stop, spec 015). `gate`: see Gate.
 * @returns {SaveOutcome}
 */
function oncePerSave_(rep, saveId, fingerprint, ifChanged, work) {
  return withScriptLock_(() => {
    const cache = CacheService.getScriptCache();
    const cacheKey = saveId ? `save:${rep}:${saveId}` : '';
    const stored = cacheKey ? cache.get(cacheKey) : null;
    if (stored) {
      /** @type {{ fingerprint?: string, result?: any }} */
      let earlier = {};
      try { earlier = JSON.parse(stored); } catch (e) { /* from an older version: a plain repeat */ }
      // Spec 015: the fingerprint with its keys in name order, or as the version before wrote it.
      const changed = earlier.fingerprint !== undefined && !fingerprint.includes(earlier.fingerprint);
      if (!changed || ifChanged === 'report') return { repeat: true, changed, result: earlier.result };
    }
    const props = PropertiesService.getScriptProperties();
    const pendingKey = saveId ? `pending:${rep}:${saveId}` : '';
    /** @type {Object<string, any> | null} */
    let pending = null;
    if (pendingKey && !stored) {
      const kept = props.getProperty(pendingKey);
      if (kept) {
        try { pending = JSON.parse(kept); } catch (e) { pending = {}; }
      }
    }
    /** @type {Gate} */
    const gate = {
      pending, began: false,
      begin(plan) {
        if (!pendingKey) return;
        const nowMs = Date.now();
        purgePending_(props, nowMs);
        props.setProperty(pendingKey, pendingText_(plan, nowMs));
        gate.began = true;
      },
    };
    const result = work(!!stored, gate);
    // Remember the save only once the sheet has really taken it.
    if (cacheKey && !(result && result.ok === false)) SpreadsheetApp.flush();
    if (cacheKey && !(result && result.ok === false)) {
      cache.put(cacheKey, JSON.stringify({ fingerprint: fingerprint[0], result }), SAVE_ID_SECONDS);
    }
    // Done (or found already done): the durable entry goes.
    if (pendingKey && (gate.began || pending) && !(result && result.ok === false)) props.deleteProperty(pendingKey);
    return { repeat: false, changed: false, result };
  });
}

const NOT_YOURS_MESSAGE = "That site isn't in your list.";

/**
 * His site as it is right now, found by ID and his code (inside the lock when called from a
 * save). Throws the "isn't in your list" message if it isn't his.
 * @param {Tab} sites
 * @param {any} siteId
 * @param {string} rep
 */
function hisRow_(sites, siteId, rep) {
  const row = findHisRow_(sites, siteId, rep);
  if (!row) throw new Error(NOT_YOURS_MESSAGE);
  return row;
}

/**
 * Who is saving an Update: a salesman (his own sites only, ADR-0004) or the admin from his
 * screen (any site, spec 008, ADR-0010).
 * @typedef {{ rep: string, region: string } | { admin: true }} Saver
 */

const CHANGED_MESSAGE = 'This site was changed a moment ago. Here it is now: check it and save again.';
const NOT_IN_DIARY_MESSAGE = "That site isn't in the diary.";

/**
 * Any salesman's site, found by its ID (the admin's Update, spec 008). Throws the "isn't in the
 * diary" message if there is none.
 * @param {Tab} sites
 * @param {any} siteId
 */
function anySiteRow_(sites, siteId) {
  const row = typeof siteId === 'string' && /^S\d{6,}$/.test(siteId)
    ? sites.rows.find((r) => text_(r.site_id) === siteId) : undefined;
  if (!row) throw new Error(NOT_IN_DIARY_MESSAGE);
  return row;
}

/**
 * A site's card as a save's reply carries it: the admin's card also names its salesman.
 * @param {Saver} saver
 * @param {Object<string, any>} row
 */
function replyCard_(saver, row) {
  const card = 'admin' in saver ? cardOf_(row) : repCardOf_(row);
  return 'admin' in saver ? { ...card, rep: tidyCode_(row.rep), region: text_(row.region), ...adminV2Facts_(row) } : card;
}

/**
 * The Admin's reply card: as `replyCard_`, but a Won site of the v2 sheet carries the WIN's Rs., Cash / Credit,
 * salesman and region (this month's, as `adminDataFor_` shows it), so the card after a save is the card the page
 * loaded, also after a hand-over (ADR-0018). Anyone else's card, and any card on the v17 sheet, is unchanged.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Saver} saver
 * @param {Object<string, any>} row
 * @param {Date} now
 */
function adminReplyCard_(diary, saver, row, now) {
  const card = replyCard_(saver, row);
  if (!('admin' in saver) || card.stage !== WON_STAGE || !schemaV2_(diary)) return card;
  const month = currentMonthKey_(now);
  const monthEnd = `${nextMonthKey_(month)}-01`;
  const wins = ordersWhere_(readOrdersTail_(diary), 'site_id', card.id).map(orderFactOf_)
    .filter((o) => (o.source === 'pipeline' || o.source === 'direct') && orderCounts_(o, `${month}-01`, monthEnd, dayStart_(monthEnd).getTime()));
  const win = wins[wins.length - 1];
  return win ? { ...card, value: win.value, terms: win.terms, rep: win.rep || tidyCode_(row.rep), region: win.region || text_(row.region) } : card;
}

/**
 * Checks and saves an Update (spec 004) to a site, **inside the lock**, against the row as it is
 * at that moment (so a save that landed a moment earlier can't be undone or bypassed). Writes
 * only the cells that change, plus one `Activity` row. A salesman reaches only his own sites; the
 * admin any site (spec 008): his row says `admin` in `Activity`, his note starts "Admin: ", and
 * he never resets going cold (`worked_at`, owner P7-5). Only what he touched is written; a clash
 * with someone else's change refuses the save (mergeTouched_), with the site as it is now. An
 * `update` row carries Rs. and Cash / Credit only when they changed (spec 009, S9-13).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Saver} saver
 * @param {any} siteId
 * @param {any} input what the page sent
 * @param {Date} now
 * @param {string} saveId
 * @returns {SaveOutcome} result: { ok: true, site, warning }, { ok: false, message } or
 *   { ok: false, changed: true, message, site }
 */
function saveUpdate_(diary, saver, siteId, input, now, saveId) {
  const admin = 'admin' in saver;
  const key = 'admin' in saver ? ADMIN_ACTOR : saver.rep;
  const reply = (/** @type {Object<string, any>} */ row) => adminReplyCard_(diary, saver, row, now);
  return oncePerSave_(key, saveId, fingerprintOf_(siteId, input), 'redo', (redo, gate) => {
    const sites = readTab_(diary, DIARY_TABS.sites);
    const activity = readActivityTail_(diary, Infinity);
    const row = 'admin' in saver ? anySiteRow_(sites, siteId) : hisRow_(sites, siteId, saver.rep);
    const saved = redo ? { ...activity, rows: [] } : savedRows_(activity, key, saveId);
    if (savedRow_(saved, key, saveId)) {
      return { ok: true, site: reply(row), warning: noWarning_(), ...alreadyNotice_(saved, key, saveId, input) };
    }
    const rep = tidyCode_(row.rep);
    const before = currentSiteOf_(row);
    const unsure = unsureReply_(gate, redo, () => reply(row));
    if (unsure) return unsure;
    const merge = mergeTouched_(input, before, dayKey_(now));
    if (merge.conflict) {
      return { ok: false, changed: true, message: CHANGED_MESSAGE, site: reply(row) };
    }
    const region = 'admin' in saver ? text_(row.region) : saver.region;
    const choices = choicesFor_(readTab_(diary, DIARY_TABS.lists), region);
    const checked = checkUpdate_(merge.input, before, choices, dayKey_(now));
    if (!checked.ok) return checked;
    const update = checked.update;
    // A new contact person (spec 011): refused if the main contact changed since his form opened
    // (unless it is already his own new one: a repeat); nothing moves if it is the main one now.
    // The "add the number" gate is checked the same way: a number is never given to someone else.
    const next = update.contact;
    const nowMain = { name: before.contactName, phone: before.phone };
    if ((next || update.phone) && contactMovedUnder_(input.seen, nowMain) && !(next && samePerson_(next, nowMain))) {
      return { ok: false, changed: true, message: CHANGED_MESSAGE, site: reply(row) };
    }
    const moves = !!next && !samePerson_(next, nowMain);
    if (update.contactOnly && !moves) {
      return { ok: true, site: reply(row), warning: { team: false, mine: [] }, only: true };
    }
    const newPhone = update.phone || (moves && next ? next.phone : '');
    const warning = newPhone ? phoneOwners_(sites, newPhone, rep, text_(row.site_id)) : { team: false, mine: [] };
    const followUp = update.followUp ? dayStart_(update.followUp) : '';
    const valueStage = VALUE_STAGES.includes(update.stage);
    const note = admin && update.note ? ADMIN_NOTE_PREFIX + update.note : update.note;
    // No answer (spec 015, S15-20): work, but the card keeps the real last note; `no_answer_at` says
    // when. Any other work save on the site clears it.
    const noAnswer = !admin && input.noAnswer === true && !update.contactOnly;
    // ✓ Met / No answer are for open sites only (spec 015).
    if (noAnswer && CLOSED_STAGES.includes(update.stage)) return fail_('Won and Lost sites have no follow-up.');

    // Spec 017 §4.2 on the v2 sheet: an old page's Update (the v17 shape) that is not real work (a date only, or the exact
    // note 'Met' and nothing else) is an empty push, never work: saved as a Snooze (push_count + 1, no worked_at), and a
    // 3rd one is refused like any snooze. (Contact people and the admin are not pushes.)
    if (!admin && !update.contactOnly && !moves && !noAnswer && schemaV2_(diary) && update.stage === before.stage && !update.phone &&
      !(valueStage && (update.value !== before.value || update.terms !== before.terms)) && (!update.note || update.note === 'Met')) {
      const pushes = countOf_(row.push_count);
      if (pushes >= ZOMBIE_PUSHES) return zombieReply_(row);
      if (update.followUp === before.followUp) return { ok: true, site: reply(row), warning: { team: false, mine: [] }, nothing: true, notice: NOTHING_NOTICE };
      /** @type {Object<string, any>} */
      const pushCells = { next_followup: followUp, updated_at: now };
      const plan = v2PlanParty_(diary, row, sites, activity, now, saveId || '');
      Object.assign(pushCells, plan ? plan.siteCells : {}, v2PushCell_(row, pushes + 1));
      const [pids] = activityIds_(activity, 1 + (plan ? plan.extra : 0));
      const pushRows = [rowFor_(activity.columns, textify_({
        activity_id: pids[0], timestamp: now, rep: key, site_id: text_(row.site_id), action: 'snooze', next_followup: followUp,
        save_id: saveId || '', ...(plan ? plan.activity : {}),
      }))].concat(plan ? plan.extraRows(pids.slice(1), key, text_(row.site_id)) : []);
      gate.begin({ siteId: text_(row.site_id), ids: pids });
      writesV2_(plan, text_(row.site_id), () => writeRowPatch_(sites, row, textify_(pushCells)));
      appendRows_(activity.sheet, pushRows);
      return { ok: true, site: reply({ ...row, ...pushCells }), warning, demoted: true, notice: SNOOZED_NOTICE };
    }

    // Only what changes: a value or reason the owner typed by hand is never overwritten by an
    // unrelated update. A salesman's Update is work on the site: it resets going cold (spec 007,
    // P6-2); the admin's never does (P7-5).
    // A contact-only Update is not work (spec 011): no worked_at, no update row.
    /** @type {Object<string, any>} */
    const cells = admin || update.contactOnly ? { updated_at: now } : { updated_at: now, worked_at: now };
    if (update.stage !== before.stage) cells.stage = update.stage;
    const moneyChanged = valueStage && (update.value !== before.value || update.terms !== before.terms);
    if (moneyChanged) {
      cells.value_rs = update.value;
      cells.payment_terms = update.terms;
    }
    if (update.lostReason !== before.lostReason) cells.lost_reason = update.lostReason;
    if (update.followUp !== before.followUp) cells.next_followup = followUp;
    if (note && !noAnswer) {
      cells.last_note = note;
      cells.note_at = now;
    }
    if (noAnswer) cells.no_answer_at = now;
    else if (!admin && !update.contactOnly && !isBlank_(row.no_answer_at)) cells.no_answer_at = '';
    if (update.phone) {
      cells.contact_phone = update.phone;
      const earlier = earlierWithout_(row.earlier_contacts, update.phone);
      if (earlier !== null) cells.earlier_contacts = earlier;
    }
    const main = mainPerson_(row);
    const contactNote = moves && next ? contactNote_(next, main, next.again) : '';
    if (moves && next) {
      cells.contact_name = next.name;
      cells.contact_phone = next.phone;
      cells.earlier_contacts = earlierAfter_(row.earlier_contacts, main, next, dayKey_(now));
    }
    // Spec 017 M2: on the v2 sheet a move to / from Won, a revised Rs. or a blank party_id has its plan (party, order,
    // extra Activity rows), made here with every read and ID before the gate (nothing is written yet).
    const v2 = schemaV2_(diary) ? v2PlanUpdate_(diary, admin ? ADMIN_ACTOR : rep, row, before, update, input, activity, now, saveId) : null;
    if (v2 && !v2.ok) return v2;
    if (v2) Object.assign(cells, v2.siteCells);
    // IDs first: nothing is written until every read and check (and the ID counters) has worked, so a
    // failure leaves the sheet as it was and the retry is a plain first try (spec 017 fix round 1).
    const [ids] = activityIds_(activity, (update.contactOnly ? 0 : 1) + (contactNote ? 1 : 0) + (v2 ? v2.extra : 0));
    const [firstId, secondId] = ids;
    const stageChanged = update.stage !== before.stage;
    // A stage change carries the Rs. at that stage; an `update` (same stage) only a changed Rs. or
    // Cash / Credit, so a revised price can be told from a plain note (spec 009, owner S9-13).
    const money = valueStage && (stageChanged || moneyChanged);
    const by = asText_(admin ? ADMIN_ACTOR : rep);
    // The update row first, then the contact row (its ID one more), in one write (spec 011).
    const rows = update.contactOnly ? [] : [rowFor_(activity.columns, {
      activity_id: firstId,
      timestamp: now, rep: by, site_id: siteId,
      action: stageChanged ? 'stage_change' : 'update',
      from_stage: stageChanged ? asText_(before.stage) : '',
      to_stage: stageChanged ? asText_(update.stage) : '',
      value_rs: money && update.value !== null ? update.value : '',
      payment_terms: money ? asText_(update.terms) : '',
      lost_reason: asText_(update.lostReason),
      note: asText_([note, update.phone ? `Phone added ${update.phone}` : ''].filter(Boolean).join(' · ')),
      next_followup: followUp, save_id: asText_(saveId || ''), ...(v2 ? v2.activity : {}),
    })];
    if (contactNote) {
      rows.push(contactRow_(activity, rows.length ? secondId : firstId, now, by, siteId, contactNote, saveId));
    }
    if (v2 && v2.extra) rows.push(...v2.extraRows(ids.slice(ids.length - v2.extra), admin ? ADMIN_ACTOR : rep, siteId));
    gate.begin({ siteId: text_(row.site_id), ids });
    writesV2_(v2, text_(row.site_id), () => writeRowPatch_(sites, row, textify_(cells), ['contact_phone']));
    appendRows_(activity.sheet, rows); // last: the marker (found = everything landed)
    return {
      ok: true, site: reply({ ...row, ...cells }), warning,
      ...(contactNote ? { contact: contactNote } : {}), ...(update.contactOnly ? { only: true } : {}),
    };
  });
}

/**
 * The next `count` activity IDs (allocateIds_), seeded from the one ID column if there is no counter yet and
 * guarded by the highest ID among the rows at the bottom that the save read (a row added by hand).
 * @param {Tab} activity the tail (readActivityTail_)
 * @param {number} count
 * @returns {string[][]} [ids]; empty when count is 0
 */
function activityIds_(activity, count) {
  if (count < 1) return [[]];
  return allocateIds_([{ prefix: 'A', digits: 7, count, nearby: activity.rows.map((r) => r.activity_id),
    seed: () => columnValues_(activity.sheet, activity.columns.activity_id) }]);
}

/**
 * A `contact` row for `Activity` (spec 011): the note says who is the main contact now and who it
 * was; the other detail columns stay blank.
 * @param {Tab} activity
 * @param {string} id
 * @param {Date} now
 * @param {string} by already as text
 * @param {any} siteId
 * @param {string} note
 * @param {string} [saveId]
 */
function contactRow_(activity, id, now, by, siteId, note, saveId) {
  return rowFor_(activity.columns, { activity_id: id, timestamp: now, rep: by, site_id: siteId, action: 'contact', note: asText_(note),
    save_id: asText_(saveId || '') });
}

/**
 * Checks and saves Edit details (spec 004) for one of his sites, **inside the lock**, against
 * the row as it is at that moment (so a number added a moment ago can't be removed). Writes the
 * fields, a new area if any, and one `details` row in `Activity` listing what changed. Spec 011:
 * refused (with the site as it is now) if the main contact changed since the form opened
 * (`seen.contact`); `newPerson` ("Yes, keep the old one") moves the main contact to Earlier
 * contacts and writes a `contact` row (plus a `details` row only if other fields changed).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Saver} saver a salesman (his own sites only) or the admin (spec 017 M4: any site, `Activity.rep` = `admin`)
 * @param {any} siteId
 * @param {any} input what the page sent
 * @param {Date} now
 * @param {string} saveId
 * @returns {SaveOutcome} result: { ok: true, site, warning, areas? } or { ok: false, message }
 */
function saveDetails_(diary, saver, siteId, input, now, saveId) {
  const admin = 'admin' in saver;
  const key = 'admin' in saver ? ADMIN_ACTOR : saver.rep;
  return oncePerSave_(key, saveId, fingerprintOf_(siteId, input), 'redo', (redo, gate) => {
    const sites = readTab_(diary, DIARY_TABS.sites);
    const activity = readActivityTail_(diary, Infinity);
    const lists = readTab_(diary, DIARY_TABS.lists);
    const row = 'admin' in saver ? anySiteRow_(sites, siteId) : hisRow_(sites, siteId, saver.rep);
    // (the admin's Edit details, spec 017 M4: any site; its salesman and region are the row's, its rows say `admin`)
    const salesman = 'admin' in saver ? { rep: tidyCode_(row.rep), region: text_(row.region) } : saver;
    const reply = (/** @type {Object<string, any>} */ r) => (admin ? adminReplyCard_(diary, saver, r, now) : repCardOf_(r));
    const before = currentSiteOf_(row);
    // The Admin's form (spec 017 M4 fix round 1) says which fields he TOUCHED (`touched`: name, buyerType, products, area, contact) and
    // what he SAW (`seen`): the others are left as the sheet has them now, so a salesman's edit made meanwhile is never written back.
    const touched = Array.isArray(input && input.touched) ? /** @type {string[]} */ (input.touched) : null;
    const asked = touched ? {
      ...input,
      ...(touched.includes('name') ? {} : { name: before.name }),
      ...(touched.includes('buyerType') ? {} : { buyerType: before.buyerType }),
      ...(touched.includes('products') ? {} : { products: before.products }),
      ...(touched.includes('area') ? {} : { area: before.area, newArea: '' }),
      ...(touched.includes('contact') ? {} : { contactName: before.contactName, phone: before.phone }),
    } : input;
    const checked = checkDetails_(asked, before, choicesFor_(lists, salesman.region));
    const saved = redo ? { ...activity, rows: [] } : savedRows_(activity, key, saveId);
    if (savedRow_(saved, key, saveId)) {
      // Fix round 2: sent again with fields that differ from the site now (he edited the retry): he is told.
      const edited = checked.ok && (checked.changes.length > 0 || checked.other.length > 0);
      return { ok: true, site: reply(row), warning: noWarning_(), ...(edited ? { notice: ALREADY_SAVED_MESSAGE } : {}) };
    }
    const unsure = unsureReply_(gate, redo, () => reply(row));
    if (unsure) return unsure;
    if (!checked.ok) return checked;
    const fields = checked.fields;
    if (touched && input.seen && typeof input.seen === 'object') {
      // a field he touched that someone changed since his form opened (and that he is not setting to what it now is) is refused
      const seen = input.seen;
      const now1 = { name: before.name, buyerType: before.buyerType, area: before.area, products: before.products.join(PRODUCTS_SEPARATOR) };
      const next1 = { name: fields.name, buyerType: fields.buyerType, area: fields.area, products: fields.products.join(PRODUCTS_SEPARATOR) };
      for (const f of /** @type {const} */ (['name', 'buyerType', 'area', 'products'])) {
        const was = f === 'products' ? (Array.isArray(seen.products) ? seen.products.join(PRODUCTS_SEPARATOR) : undefined) : seen[f];
        if (touched.includes(f) && typeof was === 'string' && was !== now1[f] && next1[f] !== now1[f]) {
          return { ok: false, changed: true, message: CHANGED_MESSAGE, site: reply(row) };
        }
      }
    }
    const next = { name: fields.contactName, phone: fields.phone };
    const nowMain = { name: before.contactName, phone: before.phone };
    if (contactMovedUnder_(input.seen, nowMain) && !sameMain_(next, nowMain)) {
      return { ok: false, changed: true, message: CHANGED_MESSAGE, site: reply(row) };
    }
    let warning = { team: false, mine: /** @type {string[]} */ ([]) };
    if (fields.phone && fields.phone !== before.phone) {
      warning = phoneOwners_(sites, fields.phone, salesman.rep, text_(row.site_id));
    }
    const main = mainPerson_(row);
    const newPerson = input.newPerson === true && !!(main.name || main.phone) && !samePerson_(next, nowMain);
    const changes = newPerson ? checked.other : checked.changes;
    // Spec 017 M2: on the v2 sheet a site with no customer gets one (§8.2.6), and a changed number of a one-site customer
    // moves the customer's main number with it.
    const v2 = schemaV2_(diary) ? v2PlanParty_(diary, row, sites, activity, now, saveId || '',
      fields.phone !== before.phone && !newPerson ? { was: before.phone, now: fields.phone } : null) : null;
    // IDs before any write, a new area included (see saveUpdate_).
    const [ids] = activityIds_(activity, (changes.length ? 1 : 0) + (newPerson ? 1 : 0) + (v2 ? v2.extra : 0));
    const [firstId, secondId] = ids;
    const area = saveArea_(lists, salesman, fields.area, fields.newArea);
    /** @type {Object<string, any>} */
    const cells = {
      site_name: fields.name, buyer_type: fields.buyerType, contact_name: fields.contactName,
      contact_phone: fields.phone, products: fields.products.join(PRODUCTS_SEPARATOR), area, updated_at: now,
      ...(v2 ? v2.siteCells : {}),
    };
    if (newPerson) {
      cells.earlier_contacts = earlierAfter_(row.earlier_contacts, main, next, dayKey_(now));
    } else if (fields.phone !== before.phone) {
      const earlier = earlierWithout_(row.earlier_contacts, fields.phone);
      if (earlier !== null) cells.earlier_contacts = earlier;
    }
    const by = asText_(key);
    const rows = changes.length ? [rowFor_(activity.columns, {
      activity_id: firstId, timestamp: now, rep: by, site_id: siteId, action: 'details', note: asText_(changes.join('; ')),
      save_id: asText_(saveId || ''), ...(v2 ? v2.activity : {}),
    })] : [];
    if (newPerson) {
      rows.push(contactRow_(activity, rows.length ? secondId : firstId, now, by, siteId,
        contactNote_(next, main, false), saveId));
    }
    if (v2 && v2.extra) rows.push(...v2.extraRows(ids.slice(ids.length - v2.extra), key, siteId));
    gate.begin({ siteId: text_(row.site_id), ids });
    writesV2_(v2, text_(row.site_id), () => writeRowPatch_(sites, row, textify_(cells), ['contact_phone']));
    appendRows_(activity.sheet, rows); // last: the marker
    return {
      ok: true, site: reply({ ...row, ...cells }), warning,
      ...(fields.newArea ? { areas: areasAfter_(lists, salesman, area) } : {}),
    };
  });
}

/**
 * Saves a Snooze (spec 007) for one of his sites, **inside the lock**, against the row as it is
 * at that moment: only `next_followup` and `updated_at`, plus one `snooze` row in `Activity`.
 * Never `worked_at` (a snooze is not work on the site: going cold keeps counting, owner P6-2),
 * `note_at`, the note, stage or value. A follow-up already on or after the day is left alone.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {{ rep: string, region: string }} salesman
 * @param {any} siteId
 * @param {any} input what the page sent
 * @param {Date} now
 * @param {string} saveId
 * @returns {SaveOutcome} result: { ok: true, site, notice? } or { ok: false, message }
 */
function saveSnooze_(diary, salesman, siteId, input, now, saveId) {
  return oncePerSave_(salesman.rep, saveId, fingerprintOf_(siteId, input), 'redo', (redo, gate) => {
    const sites = readTab_(diary, DIARY_TABS.sites);
    const activity = readActivityTail_(diary, Infinity);
    const row = hisRow_(sites, siteId, salesman.rep);
    if (!redo && savedRow_(savedRows_(activity, salesman.rep, saveId), salesman.rep, saveId)) return { ok: true, site: repCardOf_(row) };
    const unsure = unsureReply_(gate, redo, () => repCardOf_(row));
    if (unsure) return unsure;
    const before = currentSiteOf_(row);
    const checked = checkSnooze_(input, before, dayKey_(now));
    if (!checked.ok) return checked;
    // Spec 017 M3 (S17-3): a 3rd empty push is refused on the v2 sheet whatever page it comes from; the v2 page asks "Still alive?".
    if (schemaV2_(diary) && countOf_(row.push_count) >= ZOMBIE_PUSHES) return zombieReply_(row);
    if (checked.already) {
      // Nothing to write (e.g. he snoozed it on another phone): he gets the card as it is.
      return { ok: true, site: repCardOf_(row), notice: `Follow-up is already ${shortDay_(before.followUp)}.` };
    }
    const followUp = dayStart_(checked.followUp);
    /** @type {Object<string, any>} */
    const cells = { next_followup: followUp, updated_at: now };
    // Spec 017 M2: on the v2 sheet a snooze is one more push (S17-3) and a site with no customer gets one (§8.2.6).
    const v2 = schemaV2_(diary) ? v2PlanParty_(diary, row, sites, activity, now, saveId || '') : null;
    if (schemaV2_(diary)) Object.assign(cells, v2 ? v2.siteCells : {}, v2PushCell_(row, countOf_(row.push_count) + 1));
    const [ids] = activityIds_(activity, 1 + (v2 ? v2.extra : 0)); // before any write (see saveUpdate_)
    const snoozed = [rowFor_(activity.columns, textify_({
      activity_id: ids[0],
      timestamp: now, rep: salesman.rep, site_id: siteId, action: 'snooze', next_followup: followUp, save_id: saveId || '',
      ...(v2 ? v2.activity : {}),
    }))].concat(v2 ? v2.extraRows(ids.slice(1), salesman.rep, siteId) : []);
    gate.begin({ siteId, ids });
    writesV2_(v2, text_(row.site_id), () => writeRowPatch_(sites, row, cells));
    appendRows_(activity.sheet, snoozed); // last: the marker
    return { ok: true, site: repCardOf_({ ...row, ...cells }) };
  });
}

/**
 * Saves + New order (spec 015, ADR-0016) on one of his Won (Order) sites, **inside the lock**: an
 * `order` row in `Activity` (Rs., Cash / Credit, note) and the site's repeat-order totals
 * (`orders`, `orders_rs`). The site's stage and its own Rs. (the first order) never change; the
 * order's note becomes the last note, like an Update's. An order is work (`worked_at`; it clears a
 * No answer). Never run twice for one save ID, even with changed content ('report'), like a new site.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {{ rep: string, region: string }} salesman
 * @param {any} siteId
 * @param {any} input { order: { value, terms }, note, saveId }
 * @param {Date} now
 * @param {string} saveId
 * @returns {SaveOutcome} result: { ok: true, site } or { ok: false, message }
 */
function saveOrder_(diary, salesman, siteId, input, now, saveId) {
  return oncePerSave_(salesman.rep, saveId, fingerprintOf_(siteId, input), 'report', (_redo, gate) => {
    const sites = readTab_(diary, DIARY_TABS.sites);
    const activity = readActivityTail_(diary, Infinity);
    const row = hisRow_(sites, siteId, salesman.rep);
    const saved = savedRows_(activity, salesman.rep, saveId);
    if (savedRow_(saved, salesman.rep, saveId)) return { ok: true, site: repCardOf_(row), ...alreadyNotice_(saved, salesman.rep, saveId, input) };
    const unsure = unsureReply_(gate, false, () => repCardOf_(row));
    if (unsure) return unsure;
    const checked = checkOrder_(input, currentSiteOf_(row));
    if (!checked.ok) return checked;
    /** @type {Object<string, any>} */
    const cells = {
      orders: countOf_(row.orders) + 1, orders_rs: countOf_(row.orders_rs) + checked.value, updated_at: now, worked_at: now,
    };
    if (checked.note) {
      cells.last_note = checked.note;
      cells.note_at = now;
    }
    if (!isBlank_(row.no_answer_at)) cells.no_answer_at = '';
    // Spec 017 M2: on the v2 sheet the order is a row of `Orders` too (a `repeat` one), under the site's party.
    const v2 = schemaV2_(diary) ? v2PlanRepeat_(diary, salesman, row, checked, activity, now, saveId) : null;
    if (v2) Object.assign(cells, v2.siteCells);
    const [ids] = activityIds_(activity, 1 + (v2 ? v2.extra : 0)); // before any write (see saveUpdate_)
    const ordered = [rowFor_(activity.columns, textify_({
      activity_id: ids[0], timestamp: now, rep: salesman.rep,
      site_id: siteId, action: 'order', value_rs: checked.value, payment_terms: checked.terms, note: checked.note,
      save_id: saveId || '', ...(v2 ? v2.activity : {}),
    }))].concat(v2 ? v2.extraRows(ids.slice(1), salesman.rep, siteId) : []);
    gate.begin({ siteId, ids });
    writesV2_(v2, text_(row.site_id), () => writeRowPatch_(sites, row, textify_(cells)));
    appendRows_(activity.sheet, ordered); // last: the marker
    return { ok: true, site: repCardOf_({ ...row, ...cells }) };
  });
}

/**
 * What a save sent, as text: tells a plain repeat from a resend with different content. Not
 * `seen` (spec 008): it says what Google had when the form opened, not what he is saving (that is
 * the fields and `touched`, which stay part of it); a retry of a save keeps the same form, so it
 * Keys in name order (spec 015): the same save sent again from
 * another screen (a ✓ Met / No answer reopened in the Update form) may list them in another order.
 * Second: the fingerprint as the version before wrote it (keys as sent), so a save it remembered is
 * still the same save after the update.
 * @param {any} siteId
 * @param {any} input
 * @returns {string[]}
 */
function fingerprintOf_(siteId, input) {
  const { saveId, seen, lateRetry, ...rest } = input && typeof input === 'object' ? input : { saveId: '', seen: null, lateRetry: false };
  /** @param {any} x @returns {any} */
  const sorted = (x) => (Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object'
    ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, sorted(x[key])])) : x);
  return [JSON.stringify([siteId, sorted(rest)]), JSON.stringify([siteId, rest])];
}

const ALREADY_SAVED_MESSAGE = 'This was already saved earlier. Open the site to change it.';

/**
 * A save found in `Activity` (savedRow_) sent again (spec 015): it is never run again, so if what he
 * sends now differs from what was saved then, he is told. Compared against what the save wrote:
 * its Update / stage change / order row on what that row records (the stage it moved to, the Rs.
 * and Cash / Credit, or what his form saw when the row says they didn't change; the Lost reason;
 * the follow-up day, worked out as the server did on the day it was saved; the note as he typed
 * it: no "Admin: " the server put before the admin's note, no "Phone added …" it put after), and
 * its `contact` row on the new contact person. A save sent again exactly the same says nothing.
 * @param {Tab} activity
 * @param {string} who
 * @param {string} saveId
 * @param {any} input what the page sent now
 * @returns {{ notice?: string }}
 */
function alreadyNotice_(activity, who, saveId, input) {
  const mine = activity.rows.filter((r) => text_(r.save_id) === saveId && actorOf_(r.rep) === who);
  const found = mine.find((r) => text_(r.action) !== 'contact');
  const contactRow = mine.find((r) => text_(r.action) === 'contact');
  if (!input || typeof input !== 'object') return {};
  /** @type {boolean[]} */
  const differs = [];
  // The new contact person (spec 011), as the contact row names him ("New contact: Bilal · 0300… (was …)").
  const added = checkNewContact_(input.contact);
  if (contactRow) {
    const person = added.ok && added.contact ? [added.contact.name, added.contact.phone].filter(Boolean).join(' · ') : '';
    differs.push(person !== text_(contactRow.note).replace(/^[^:]*: /, '').split(' (was ')[0]);
  }
  if (found) {
    const seen = input.seen && typeof input.seen === 'object' ? input.seen : {};
    const rs = (/** @type {any} */ x) => parseRs_(typeof x === 'number' ? x : String(x ?? '').replace(/,/g, '')) || 0;
    const order = input.order && typeof input.order === 'object' ? input.order : null;
    let note = text_(found.note).replace(/(^| · )Phone added .*$/, '');
    if (actorOf_(found.rep) === ADMIN_ACTOR && note.startsWith(ADMIN_NOTE_PREFIX)) note = note.slice(ADMIN_NOTE_PREFIX.length);
    differs.push(note !== (tidyText_(input.note, Infinity) || ''));
    if (order) {
      differs.push(rs(order.value) !== countOf_(found.value_rs), text_(order.terms) !== text_(found.payment_terms));
    } else {
      const stage = text_(found.to_stage) || ('stage' in seen ? text_(seen.stage) : text_(input.stage));
      differs.push(text_(input.stage) !== stage);
      if (VALUE_STAGES.includes(text_(input.stage))) {
        const moneyRow = !isBlank_(found.value_rs) || !isBlank_(found.payment_terms);
        if (moneyRow || 'value' in seen) differs.push(rs(input.value) !== (moneyRow ? countOf_(found.value_rs) : rs(seen.value)));
        if (moneyRow || 'terms' in seen) differs.push(text_(input.terms) !== text_(moneyRow ? found.payment_terms : seen.terms));
      }
      if (text_(input.stage) === LOST_STAGE) differs.push(text_(input.lostReason) !== text_(found.lost_reason));
      // (only a follow-up his form changed: one he left as it was may have been moved by the admin meanwhile)
      const touched = !Array.isArray(input.touched) || input.touched.includes('followUp');
      const day = touched && isDate_(found.timestamp) && isDate_(found.next_followup) ? followUpKey_(input.followUp, dayKey_(found.timestamp)) : null;
      if (day) differs.push(day !== dayKey_(found.next_followup));
    }
  }
  return differs.includes(true) ? { notice: ALREADY_SAVED_MESSAGE } : {};
}
