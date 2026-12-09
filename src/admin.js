// @ts-check
// The admin's screen (spec 008, ADR-0010): the company owner, called "Admin" on every screen
// (owner P7-7), opens it with his private link (ADR-0006). The ONLY place where every salesman's
// sites and history appear, and only for a working admin link.
//
// SAFETY: adminPageLoad, adminPageUpdateSite and adminPageSaveStatus are public, so ANYONE can
// call them with any arguments. Each one first checks the link code (requireAdminLink_): only an
// active `Links` row with role `owner` and exactly that code passes. A salesman's code, a
// cancelled code or junk gets "This link doesn't work." and nothing else. (The `owner…` functions
// of the Links window are a different kind: they run from the sheet's menu and use the signed-in
// check. This page is opened by link and run as the owner for anonymous visitors, so Google gives
// it no email: only the code can tell it's him.) No Dates in replies.

/** How many `Activity` rows are read at a time, from the bottom up (spec 008: never the whole tab). */
const ACTIVITY_BLOCK = 500;

/**
 * How far out of time order `Activity` rows can land (spec 009). A save takes its time just
 * before it waits for the lock (LOCK_WAIT_MS, 10 s) and is added at the bottom after one save's
 * work inside it: seconds, far under this margin. So a row lands at most this long after its own
 * time.
 */
const ACTIVITY_SKEW_MS = 5 * 60 * 1000;

/**
 * Runs an admin function so that only our own plain messages reach his page.
 * @template T
 * @param {() => T} work
 * @returns {T}
 */
function forAdminPage_(work) {
  try {
    return work();
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    throw new Error([NO_LINK_MESSAGE, BUSY_MESSAGE, NOT_IN_DIARY_MESSAGE].includes(message) ? message : TRY_AGAIN_MESSAGE);
  }
}

/**
 * The Sales Diary, opened once for the whole call, if `k` is the admin's working link; otherwise
 * an error with the "doesn't work" message (no sheet opened for junk). Also which salesmen have a
 * working link (yes/no per code; never a link code).
 * @param {any} k
 * @returns {{ diary: GoogleAppsScript.Spreadsheet.Spreadsheet, linked: string[] }}
 */
function requireAdminLink_(k) {
  if (!isWellFormedCode_(k)) throw new Error(NO_LINK_MESSAGE);
  const diary = openSalesDiary_();
  const visitor = whoIsVisiting_(k, diary);
  if (visitor.kind !== 'owner') throw new Error(NO_LINK_MESSAGE);
  return { diary, linked: visitor.linked };
}

/**
 * One `Activity` row (of this month, or of a summary's period), tidied.
 * @typedef {{
 *   when: Date, by: string, site: string, action: string, from: string, to: string,
 *   value: number | null, terms: string, lostReason: string, note: string, followUp: string, id?: string,
 *   saveId?: string, orderId?: string, partyId?: string,
 * }} MonthMove
 */

/**
 * This month's `Activity` rows (Pakistan time), oldest first (activitySince_).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Date} now
 * @returns {MonthMove[]}
 */
function monthActivity_(diary, now) {
  return activitySince_(diary, dayStart_(`${currentMonthKey_(now)}-01`).getTime());
}

/**
 * The `Activity` rows from `start` on, oldest first, read **from the bottom up** in blocks of
 * ACTIVITY_BLOCK rows, so the tab (which only grows) is never read whole (specs 008, 009). Which
 * rows count is decided by each row's own time, never by a block edge. Rows are added only at the
 * bottom, but can land a few seconds out of time order (ACTIVITY_SKEW_MS), so the read stops after
 * the first block whose NEWEST time is more than ACTIVITY_SKEW_MS before `start` (spec 017 fix round 3: one
 * backdated or hand-added row anywhere no longer ends the read). Every row higher up the sheet was added
 * before them, so its time is at most the block's newest plus the margin: still before `start`.
 * A row just before `start` (inside the margin) is skipped, not a stop.
 * `by` is a salesman's code, or ADMIN_ACTOR.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {number} start ms
 * @returns {MonthMove[]}
 */
function activitySince_(diary, start) {
  const tabName = DIARY_TABS.activity;
  const sheet = diary.getSheetByName(tabName);
  if (!sheet) throw new Error(`The Sales Diary sheet has no '${tabName}' tab. Run Check setup.`);
  const width = Math.max(sheet.getLastColumn(), 1);
  const header = sheet.getRange(1, 1, 1, width).getValues();
  const found = findColumns_(header, DIARY_HEADERS[tabName], tabName);
  if (!found.ok) throw new Error(found.message);
  const c = found.columns;
  addV2Columns_(header[0], tabName, c); // (party_id, order_id: the v2 admin's feed)
  /** @type {MonthMove[]} */
  const moves = [];
  for (let bottom = sheet.getLastRow(); bottom >= 2;) {
    const top = Math.max(2, bottom - ACTIVITY_BLOCK + 1);
    /** @type {MonthMove[]} */
    const block = [];
    let newest = -Infinity; // the newest valid time in the block
    for (const line of sheet.getRange(top, 1, bottom - top + 1, width).getValues()) {
      const when = line[c.timestamp];
      if (!isDate_(when) || isNaN(when.getTime())) continue;
      newest = Math.max(newest, when.getTime());
      if (when.getTime() < start) continue;
      block.push(moveOf_((name) => line[c[name]], when));
    }
    moves.unshift(...block);
    // (stops when the block's NEWEST time is older than the start: every row above it was added earlier, so a single
    // backdated or hand-added row anywhere can't cut the read short, as it did when any old row ended it)
    if (newest > -Infinity && newest < start - ACTIVITY_SKEW_MS) break;
    bottom = top - 1;
  }
  return moves;
}

/**
 * One `Activity` row as a MonthMove.
 * @param {(column: string) => any} get a cell of the row by column name
 * @param {Date} when its timestamp
 * @returns {MonthMove}
 */
function moveOf_(get, when) {
  const value = parseRs_(typeof get('value_rs') === 'number' ? get('value_rs') : text_(get('value_rs')));
  return {
    when,
    id: text_(get('activity_id')),
    by: actorOf_(get('rep')),
    site: text_(get('site_id')),
    action: looseText_(get('action')),
    from: text_(get('from_stage')),
    to: text_(get('to_stage')),
    value: value !== null && value > 0 ? value : null,
    terms: text_(get('payment_terms')),
    lostReason: text_(get('lost_reason')),
    note: text_(get('note')),
    followUp: dayText_(get('next_followup')),
    saveId: text_(get('save_id')),
    orderId: text_(get('order_id')),
    partyId: text_(get('party_id')),
  };
}

/**
 * A positive whole-Rs. target, or null for "no target".
 * @param {TargetAmounts} amounts
 * @param {string} key
 * @param {string} month
 */
function shownTarget_(amounts, key, month) {
  const amount = targetFor_(amounts || {}, key, month);
  return typeof amount === 'number' && Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

/**
 * Everything the admin's screen needs (spec 008): every salesman's open sites, the sites won or
 * lost this month (with the day: the last move to that stage this month, owner P7-1) and those
 * in today's saves; salesmen with this month's target, a working link yes/no and snoozes this
 * month and the day of his last save this month (spec 011); region and house / office targets;
 * today's saves, newest first. Spec 015 (ADR-0016): this month's repeat orders (`orders`: site, the
 * site's salesman now, Rs., day) and the cards of their sites, so the Team and This month tabs add
 * them to won Rs. Read: `Sites`, `Lists` once, `Activity` this month only, Meta-Data through the
 * kept copy.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {string[]} linked salesmen with a working link
 * @param {Date} now
 */
function adminDataFor_(diary, linked, now) {
  const kept = knownSalesmen_(now);
  if (!kept.ok) throw new Error(kept.message);
  const sites = readTab_(diary, DIARY_TABS.sites);
  const lists = readTab_(diary, DIARY_TABS.lists);
  const moves = monthActivity_(diary, now);
  const month = currentMonthKey_(now);
  const today = dayKey_(now);

  /** @type {Object<string, Object<string, string>>} site → stage → last day it moved there */
  const movedTo = {};
  /** @type {Object<string, number>} */
  const siteSnoozes = {};
  /** @type {Object<string, number>} */
  const repSnoozes = {};
  /** @type {Object<string, string>} each salesman's last save day this month (spec 011, Plan) */
  const lastSave = {};
  /** @type {MonthMove[]} */
  const todays = [];
  /** @type {MonthMove[]} */
  const orderMoves = [];
  for (const m of moves) {
    if (m.action === 'order' && m.site && m.value) orderMoves.push(m);
    const day = dayKey_(m.when);
    if (!(lastSave[m.by] >= day)) lastSave[m.by] = day;
    if ((m.action === 'created' || m.action === 'stage_change') && m.to) {
      (movedTo[m.site] = movedTo[m.site] || {})[m.to] = dayKey_(m.when);
    }
    if (m.action === 'snooze') {
      siteSnoozes[m.site] = (siteSnoozes[m.site] || 0) + 1;
      repSnoozes[m.by] = (repSnoozes[m.by] || 0) + 1;
    }
    if (day === today) todays.push(m);
  }
  // Spec 017 M2: on the v2 sheet this month's wins and repeat orders come from `Orders` (orderCounts_), not from
  // the sites' stages and the `order` rows; the page's Team and This month tabs add them up as before.
  const allOrders = orderFacts_(diary);
  const monthEnd = `${nextMonthKey_(month)}-01`;
  const counted = allOrders ? allOrders.filter((o) => orderCounts_(o, `${month}-01`, monthEnd, dayStart_(monthEnd).getTime())) : null;
  /** @type {Map<string, OrderFact>} */
  const winOf = new Map();
  for (const o of counted || []) if (o.site && (o.source === 'pipeline' || o.source === 'direct')) winOf.set(o.site, o);
  const repeats = counted ? counted.filter((o) => o.source === 'repeat') : [];
  const inFeed = new Set(todays.map((m) => m.site).concat(counted ? repeats.map((o) => o.site) : orderMoves.map((m) => m.site)));

  /** @type {Object<string, string>} */
  const names = {};
  /** @type {Object<string, string>} each site's salesman now */
  const repOf = {};
  const cards = sites.rows
    .map((r) => {
      const card = cardOf_(r);
      names[card.id] = card.name;
      if (!(card.id in repOf)) repOf[card.id] = tidyCode_(r.rep);
      const closedStage = CLOSED_STAGES.includes(card.stage);
      const win = counted && card.stage === WON_STAGE ? winOf.get(card.id) : undefined;
      const closed = !closedStage ? '' : counted && card.stage === WON_STAGE ? (win ? win.day : '') : ((movedTo[card.id] || {})[card.stage] || '');
      if (closedStage && !closed && !inFeed.has(card.id)) return null;
      return {
        // A Won card of the v2 sheet is the WIN's: its Rs. and Cash / Credit, and its salesman and region (the credit stays with
        // who won it after a hand-over, ADR-0018), so the Team tab and the region bars add up as the summaries and the Daily message do.
        card: { ...card, ...(win ? { value: win.value, terms: win.terms } : {}), rep: win && win.rep ? win.rep : tidyCode_(r.rep), region: win && win.region ? win.region : text_(r.region),
          snoozes: siteSnoozes[card.id] || 0, closed, ...adminV2Facts_(r) },
        when: isDate_(r.created_at) ? r.created_at.getTime() : 0,
        row: r._row,
      };
    })
    .filter((x) => x !== null)
    .sort((a, b) => b.when - a.when || b.row - a.row)
    .map((x) => x.card);

  const out = {
    ok: true,
    admin: true,
    today,
    now: now.getTime(),
    month,
    salesmen: kept.salesmen.map((s) => ({
      rep: s.rep, region: s.region, target: shownTarget_(kept.repTargets, s.rep, month),
      linked: linked.includes(s.rep), snoozes: repSnoozes[s.rep] || 0, last: lastSave[s.rep] || '',
    })),
    regionTargets: Object.fromEntries(REGIONS.concat([HOUSE_REGION])
      .map((key) => [key, shownTarget_(kept.regionTargets, key, month)])),
    houseRegion: HOUSE_REGION,
    sites: cards,
    // A `contact` row written with an Update or Edit details (the row just before it, its ID one
    // less) is `paired`: one save with it (spec 011).
    feed: todays.map((m, i) => ({
      time: Utilities.formatDate(m.when, APP_TIME_ZONE, 'HH:mm'), by: m.by, site: m.site, name: names[m.site] || m.site,
      action: m.action, from: m.from, to: m.to, value: m.value, terms: m.terms, lostReason: m.lostReason,
      note: m.note, followUp: m.followUp, ...(pairedContact_(todays[i - 1], m) ? { paired: true } : {}),
    })).reverse(),
    lostReasons: choicesFor_(lists, '').lostReasons,
    orders: counted ? repeats.map((o) => ({ site: o.site, rep: o.rep, value: o.value, day: o.day }))
      : orderMoves.filter((m) => m.site in repOf).map((m) => ({ site: m.site, rep: repOf[m.site], value: m.value, day: dayKey_(m.when) })),
    rules: pageRules_(),
  };
  // Spec 017 M4: on the v2 sheet the v2 admin screen's own parts (adminv2.js): Today's feed with orders, the habits and
  // clashes of Red flags, the pick-lists, the orders no site card carries.
  if (allOrders) Object.assign(out, adminV2Extras_(diary, { sites, moves, todays, allOrders, counted: counted || [], winOf, kept, now, month, today, names, lists }));
  return out;
}

/**
 * Is `m` the `contact` row of the save that wrote `before` (spec 011)? Written together: the same
 * person and site, `before` not itself a contact row, and IDs one apart.
 * @param {MonthMove | undefined} before the row just above it in the sheet
 * @param {MonthMove} m
 */
function pairedContact_(before, m) {
  const n = (/** @type {string | undefined} */ id) => Number(String(id || '').slice(1)) || 0;
  return !!before && m.action === 'contact' && before.action !== 'contact' && before.by === m.by && before.site === m.site &&
    n(m.id) > 0 && n(m.id) === n(before.id) + 1;
}

/**
 * The admin's screen data (spec 008), for Refresh and coming back to the page.
 * @param {any} k his link code
 */
function adminPageLoad(k) {
  return forAdminPage_(() => {
    const { diary, linked } = requireAdminLink_(k);
    return withVersion_(diary, adminDataFor_(diary, linked, new Date()));
  });
}

/**
 * Saves an admin Update to any site (spec 008, owner P7-3, ADR-0010): the same checks as a
 * salesman's Update; `Activity.rep` = `admin`; never `worked_at` (P7-5). The reply carries only
 * that site's card (with its salesman), or { ok: false, message }.
 * @param {any} k his link code
 * @param {any} siteId
 * @param {any} input { stage, value, terms, lostReason, followUp, note, phone, seen, saveId }
 */
function adminPageUpdateSite(k, siteId, input) {
  return forAdminPage_(() => {
    const { diary } = requireAdminLink_(k);
    // + New order is the salesman's own (spec 015): never from the admin's link.
    if (input && typeof input === 'object' && input.order) return { ok: false, message: ADMIN_NO_ORDER_MESSAGE };
    return withVersion_(diary, saveUpdate_(diary, { admin: true }, siteId, input, new Date(), saveIdOf_(input)).result);
  });
}

const ADMIN_NO_ORDER_MESSAGE = 'A new order is added from the salesman\'s own page.';

/**
 * Which of the admin's recent saves already reached the sheet (spec 005), asked when his page
 * reopens with saves it never heard back about, and before a save is sent again by itself (spec
 * 015; `since` as repSaveStatus). Only his own (`save:admin:…`, `Activity.rep` admin) can match.
 * @param {any} k his link code
 * @param {any} saveIds up to 50 one-time save IDs
 * @param {any} [since]
 * @returns {{ ok: true, landed: string[], from?: number }}
 */
function adminPageSaveStatus(k, saveIds, since) {
  return forAdminPage_(() => {
    const { diary } = requireAdminLink_(k);
    return withVersion_(diary, { ok: true, ...landedSaves_(ADMIN_ACTOR, saveIds, diary, since, new Date()) });
  });
}
