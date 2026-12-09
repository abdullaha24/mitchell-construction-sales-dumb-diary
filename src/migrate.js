// @ts-check
// The one-time move to the v2 model (spec 017 M2, ADR-0018): `menuMigrateV2` plans it (a dry run the Admin
// reads first), then does it inside the script lock, in an order that a cut-off run can be started again from:
//
//   1. copies of `Sites` and `Activity` (never overwritten: an existing copy is kept);
//   2. the `Parties` and `Orders` tabs, the new right-edge columns, the outcome tags in `Lists`;
//   3. a `party_id` on every `Sites` row (one write), then a `Parties` row for every party that has none;
//   4. an `Orders` row for every win (one per move to Won (Order)) and every repeat order, none twice
//      (each carries `migrate-v2:<activity_id>` in `save_id`);
//   5. `Sites.push_count` for the sites that have none yet;
//   6. the check: won Rs. and won counts per salesman per month, worked out by the v17 rules from `Sites` and
//      `Activity` and by the v2 rules from `Orders`, must be identical, or the flag is not set;
//   7. the `schema_version` property, **last**: until it is set, every summary keeps counting the v17 way.
//
// Nothing here writes to Meta-Data. Rows already done are skipped, so a second run does nothing.

/** What `save_id` starts with on an order the migration made (then the `Activity` row it came from). */
const MIGRATION_SAVE_PREFIX = 'migrate-v2:';
/** Who `Orders.saved_by` names when the `Activity` row it came from has nobody. */
const MIGRATION_ACTOR = 'migration';
/** Names for the dry-run tab's columns. */
const PREVIEW_WIDTH = 4;

/**
 * An order the migration will make: an OrderFact (its ID and party come later) plus where it came from.
 * @typedef {OrderFact & { key: string }} PlannedOrder
 */

/**
 * The orders in `Sites` + `Activity` as the v17 rules counted them (spec 017 §3.2 step 5, S17-10 semantics):
 * - every move to Won (Order) of a site still in `Sites` starts an order; `pipeline` if the row moved a site that
 *   had a stage, `direct` if the site was created Won; it ends when the site is moved to another stage:
 *   `reopened` with `cancelled_at` = that move (it still counts in months that ended before it, S9-14), else `ok`;
 * - its Rs. and Cash / Credit are what v17 showed for the month it was won: the last saved in that month, or the
 *   site's own (and for a win this month, the site's own);
 * - every `order` row with Rs. of a site still in `Sites` is a `repeat` order.
 * Credit goes to the site's salesman now (`Sites.rep`, as v17 did), `saved_by` to who saved the row.
 * @param {Array<Object<string, any>>} rows the `Sites` rows
 * @param {MonthMove[]} moves every `Activity` row, oldest first
 * @param {Date} now
 * @returns {PlannedOrder[]} in order of day, then site
 */
function migrationOrders_(rows, moves, now) {
  const st = summaryStages_();
  /** @type {Map<string, Object<string, any>>} */
  const byId = new Map();
  for (const r of rows) {
    const id = text_(r.site_id);
    if (id && !byId.has(id)) byId.set(id, r);
  }
  const thisMonth = currentMonthKey_(now);
  /** @type {Map<string, MonthMove[]>} */
  const valued = new Map();
  for (const m of moves) {
    if (!m.site || !byId.has(m.site) || m.action === 'order' || m.value === null) continue;
    valued.set(m.site, (valued.get(m.site) || []).concat([m]));
  }
  /** @type {Map<string, MonthMove>} */
  const open = new Map();
  /** @type {PlannedOrder[]} */
  const planned = [];
  /**
   * @param {MonthMove} win
   * @param {Date | null} endedAt
   */
  const finish = (win, endedAt) => {
    const site = /** @type {Object<string, any>} */ (byId.get(win.site));
    const month = dayKey_(win.when).slice(0, 7);
    const own = parseRs_(typeof site.value_rs === 'number' ? site.value_rs : text_(site.value_rs));
    // The last Rs. saved for the site in the month it was won, up to the day it was moved back if that came first.
    const from = dayStart_(`${month}-01`).getTime();
    const to = Math.min(endedAt ? endedAt.getTime() : Infinity, dayStart_(`${nextMonthKey_(month)}-01`).getTime());
    const last = month === thisMonth && !endedAt ? null
      : (valued.get(win.site) || []).filter((m) => m.when.getTime() >= from && m.when.getTime() < to).pop();
    const value = last && last.value !== null ? last.value : own !== null && own > 0 ? own : 0;
    const terms = last ? last.terms : text_(site.payment_terms);
    planned.push({
      id: '', party: '', site: win.site, rep: tidyCode_(site.rep), region: text_(site.region), day: dayKey_(win.when), value, terms,
      products: text_(site.products), note: '', source: win.action === 'created' ? 'direct' : 'pipeline',
      status: endedAt ? 'reopened' : 'ok', createdAt: win.when.getTime(), cancelledAt: endedAt ? endedAt.getTime() : null,
      savedBy: win.by || MIGRATION_ACTOR, row: /** @type {number} */ (site._row), key: `${MIGRATION_SAVE_PREFIX}${win.id || `${win.site}@${win.when.getTime()}`}`,
    });
  };
  for (const m of moves) {
    if (!m.site || !byId.has(m.site)) continue;
    if (m.action === 'order') {
      if (!m.value) continue;
      const site = /** @type {Object<string, any>} */ (byId.get(m.site));
      planned.push({
        id: '', party: '', site: m.site, rep: tidyCode_(site.rep), region: text_(site.region), day: dayKey_(m.when), value: m.value,
        terms: m.terms, products: '', note: m.note, source: 'repeat', status: 'ok', createdAt: m.when.getTime(), cancelledAt: null,
        savedBy: m.by || MIGRATION_ACTOR, row: /** @type {number} */ (site._row), key: `${MIGRATION_SAVE_PREFIX}${m.id || `${m.site}@${m.when.getTime()}`}`,
      });
      continue;
    }
    if ((m.action !== 'created' && m.action !== 'stage_change') || !m.to) continue;
    const win = open.get(m.site);
    if (m.to === st.won) {
      if (!win) open.set(m.site, m);
    } else if (win) {
      finish(win, m.when);
      open.delete(m.site);
    }
  }
  for (const [id, win] of open) {
    const site = /** @type {Object<string, any>} */ (byId.get(id));
    // A site that is still at Won: an order that stands. One whose last row says Won but whose stage was changed
    // by hand since: v17 counted it in finished months only, which is what `reopened` at this moment does.
    finish(win, text_(site.stage) === st.won ? null : now);
  }
  return planned.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) || a.row - b.row || a.createdAt - b.createdAt);
}

/**
 * Per salesman per month: won Rs. (repeat orders included) and wins, by the v17 rules (`orders` null) or from
 * the given orders, with the code the pages run. Months from the first row to now.
 * @param {Array<Object<string, any>>} rows
 * @param {MonthMove[]} moves
 * @param {OrderFact[] | null} orders
 * @param {Date} now
 * @returns {Map<string, { rs: number, n: number }>} `yyyy-MM|rep` → totals
 */
function monthlyWon_(rows, moves, orders, now) {
  const thisMonth = currentMonthKey_(now);
  const first = moves.reduce((low, m) => (!low || m.when.getTime() < low ? m.when.getTime() : low), 0);
  /** @type {string[]} */
  const months = [];
  for (let month = first ? dayKey_(new Date(first)).slice(0, 7) : thisMonth; month <= thisMonth; month = nextMonthKey_(month)) months.push(month);
  const reps = [...new Set(rows.map((r) => tidyCode_(r.rep)).filter(Boolean).concat((orders || []).map((o) => o.rep)))].sort();
  /** @type {Map<string, { rs: number, n: number }>} */
  const totals = new Map();
  for (const month of months) {
    const start = dayStart_(`${month}-01`).getTime();
    const end = dayStart_(`${nextMonthKey_(month)}-01`).getTime();
    const period = /** @type {SummaryPeriod} */ ({ key: month === thisMonth ? 'this-month' : 'last-month', running: month === thisMonth, start, end,
      month, title: month, name: month, days: '', today: dayKey_(now) });
    const facts = summaryFacts_(rows, moves, period, orders);
    for (const rep of reps) {
      const n = summaryNumbers_(facts, new Set([rep]));
      if (n.wonRs || n.won) totals.set(`${month}|${rep}`, { rs: n.wonRs, n: n.won });
    }
  }
  return totals;
}

/**
 * The `Activity` rows of the whole tab as moves, oldest first (the migration reads everything once).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @returns {MonthMove[]}
 */
function allMoves_(diary) {
  const activity = readTab_(diary, DIARY_TABS.activity);
  /** @type {MonthMove[]} */
  const moves = [];
  for (const r of activity.rows) {
    const when = r.timestamp;
    if (!isDate_(when) || isNaN(when.getTime())) continue;
    moves.push(moveOf_((name) => r[name], when));
  }
  return moves.map((m, i) => ({ m, i })).sort((a, b) => a.m.when.getTime() - b.m.when.getTime() || a.i - b.i).map((x) => x.m);
}

/**
 * Sites' push counts by the v17 rows (spec 017 §3.2): how many `snooze` rows, or `update` rows with no note, in a
 * row at the bottom of an open site's own rows. A closed site has none.
 * @param {Array<Object<string, any>>} rows
 * @param {MonthMove[]} moves
 * @returns {Map<string, number>} site → count (only above 0)
 */
function migrationPushCounts_(rows, moves) {
  const st = summaryStages_();
  /** @type {Map<string, MonthMove[]>} */
  const bySite = new Map();
  for (const m of moves) if (m.site) bySite.set(m.site, (bySite.get(m.site) || []).concat([m]));
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const r of rows) {
    const id = text_(r.site_id);
    const stage = text_(r.stage);
    if (!id || stage === st.won || stage === st.lost) continue;
    const own = bySite.get(id) || [];
    let n = 0;
    for (let i = own.length - 1; i >= 0; i--) {
      const m = own[i];
      if (m.action === 'snooze' || (m.action === 'update' && !m.note)) n++;
      else break;
    }
    if (n > 0) counts.set(id, n);
  }
  return counts;
}

/**
 * What the migration would do now, worked out from the sheet and written nowhere.
 * @typedef {{
 *   rows: Array<Object<string, any>>, moves: MonthMove[], grouped: ReturnType<typeof groupIntoParties_>, blank: number,
 *   orders: PlannedOrder[], pushCounts: Map<string, number>,
 *   before: Map<string, { rs: number, n: number }>, after: Map<string, { rs: number, n: number }>, differences: string[],
 * }} MigrationPlan
 */

/**
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Date} now
 * @returns {MigrationPlan}
 */
function planMigration_(diary, now) {
  const sites = readTab_(diary, DIARY_TABS.sites);
  const moves = allMoves_(diary);
  const blank = sites.rows.filter((r) => !text_(r.party_id));
  const grouped = groupIntoParties_(blank.map(partySiteOf_));
  const orders = migrationOrders_(sites.rows, moves, now);
  const before = monthlyWon_(sites.rows, moves, null, now);
  const after = monthlyWon_(sites.rows, moves, orders, now);
  return { rows: sites.rows, moves, grouped, blank: blank.length, orders, pushCounts: migrationPushCounts_(sites.rows, moves), before, after,
    differences: wonDifferences_(before, after) };
}

/**
 * Each month and salesman where the two ways of counting give a different won Rs. or number of wins.
 * @param {Map<string, { rs: number, n: number }>} before
 * @param {Map<string, { rs: number, n: number }>} after
 * @returns {string[]}
 */
function wonDifferences_(before, after) {
  /** @type {string[]} */
  const lines = [];
  for (const key of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const a = before.get(key) || { rs: 0, n: 0 };
    const b = after.get(key) || { rs: 0, n: 0 };
    if (a.rs !== b.rs || a.n !== b.n) lines.push(`${key.replace('|', ' ')}: Rs. ${a.rs} (${a.n}) before, Rs. ${b.rs} (${b.n}) after`);
  }
  return lines;
}

/**
 * The dry run, as lines for the preview tab: `[section, a, b, c]`. Phones are shown by their last 3 digits only
 * and sites by their ID.
 * @param {MigrationPlan} plan
 * @returns {string[][]}
 */
function migrationPreviewRows_(plan) {
  const { drafts, notMerged } = plan.grouped;
  /** @type {string[][]} */
  const out = [['Migration to the two-level model: nothing has been changed yet', '', '', '']];
  const add = (/** @type {string} */ a, /** @type {any} */ b = '', /** @type {any} */ c = '', /** @type {any} */ d = '') => out.push([a, String(b), String(c), String(d)]);
  add('Customers (parties) to create', drafts.length);
  add('Sites that join another site of the same customer', plan.blank - drafts.length);
  add('Sites with no customer yet', plan.blank);
  /** @type {Object<string, number>} */
  const bySource = {};
  /** @type {Object<string, number>} */
  const byStatus = {};
  for (const o of plan.orders) {
    bySource[o.source] = (bySource[o.source] || 0) + 1;
    byStatus[o.status] = (byStatus[o.status] || 0) + 1;
  }
  add('Orders to make', plan.orders.length);
  for (const source of ORDER_SOURCES) add('  orders from', source, bySource[source] || 0);
  for (const status of ['ok', 'reopened']) add('  orders with status', status, byStatus[status] || 0);
  add('Sites that get a push count', plan.pushCounts.size);
  add('Months where won Rs. would change', plan.differences.length, plan.differences.length ? 'NOT READY: the migration will not run' : 'none: the figures stay exactly the same');
  for (const line of plan.differences) add('  different', line);
  out.push(['', '', '', '']);
  add('Joined by name and a near number (check each)');
  for (const d of drafts.filter((x) => x.near)) {
    add('  party of', d.rep, d.sites.map((s) => s.id).join(' '), d.sites.map((s) => maskPhone_(s.phone)).join(' '));
  }
  out.push(['', '', '', '']);
  add('Same name, different numbers: NOT merged (check each)');
  for (const n of notMerged) {
    add('  name stays on several parties of', n.rep, n.parties.map((p) => p.map((s) => s.id).join('+')).join(' | '),
      n.parties.map((p) => maskPhone_(p[0].phone)).join(' '));
  }
  out.push(['', '', '', '']);
  add('Won Rs. per salesman per month', 'month and salesman', 'before (Rs., wins)', 'after (Rs., wins)');
  for (const key of [...new Set([...plan.before.keys(), ...plan.after.keys()])].sort()) {
    const a = plan.before.get(key) || { rs: 0, n: 0 };
    const b = plan.after.get(key) || { rs: 0, n: 0 };
    add('  ', key.replace('|', ' '), `${a.rs} (${a.n})`, `${b.rs} (${b.n})`);
  }
  return out;
}

/**
 * Writes the dry run to the `Migration_Preview` tab (made again each time; it holds nothing else).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {string[][]} rows
 */
function writeMigrationPreview_(diary, rows) {
  const old = diary.getSheetByName(MIGRATION_PREVIEW_TAB);
  if (old) diary.deleteSheet(old);
  const sheet = diary.insertSheet(MIGRATION_PREVIEW_TAB, diary.getSheets().length);
  const width = rows.reduce((w, r) => Math.max(w, r.length), PREVIEW_WIDTH);
  sheet.getRange(1, 1, rows.length, width).setValues(rows.map((r) => r.concat(new Array(width - r.length).fill(''))));
  sheet.getRange(1, 1, 1, width).setFontWeight('bold');
}

/**
 * The few lines the dry-run pop-up shows (the full list is in the preview tab).
 * @param {MigrationPlan} plan
 * @returns {string}
 */
function migrationSummary_(plan) {
  const { drafts, notMerged } = plan.grouped;
  const lines = [
    `Customers to create: ${drafts.length} (from ${plan.blank} sites)`,
    `  joined by name and a near number: ${drafts.filter((d) => d.near).length}`,
    `  same name, different numbers, left apart: ${notMerged.length}`,
    `Orders to make: ${plan.orders.length}`,
    plan.differences.length
      ? `Won Rs. would CHANGE in ${plan.differences.length} month(s): the migration will not run.`
      : 'Won Rs. and wins per salesman per month: exactly the same before and after.',
    '',
    `Every list is in the ${MIGRATION_PREVIEW_TAB} tab.`,
  ];
  return lines.join('\n');
}

/**
 * Makes a copy of a tab under a fixed name, unless the copy is already there (never overwritten). A copy a
 * cut-off run left as "Copy of …" is renamed instead of making another.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {string} source
 * @param {string} backup
 * @returns {boolean} whether a copy was made now
 */
function backUpTab_(diary, source, backup) {
  if (diary.getSheetByName(backup)) return false;
  const sheet = diary.getSheetByName(source);
  if (!sheet) throw new Error(`The Sales Diary sheet has no '${source}' tab. Run Check setup.`);
  const stray = diary.getSheetByName(`Copy of ${source}`);
  (stray || sheet.copyTo(diary)).setName(backup);
  return true;
}

/**
 * Creates the `Parties` and `Orders` tabs (a tab a cut-off run left with no header is made again), adds the
 * right-edge columns and the outcome tags. Everything additive.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @returns {string[]} problems
 */
function ensureV2Tabs_(diary) {
  for (const tabName of [DIARY_TABS.parties, DIARY_TABS.orders]) {
    const sheet = diary.getSheetByName(tabName);
    if (sheet && sheet.getLastRow() === 0 && sheet.getLastColumn() === 0) diary.deleteSheet(sheet);
    if (!diary.getSheetByName(tabName)) createDiaryTab_(diary, tabName);
  }
  ensureV2Columns_(diary);
  const lists = diary.getSheetByName(DIARY_TABS.lists);
  return lists ? fillStartingLists_(lists) : [];
}

/**
 * Writes one column's cells for the given rows in one call: the span from the first to the last row, each cell
 * as read except the ones given. For system columns only (an ID, a count, a salesman code).
 * @param {Tab} tab
 * @param {string} header
 * @param {Map<number, any>} values row number → the new value
 */
function writeColumnCells_(tab, header, values) {
  if (!values.size) return;
  const rows = [...values.keys()];
  const first = Math.min(...rows);
  const last = Math.max(...rows);
  /** @type {Map<number, any>} */
  const was = new Map(tab.rows.map((r) => [/** @type {number} */ (r._row), r[header]]));
  const column = [];
  for (let at = first; at <= last; at++) {
    const value = values.has(at) ? values.get(at) : was.has(at) ? was.get(at) : '';
    column.push([value === undefined || value === null ? '' : value]);
  }
  tab.sheet.getRange(first, tab.columns[header] + 1, last - first + 1, 1).setValues(column);
}

/**
 * Does the migration, the whole of it, inside the script lock. Safe to run again after a cut-off (see the top
 * of this file) and a clean no-op once it has finished.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Date} now
 * @returns {{ ok: true, already: boolean, parties: number, linked: number, orders: number, pushCounts: number, backups: string[] } | Failure}
 */
function runMigrationV2_(diary, now) {
  return withScriptLock_(() => {
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty(SCHEMA_KEY) === SCHEMA_V2) return { ok: true, already: true, parties: 0, linked: 0, orders: 0, pushCounts: 0, backups: [] };
    // The plan first, from the sheet as it is: a difference stops everything before anything is written.
    const plan = planMigration_(diary, now);
    if (plan.differences.length) {
      return fail_(`Won Rs. would change in ${plan.differences.length} month(s), so nothing was migrated. Run the preview and send it to the developer.`);
    }
    /** @type {string[]} */
    const backups = [];
    for (const [source, backup] of Object.entries(MIGRATION_BACKUPS)) if (backUpTab_(diary, source, backup)) backups.push(backup);
    const problems = ensureV2Tabs_(diary);
    if (problems.length) return fail_(problems[0]);

    // Customers: a party_id on every site that has none (one write), then a row for each party that has no row.
    let sites = readTab_(diary, DIARY_TABS.sites);
    let parties = readTab_(diary, DIARY_TABS.parties);
    const blank = sites.rows.filter((r) => !text_(r.party_id));
    const grouped = groupIntoParties_(blank.map(partySiteOf_));
    const ids = grouped.drafts.length
      ? nextIds_('P', parties, 'party_id', grouped.drafts.length)
      : [];
    if (grouped.drafts.length) {
      /** @type {Map<number, any>} */
      const cells = new Map();
      grouped.drafts.forEach((d, i) => d.sites.forEach((s) => cells.set(s.row, ids[i])));
      writeColumnCells_(sites, 'party_id', cells);
      sites = readTab_(diary, DIARY_TABS.sites);
    }
    /** @type {Map<string, PartySite[]>} */
    const members = new Map();
    for (const r of sites.rows) {
      const id = text_(r.party_id);
      if (id) members.set(id, (members.get(id) || []).concat([partySiteOf_(r)]));
    }
    const have = new Set(parties.rows.map((r) => text_(r.party_id)));
    const missing = [...members.entries()].filter(([id]) => !have.has(id)).sort(([a], [b]) => (a < b ? -1 : 1));
    const made = missing.map(([id, group]) => partyValues_(id, draftOfGroup_(group, false), now));
    if (made.length) {
      appendRows_(parties.sheet, made.map((v) => rowFor_(parties.columns, textify_(v))), [parties.columns.contact_phone]);
      parties = readTab_(diary, DIARY_TABS.parties);
    }

    // Orders: the ones not made yet, found by the Activity row each one came from.
    const orders = readTab_(diary, DIARY_TABS.orders);
    const done = new Set(orders.rows.map((r) => text_(r.save_id)));
    const partyOf = new Map(sites.rows.map((r) => [text_(r.site_id), text_(r.party_id)]));
    const fresh = plan.orders.filter((o) => !done.has(o.key));
    if (fresh.length) {
      const orderIds = nextIds_('O', orders, 'order_id', fresh.length);
      appendRows_(orders.sheet, fresh.map((o, i) => rowFor_(orders.columns, textify_({
        order_id: orderIds[i], party_id: partyOf.get(o.site) || '', site_id: o.site, rep: o.rep, region: o.region, order_date: dayStart_(o.day),
        value_rs: o.value, payment_terms: o.terms, products: o.products, note: o.note, source: o.source, status: o.status,
        created_at: new Date(o.createdAt), updated_at: new Date(o.createdAt), cancelled_at: o.cancelledAt === null ? '' : new Date(o.cancelledAt),
        save_id: o.key, saved_by: o.savedBy,
      }))));
    }

    // Push counts, where the cell is still empty.
    /** @type {Map<number, any>} */
    const pushed = new Map();
    for (const r of sites.rows) {
      const n = plan.pushCounts.get(text_(r.site_id));
      if (n && isBlank_(r.push_count)) pushed.set(/** @type {number} */ (r._row), n);
    }
    writeColumnCells_(sites, 'push_count', pushed);

    // The check, from what is now in the sheet, then the flag.
    const written = readOrderFacts_(diary);
    const differences = wonDifferences_(plan.before, monthlyWon_(plan.rows, plan.moves, written, now));
    if (differences.length) return fail_(`Won Rs. differs in ${differences.length} month(s) after the migration, so it was not switched on. Nothing was lost: the old figures still count.`);
    props.setProperty(SCHEMA_KEY, SCHEMA_V2);
    return { ok: true, already: false, parties: made.length, linked: blank.length, orders: fresh.length, pushCounts: pushed.size, backups };
  });
}

/**
 * Sales Diary → Migrate to v2 (spec 017 §3.2). Shows the dry run first (and writes it to the preview tab);
 * only if the Admin says yes does it migrate.
 */
function menuMigrateV2() {
  if (!isSignedInSelf_()) {
    throw new Error('Migrate to v2 can only be run by the admin, from the Sales Diary menu.');
  }
  const diary = SpreadsheetApp.getActiveSpreadsheet();
  if (!diary) throw new Error('Open the Sales Diary sheet and use its Sales Diary menu.');
  const ui = SpreadsheetApp.getUi();
  if (PropertiesService.getScriptProperties().getProperty(SCHEMA_KEY) === SCHEMA_V2) {
    ui.alert('Migrate to v2', 'This sheet is already on the new model. Nothing to do.', ui.ButtonSet.OK);
    return;
  }
  const now = new Date();
  const plan = planMigration_(diary, now);
  writeMigrationPreview_(diary, migrationPreviewRows_(plan));
  if (plan.differences.length) {
    ui.alert('Migrate to v2: not ready', migrationSummary_(plan), ui.ButtonSet.OK);
    return;
  }
  const answer = ui.alert('Migrate to v2: preview', `${migrationSummary_(plan)}\n\nMigrate now? Copies of Sites and Activity are kept first.`, ui.ButtonSet.YES_NO);
  if (answer !== ui.Button.YES) return;
  const done = runMigrationV2_(diary, now);
  if (!done.ok) {
    ui.alert('Migrate to v2', done.message, ui.ButtonSet.OK);
    return;
  }
  ui.alert('Migrate to v2', done.already ? 'Already done. Nothing changed.' : [
    'Done.',
    `Customers made: ${done.parties}`,
    `Sites linked to a customer: ${done.linked}`,
    `Orders made: ${done.orders}`,
    done.backups.length ? `Copies kept: ${done.backups.join(', ')}` : 'Copies of Sites and Activity were already there and were kept.',
  ].join('\n'), ui.ButtonSet.OK);
}

/**
 * Moves customers from one salesman to another (owner S17-11): the parties and all their sites change
 * `rep` and `region` in one locked write; one `handover` row per party in `Activity` (`rep` admin, `note`
 * "FROM → TO"). Orders keep their `rep`: the credit stays with whoever won them. A cut-off run is finished by
 * running the same hand-over again.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {{ rep: string, region: string }} from
 * @param {{ rep: string, region: string }} to
 * @param {string[] | null} partyIds the customers to move; null: all of his
 * @param {Date} now
 * @param {string} [saveId]
 * @returns {{ ok: true, parties: number, sites: number } | Failure}
 */
function handOverParties_(diary, from, to, partyIds, now, saveId = '') {
  return withScriptLock_(() => {
    if (!schemaV2_(diary)) return fail_('Hand over customers works after Migrate to v2.');
    if (from.rep === to.rep) return fail_('Pick two different salesmen.');
    const parties = readTab_(diary, DIARY_TABS.parties);
    const sites = readTab_(diary, DIARY_TABS.sites);
    const his = parties.rows.filter((r) => tidyCode_(r.rep) === from.rep && text_(r.party_id));
    const chosen = partyIds ? his.filter((r) => partyIds.includes(text_(r.party_id))) : his;
    if (partyIds && chosen.length !== new Set(partyIds).size) return fail_("Some of those customers aren't his.");
    if (!chosen.length) return fail_('He has no customers to hand over.');
    const moving = new Set(chosen.map((r) => text_(r.party_id)));
    const mine = sites.rows.filter((r) => moving.has(text_(r.party_id)));
    // Sites first, then the parties, then the Activity rows: a cut-off run still finds the parties with the
    // first salesman and finishes them when it is run again.
    writeColumnCells_(sites, 'rep', new Map(mine.map((r) => [/** @type {number} */ (r._row), asText_(to.rep)])));
    writeColumnCells_(sites, 'region', new Map(mine.map((r) => [/** @type {number} */ (r._row), asText_(to.region)])));
    writeColumnCells_(parties, 'rep', new Map(chosen.map((r) => [/** @type {number} */ (r._row), asText_(to.rep)])));
    writeColumnCells_(parties, 'region', new Map(chosen.map((r) => [/** @type {number} */ (r._row), asText_(to.region)])));
    const activity = readActivityTail_(diary, now.getTime() - 6 * 3600000);
    const [activityIds] = activityIds_(activity, chosen.length);
    appendRows_(activity.sheet, chosen.map((r, i) => rowFor_(activity.columns, textify_({
      activity_id: activityIds[i], timestamp: now, rep: ADMIN_ACTOR, site_id: '', action: 'handover', party_id: text_(r.party_id),
      note: `${from.rep} → ${to.rep}`, save_id: saveId,
    }))));
    return { ok: true, parties: chosen.length, sites: mine.length };
  });
}

/**
 * Sales Diary → Hand over customers (owner S17-11): pick who from and who to, then all his customers or the
 * ones named from a numbered list.
 */
function menuHandOver() {
  if (!isSignedInSelf_()) {
    throw new Error('Hand over customers can only be run by the admin, from the Sales Diary menu.');
  }
  const diary = SpreadsheetApp.getActiveSpreadsheet();
  if (!diary) throw new Error('Open the Sales Diary sheet and use its Sales Diary menu.');
  const ui = SpreadsheetApp.getUi();
  const now = new Date();
  if (!schemaV2_(diary)) {
    ui.alert('Hand over customers', 'Run Migrate to v2 first.', ui.ButtonSet.OK);
    return;
  }
  const known = knownSalesmen_(now);
  if (!known.ok) throw new Error(known.message);
  const names = known.salesmen.map((s) => `${s.rep} (${s.region})`).join(', ');
  const ask = (/** @type {string} */ question) => {
    const reply = ui.prompt('Hand over customers', question, ui.ButtonSet.OK_CANCEL);
    return reply.getSelectedButton() === ui.Button.OK ? reply.getResponseText().trim() : null;
  };
  const fromCode = ask(`Hand over FROM which salesman?\n${names}`);
  if (fromCode === null) return;
  const toCode = ask(`Hand over TO which salesman?\n${names}`);
  if (toCode === null) return;
  const find = (/** @type {string} */ code) => known.salesmen.find((s) => tidyCode_(s.rep) === tidyCode_(code));
  const from = find(fromCode);
  const to = find(toCode);
  if (!from || !to) {
    ui.alert('Hand over customers', "That isn't a salesman in the list. Nothing was changed.", ui.ButtonSet.OK);
    return;
  }
  const parties = readTab_(diary, DIARY_TABS.parties).rows.filter((r) => tidyCode_(r.rep) === tidyCode_(from.rep) && text_(r.party_id));
  const list = parties.map((r, i) => `${i + 1}. ${text_(r.party_name)}`).join('\n');
  const which = ask(`${from.rep} has ${parties.length} customers:\n${list}\n\nType all, or the numbers to hand over (like 1, 4, 7).`);
  if (which === null) return;
  /** @type {string[] | null} */
  let ids = null;
  if (looseText_(which) !== 'all') {
    const numbers = which.split(/[\s,]+/).filter(Boolean).map(Number);
    if (!numbers.length || numbers.some((n) => !Number.isInteger(n) || n < 1 || n > parties.length)) {
      ui.alert('Hand over customers', "Those numbers aren't in the list. Nothing was changed.", ui.ButtonSet.OK);
      return;
    }
    ids = numbers.map((n) => text_(parties[n - 1].party_id));
  }
  const count = ids ? new Set(ids).size : parties.length;
  const sure = ui.alert('Hand over customers', `Hand ${count} customer(s) from ${from.rep} to ${to.rep}, with all their sites? Their past orders stay with ${from.rep}.`, ui.ButtonSet.YES_NO);
  if (sure !== ui.Button.YES) return;
  const done = handOverParties_(diary, from, to, ids, now);
  ui.alert('Hand over customers', done.ok ? `Done: ${done.parties} customer(s), ${done.sites} site(s) now with ${to.rep}.` : done.message, ui.ButtonSet.OK);
}
