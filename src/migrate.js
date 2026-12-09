// @ts-check
// The one-time move to the v2 model (spec 017 M2, ADR-0018): `menuMigrateV2` plans it (a dry run the Admin
// reads first), then does it inside the script lock, in an order that a cut-off run can be started again from:
//
//   1. copies of `Sites` and `Activity` (never overwritten: an existing copy is kept; a tab called "Copy of …" is
//      never taken for one);
//   2. the `Parties` and `Orders` tabs, the new right-edge columns, the outcome tags in `Lists`;
//   3. a `party_id` on every `Sites` row (one write), then a `Parties` row for every party that has none;
//   4. an `Orders` row for every win (one per move to Won (Order)) and every repeat order, none twice
//      (each carries `migrate-v2:<activity_id>` in `save_id`); one an earlier try made is put in line with the
//      plan as it is now (Rs., Cash / Credit, status, day), or voided if the plan has dropped it;
//   5. `Sites.push_count` for the sites that have none yet;
//   6. the check: won Rs. and won counts per salesman per month, worked out by the v17 rules from `Sites` and
//      `Activity` and by the v2 rules from `Orders`, must be identical, or the flag is not set;
//   7. the `schema_version` property, **last**: until it is set, every summary keeps counting the v17 way.
//
// Nothing here writes to Meta-Data. Rows already done are skipped, so a second run after a finished one does nothing.

/** What `save_id` starts with on an order the migration made (then the `Activity` row it came from). */
const MIGRATION_SAVE_PREFIX = 'migrate-v2:';
/** Who `Orders.saved_by` names when the `Activity` row it came from has nobody. */
const MIGRATION_ACTOR = 'migration';
/** Names for the dry-run tab's columns. */
const PREVIEW_WIDTH = 4;
/** The most blank rows `writeColumnCells_` writes across to join two runs into one call. */
const BLANK_GAP_ROWS = 50;

/**
 * An order the migration will make: an OrderFact (its ID and party come later) plus where it came from.
 * @typedef {OrderFact & { key: string }} PlannedOrder
 */

/**
 * (`skip`, below: IDs of orders already in `Orders`; a row of `Activity` that carries one of them was made by a v2 save after an
 * earlier run was rolled back, and its order is there already: no second one is planned for it.)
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
 * @param {Map<string, { site: string, saveId: string }>} [skip] orders already in `Orders` (ID → its site and save ID):
 *   an `Activity` row is tied to one only when it is on that SAME site (or carries its `save_id`): an `order_id` pasted
 *   onto another site's row ties nothing, and that row's win or order is planned as usual
 * @param {Map<string, Date>} [reopens] filled in: a v2-era win (its order is in `skip`) whose site was moved back
 *   since (by a v17 save after a rollback): that existing order → when it ended. It is put right, never made again.
 * @returns {PlannedOrder[]} in order of day, then site
 */
function migrationOrders_(rows, moves, now, skip = new Map(), reopens = new Map()) {
  const st = summaryStages_();
  const owned = (/** @type {MonthMove} */ m) => {
    const have = m.orderId ? skip.get(m.orderId) : undefined;
    return !!have && (have.site === m.site || (!!m.saveId && m.saveId === have.saveId));
  };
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
    if (owned(win)) { // a v2 save's own order: never made again, but put right if its site was moved back since
      if (endedAt) reopens.set(/** @type {string} */ (win.orderId), endedAt);
      return;
    }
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
      if (!m.value || owned(m)) continue;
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
      // A move to Won while a win is still open (the stage was changed by hand in between): the open win ends here,
      // as `reopened`, and this move starts the next one (v17 counted both: the earlier month, and this one).
      if (win) finish(win, m.when);
      open.set(m.site, m);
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
 * Per salesman per period: won Rs. (repeat orders included) and wins, by the v17 rules (`orders` null) or from
 * the given orders, with the code the pages run.
 * @param {Array<Object<string, any>>} rows
 * @param {MonthMove[]} moves
 * @param {OrderFact[] | null} orders
 * @param {Array<{ label: string, period: SummaryPeriod }>} periods
 * @returns {Map<string, { rs: number, n: number }>} `label|rep` → totals
 */
function wonByPeriod_(rows, moves, orders, periods) {
  const reps = [...new Set(rows.map((r) => tidyCode_(r.rep)).filter(Boolean).concat((orders || []).map((o) => o.rep)))].sort();
  /** @type {Map<string, { rs: number, n: number }>} */
  const totals = new Map();
  for (const { label, period } of periods) {
    const facts = summaryFacts_(rows, moves, period, orders);
    for (const rep of reps) {
      const n = summaryNumbers_(facts, new Set([rep]));
      if (n.wonRs || n.won) totals.set(`${label}|${rep}`, { rs: n.wonRs, n: n.won });
    }
  }
  return totals;
}

/**
 * @param {MonthMove[]} moves
 * @returns {number} the time of the earliest move, 0 if none
 */
function firstMoveAt_(moves) {
  return moves.reduce((low, m) => (!low || m.when.getTime() < low ? m.when.getTime() : low), 0);
}

/**
 * Every month from the first move to now, as the summaries' periods (the current month running).
 * @param {MonthMove[]} moves
 * @param {Date} now
 * @returns {Array<{ label: string, period: SummaryPeriod }>}
 */
function monthPeriods_(moves, now) {
  const thisMonth = currentMonthKey_(now);
  const first = firstMoveAt_(moves);
  /** @type {Array<{ label: string, period: SummaryPeriod }>} */
  const out = [];
  for (let month = first ? dayKey_(new Date(first)).slice(0, 7) : thisMonth; month <= thisMonth; month = nextMonthKey_(month)) {
    out.push({ label: month, period: /** @type {SummaryPeriod} */ ({ key: month === thisMonth ? 'this-month' : 'last-month',
      running: month === thisMonth, start: dayStart_(`${month}-01`).getTime(), end: dayStart_(`${nextMonthKey_(month)}-01`).getTime(),
      month, title: month, name: month, days: '', today: dayKey_(now) }) });
  }
  return out;
}

/**
 * Every week (Saturday to Friday, owner S9-4) from the first move to now.
 * @param {MonthMove[]} moves
 * @param {Date} now
 * @returns {Array<{ label: string, period: SummaryPeriod }>}
 */
function weekPeriods_(moves, now) {
  const today = dayKey_(now);
  const thisSaturday = addDays_(today, -((weekdayOf_(today) + 1) % 7));
  const first = firstMoveAt_(moves);
  const firstDay = first ? dayKey_(new Date(first)) : today;
  /** @type {Array<{ label: string, period: SummaryPeriod }>} */
  const out = [];
  for (let from = addDays_(firstDay, -((weekdayOf_(firstDay) + 1) % 7)); from <= thisSaturday; from = addDays_(from, 7)) {
    const running = from === thisSaturday;
    out.push({ label: from, period: /** @type {SummaryPeriod} */ ({ key: running ? 'this-week' : 'last-week', running,
      start: dayStart_(from).getTime(), end: dayStart_(addDays_(from, 7)).getTime(), month: '', title: from, name: from, days: '', today }) });
  }
  return out;
}

/**
 * Per salesman per month: won Rs. and wins (the gate's figures).
 * @param {Array<Object<string, any>>} rows
 * @param {MonthMove[]} moves
 * @param {OrderFact[] | null} orders
 * @param {Date} now
 */
function monthlyWon_(rows, moves, orders, now) {
  return wonByPeriod_(rows, moves, orders, monthPeriods_(moves, now));
}

/**
 * The `Activity` rows of the whole tab as moves, **in sheet order**, as v17's own read gives them to the summaries
 * (the figures the gate compares are the ones the pages showed; no sort by time).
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
    moves.push({ ...moveOf_((name) => r[name], when), orderId: text_(r.order_id), partyId: text_(r.party_id) });
  }
  return moves;
}

/**
 * Sites' push counts by the v17 rows (spec 017 §3.2): how many `snooze` rows, or `update` rows with no note, in a
 * row at the bottom of an open site's own rows. A `contact` or `details` row (not a push, not progress) and the
 * admin's rows are passed over; anything else ends the count. A closed site has none.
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
      if (m.by === ADMIN_ACTOR || m.action === 'contact' || m.action === 'details') continue;
      if (m.action === 'snooze' || (m.action === 'update' && !m.note)) n++;
      else break;
    }
    if (n > 0) counts.set(id, n);
  }
  return counts;
}

/**
 * `Parties` as the sites say it is: its rows, plus the customers that `Sites` already names (a `party_id`) but whose
 * row has not been written (a run cut off between the two writes): they are looked up like any other, so a re-run
 * joins their sites' neighbours to them instead of making a second customer for the same number. Nothing is written.
 * @param {Tab | null} parties
 * @param {Tab} sites
 * @param {Date} now
 * @returns {Tab | null} `parties` itself when nothing is missing
 */
function withMissingParties_(parties, sites, now) {
  const have = new Set((parties ? parties.rows : []).map((r) => text_(r.party_id)));
  /** @type {Map<string, PartySite[]>} */
  const members = new Map();
  for (const r of sites.rows) {
    const id = text_(r.party_id);
    if (id && !have.has(id)) members.set(id, (members.get(id) || []).concat([partySiteOf_(r)]));
  }
  if (!members.size) return parties;
  const virtual = [...members.entries()].sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, group]) => ({ ...partyValues_(id, draftOfGroup_(group, false), now), _row: 0 }));
  return /** @type {Tab} */ ({ ...(parties || { sheet: null, columns: {} }), rows: (parties ? parties.rows : []).concat(virtual) });
}

/**
 * Gives every site with no customer one (a new party, or the salesman's party that has its number), in one write
 * of `Sites.party_id`, then writes the row of each customer `Sites` names that `Parties` lacks (so a cut-off run
 * is finished first). `rep`: only that salesman's sites (Hand over customers); null: every site (the migration).
 * Safe to run again after a cut-off.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Date} now
 * @param {string | null} rep
 * @returns {{ made: number, linked: number, joined: number }}
 */
function linkBlankSites_(diary, now, rep) {
  let sites = readTab_(diary, DIARY_TABS.sites);
  let parties = readTab_(diary, DIARY_TABS.parties);
  const effective = withMissingParties_(parties, sites, now);
  const blank = sites.rows.filter((r) => !text_(r.party_id) && (!rep || tidyCode_(r.rep) === rep));
  const grouped = groupIntoParties_(blank.map(partySiteOf_));
  /** @type {PartyDraft[]} */
  const fresh = [];
  /** @type {Array<{ draft: PartyDraft, partyId: string }>} */
  const joins = [];
  for (const d of grouped.drafts) {
    const hit = effective ? d.sites.map((x) => partyWithPhone_(/** @type {Tab} */ (effective), d.rep, x.phone)).find(Boolean) : null;
    if (hit) joins.push({ draft: d, partyId: hit.id });
    else fresh.push(d);
  }
  const ids = fresh.length ? nextIds_('P', parties, 'party_id', fresh.length) : [];
  if (fresh.length || joins.length) {
    /** @type {Map<number, any>} */
    const cells = new Map();
    fresh.forEach((d, i) => d.sites.forEach((x) => cells.set(x.row, ids[i])));
    for (const j of joins) j.draft.sites.forEach((x) => cells.set(x.row, j.partyId));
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
  }
  return { made: made.length, linked: blank.length, joined: joins.length };
}

/**
 * What the migration would do now, worked out from the sheet and written nowhere.
 * `fresh`: customers to make; `joins`: groups of sites that join a customer already in `Parties` (a re-run with
 * sites added since, S17-9); `noWin`: Won sites with no move to Won in `Activity` (they get no order, v17 counted
 * no Rs. for them either); `differentNames`: groups joined by one number whose sites carry different names.
 * After a rollback: `reopens`: v2-era orders whose site was moved back since (set to `reopened`, only if still `ok`);
 * `touched`: migration-made orders a v2 save worked on (an `Activity` row names them, or a hand-over moved their
 * customer): left exactly as they are and counted as they are, so a difference they cause is found and refuses;
 * `notes`: each difference in plain words with the sites / orders and the likely cause.
 * @typedef {{
 *   rows: Array<Object<string, any>>, moves: MonthMove[], grouped: ReturnType<typeof groupIntoParties_>, blank: number,
 *   fresh: PartyDraft[], joins: Array<{ draft: PartyDraft, partyId: string }>, noWin: string[],
 *   differentNames: Array<{ rep: string, ids: string[], phones: string[] }>,
 *   orders: PlannedOrder[], pushCounts: Map<string, number>,
 *   before: Map<string, { rs: number, n: number }>, after: Map<string, { rs: number, n: number }>, differences: string[],
 *   weekBefore: Map<string, { rs: number, n: number }>, weekAfter: Map<string, { rs: number, n: number }>, weekDifferences: string[],
 *   strays: string[],
 *   reopens: Map<string, Date>, touched: Set<string>, notes: string[],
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
  const partiesSheet = diary.getSheetByName(DIARY_TABS.parties);
  const partiesRead = partiesSheet && partiesSheet.getLastRow() >= 1 ? readTab_(diary, DIARY_TABS.parties) : null;
  const parties = withMissingParties_(partiesRead, sites, now);
  const blank = sites.rows.filter((r) => !text_(r.party_id));
  const grouped = groupIntoParties_(blank.map(partySiteOf_));
  /** @type {PartyDraft[]} */
  const fresh = [];
  /** @type {Array<{ draft: PartyDraft, partyId: string }>} */
  const joins = [];
  for (const d of grouped.drafts) {
    const hit = parties ? d.sites.map((s) => partyWithPhone_(/** @type {Tab} */ (parties), d.rep, s.phone)).find(Boolean) : null;
    if (hit) joins.push({ draft: d, partyId: hit.id });
    else fresh.push(d);
  }
  const ordersSheet = diary.getSheetByName(DIARY_TABS.orders);
  const existing = ordersSheet && ordersSheet.getLastRow() >= 1 ? readTab_(diary, DIARY_TABS.orders).rows : [];
  const reopens = new Map();
  const skip = new Map(existing.filter((r) => text_(r.order_id)).map((r) => [text_(r.order_id), { site: text_(r.site_id), saveId: text_(r.save_id) }]));
  const planned = migrationOrders_(sites.rows, moves, now, skip, reopens);
  // The orders v2 saves made (not the migration's own, which `planned` replaces) count in the figures after, as in the
  // sheet: one whose site was moved back since the rollback as `reopened`.
  const made = existing.filter((r) => text_(r.order_id) && text_(r.save_id).startsWith(MIGRATION_SAVE_PREFIX));
  const v2Era = existing.filter((r) => text_(r.order_id) && !text_(r.save_id).startsWith(MIGRATION_SAVE_PREFIX)).map(orderFactOf_).map((o) => {
    const at = reopens.get(o.id);
    return at && o.status === 'ok' ? { ...o, status: 'reopened', cancelledAt: at.getTime() } : o;
  });
  // A migration-made order a v2 save worked on (fixed, cancelled, moved back, its customer handed over) is left as it is.
  const handedOver = new Set(moves.filter((m) => m.action === 'handover' && m.partyId).map((m) => m.partyId));
  const touchedRows = made.filter((r) => moves.some((m) => m.orderId === text_(r.order_id) && (m.site === text_(r.site_id) || (!!m.saveId && m.saveId === text_(r.save_id)))) ||
    (!!text_(r.party_id) && handedOver.has(text_(r.party_id))));
  const touched = new Set(touchedRows.map((r) => text_(r.order_id)));
  const touchedKeys = new Map(touchedRows.map((r) => [text_(r.save_id), orderFactOf_(r)]));
  const orders = planned.map((o) => touchedKeys.get(o.key) ? { ...o, ...touchedKeys.get(o.key), key: o.key } : o);
  const plannedKeys = new Set(planned.map((o) => o.key));
  const asWritten = [...touchedKeys].filter(([key]) => !plannedKeys.has(key)).map(([, f]) => f);
  const afterOrders = /** @type {OrderFact[]} */ (orders).concat(asWritten, v2Era);
  const st = summaryStages_();
  const wonMoved = new Set(moves.filter((m) => (m.action === 'created' || m.action === 'stage_change') && m.to === st.won).map((m) => m.site));
  const noWin = sites.rows.filter((r) => text_(r.stage) === st.won && !wonMoved.has(text_(r.site_id))).map((r) => text_(r.site_id));
  const differentNames = grouped.drafts.filter((d) => new Set(d.sites.map((s) => s.key).filter(Boolean)).size > 1)
    .map((d) => ({ rep: d.rep, ids: d.sites.map((s) => s.id), phones: d.sites.map((s) => maskPhone_(s.phone)) }));
  const before = monthlyWon_(sites.rows, moves, null, now);
  const after = monthlyWon_(sites.rows, moves, afterOrders, now);
  const weeks = weekPeriods_(moves, now);
  const weekBefore = wonByPeriod_(sites.rows, moves, null, weeks);
  const weekAfter = wonByPeriod_(sites.rows, moves, afterOrders, weeks);
  const strays = diary.getSheets().map((s) => s.getName()).filter((n) => /^Copy of /.test(n));
  return { rows: sites.rows, moves, grouped, blank: blank.length, fresh, joins, noWin, differentNames, orders: /** @type {PlannedOrder[]} */ (orders),
    pushCounts: migrationPushCounts_(sites.rows, moves), before, after, differences: wonDifferences_(before, after, 'month'),
    weekBefore, weekAfter, weekDifferences: wonDifferences_(weekBefore, weekAfter, 'week from'), strays,
    reopens, touched, notes: explainDifferences_(before, after, sites.rows, moves, afterOrders) };
}

/**
 * For each month and salesman where the two ways of counting differ: the sites and orders involved and the likely
 * cause, in plain words (the Admin reads this; nothing else decides). Causes: the site was removed; the order was
 * cancelled, fixed or moved back in v2; the site was handed over; the Rs. changed after a rollback.
 * @param {Map<string, { rs: number, n: number }>} before v17 rules
 * @param {Map<string, { rs: number, n: number }>} after the orders
 * @param {Array<Object<string, any>>} rows the `Sites` rows
 * @param {MonthMove[]} moves
 * @param {OrderFact[]} facts the orders as they would stand
 * @returns {string[]}
 */
function explainDifferences_(before, after, rows, moves, facts) {
  const st = summaryStages_();
  /** @type {Map<string, string>} */
  const repOf = new Map(rows.map((r) => [text_(r.site_id), tidyCode_(r.rep)]));
  /** @type {Map<string, Object<string, any>>} */
  const siteOf = new Map(rows.map((r) => [text_(r.site_id), r]));
  const edited = new Set(moves.filter((m) => m.action === 'order_edited' && m.orderId).map((m) => m.orderId));
  /** @type {string[]} */
  const lines = [];
  for (const key of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const a = before.get(key) || { rs: 0, n: 0 };
    const b = after.get(key) || { rs: 0, n: 0 };
    if (a.rs === b.rs && a.n === b.n) continue;
    const [month, rep] = key.split('|');
    lines.push(`${month} ${rep}: Rs. ${a.rs} (${a.n} wins) by the old rows, Rs. ${b.rs} (${b.n} wins) by the orders`);
    const sites = new Set([
      ...moves.filter((m) => (m.action === 'created' || m.action === 'stage_change') && m.to === st.won && dayKey_(m.when).startsWith(month) && repOf.get(m.site) === rep).map((m) => m.site),
      ...facts.filter((f) => f.day.startsWith(month) && (f.rep === rep || repOf.get(f.site) === rep)).map((f) => f.site),
    ]);
    for (const id of [...sites].sort()) {
      const mine = facts.filter((f) => f.site === id && f.day.startsWith(month));
      const row = siteOf.get(id);
      const old = moves.filter((m) => m.site === id && m.value !== null && m.action !== 'order' && dayKey_(m.when).startsWith(month)).pop();
      const oldRs = old && old.value !== null ? old.value : row ? parseRs_(text_(row.value_rs)) : null;
      if (!mine.length) { lines.push(`  site ${id || '(none)'}: a win in the old rows with no order`); continue; }
      for (const f of mine) {
        /** @type {string} */
        let why = 'no cause found: the developer needs to look at it';
        if (!row) why = 'the site was removed from Sites after the order was made';
        else if (f.status === 'cancelled') why = 'the order was cancelled in v2 (the old rows still count the win)';
        else if (f.rep !== repOf.get(id)) why = `the site was handed over: the order credits ${f.rep}, the old rows credit ${repOf.get(id)}`;
        else if (edited.has(f.id)) why = `the order was fixed in v2: it says Rs. ${f.value} now`;
        else if (f.status === 'reopened') why = 'the order was moved back (reopened) in v2';
        else if (oldRs !== null && f.value !== oldRs) why = `Rs. changed after the rollback: the order says ${f.value}, the old rows say ${oldRs}`;
        lines.push(`  site ${id}, order ${f.id}: ${why}`);
      }
    }
  }
  return lines;
}

/**
 * Each period and salesman where the two ways of counting give a different won Rs. or number of wins.
 * @param {Map<string, { rs: number, n: number }>} before
 * @param {Map<string, { rs: number, n: number }>} after
 * @param {string} [unit] "month" or "week from": words before the period in a line
 * @returns {string[]}
 */
function wonDifferences_(before, after, unit = '') {
  /** @type {string[]} */
  const lines = [];
  for (const key of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const a = before.get(key) || { rs: 0, n: 0 };
    const b = after.get(key) || { rs: 0, n: 0 };
    if (a.rs !== b.rs || a.n !== b.n) lines.push(`${unit ? `${unit} ` : ''}${key.replace('|', ' ')}: Rs. ${a.rs} (${a.n}) before, Rs. ${b.rs} (${b.n}) after`);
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
  const gap = () => out.push(['', '', '', '']);
  add('Customers (parties) to create', plan.fresh.length);
  add('Customers already there that new sites join', plan.joins.length);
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
  for (const line of plan.notes) add('  why', line);
  add('Weeks where won Rs. would change (for information; only months decide)', plan.weekDifferences.length);
  for (const line of plan.weekDifferences) add('  different', line);
  if (plan.strays.length) add('Tabs called "Copy of …" are left alone (they are not the backups)', plan.strays.join(', '));
  gap();
  add('Won sites with NO win in Activity: they get NO order (check each)', plan.noWin.length,
    plan.noWin.length ? 'v17 counted no Rs. for these either, so the figures do not change' : '');
  for (const id of plan.noWin) add('  site', id);
  gap();
  add('One number joins sites with DIFFERENT names (check each)', plan.differentNames.length);
  for (const d of plan.differentNames) add('  party of', d.rep, d.ids.join(' '), d.phones.join(' '));
  gap();
  add('Joined by name and a near number (check each)');
  for (const d of drafts.filter((x) => x.near)) {
    add('  party of', d.rep, d.sites.map((s) => s.id).join(' '), d.sites.map((s) => maskPhone_(s.phone)).join(' '));
  }
  gap();
  add('Same name, different numbers: NOT merged (check each)');
  for (const n of notMerged) {
    add('  name stays on several parties of', n.rep, n.parties.map((p) => p.map((s) => s.id).join('+')).join(' | '),
      n.parties.map((p) => maskPhone_(p[0].phone)).join(' '));
  }
  gap();
  add('Won Rs. per salesman per month', 'month and salesman', 'before (Rs., wins)', 'after (Rs., wins)');
  for (const key of [...new Set([...plan.before.keys(), ...plan.after.keys()])].sort()) {
    const a = plan.before.get(key) || { rs: 0, n: 0 };
    const b = plan.after.get(key) || { rs: 0, n: 0 };
    add('  ', key.replace('|', ' '), `${a.rs} (${a.n})`, `${b.rs} (${b.n})`);
  }
  gap();
  add('Won Rs. per salesman per week (Saturday to Friday)', 'week from and salesman', 'before (Rs., wins)', 'after (Rs., wins)');
  for (const key of [...new Set([...plan.weekBefore.keys(), ...plan.weekAfter.keys()])].sort()) {
    const a = plan.weekBefore.get(key) || { rs: 0, n: 0 };
    const b = plan.weekAfter.get(key) || { rs: 0, n: 0 };
    add(a.rs === b.rs && a.n === b.n ? '  ' : '  CHANGES', key.replace('|', ' '), `${a.rs} (${a.n})`, `${b.rs} (${b.n})`);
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
    `Customers to create: ${plan.fresh.length} (from ${plan.blank} sites)${plan.joins.length ? `, ${plan.joins.length} join a customer already there` : ''}`,
    `  joined by name and a near number: ${drafts.filter((d) => d.near).length}`,
    `  same name, different numbers, left apart: ${notMerged.length}`,
    `  one number, different names: ${plan.differentNames.length}`,
    `Orders to make: ${plan.orders.length}`,
    `Won sites with no win in Activity (no order): ${plan.noWin.length}`,
    plan.differences.length
      ? `Won Rs. would CHANGE in ${plan.differences.length} month(s): the migration will not run.\n${plan.notes.join('\n')}`
      : 'Won Rs. and wins per salesman per month: exactly the same before and after.',
    `Weeks where won Rs. would change (for information): ${plan.weekDifferences.length}`,
    '',
    `Every list is in the ${MIGRATION_PREVIEW_TAB} tab.`,
  ];
  return lines.join('\n');
}

/**
 * Makes a copy of a tab under a fixed name, unless the copy is already there (never overwritten). The copy is
 * named the moment it exists, from the sheet `copyTo` returns; a tab called "Copy of …" that is already in the
 * sheet is never taken for the backup (it may be an old copy of something else).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {string} source
 * @param {string} backup
 * @returns {boolean} whether a copy was made now
 */
function backUpTab_(diary, source, backup) {
  if (diary.getSheetByName(backup)) return false;
  const sheet = diary.getSheetByName(source);
  if (!sheet) throw new Error(`The Sales Diary sheet has no '${source}' tab. Run Check setup.`);
  sheet.copyTo(diary).setName(backup);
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
 * Writes one column's cells for the given rows: each run of rows that are next to each other in one call, and two
 * runs with only BLANK cells between them (no value, no formula, whatever the rest of those rows holds) joined into
 * one call, which writes the blank cells back as blank: far fewer calls for hand-overs of scattered sites. A cell
 * that is not blank (a text, a number, a formula) is never written over: the runs on either side of it stay apart.
 * For system columns only (an ID, a count, a code).
 * @param {Tab} tab (readTab_: its sheet and columns)
 * @param {string} header
 * @param {Map<number, any>} values row number → the new value
 */
function writeColumnCells_(tab, header, values) {
  if (!values.size) return;
  const rows = [...values.keys()].sort((a, b) => a - b);
  const column = tab.columns[header] + 1;
  /** @type {Array<{ from: number, to: number }>} */
  const runs = [];
  /** @type {any[][] | null} */
  let fresh = null;
  /** @type {string[][] | null} */
  let formulas = null;
  // Read now, on the span itself, just before anything is written: a cell that is not blank this moment is never bridged.
  const blankAt = (/** @type {number} */ at) => {
    if (!fresh || !formulas) {
      const range = tab.sheet.getRange(rows[0], column, rows[rows.length - 1] - rows[0] + 1, 1);
      fresh = range.getValues();
      formulas = range.getFormulas();
    }
    return isBlank_(fresh[at - rows[0]][0]) && !text_(formulas[at - rows[0]][0]);
  };
  for (const at of rows) {
    const run = runs[runs.length - 1];
    if (run && at === run.to + 1) run.to = at;
    else if (run && at - run.to <= BLANK_GAP_ROWS + 1 && Array.from({ length: at - run.to - 1 }, (_, i) => run.to + 1 + i).every(blankAt)) run.to = at;
    else runs.push({ from: at, to: at });
  }
  for (const run of runs) {
    const cells = [];
    for (let at = run.from; at <= run.to; at++) cells.push([values.has(at) ? values.get(at) : '']);
    tab.sheet.getRange(run.from, column, cells.length, 1).setValues(cells);
  }
}

/**
 * Brings the `Orders` rows an earlier (cut-off) run made in line with the plan as it is now: a Rs., Cash / Credit,
 * status, salesman, region or day that a v17 save changed meanwhile is put right, and a row the plan no longer
 * has (its site is gone, its win undone) is voided (status `cancelled`, with a note), so it counts nowhere.
 * @param {Tab} orders
 * A v2-era order (`reopens`: its site was moved back by a v17 save after a rollback) still `ok` is set to `reopened`
 * at that moment; one already `reopened` or `cancelled` is left as it is.
 * @param {PlannedOrder[]} planned
 * @param {Date} now
 * @param {Map<string, Date>} [reopens]
 * @param {Set<string>} [touched] order IDs a v2 save worked on: never put in line (their status, Rs., terms and salesman stay)
 * @returns {{ reconciled: number, voided: number }}
 */
function reconcileOrders_(orders, planned, now, reopens = new Map(), touched = new Set()) {
  const byKey = new Map(planned.map((o) => [o.key, o]));
  let reconciled = 0;
  let voided = 0;
  for (const row of orders.rows) {
    const at = reopens.get(text_(row.order_id));
    if (at && orderFactOf_(row).status === 'ok') {
      writeRowPatch_(orders, row, textify_({ status: 'reopened', cancelled_at: at, updated_at: now }));
      reconciled++;
      continue;
    }
    const key = text_(row.save_id);
    if (!key.startsWith(MIGRATION_SAVE_PREFIX) || touched.has(text_(row.order_id))) continue;
    const have = orderFactOf_(row);
    const want = byKey.get(key);
    /** @type {Object<string, any>} */
    const cells = {};
    if (!want) {
      if (have.status === 'cancelled') continue;
      Object.assign(cells, { status: 'cancelled', cancelled_at: now, note: 'Not in the migration plan any more' });
      voided++;
    } else {
      if (have.value !== want.value) cells.value_rs = want.value;
      if (have.terms !== want.terms) cells.payment_terms = want.terms;
      if (have.status !== want.status) cells.status = want.status;
      if (have.cancelledAt !== want.cancelledAt) cells.cancelled_at = want.cancelledAt === null ? '' : new Date(want.cancelledAt);
      if (have.rep !== want.rep) cells.rep = want.rep;
      if (have.region !== want.region) cells.region = want.region;
      if (have.day !== want.day) cells.order_date = dayStart_(want.day);
      if (!Object.keys(cells).length) continue;
      reconciled++;
    }
    cells.updated_at = now;
    writeRowPatch_(orders, row, textify_(cells));
  }
  return { reconciled, voided };
}

/**
 * @typedef {{
 *   ok: true, already: boolean, parties: number, linked: number, joined: number, orders: number, reconciled: number,
 *   voided: number, pushCounts: number, backups: string[],
 * }} MigrationDone
 */

/**
 * Does the migration, the whole of it, inside the script lock. It plans again from the sheet as it is now and
 * checks the figures again before writing anything. Safe to run again after a cut-off (see the top of this file)
 * and a clean no-op once it has finished.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Date} [at] the time to work as (tests); by default taken inside the lock
 * @returns {MigrationDone | Failure}
 */
function runMigrationV2_(diary, at) {
  return withScriptLock_(() => {
    const now = at || new Date();
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty(SCHEMA_KEY) === SCHEMA_V2) {
      return { ok: true, already: true, parties: 0, linked: 0, joined: 0, orders: 0, reconciled: 0, voided: 0, pushCounts: 0, backups: [] };
    }
    // The plan first, from the sheet as it is: a difference stops everything before anything is written.
    const plan = planMigration_(diary, now);
    if (plan.differences.length) {
      return fail_(`Won Rs. would change in ${plan.differences.length} month(s), so nothing was migrated (nothing was written):\n${plan.differences.join('\n')}\n${plan.notes.join('\n')}\nThe developer has to look at these before the move can go ahead (the preview lists them too).`);
    }
    /** @type {string[]} */
    const backups = [];
    for (const [source, backup] of Object.entries(MIGRATION_BACKUPS)) if (backUpTab_(diary, source, backup)) backups.push(backup);
    const problems = ensureV2Tabs_(diary);
    if (problems.length) return fail_(problems[0]);

    // Customers: a party_id on every site that has none (one write): a new party, or a party already there that
    // the site's number belongs to (a re-run, S17-9); then a row for each customer `Sites` names that has none.
    const linked = linkBlankSites_(diary, now, null);
    const sites = readTab_(diary, DIARY_TABS.sites);

    // Orders: the ones not made yet, found by the Activity row each one came from; the ones a cut-off run made
    // are brought in line with the plan as it is now (or voided if it has dropped them).
    const orders = readTab_(diary, DIARY_TABS.orders);
    const done = new Set(orders.rows.map((r) => text_(r.save_id)));
    const partyOf = new Map(sites.rows.map((r) => [text_(r.site_id), text_(r.party_id)]));
    const { reconciled, voided } = reconcileOrders_(orders, plan.orders, now, plan.reopens, plan.touched);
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
    const after = monthlyWon_(plan.rows, plan.moves, written, now);
    const differences = wonDifferences_(plan.before, after);
    if (differences.length) {
      return fail_(`Won Rs. differs in ${differences.length} month(s) after the migration, so it was not switched on. Nothing was lost: the old figures still count.\n${differences.join('\n')}\n${explainDifferences_(plan.before, after, plan.rows, plan.moves, written).join('\n')}`);
    }
    props.setProperty(SCHEMA_KEY, SCHEMA_V2);
    return { ok: true, already: false, parties: linked.made, linked: linked.linked, joined: linked.joined, orders: fresh.length, reconciled, voided,
      pushCounts: pushed.size, backups };
  });
}

/**
 * Sales Diary → Preview move to v2 (spec 017 §3.2): works the migration out and writes it to the
 * `Migration_Preview` tab (that tab only: nothing else is changed, no lock is held while the Admin reads), and
 * shows the headline numbers.
 */
function menuPreviewV2() {
  if (!isSignedInSelf_()) {
    throw new Error('Preview move to v2 can only be run by the admin, from the Sales Diary menu.');
  }
  const diary = SpreadsheetApp.getActiveSpreadsheet();
  if (!diary) throw new Error('Open the Sales Diary sheet and use its Sales Diary menu.');
  const ui = SpreadsheetApp.getUi();
  if (PropertiesService.getScriptProperties().getProperty(SCHEMA_KEY) === SCHEMA_V2) {
    ui.alert('Preview move to v2', 'This sheet is already on the new model. Nothing to do.', ui.ButtonSet.OK);
    return;
  }
  const plan = planMigration_(diary, new Date());
  writeMigrationPreview_(diary, migrationPreviewRows_(plan));
  ui.alert(plan.differences.length ? 'Preview move to v2: not ready' : 'Preview move to v2', migrationSummary_(plan), ui.ButtonSet.OK);
}

/**
 * Sales Diary → Move to v2 (spec 017 §3.2): works the plan out again, checks the figures, asks one last Yes / No
 * with the headline numbers, then runs (which plans and checks once more inside the lock).
 */
function menuMigrateV2() {
  if (!isSignedInSelf_()) {
    throw new Error('Move to v2 can only be run by the admin, from the Sales Diary menu.');
  }
  const diary = SpreadsheetApp.getActiveSpreadsheet();
  if (!diary) throw new Error('Open the Sales Diary sheet and use its Sales Diary menu.');
  const ui = SpreadsheetApp.getUi();
  if (PropertiesService.getScriptProperties().getProperty(SCHEMA_KEY) === SCHEMA_V2) {
    ui.alert('Move to v2', 'This sheet is already on the new model. Nothing to do.', ui.ButtonSet.OK);
    return;
  }
  const now = new Date();
  const plan = planMigration_(diary, now);
  if (plan.differences.length) {
    ui.alert('Move to v2: not ready', migrationSummary_(plan), ui.ButtonSet.OK);
    return;
  }
  const answer = ui.alert('Move to v2', `${migrationSummary_(plan)}\n\nMove to the new model now? Copies of Sites and Activity are kept first. Have you read the preview?`, ui.ButtonSet.YES_NO);
  if (answer !== ui.Button.YES) return;
  const done = runMigrationV2_(diary); // its own `now`, taken inside the lock (not the preview's, from before the Yes)
  if (!done.ok) {
    ui.alert('Move to v2', done.message, ui.ButtonSet.OK);
    return;
  }
  ui.alert('Move to v2', done.already ? 'Already done. Nothing changed.' : [
    'Done.',
    `Customers made: ${done.parties}`,
    `Sites linked to a customer: ${done.linked}${done.joined ? ` (${done.joined} joined a customer already there)` : ''}`,
    `Orders made: ${done.orders}${done.reconciled || done.voided ? ` (${done.reconciled} put right, ${done.voided} voided from an earlier try)` : ''}`,
    done.backups.length ? `Copies kept: ${done.backups.join(', ')}` : 'Copies of Sites and Activity were already there and were kept.',
  ].join('\n'), ui.ButtonSet.OK);
}
