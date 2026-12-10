// @ts-check
// Orders (spec 017 M2, ADR-0018): the one place where a win is a row. After the migration `Orders` is the only
// source of won Rs. and won counts (§8.2.5): summaries, the admin's Team tab, the scoreboard and the Daily
// message read it, counted on `order_date`. This file holds: whether the sheet is on v2, an order as the counting
// code reads it (and the rule for which orders count in a period), the order-day rule (S17-12), and the
// saves that write orders: the three v17 shapes (a new site at Won, a move to / from Won, + New order on a Won
// site), kept working after the migration, and the new order core (add, fix, cancel) the pages will call in M3 / M4.
//
// Every typed or picked text written goes through textify_ / asText_; an existing row gets only its changed
// cells (writeRowPatch_). Everything here runs inside the script lock, inside oncePerSave_.

/** The stage that is a win (the glossary's Won (Order)). */
const WON_STAGE = 'Won (Order)';

/**
 * Is the sheet on the v2 model? The migration sets the schema property as its very last step, so a
 * half-migrated sheet (tabs and columns there, rows not) still runs on the v17 rules. Both tabs must be there.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 */
function schemaV2_(diary) {
  return PropertiesService.getScriptProperties().getProperty(SCHEMA_KEY) === SCHEMA_V2 &&
    !!diary.getSheetByName(DIARY_TABS.orders) && !!diary.getSheetByName(DIARY_TABS.parties);
}

/**
 * An `Orders` row as the counting code reads it. `day` is the order day (yyyy-MM-dd, Pakistan); `value` 0 when blank.
 * @typedef {{
 *   id: string, party: string, site: string, rep: string, region: string, day: string, value: number, terms: string,
 *   products: string, note: string, source: string, status: string, createdAt: number, cancelledAt: number | null,
 *   savedBy: string, saveId?: string, row: number, partyName?: string,
 * }} OrderFact
 */

/**
 * A day cell as yyyy-MM-dd: a date at midnight in Pakistan, or text already in that form.
 * @param {any} cell
 */
function orderDayOf_(cell) {
  if (isDate_(cell)) return dayText_(cell);
  const text = text_(cell);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return addDays_(text, 0) === text ? text : '';
  // A day typed by hand: day first (Pakistan), 1 to 4 digit parts: 7/12/2026, 07-12-2026, 7.12.2026; or 2026/12/7.
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  const ymd = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/.exec(text);
  const [y, m, d] = dmy ? [dmy[3], dmy[2], dmy[1]] : ymd ? [ymd[1], ymd[2], ymd[3]] : ['', '', ''];
  if (!y) return '';
  const key = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return addDays_(key, 0) === key ? key : '';
}

/**
 * @param {Object<string, any>} r an `Orders` row (readTab_)
 * @returns {OrderFact}
 */
function orderFactOf_(r) {
  const value = parseRs_(typeof r.value_rs === 'number' ? r.value_rs : text_(r.value_rs));
  const ms = (/** @type {any} */ d) => (isDate_(d) && !isNaN(d.getTime()) ? d.getTime() : null);
  return {
    id: text_(r.order_id), party: text_(r.party_id), site: text_(r.site_id), rep: tidyCode_(r.rep), region: text_(r.region),
    day: orderDayOf_(r.order_date), value: value !== null && value > 0 ? value : 0, terms: text_(r.payment_terms),
    products: text_(r.products), note: text_(r.note), source: looseText_(r.source), status: looseText_(r.status) || 'ok',
    createdAt: ms(r.created_at) || 0, cancelledAt: ms(r.cancelled_at), savedBy: actorOf_(r.saved_by), saveId: text_(r.save_id), row: /** @type {number} */ (r._row),
  };
}

/**
 * Does an order count in a period (spec 017 §8.2.4, refined)? Its day is in the period; and it is `ok`, or
 * `reopened` (its Won site was moved back) and the period had already ended when that happened, so a
 * finished month never changes after it is shared (S9-14). A `cancelled` order counts nowhere.
 * @param {OrderFact} o
 * @param {string} startKey first day, yyyy-MM-dd
 * @param {string} endKey the day after the last day
 * @param {number} endMs when the period ends (the next period's first ms)
 */
function orderCounts_(o, startKey, endKey, endMs) {
  if (!o.day || o.day < startKey || o.day >= endKey) return false;
  if (o.status === 'ok') return true;
  return o.status === 'reopened' && o.cancelledAt !== null && o.cancelledAt >= endMs;
}

/**
 * Every order, for counting: `null` while the sheet is still on v17 (then the old rules count). Names of
 * orders with no site come from `Parties`, read only when there is such an order.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @returns {OrderFact[] | null}
 */
function orderFacts_(diary) {
  return schemaV2_(diary) ? readOrderFacts_(diary) : null;
}

/**
 * Every order in `Orders`, whatever the schema flag says (the migration's own check reads it before the flag is set).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Tab} [ordersTab] the tabs when the caller has read them already (once per call)
 * @param {Tab} [partiesTab]
 * @returns {OrderFact[]}
 */
function readOrderFacts_(diary, ordersTab, partiesTab) {
  const facts = (ordersTab || readTab_(diary, DIARY_TABS.orders)).rows.map(orderFactOf_).filter((o) => o.id);
  if (facts.some((o) => !o.site && o.party)) {
    /** @type {Map<string, string>} */
    const names = new Map();
    for (const p of (partiesTab || readTab_(diary, DIARY_TABS.parties)).rows) names.set(text_(p.party_id), text_(p.party_name));
    for (const o of facts) o.partyName = names.get(o.party) || '';
  }
  return facts;
}

/**
 * A new order's day (owner S17-12): Today (also when none is sent), Yesterday, or a day up to ORDER_DAYS_BACK
 * days back as yyyy-MM-dd; never a day in the future. The server decides "today" in Pakistan time.
 * @param {any} raw
 * @param {string} todayKey
 * @returns {{ ok: true, day: string } | Failure}
 */
function checkOrderDay_(raw, todayKey) {
  if (raw === undefined || raw === null || raw === '' || raw === 'today') return { ok: true, day: todayKey };
  if (raw === 'yesterday') return { ok: true, day: addDays_(todayKey, -1) };
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw) && addDays_(raw, 0) === raw &&
      raw <= todayKey && raw >= addDays_(todayKey, -ORDER_DAYS_BACK)) {
    return { ok: true, day: raw };
  }
  return fail_(`Pick today, yesterday or a day in the last ${ORDER_DAYS_BACK} days.`);
}

/**
 * The bottom of `Orders` (the rows a save needs to see a save of its own that landed, and the highest IDs).
 * Never the whole tab (spec 017 §8.2.1).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {number} [limit] how many bottom rows to read (0: only the sheet and its columns, for a narrow `save_id` lookup)
 * @returns {Tab}
 */
function readOrdersTail_(diary, limit = ORDERS_TAIL_ROWS) {
  const tabName = DIARY_TABS.orders;
  const sheet = diary.getSheetByName(tabName);
  if (!sheet) throw new Error(`The Sales Diary sheet has no '${tabName}' tab. Run Check setup.`);
  const width = Math.max(sheet.getLastColumn(), 1);
  const found = findColumns_(sheet.getRange(1, 1, 1, width).getValues(), DIARY_HEADERS[tabName], tabName);
  if (!found.ok) throw new Error(found.message);
  const last = sheet.getLastRow();
  const top = Math.max(2, last - limit + 1);
  /** @type {Array<Object<string, any>>} */
  const rows = [];
  if (last >= 2 && limit > 0) {
    sheet.getRange(top, 1, last - top + 1, width).getValues().forEach((line, i) => {
      if (line.every(isBlank_)) return;
      /** @type {Object<string, any>} */
      const row = { _row: top + i };
      for (const [name, index] of Object.entries(found.columns)) row[name] = line[index];
      rows.push(row);
    });
  }
  return { sheet, columns: found.columns, rows };
}
/**
 * An order a save already wrote (its one-time ID is in `Orders.save_id`): a narrow read of that one column, then
 * the matching row (the tab is never read whole).
 * @param {Tab} orders (readOrdersTail_: its sheet and columns)
 * @param {string} who the saver's key
 * @param {string} saveId
 * @returns {Object<string, any> | null}
 */
function orderSaved_(orders, who, saveId) {
  const sheet = orders.sheet;
  const last = sheet.getLastRow();
  if (!saveId || last < 2) return null;
  const ids = sheet.getRange(2, orders.columns.save_id + 1, last - 1, 1).getValues();
  const width = Math.max(sheet.getLastColumn(), 1);
  for (let i = 0; i < ids.length; i++) {
    if (text_(ids[i][0]) !== saveId) continue;
    const line = sheet.getRange(i + 2, 1, 1, width).getValues()[0];
    /** @type {Object<string, any>} */
    const row = { _row: i + 2 };
    for (const [name, index] of Object.entries(orders.columns)) row[name] = line[index];
    if (actorOf_(row.saved_by) === who) return row;
  }
  return null;
}
/**
 * The rows of `Orders` whose `column` holds `value`, anywhere in the tab: a narrow read of that one column, then
 * only the matching rows (the tab is never read whole). With `only`, the rows carry just those columns (and
 * `column`), each read narrow too, with no row read whole: for a caller that needs one or two cells.
 * @param {Tab} orders (readOrdersTail_: its sheet and columns)
 * @param {string} column
 * @param {string} value
 * @param {string[]} [only] the other columns the caller reads
 * @returns {Array<Object<string, any>>}
 */
function ordersWhere_(orders, column, value, only) {
  const sheet = orders.sheet;
  const last = sheet.getLastRow();
  if (!value || last < 2) return [];
  const cells = sheet.getRange(2, orders.columns[column] + 1, last - 1, 1).getValues();
  const hits = [];
  for (let i = 0; i < cells.length; i++) if (text_(cells[i][0]) === value) hits.push(i);
  if (!hits.length) return [];
  /** @type {Array<Object<string, any>>} */
  const out = hits.map((i) => ({ _row: i + 2, [column]: cells[i][0] }));
  if (only) {
    for (const name of only) {
      if (name === column) continue;
      const rest = sheet.getRange(2, orders.columns[name] + 1, last - 1, 1).getValues();
      hits.forEach((i, n) => { out[n][name] = rest[i][0]; });
    }
    return out;
  }
  const width = Math.max(sheet.getLastColumn(), 1);
  hits.forEach((i, n) => {
    const line = sheet.getRange(i + 2, 1, 1, width).getValues()[0];
    for (const [name, index] of Object.entries(orders.columns)) out[n][name] = line[index];
  });
  return out;
}

/**
 * The still-`ok` pipeline / direct orders of a site: its open wins. A move to Won ends any (they become
 * `reopened`, the migration's rule), so a site never has two at once, however its stage was changed in between.
 * @param {Array<Object<string, any>>} rows the site's orders
 * @returns {Array<Object<string, any>>}
 */
function openWinsOf_(rows) {
  return rows.filter((r) => looseText_(r.status || 'ok') === 'ok' && ['pipeline', 'direct'].includes(looseText_(r.source)));
}

/** How many rows from the bottom of `Orders` a save looks at (a few hours of orders; the tab grows ~150 a month). */
const ORDERS_TAIL_ROWS = 200;

/**
 * An order's values for its `Orders` row (before textify_).
 * @param {{ id: string, party: string, site: string, rep: string, region: string, day: string, value: number,
 *   terms: string, products: string, note: string, source: string, now: Date, saveId: string, savedBy: string }} o
 * @returns {Object<string, any>}
 */
function orderValues_(o) {
  return {
    order_id: o.id, party_id: o.party, site_id: o.site, rep: o.rep, region: o.region, order_date: dayStart_(o.day),
    value_rs: o.value, payment_terms: o.terms, products: o.products, note: o.note, source: o.source, status: 'ok',
    created_at: o.now, updated_at: o.now, cancelled_at: '', save_id: o.saveId, saved_by: o.savedBy,
  };
}

/**
 * The next IDs of one kind in `P` / `O` (allocateIds_: a counter in Script Properties, guarded by the IDs
 * the caller holds).
 * @param {string} prefix 'P' or 'O'
 * @param {Tab} tab the tab the IDs are for (rows read, or its bottom)
 * @param {string} idColumn
 * @param {number} count
 * @returns {string[]}
 */
function nextIds_(prefix, tab, idColumn, count) {
  return allocateIds_([{ prefix, digits: 6, count, nearby: tab.rows.map((r) => r[idColumn]),
    seed: () => columnValues_(tab.sheet, tab.columns[idColumn]) }])[0];
}

/**
 * A party for a site's details (§8.2.6): the salesman's party that has this number (as main or earlier
 * contact), else a new one. Nothing is written here.
 * @param {Tab} parties
 * @param {{ rep: string, region: string }} who
 * @param {{ name: string, buyerType: string, contactName: string, phone: string, area: string }} fields
 * @param {Date} now
 * @returns {{ id: string, values: Object<string, any> | null }} `values`: the new party's row, or null for an existing one
 */
function partyFor_(parties, who, fields, now) {
  const hit = partyWithPhone_(parties, who.rep, fields.phone);
  if (hit) return { id: hit.id, values: null };
  const [id] = nextIds_('P', parties, 'party_id', 1);
  return { id, values: partyValues_(id, draftOfNewSite_(who, fields, now), now) };
}

/**
 * Writes a new party's row (textified; the phone column plain text).
 * @param {Tab} parties
 * @param {Object<string, any>} values
 */
function appendParty_(parties, values) {
  appendRows_(parties.sheet, [rowFor_(parties.columns, textify_(values))], [parties.columns.contact_phone]);
}

/**
 * A `party_created` row for `Activity`.
 * @param {Tab} activity
 * @param {string} id
 * @param {Date} now
 * @param {string} by an actor, already as text
 * @param {string} siteId
 * @param {Object<string, any>} party the party's values
 * @param {string} saveId
 */
function partyCreatedRow_(activity, id, now, by, siteId, party, saveId) {
  return rowFor_(activity.columns, textify_({
    activity_id: id, timestamp: now, rep: by, site_id: siteId, action: 'party_created', party_id: party.party_id,
    note: party.party_name, save_id: saveId,
  }));
}

/**
 * What a v17-shaped save adds on the v2 sheet: the site's party, an order, extra `Activity` rows. Made before the
 * gate (every read and every ID, P and O too, is done in it); nothing is written until the save has made its pending
 * entry. Then, in this order: `writeFirst` (a new party's row; a lone site's number moving its customer's main
 * number: idempotent), the site, `writeLast` (the order), and **the `Activity` rows last**: they are the marker, so
 * "marker found" means everything landed, and a pending entry with no marker means "Not sure" (M1 fix round 4:
 * nothing is guessed, nothing is completed). Any throw after `gate.begin` leaves the entry (M1 fix round 5).
 * `siteCells`: cells to add to the site's row; `activity`: columns for the main `Activity` row; `extra`: how many
 * more `Activity` rows (party_created, order_edited) it writes.
 * @typedef {{
 *   ok: true, siteCells: Object<string, any>, activity: Object<string, any>, extra: number, party?: any,
 *   extraRows: (ids: string[], by: string, siteId: string) => any[][], writeFirst: (siteId: string) => void,
 *   writeLast: (siteId: string) => void, order?: Object<string, any> | null,
 * }} V2Plan
 */

/**
 * An `order_edited` row for `Activity` (S17-10: every change of an order's Rs. or Cash / Credit, whatever the path).
 * @param {Tab} activity
 * @param {string} id
 * @param {Date} now
 * @param {string} by an actor, already as text
 * @param {string} siteId
 * @param {string} partyId
 * @param {string} orderId
 * @param {string} note old → new
 * @param {string} saveId
 */
function orderEditedRow_(activity, id, now, by, siteId, partyId, orderId, note, saveId) {
  return rowFor_(activity.columns, textify_({
    activity_id: id, timestamp: now, rep: by, site_id: siteId, action: 'order_edited', note, save_id: saveId, party_id: partyId, order_id: orderId,
  }));
}

/**
 * The plan of a new site saved on the v2 sheet: its party (found by number or made), and, for a site added
 * straight at Won, its `direct` order.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {{ rep: string, region: string }} salesman
 * @param {NewSite} site the site as checked
 * @param {Tab} activity
 * @param {Date} now
 * @param {string} saveId
 * @param {any} [pick] spec 017 M3: what the page sent: `partyId` (one of his parties) or `partyName` (a new party's name,
 *   when it is not the site's)
 * @param {Tab} [sites] `Sites` as the save already read it (one read per tab per save)
 * @returns {V2Plan | Failure}
 */
function v2PlanNewSite_(diary, salesman, site, activity, now, saveId, pick, sites) {
  const parties = readTab_(diary, DIARY_TABS.parties);
  const wanted = pick && typeof pick.partyId === 'string' ? realPartyId_(pick.partyId, activity, salesman.rep, [sites || readTab_(diary, DIARY_TABS.sites)], diary) : '';
  const partyName = pick && typeof pick.partyName === 'string' ? tidyText_(pick.partyName, LIMITS.siteName) : '';
  if (wanted && !parties.rows.some((r) => text_(r.party_id) === wanted && tidyCode_(r.rep) === salesman.rep)) return fail_(NOT_YOUR_PARTY_MESSAGE);
  const party = wanted ? { id: wanted, values: null } : partyFor_(parties, salesman, { ...site, name: partyName || site.name }, now);
  /** @type {Tab | null} */
  let orders = null;
  /** @type {Object<string, any> | null} */
  let order = null;
  if (site.stage === WON_STAGE) {
    orders = readOrdersTail_(diary);
    const [id] = nextIds_('O', orders, 'order_id', 1);
    order = orderValues_({ id, party: party.id, site: '', rep: salesman.rep, region: salesman.region, day: dayKey_(now),
      value: site.value || 0, terms: site.terms, products: site.products.join(PRODUCTS_SEPARATOR), note: '', source: 'direct',
      now, saveId, savedBy: salesman.rep });
  }
  const hit = party.values ? null : parties.rows.find((r) => text_(r.party_id) === party.id);
  return {
    ok: true, siteCells: { party_id: party.id }, activity: { party_id: party.id, ...(order ? { order_id: order.order_id } : {}) },
    party: party.values ? partyCoreOf_(party.values) : hit ? partyCoreOf_(hit) : undefined,
    extra: party.values ? 1 : 0,
    extraRows: (ids, by, siteId) => (party.values ? [partyCreatedRow_(activity, ids[0], now, by, siteId, party.values, saveId)] : []),
    writeFirst() {
      if (party.values) appendParty_(parties, party.values);
    },
    writeLast(siteId) {
      if (orders && order) {
        order.site_id = siteId;
        appendRows_(orders.sheet, [rowFor_(orders.columns, textify_(order))]);
      }
    },
  };
}

/**
 * The latest order of a site that a move to / from Won made or can be moved back: `ok`, `pipeline` or `direct`.
 * @param {Tab} orders
 * @param {string} siteId
 */
function latestWinOf_(orders, siteId) {
  const mine = orders.rows.filter((r) => text_(r.site_id) === siteId && looseText_(r.status || 'ok') === 'ok' &&
    ['pipeline', 'direct'].includes(looseText_(r.source)));
  return mine.length ? mine[mine.length - 1] : null;
}

/**
 * The party a site with no `party_id` is given on its next save of any kind (§8.2.6): the salesman's party with
 * its number (main or earlier), else a new one. Nothing is written here.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Object<string, any>} row the site's row
 * @param {Date} now
 * @param {string} [phone] the number to look the party up by (the site's own if not given)
 * @returns {{ parties: Tab, id: string, values: Object<string, any> | null }}
 */
function partyForSiteRow_(diary, row, now, phone) {
  const parties = readTab_(diary, DIARY_TABS.parties);
  const current = currentSiteOf_(row);
  const party = partyFor_(parties, { rep: tidyCode_(row.rep), region: text_(row.region) }, {
    name: current.name, buyerType: current.buyerType, contactName: current.contactName, phone: phone === undefined ? current.phone : phone,
    area: current.area,
  }, now);
  return { parties, id: party.id, values: party.values };
}

/**
 * The next `Sites.push_count` cell for a save that changes it (empty to-and-fro pushes since the last real work,
 * S17-3): `{}` when it already holds that number.
 * @param {Object<string, any>} row
 * @param {number} next
 * @returns {Object<string, any>}
 */
function v2PushCell_(row, next) {
  return countOf_(row.push_count) === next ? {} : { push_count: next };
}

/**
 * The plan of a save that only needs the site to have a party (Snooze, Edit details): the v2 hook of those saves
 * (§8.2.6). `null` when the site has one already and nothing else is needed. Edit details that changes the number
 * of the only site of a customer whose main number was the site's old one moves the customer's main number with
 * it (ADR-0018: a one-site customer is that site's number), written first, with the customer's `updated_at`.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Object<string, any>} row
 * @param {Tab} sites the sites as read (for how many sites the customer has)
 * @param {Tab} activity
 * @param {Date} now
 * @param {string} saveId
 * @param {{ was: string, now: string } | null} [phone] the site's number before and after, when it changes
 * @returns {V2Plan | null}
 */
function v2PlanParty_(diary, row, sites, activity, now, saveId, phone = null) {
  const partyId = text_(row.party_id);
  /** @type {{ tab: Tab, row: Object<string, any> } | null} */
  let sync = null;
  if (partyId && phone && phone.was !== phone.now) {
    const parties = readTab_(diary, DIARY_TABS.parties);
    const party = parties.rows.find((r) => text_(r.party_id) === partyId);
    const alone = sites.rows.filter((r) => text_(r.party_id) === partyId).length === 1;
    if (party && alone && phoneText_(party.contact_phone) === phone.was) sync = { tab: parties, row: party };
  }
  if (partyId && !sync) return null;
  const mine = partyId ? null : partyForSiteRow_(diary, row, now, phone ? phone.now : undefined);
  const values = mine ? mine.values : null;
  return {
    ok: true, siteCells: mine ? { party_id: mine.id } : {}, activity: mine ? { party_id: mine.id } : {}, extra: values ? 1 : 0,
    extraRows: (ids, by, siteId) => (values ? [partyCreatedRow_(activity, ids[0], now, by, siteId, values, saveId)] : []),
    writeFirst() {
      if (mine && values) appendParty_(mine.parties, values);
      if (sync && phone) writeRowPatch_(sync.tab, sync.row, textify_({ contact_phone: phone.now, updated_at: now }), ['contact_phone']);
    },
    writeLast() {},
  };
}

/**
 * The plan of an Update saved on the v2 sheet (the v17 shape): the site gets its party if it had none (§8.2.6);
 * a move to Won makes a `pipeline` order; a move from Won to any other stage marks its order `reopened`; a
 * revised Rs. or Cash / Credit on a Won site fixes its order (S17-10) and says so in an `order_edited` row.
 * Spec 017 §8.2.4 (refined).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {string} actor a salesman's code, or ADMIN_ACTOR
 * @param {Object<string, any>} row the site's row as read
 * @param {CurrentSite} before
 * @param {SiteUpdate} update the checked update
 * @param {any} input what the page sent (`orderDay` is optional)
 * @param {Tab} activity
 * @param {Date} now
 * @param {string} saveId
 * @returns {V2Plan | Failure}
 */
function v2PlanUpdate_(diary, actor, row, before, update, input, activity, now, saveId) {
  const rep = tidyCode_(row.rep);
  const region = text_(row.region);
  const stageIn = update.stage === WON_STAGE && before.stage !== WON_STAGE;
  const stageOut = before.stage === WON_STAGE && update.stage !== WON_STAGE;
  const revised = before.stage === WON_STAGE && update.stage === WON_STAGE && !update.contactOnly &&
    (update.value !== before.value || update.terms !== before.terms);
  const day = checkOrderDay_(stageIn && input && typeof input === 'object' ? input.orderDay : undefined, dayKey_(now));
  if (!day.ok) return day;

  let partyId = text_(row.party_id);
  /** @type {Tab | null} */
  let parties = null;
  /** @type {Object<string, any> | null} */
  let newParty = null;
  if (!partyId) {
    const made = partyForSiteRow_(diary, row, now);
    parties = made.parties;
    partyId = made.id;
    newParty = made.values;
  }
  /** @type {Tab | null} */
  let orders = null;
  /** @type {Object<string, any> | null} */
  let order = null;
  /** @type {Object<string, any> | null} */
  let orderCells = null;
  /** @type {Object<string, any> | null} */
  let orderRow = null;
  /** @type {Array<Object<string, any>>} */
  let priors = [];
  let orderId = '';
  let edited = '';
  if (stageIn || stageOut || revised) {
    orders = readTab_(diary, DIARY_TABS.orders);
    if (stageIn) {
      priors = openWinsOf_(orders.rows.filter((o) => text_(o.site_id) === text_(row.site_id)));
      [orderId] = nextIds_('O', orders, 'order_id', 1);
      order = orderValues_({ id: orderId, party: partyId, site: text_(row.site_id), rep, region, day: day.day, value: update.value || 0,
        terms: update.terms, products: input && typeof input.orderProducts === 'string' ? input.orderProducts : text_(row.products),
        note: input && typeof input.orderNote === 'string' ? input.orderNote : '', source: 'pipeline', now, saveId, savedBy: actor });
    } else {
      orderRow = latestWinOf_(orders, text_(row.site_id));
      if (orderRow) {
        orderId = text_(orderRow.order_id);
        orderCells = stageOut ? { status: 'reopened', cancelled_at: now, updated_at: now }
          : { value_rs: update.value || 0, payment_terms: update.terms, updated_at: now };
        if (revised) {
          const was = orderFactOf_(orderRow);
          edited = [update.value !== was.value ? `Rs. ${was.value ? rsDigits_(was.value) : '-'} → ${rsDigits_(update.value || 0)}` : '',
            update.terms !== was.terms ? `${was.terms || '-'} → ${update.terms}` : ''].filter(Boolean).join('; ');
        }
      }
    }
  }
  const tab = orders;
  const partiesTab = parties;
  const editedNote = edited;
  const extra = (newParty ? 1 : 0) + (editedNote ? 1 : 0);
  // push_count (S17-3): a stage change or any real work resets it; an empty same-stage update is one more push, and a bare No answer too (S17-13: work, not progress).
  const moneyChanged = VALUE_STAGES.includes(update.stage) && (update.value !== before.value || update.terms !== before.terms);
  const real = update.stage !== before.stage || !!update.note || !!update.phone ||
    !!update.contact || moneyChanged || !!(input && typeof input === 'object' && ((input.noAnswer === true && NO_ANSWER_RESETS_PUSHES) || input.tag));
  const pushCell = actor === ADMIN_ACTOR || update.contactOnly ? {} : v2PushCell_(row, real ? 0 : countOf_(row.push_count) + 1);
  return {
    ok: true, order,
    siteCells: { ...(text_(row.party_id) ? {} : { party_id: partyId }), ...pushCell },
    activity: { party_id: partyId, ...(orderId ? { order_id: orderId } : {}) },
    extra,
    extraRows: (ids, by, siteId) => {
      /** @type {any[][]} */
      const out = [];
      let i = 0;
      if (newParty) out.push(partyCreatedRow_(activity, ids[i++], now, by, siteId, newParty, saveId));
      if (editedNote) out.push(orderEditedRow_(activity, ids[i++], now, by, siteId, partyId, orderId, editedNote, saveId));
      return out;
    },
    
    writeFirst() {
      if (partiesTab && newParty) appendParty_(partiesTab, newParty);
    },
    writeLast() {
      if (tab) for (const p of priors) writeRowPatch_(tab, p, textify_({ status: 'reopened', cancelled_at: now, updated_at: now }));
      if (tab && order) appendRows_(tab.sheet, [rowFor_(tab.columns, textify_(order))]);
      if (tab && orderRow && orderCells) writeRowPatch_(tab, orderRow, textify_(orderCells));
    },
  };
}

/**
 * The plan of + New order (the v17 shape: Rs. and Cash / Credit on a Won site) on the v2 sheet: a `repeat` order
 * on the site, under its party.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {{ rep: string, region: string }} salesman
 * @param {Object<string, any>} row the site's row
 * @param {{ value: number, terms: string, note: string }} checked
 * @param {Tab} activity
 * @param {Date} now
 * @param {string} saveId
 * @returns {V2Plan}
 */
function v2PlanRepeat_(diary, salesman, row, checked, activity, now, saveId) {
  let partyId = text_(row.party_id);
  /** @type {Tab | null} */
  let parties = null;
  /** @type {Object<string, any> | null} */
  let newParty = null;
  if (!partyId) {
    const made = partyForSiteRow_(diary, row, now);
    parties = made.parties;
    partyId = made.id;
    newParty = made.values;
  }
  const orders = readOrdersTail_(diary);
  const [id] = nextIds_('O', orders, 'order_id', 1);
  const order = orderValues_({ id, party: partyId, site: text_(row.site_id), rep: tidyCode_(row.rep), region: text_(row.region), day: dayKey_(now),
    value: checked.value, terms: checked.terms, products: text_(row.products), note: checked.note, source: 'repeat', now, saveId,
    savedBy: salesman.rep });
  return {
    ok: true,
    siteCells: text_(row.party_id) ? {} : { party_id: partyId },
    activity: { party_id: partyId, order_id: id },
    extra: newParty ? 1 : 0,
    extraRows: (ids, by, siteId) => (newParty ? [partyCreatedRow_(activity, ids[0], now, by, siteId, newParty, saveId)] : []),
    writeFirst() { if (parties && newParty) appendParty_(parties, newParty); },
    writeLast() {
      appendRows_(orders.sheet, [rowFor_(orders.columns, textify_(order))]);
    },
  };
}

// ---- The order core (spec 017 §8.2, owner S17-10 to S17-12): add, fix, cancel ----

/** The actor of a save: his code, or the admin's key. @param {Saver} saver */
function actorOfSaver_(saver) {
  return 'admin' in saver ? ADMIN_ACTOR : saver.rep;
}

const NOT_YOUR_PARTY_MESSAGE = "That customer isn't in your list.";
const NO_ORDER_MESSAGE = "That order isn't in the diary.";

/**
 * An order as a reply carries it (plain values).
 * @param {OrderFact} o
 */
function orderCard_(o) {
  return { id: o.id, party: o.party, site: o.site, rep: o.rep, day: o.day, value: o.value, terms: o.terms, products: o.products,
    note: o.note, source: o.source, status: o.status, sid: o.saveId };
}

/**
 * Checks the fields of an order a page sent (Rs., Cash / Credit, products, note, order day). `partial`: only the
 * ones present (a fix); otherwise Rs. and Cash / Credit are needed.
 * @param {any} input { value, terms, products, note, orderDay }
 * @param {string[]} categories the active product categories
 * @param {string} todayKey
 * @param {boolean} partial
 * @param {string} [oldDay] a fix: the order's own day, which may be sent back unchanged (only a CHANGED day is range-checked)
 * @returns {{ ok: true, value?: number, terms?: string, products?: string[], note?: string, day?: string } | Failure}
 */
function checkOrderFields_(input, categories, todayKey, partial, oldDay) {
  if (!input || typeof input !== 'object') return fail_('Something went wrong. Try again.');
  /** @type {{ ok: true, value?: number, terms?: string, products?: string[], note?: string, day?: string }} */
  const out = { ok: true };
  if (!partial || !isBlank_(input.value)) {
    const value = isBlank_(input.value) ? null : parseRs_(input.value);
    if (value === null || value < 1) return fail_('Type the Rs. of this order.');
    if (value > LIMITS.valueRs) return fail_(`The Rs. value must be at most ${formatRs_(LIMITS.valueRs)}.`);
    out.value = value;
  }
  if (!partial || input.terms !== undefined) {
    if (typeof input.terms !== 'string' || !PAYMENT_TERMS.includes(input.terms)) return fail_('Tap Cash or Credit.');
    out.terms = input.terms;
  }
  if (input.products !== undefined) {
    if (!Array.isArray(input.products) || input.products.some((/** @type {any} */ p) => typeof p !== 'string' || !categories.includes(p))) {
      return fail_('A product is not in the list. Reload and try again.');
    }
    out.products = categories.filter((c) => input.products.includes(c));
  }
  if (!partial || input.note !== undefined) {
    const note = tidyText_(input.note, LIMITS.note);
    if (note === null) return fail_(`The note is too long (${LIMITS.note} letters at most).`);
    out.note = note;
  }
  if (partial && oldDay && input.orderDay === oldDay) {
    out.day = oldDay;
  } else if (!partial || input.orderDay !== undefined) {
    const day = checkOrderDay_(input.orderDay, todayKey);
    if (!day.ok) return day;
    out.day = day.day;
  }
  return out;
}

/**
 * Sets a Won site's `orders` / `orders_rs` display copy (what the v17 cards show) from its `repeat` orders in
 * `Orders` that count (status `ok`). Returns the cells to write, or {} if the numbers are already right.
 * @param {Object<string, any>} siteRow
 * @param {Array<Object<string, any>>} orderRows every row of `Orders` (or at least the site's)
 * @returns {Object<string, any>}
 */
function repeatCopyCells_(siteRow, orderRows) {
  const mine = orderRows.map(orderFactOf_).filter((o) => o.site === text_(siteRow.site_id) && o.source === 'repeat' && o.status === 'ok');
  const count = mine.length;
  const total = mine.reduce((sum, o) => sum + o.value, 0);
  return countOf_(siteRow.orders) === count && countOf_(siteRow.orders_rs) === total ? {} : { orders: count, orders_rs: total };
}

/**
 * Adds an order (S17-12): for a party (his own, required), optionally on one of its sites. On an open site it
 * closes the site at Won (stage_change row; a `pipeline` order); on a Won site it is a `repeat` order; with no
 * site it is a `repeat` order, or `direct` when the party has none yet. The order day is today, yesterday or
 * up to 7 days back (re-checked here, in Pakistan time); `created_at` is when it was saved. Never run twice
 * for one save ID.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Saver} saver
 * @param {any} input { partyId, siteId?, value, terms, products?, note?, orderDay? }
 * @param {Date} now
 * @param {string} saveId
 * @returns {SaveOutcome}
 */
function saveAddOrder_(diary, saver, input, now, saveId) {
  const key = actorOfSaver_(saver);
  const admin = 'admin' in saver;
  return oncePerSave_(key, saveId, fingerprintOf_('', input), 'report', (_redo, gate) => {
    const parties = readTab_(diary, DIARY_TABS.parties);
    const sites = readTab_(diary, DIARY_TABS.sites);
    const lists = readTab_(diary, DIARY_TABS.lists);
    const activity = readActivityTail_(diary, Infinity);
    const orders = readOrdersTail_(diary);
    // (a repeat of a save that made a customer says so again: the page's temporary customer is replaced by it, never left as a ghost)
    const madeParty = (/** @type {Object<string, any> | null} */ order) => {
      const row = order && input && typeof input === 'object' && !isBlank_(input.party) ? parties.rows.find((r) => text_(r.party_id) === text_(order.party_id)) : undefined;
      return row ? { party: partyCoreOf_(row) } : {};
    };
    const saved = savedRows_(activity, key, saveId);
    if (savedRow_(saved, key, saveId)) {
      // The Activity row is written last: found, everything landed.
      const done = orderSaved_(readOrdersTail_(diary), key, saveId || '');
      return { ok: true, order: done ? orderCard_(orderFactOf_(done)) : null, repeat: true, ...madeParty(done) };
    }
    const unsure = unsureReply_(gate, false, () => {
      const at = input && typeof input.siteId === 'string' ? sites.rows.find((x) => text_(x.site_id) === input.siteId) : undefined;
      return at && (admin || tidyCode_(at.rep) === saver.rep) ? repCardOf_(at) : undefined;
    });
    if (unsure) return unsure;
    const doneOrder = orderSaved_(orders, key, saveId || '');
    if (doneOrder) return { ok: true, order: orderCard_(orderFactOf_(doneOrder)), repeat: true, ...madeParty(doneOrder) };
    // Spec 017 M3: an order may come with a NEW customer (`party`: name, buyerType, contactName, phone, area) in the same
    // save: the salesman's party with that number if he has one, else a new one (made here, written first).
    const wantsNew = !admin && !!input && !isBlank_(input.party) && typeof input.party === 'object' && isBlank_(input.partyId);
    /** @type {Object<string, any> | undefined} */
    const askedParty = input && typeof input.partyId === 'string' && !admin ? realPartyId_(input.partyId, activity, key, [sites], diary) : input && input.partyId;
    let partyRow = !wantsNew && typeof askedParty === 'string' ? parties.rows.find((r) => text_(r.party_id) === askedParty) : undefined;
    /** @type {Object<string, any> | null} */
    let newParty = null;
    let newPhone = '';
    if (wantsNew && !('admin' in saver)) {
      const seen = choicesFor_(lists, saver.region);
      const fields = checkSiteFields_({ ...input.party, products: [] }, seen);
      if (!fields.ok) return fields;
      if (!fields.fields.phone) return fail_("Type the customer's number: an order needs one.");
      newPhone = fields.fields.phone;
      const made = partyFor_(parties, saver, fields.fields, now);
      if (made.values) {
        newParty = made.values;
        partyRow = { ...made.values, _row: 0 };
      } else partyRow = parties.rows.find((r) => text_(r.party_id) === made.id);
    }
    if (!partyRow || (!admin && tidyCode_(partyRow.rep) !== saver.rep)) return fail_(NOT_YOUR_PARTY_MESSAGE);
    const partyId = text_(partyRow.party_id);
    const rep = tidyCode_(partyRow.rep);
    const region = text_(partyRow.region);
    const choices = choicesFor_(lists, region);
    const checked = checkOrderFields_(input, choices.categories, dayKey_(now), false);
    if (!checked.ok) return checked;
    const day = /** @type {string} */ (checked.day);
    /** @type {Object<string, any> | null} */
    let siteRow = null;
    if (!isBlank_(input.siteId)) {
      siteRow = findHisRow_(sites, admin ? input.siteId : realSiteId_(input.siteId, activity, key), rep);
      if (!siteRow || (text_(siteRow.party_id) && text_(siteRow.party_id) !== partyId)) return fail_(NOT_YOURS_MESSAGE);
    }
    const before = siteRow ? currentSiteOf_(siteRow) : null;
    const closing = !!siteRow && !!before && before.stage !== WON_STAGE;
    if (closing && before && !before.phone) return fail_(`Add the contact's number to move this site to ${WON_STAGE}.`);
    /** @type {string} */
    let source = closing ? 'pipeline' : 'repeat';
    if (!siteRow) {
      source = ordersWhere_(orders, 'party_id', partyId, ['status']).some((r) => looseText_(r.status || 'ok') !== 'cancelled') ? 'repeat' : 'direct';
    }
    // A move to Won ends any open win of the site (however its stage was changed in between): it becomes `reopened`.
    const priors = closing && siteRow ? openWinsOf_(ordersWhere_(orders, 'site_id', text_(siteRow.site_id))) : [];
    const products = checked.products ? checked.products.join(PRODUCTS_SEPARATOR) : siteRow ? text_(siteRow.products) : '';
    const [orderId] = nextIds_('O', orders, 'order_id', 1);
    const [ids] = activityIds_(activity, newParty ? 2 : 1);
    if (wantsNew) noteOrigin_(key, input && input.origin, { p: partyId });
    const order = orderValues_({ id: orderId, party: partyId, site: siteRow ? text_(siteRow.site_id) : '', rep, region, day,
      value: /** @type {number} */ (checked.value), terms: /** @type {string} */ (checked.terms), products, note: checked.note || '',
      source, now, saveId, savedBy: key });
    /** @type {Object<string, any> | null} */
    let cells = null;
    if (siteRow) {
      cells = { updated_at: now };
      if (!admin) cells.worked_at = now;
      if (closing) {
        cells.stage = WON_STAGE;
        cells.value_rs = checked.value;
        cells.payment_terms = checked.terms;
        if (before && before.lostReason) cells.lost_reason = '';
        if (before && before.followUp) cells.next_followup = '';
        Object.assign(cells, v2PushCell_(siteRow, 0));
      }
      if (checked.note) {
        cells.last_note = admin ? ADMIN_NOTE_PREFIX + checked.note : checked.note;
        cells.note_at = now;
      }
      if (!admin && !isBlank_(siteRow.no_answer_at)) cells.no_answer_at = '';
      if (!text_(siteRow.party_id)) cells.party_id = partyId;
    }
    // A repeat order on a Won site: the v17 card's totals (orders, orders_rs) move with it.
    if (siteRow && cells && !closing) {
      Object.assign(cells, { orders: countOf_(siteRow.orders) + 1, orders_rs: countOf_(siteRow.orders_rs) + (checked.value || 0) });
    }
    const written = cells ? textify_(cells) : {};
    const ordered = [rowFor_(activity.columns, textify_({
      activity_id: ids[0], timestamp: now, rep: key, site_id: siteRow ? text_(siteRow.site_id) : '',
      action: closing ? 'stage_change' : 'order', from_stage: closing && before ? before.stage : '', to_stage: closing ? WON_STAGE : '',
      value_rs: checked.value, payment_terms: checked.terms, note: checked.note || '', save_id: saveId || '',
      party_id: partyId, order_id: orderId,
    }))];
    if (newParty) ordered.push(partyCreatedRow_(activity, ids[1], now, key, siteRow ? text_(siteRow.site_id) : '', newParty, saveId || ''));
    gate.begin({ siteId: siteRow ? text_(siteRow.site_id) : '', ids });
    // The party, then the site, then the order, then the Activity rows last (the marker).
    if (newParty) appendParty_(parties, newParty);
    const writeOrder = () => {
      for (const p of priors) writeRowPatch_(orders, p, textify_({ status: 'reopened', cancelled_at: now, updated_at: now }));
      appendRows_(orders.sheet, [rowFor_(orders.columns, textify_(order))]);
    };
    if (siteRow && cells) {
      writeRowPatch_(sites, siteRow, written, ['contact_phone']);
      writeOrder();
    } else {
      writeOrder();
    }
    appendRows_(activity.sheet, ordered); // last: the Activity row is the marker, found = everything landed
    return { ok: true, order: orderCard_(orderFactOf_({ ...order, _row: 0 })), ...(siteRow && cells ? { site: repCardOf_({ ...siteRow, ...cells }) } : {}),
      ...(wantsNew ? { party: partyCoreOf_(partyRow) } : {}),
      // the same duplicate-number answer as a new site's (ADR-0004: yes / no for the team, names only for his own)
      ...(newPhone ? { warning: phoneOwners_(sites, newPhone, key, '') } : {}) };
  });
}

/**
 * One order, found by its ID, for a salesman (his own orders only: `Orders.rep`, credit stays with who won) or
 * the admin (any).
 * @param {Tab} orders
 * @param {any} orderId
 * @param {Saver} saver
 * @returns {{ row: Object<string, any> } | Failure}
 */
function findOrderFor_(orders, orderId, saver) {
  const row = typeof orderId === 'string' && /^O\d{6,}$/.test(orderId) ? orders.rows.find((r) => text_(r.order_id) === orderId) : undefined;
  // One neutral answer for "no such order" and "not his": a salesman learns nothing about another's order IDs.
  if (!row || (!('admin' in saver) && tidyCode_(row.rep) !== saver.rep)) return fail_(NO_ORDER_MESSAGE);
  return { row };
}

/**
 * Fixes an order (owner S17-10): Rs., Cash / Credit, products, note or order day, by the salesman who won it
 * (any time) or the admin. Only what is sent changes. Writes an `order_edited` row (`rep` = who did it,
 * `note` = old → new). A pipeline order's site (if still Won) keeps Rs. and Cash / Credit as a display copy.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Saver} saver
 * @param {any} orderId
 * @param {any} input { value?, terms?, products?, note?, orderDay? }
 * @param {Date} now
 * @param {string} saveId
 * @returns {SaveOutcome}
 */
function saveFixOrder_(diary, saver, orderId, input, now, saveId) {
  const key = actorOfSaver_(saver);
  return oncePerSave_(key, saveId, fingerprintOf_(String(orderId), input), 'redo', (redo, gate) => {
    const orders = readTab_(diary, DIARY_TABS.orders);
    const activity = readActivityTail_(diary, Infinity);
    const found = findOrderFor_(orders, orderId, saver);
    if (!('row' in found)) return found;
    const row = found.row;
    const old = orderFactOf_(row);
    if (!redo && savedRow_(savedRows_(activity, key, saveId), key, saveId)) return { ok: true, order: orderCard_(old), repeat: true };
    const unsure = unsureReply_(gate, redo, () => undefined);
    if (unsure) return unsure;
    if (old.status !== 'ok') return fail_(old.status === 'reopened' ? 'That order was undone: its site was moved back.' : 'That order was cancelled.');
    const lists = readTab_(diary, DIARY_TABS.lists);
    // (products the order already holds stay allowed even if the Admin has turned the category off in Lists since)
    const active = choicesFor_(lists, old.region).categories;
    const own = active.concat(old.products ? old.products.split(PRODUCTS_SEPARATOR).filter((p) => !active.includes(p)) : []);
    const checked = checkOrderFields_(input, own, dayKey_(now), true, old.day);
    if (!checked.ok) return checked;
    /** @type {Object<string, any>} */
    const cells = {};
    /** @type {string[]} */
    const said = [];
    if (checked.value !== undefined && checked.value !== old.value) {
      cells.value_rs = checked.value;
      said.push(`Rs. ${old.value ? rsDigits_(old.value) : '-'} → ${rsDigits_(checked.value)}`);
    }
    if (checked.terms !== undefined && checked.terms !== old.terms) {
      cells.payment_terms = checked.terms;
      said.push(`${old.terms || '-'} → ${checked.terms}`);
    }
    if (checked.products !== undefined && checked.products.join(PRODUCTS_SEPARATOR) !== old.products) {
      cells.products = checked.products.join(PRODUCTS_SEPARATOR);
      said.push(`Products: ${old.products || '-'} → ${cells.products || '-'}`);
    }
    if (checked.note !== undefined && checked.note !== old.note) {
      cells.note = checked.note;
      said.push('Note changed');
    }
    if (checked.day !== undefined && checked.day !== old.day) {
      cells.order_date = dayStart_(checked.day);
      said.push(`Day ${old.day || '-'} → ${checked.day}`);
    }
    if (!said.length) return fail_('Nothing to save.');
    cells.updated_at = now;
    const [ids] = activityIds_(activity, 1); // before any write
    const written = textify_(cells);
    const edited = [rowFor_(activity.columns, textify_({
      activity_id: ids[0], timestamp: now, rep: key, site_id: old.site, action: 'order_edited', note: said.join('; '),
      save_id: saveId || '', party_id: old.party, order_id: old.id,
    }))];
    gate.begin({ siteId: old.site, ids });
    writeRowPatch_(orders, row, written);
    const after = orderFactOf_({ ...row, ...cells });
    const siteCells = siteCopyAfterFix_(diary, orders, after, cells, now, saver);
    appendRows_(activity.sheet, edited);
    return { ok: true, order: orderCard_(after), ...(siteCells ? { site: siteCells } : {}) };
  });
}

/**
 * After an order was fixed or cancelled: the site it belongs to keeps its display copies right (a Won site's Rs.
 * and Cash / Credit for its win, its repeat orders' totals), so the v17 cards still agree with `Orders`.
 * Writes the site row's changed cells; returns the site's card, or null if the order has no site.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Tab} orders the orders as read (this order's row already patched in the sheet, not in `rows`)
 * @param {OrderFact} after the order as it is now
 * @param {Object<string, any>} cells what changed on the order row
 * @param {Date} now
 * @param {Saver} saver whose site it may be: a salesman never has a site patched or returned that is not his now
 *   (ADR-0004; after a hand-over the order is fixed, the card stays with its new owner); the admin may
 */
function siteCopyAfterFix_(diary, orders, after, cells, now, saver) {
  if (!after.site) return null;
  const sites = readTab_(diary, DIARY_TABS.sites);
  const site = sites.rows.find((r) => text_(r.site_id) === after.site);
  if (!site) return null;
  if (!('admin' in saver) && tidyCode_(site.rep) !== saver.rep) return null;
  /** @type {Object<string, any>} */
  const out = {};
  if (after.source !== 'repeat' && after.status === 'ok' && text_(site.stage) === WON_STAGE) {
    if ('value_rs' in cells) out.value_rs = after.value;
    if ('payment_terms' in cells) out.payment_terms = after.terms;
  }
  const rows = orders.rows.map((r) => (text_(r.order_id) === after.id ? { ...r, ...cells } : r));
  Object.assign(out, repeatCopyCells_(site, rows));
  if (!Object.keys(out).length) return repCardOf_(site);
  out.updated_at = now;
  writeRowPatch_(sites, site, textify_(out));
  return repCardOf_({ ...site, ...out });
}

/**
 * Cancels an order (owner S17-10): by the salesman who won it (any time) or the admin. It counts nowhere from
 * then on. Writes an `order_cancelled` row. A site that is still Won stays Won.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Saver} saver
 * @param {any} orderId
 * @param {any} input { saveId }
 * @param {Date} now
 * @param {string} saveId
 * @returns {SaveOutcome}
 */
function saveCancelOrder_(diary, saver, orderId, input, now, saveId) {
  const key = actorOfSaver_(saver);
  return oncePerSave_(key, saveId, fingerprintOf_(String(orderId), input), 'report', (_redo, gate) => {
    const orders = readTab_(diary, DIARY_TABS.orders);
    const activity = readActivityTail_(diary, Infinity);
    const found = findOrderFor_(orders, orderId, saver);
    if (!('row' in found)) return found;
    const row = found.row;
    const old = orderFactOf_(row);
    if (savedRow_(savedRows_(activity, key, saveId), key, saveId)) return { ok: true, order: orderCard_(old), repeat: true };
    const unsure = unsureReply_(gate, false, () => undefined);
    if (unsure) return unsure;
    if (old.status === 'cancelled') return { ok: true, order: orderCard_(old), notice: 'That order was already cancelled.' };
    // a `reopened` order (its Won site was moved back) still counts in a month that had already ended (S9-14): not cancelled by hand
    if (old.status !== 'ok') return fail_('That order was undone: its site was moved back.');
    const cells = { status: 'cancelled', cancelled_at: now, updated_at: now };
    const [ids] = activityIds_(activity, 1); // before any write
    const written = textify_(cells);
    const cancelled = [rowFor_(activity.columns, textify_({
      activity_id: ids[0], timestamp: now, rep: key, site_id: old.site, action: 'order_cancelled',
      note: [old.value ? formatRs_(old.value) : '', old.terms, old.day].filter(Boolean).join(' · '),
      save_id: saveId || '', party_id: old.party, order_id: old.id,
    }))];
    gate.begin({ siteId: old.site, ids });
    writeRowPatch_(orders, row, written);
    const after = orderFactOf_({ ...row, ...cells });
    const siteCard = siteCopyAfterFix_(diary, orders, after, cells, now, saver);
    appendRows_(activity.sheet, cancelled);
    return { ok: true, order: orderCard_(after), ...(siteCard ? { site: siteCard } : {}) };
  });
}
