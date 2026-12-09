// @ts-check
// The Admin's v2 screen (spec 017 M4, §5.1, §5.2, §8): what AdminPage2 needs on top of the v17 admin data (admin.js):
// the v2 parts of `adminPageLoad` (Today's feed with orders, the Habits and Clashes of Red flags, the pick-lists), the
// search index, the History of a site and of a party (everyone's rows, each marked with who), Edit party, and the
// Admin's Edit details of a site, Fix and Cancel of an order (the cores in sites.js and orders.js, run as the admin).
//
// SAFETY: every `adminPage…` function here is public, so ANYONE can call it with any arguments. Each one first checks
// the link code (requireAdminLink_): only the working admin link passes; a salesman's code, a cancelled code or junk
// gets "This link doesn't work." and nothing else (ADR-0010). The Admin sees everything, so nothing here narrows to a
// salesman; a salesman's link can call none of it. Admin writes say `Activity.rep` = `admin`, never touch `worked_at`
// (P7-5). Link codes are never in a reply. No Dates in replies.
//
// Every save follows the M1 rules: all reads and IDs first, then `gate.begin`, then the writes, the `Activity` row LAST
// (the marker), `save_id` on every row; a retry that finds a pending entry and no marker is answered "Not sure".

/**
 * `Habits` flags (spec 017 §5.1, "Pipeline gaps"): more than this share of a salesman's orders this month went straight
 * to Won (`direct`, no sample or quote before) ...
 */
const HABIT_DIRECT_SHARE = 75;
/** ... counted only from this many orders on (a first order of the month is not a habit). */
const HABIT_MIN_ORDERS = 3;
/** ... or he logged no Lost site in this many days of real work this month. */
const HABIT_NO_LOST_DAYS = 14;
/** History lines per page on the Admin's screen: "More" fetches the next ones. */
const ADMIN_HISTORY_PAGE = 15;

/**
 * Adds the version of the pages to a reply once the sheet is on v2 (§8.2.7): a page of an older version shows "New
 * version — tap to reload". Anything that isn't a plain object is left as it is.
 * @template T
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {T} reply
 * @returns {T}
 */
function withVersion_(diary, reply) {
  return reply && typeof reply === 'object' && !Array.isArray(reply) && schemaV2_(diary)
    ? { ...reply, appVersion: APP_VERSION } : reply;
}

/**
 * What a card of the admin's screen adds on the v2 sheet: its customer (`party`) and how many pushes it has had
 * (`push`, the Zombies of Red flags). Nothing on a sheet that has no `party_id` column.
 * @param {Object<string, any>} r a `Sites` row
 * @returns {{ party?: string, push?: number }}
 */
function adminV2Facts_(r) {
  return 'party_id' in r ? { party: text_(r.party_id), push: countOf_(r.push_count) } : {};
}

/**
 * One feed line of Today for the v2 screen: as v17's, plus the customer and the order the row is about, and a name even
 * for a row with no site (an order of a customer, a hand-over): the customer's.
 * @param {MonthMove} m
 * @param {string} name
 * @param {boolean} paired
 */
function feedLineV2_(m, name, paired) {
  return {
    time: Utilities.formatDate(m.when, APP_TIME_ZONE, 'HH:mm'), by: m.by, site: m.site, name,
    action: m.action, from: m.from, to: m.to, value: m.value, terms: m.terms, lostReason: m.lostReason,
    note: m.note, followUp: m.followUp, ...(m.partyId ? { party: m.partyId } : {}), ...(m.orderId ? { order: m.orderId } : {}),
    ...(paired ? { paired: true } : {}),
  };
}

/**
 * Today's feed, newest first across everyone (the time of each save, not the order of the rows in the sheet; saves of the
 * same moment keep the sheet's order, newest row first, so a `contact` row stays with its save).
 * @param {MonthMove[]} todays today's rows, in the sheet's order
 * @param {Object<string, string>} names site names by ID
 * @param {Map<string, string>} partyNames customer names by ID
 */
function feedOf_(todays, names, partyNames) {
  return todays
    .map((m, i) => ({ at: m.when.getTime(), i, line: feedLineV2_(m, names[m.site] || partyNames.get(m.partyId || '') || m.site, pairedContact_(todays[i - 1], m)) }))
    .sort((a, b) => b.at - a.at || b.i - a.i)
    .map((x) => x.line);
}

/**
 * The v2 parts of the admin's data (adminDataFor_ calls it when the sheet is on v2): Today's feed with orders, fixes and
 * cancels; this month's orders no site card carries (repeat orders, and any order of a customer with no site); each
 * salesman's habits and the number clashes of Red flags; the pick-lists Edit forms need.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {{ sites: Tab, moves: MonthMove[], todays: MonthMove[], allOrders: OrderFact[], counted: OrderFact[], winOf: Map<string, OrderFact>,
 *   kept: any, now: Date, month: string, today: string, names: Object<string, string>, lists: Tab }} c
 */
function adminV2Extras_(diary, c) {
  const partyNames = new Map(readTab_(diary, DIARY_TABS.parties).rows.map((p) => [text_(p.party_id), text_(p.party_name)]));
  /** @type {Object<string, string[]>} */
  const areas = {};
  for (const region of REGIONS) areas[region] = choicesFor_(c.lists, region).areas;
  const base = choicesFor_(c.lists, '');
  const rest = c.counted.filter((o) => !(o.site && (o.source === 'pipeline' || o.source === 'direct') && c.winOf.get(o.site) === o));
  return {
    v2: true,
    appVersion: APP_VERSION,
    feed: feedOf_(c.todays, c.names, partyNames),
    orders: rest.map((o) => ({ id: o.id, site: o.site, party: o.party, rep: o.rep, value: o.value, day: o.day, source: o.source, terms: o.terms })),
    habits: habitsOf_(c.kept.salesmen, c.moves, c.counted),
    clashes: clashesOf_(c.sites.rows),
    choices: { buyerTypes: base.buyerTypes, categories: base.categories, areas },
  };
}

/**
 * Each salesman's habits this month (spec 017 §5.1 "Habits"; the Admin sees the numbers behind each flag):
 *  - `direct`: more than 75% of at least 3 orders went straight to Won (source `direct`);
 *  - `noLost`: 14 or more days of real work (a new site, a stage move, an Update, an order) and no Lost site;
 *  - `snooze`: more snoozes than real updates.
 * Orders count as the summaries count them (`counted`: `ok` orders of this month, by the salesman who won them).
 * @param {Array<{ rep: string }>} salesmen
 * @param {MonthMove[]} moves this month's `Activity`
 * @param {OrderFact[]} counted this month's counting orders
 */
function habitsOf_(salesmen, moves, counted) {
  return salesmen.map((s) => {
    const mine = counted.filter((o) => o.rep === s.rep);
    const direct = mine.filter((o) => o.source === 'direct').length;
    const real = moves.filter((m) => m.by === s.rep && WORK_ACTIONS.includes(m.action));
    const days = new Set(real.map((m) => dayKey_(m.when))).size;
    const snoozes = moves.filter((m) => m.by === s.rep && m.action === 'snooze').length;
    const lost = real.filter((m) => m.to === LOST_STAGE && (m.action === 'created' || m.action === 'stage_change')).length;
    /** @type {string[]} */
    const flags = [];
    if (mine.length >= HABIT_MIN_ORDERS && direct * 100 > HABIT_DIRECT_SHARE * mine.length) flags.push('direct');
    if (days >= HABIT_NO_LOST_DAYS && lost === 0) flags.push('noLost');
    if (snoozes > real.length) flags.push('snooze');
    return { rep: s.rep, orders: mine.length, direct, days, lost, snoozes, real: real.length, flags };
  });
}

/**
 * Number clashes (spec 017 §5.1, Admin only: ADR-0004 keeps them from the salesmen): a phone number that two or more
 * salesmen have on OPEN sites, as the main number or an earlier contact. A stand-in number (all the same digits, too
 * short) is no number. Sorted: most salesmen first, then the number.
 * @param {Array<Object<string, any>>} rows `Sites` rows
 * @returns {Array<{ phone: string, reps: string[], sites: Array<{ id: string, name: string, rep: string, stage: string, via: string }> }>}
 */
function clashesOf_(rows) {
  /** @type {Map<string, Map<string, { id: string, name: string, rep: string, stage: string, via: string }>>} */
  const byPhone = new Map();
  for (const r of rows) {
    const card = cardOf_(r);
    if (CLOSED_STAGES.includes(card.stage) || !card.id) continue;
    const rep = tidyCode_(r.rep);
    /** @type {Array<[string, string]>} */
    const numbers = [[card.phone, 'main']];
    for (const e of card.earlier || []) numbers.push([e.phone, 'earlier']);
    for (const [phone, via] of numbers) {
      if (!phone || isPlaceholderPhone_(phone)) continue;
      const at = byPhone.get(phone) || new Map();
      if (!at.has(card.id)) at.set(card.id, { id: card.id, name: card.name, rep, stage: card.stage, via });
      byPhone.set(phone, at);
    }
  }
  return [...byPhone.entries()]
    .map(([phone, at]) => ({ phone, sites: [...at.values()], reps: [...new Set([...at.values()].map((x) => x.rep))].sort() }))
    .filter((x) => x.reps.length > 1)
    .sort((a, b) => b.reps.length - a.reps.length || (a.phone < b.phone ? -1 : a.phone > b.phone ? 1 : 0));
}

// ---- The search index ----

/**
 * A customer as the Admin's screen shows it (plain values).
 * @param {Object<string, any>} r a `Parties` row
 */
function partyCardOf_(r) {
  return {
    id: text_(r.party_id), rep: tidyCode_(r.rep), region: text_(r.region), name: text_(r.party_name), buyerType: text_(r.buyer_type),
    contactName: text_(r.contact_name), phone: phoneText_(r.contact_phone), area: text_(r.default_area),
    earlier: earlierContacts_(r.earlier_contacts).map((e) => ({ name: e.name, phone: e.phone, till: e.till })),
  };
}

/**
 * Everything the Admin's Search needs, in one reply: every customer, every site as a card (with its salesman, region,
 * customer and pushes), every order. Compact: the page loads it when he opens Search (or a customer) and keeps it.
 * Writes nothing.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Date} now
 */
function searchIndexFor_(diary, now) {
  if (!schemaV2_(diary)) return { ok: false, message: 'Search works after Move to v2.' };
  const sites = readTab_(diary, DIARY_TABS.sites);
  const parties = readTab_(diary, DIARY_TABS.parties);
  const orders = readOrderFacts_(diary);
  return {
    ok: true,
    at: now.getTime(),
    parties: parties.rows.filter((r) => text_(r.party_id)).map(partyCardOf_),
    sites: sites.rows.filter((r) => text_(r.site_id)).map((r) => ({ ...cardOf_(r), rep: tidyCode_(r.rep), region: text_(r.region), ...adminV2Facts_(r) })),
    orders: orders.map(orderCard_),
  };
}

/**
 * The Admin's Search data (spec 017 §5.1). Writes nothing.
 * @param {any} k his link code
 */
function adminPageSearchIndex(k) {
  return forAdminPage_(() => {
    const { diary } = requireAdminLink_(k);
    return withVersion_(diary, searchIndexFor_(diary, new Date()));
  });
}

// ---- History: a site's and a customer's, everyone's rows ----

/**
 * One history line for the Admin: its day, who, what happened, the note. "Admin" for his own rows (the "Admin: " note
 * prefix dropped, so it isn't said twice). Numbers as the salesmen know them (0300 1234567).
 * @param {any[]} line an `Activity` row
 * @param {Object<string, number>} c its columns
 */
function adminHistoryLine_(line, c) {
  const get = (/** @type {string} */ name) => (c[name] === undefined ? '' : line[c[name]]);
  const by = actorOf_(get('rep'));
  const action = looseText_(get('action'));
  const from = text_(get('from_stage'));
  const to = text_(get('to_stage'));
  const value = parseRs_(typeof get('value_rs') === 'number' ? get('value_rs') : text_(get('value_rs')));
  const money = value ? `${formatRs_(value)}${text_(get('payment_terms')) ? ` ${text_(get('payment_terms'))}` : ''}` : '';
  const followUp = dayText_(get('next_followup'));
  let note = text_(get('note')).replace(/\s+/g, ' ');
  if (by === ADMIN_ACTOR && note.startsWith(ADMIN_NOTE_PREFIX)) note = note.slice(ADMIN_NOTE_PREFIX.length);
  note = note.replace(/\b92(3\d{2})(\d{7})\b/g, '0$1 $2');
  let what = '';
  if (action === 'created') what = `New site${to && to !== FIRST_STAGE ? ` · ${[to, money].filter(Boolean).join(' ')}` : ''}`;
  else if (action === 'stage_change') what = `${from ? `${from} → ` : ''}${[to, money].filter(Boolean).join(' ')}`;
  else if (action === 'order') what = `Order ${money}`.trim();
  else if (action === 'order_edited') { what = `Order fixed${note ? `: ${note}` : ''}`; note = ''; }
  else if (action === 'order_cancelled') { what = `Order cancelled${note ? `: ${note}` : ''}`; note = ''; }
  else if (action === 'snooze') what = followUp ? `Snoozed to ${weekdayDay_(followUp)}` : 'Snoozed';
  else if (action === 'details') { what = `Details: ${note}`; note = ''; }
  else if (action === 'contact') { what = note; note = ''; }
  else if (action === 'party_created') { what = `Customer added: ${note}`; note = ''; }
  else if (action === 'party_edited') { what = `Customer details: ${note}`; note = ''; }
  else if (action === 'handover') { what = `Handed over: ${note}`; note = ''; }
  else what = money || (note ? '' : followUp ? `Follow-up ${weekdayDay_(followUp)}` : 'Update');
  const lost = (action === 'created' || action === 'stage_change') ? text_(get('lost_reason')) : '';
  const day = dayText_(get('timestamp'));
  return [day ? weekdayDay_(day) : '', by === ADMIN_ACTOR ? 'Admin' : by, what, lost, note].filter(Boolean).join(' · ');
}

/**
 * The newest `Activity` rows of a site or a customer (everyone's, each marked with who), ADMIN_HISTORY_PAGE at a time,
 * read **from the bottom up in blocks** (never the whole tab), at most HISTORY_SCAN rows per call: `next` ('@<sheet
 * row>') goes on above the rows already looked at. Rows with no date, or none of the app's, are skipped.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {(siteId: string, partyId: string) => boolean} matches whether a row belongs to what he asked for
 * @param {any} before a `next` of an earlier page
 * @returns {{ rows: Array<{ id: string, t: string }>, more: boolean, next?: string }}
 */
function adminHistory_(diary, matches, before) {
  const { sheet, columns: c, width } = activityHead_(diary);
  const above = typeof before === 'string' && /^@\d+$/.test(before) ? Number(before.slice(1)) : Infinity;
  /** @type {Array<{ row: number, line: any[] }>} */
  const hits = [];
  let scanned = 0;
  let top = 2;
  let done = false;
  for (let bottom = Math.min(sheet.getLastRow(), above - 1); bottom >= 2 && hits.length <= ADMIN_HISTORY_PAGE && scanned < HISTORY_SCAN;) {
    top = Math.max(2, bottom - ACTIVITY_BLOCK + 1);
    const lines = sheet.getRange(top, 1, bottom - top + 1, width).getValues();
    scanned += lines.length;
    for (let i = lines.length - 1; i >= 0 && hits.length <= ADMIN_HISTORY_PAGE; i--) {
      const when = lines[i][c.timestamp];
      if (!isDate_(when) || isNaN(when.getTime()) || !/^A\d+$/.test(text_(lines[i][c.activity_id]))) continue;
      if (matches(text_(lines[i][c.site_id]), c.party_id === undefined ? '' : text_(lines[i][c.party_id]))) hits.push({ row: top + i, line: lines[i] });
    }
    bottom = top - 1;
    if (bottom < 2) done = true;
  }
  const rows = hits.slice(0, ADMIN_HISTORY_PAGE).map((h) => ({ id: text_(h.line[c.activity_id]), t: adminHistoryLine_(h.line, c) }));
  if (hits.length > ADMIN_HISTORY_PAGE) return { rows, more: true, next: `@${hits[ADMIN_HISTORY_PAGE - 1].row}` };
  return !done && scanned >= HISTORY_SCAN ? { rows, more: true, next: `@${top}` } : { rows, more: false };
}

/**
 * A site's history for the Admin: everyone's rows of that site (spec 017 §5.2). Writes nothing.
 * @param {any} k his link code
 * @param {any} siteId
 * @param {any} [before] the `next` of the page before
 */
function adminPageSiteHistory(k, siteId, before) {
  return forAdminPage_(() => {
    const { diary } = requireAdminLink_(k);
    const row = anySiteRow_(readTab_(diary, DIARY_TABS.sites), siteId);
    const id = text_(row.site_id);
    return withVersion_(diary, { ok: true, ...adminHistory_(diary, (site) => site === id, before) });
  });
}

/**
 * A customer's history for the Admin: the rows of the customer itself (its `party_id`) and of every site of it,
 * everyone's (spec 017 §5.2). Writes nothing.
 * @param {any} k his link code
 * @param {any} partyId
 * @param {any} [before] the `next` of the page before
 */
function adminPagePartyHistory(k, partyId, before) {
  return forAdminPage_(() => {
    const { diary } = requireAdminLink_(k);
    if (typeof partyId !== 'string' || !/^P\d{6,}$/.test(partyId)) throw new Error(NOT_IN_DIARY_MESSAGE);
    const sites = readTab_(diary, DIARY_TABS.sites);
    const own = new Set(sites.rows.filter((r) => text_(r.party_id) === partyId).map((r) => text_(r.site_id)));
    return withVersion_(diary, { ok: true, ...adminHistory_(diary, (site, party) => party === partyId || (!!site && own.has(site)), before) });
  });
}

// ---- Edit details of a site, Edit party, Fix and Cancel of an order: the Admin's ----

/**
 * The Admin's Edit details of any site (spec 017 §5.2): the same checks and writes as a salesman's (saveDetails_), the row
 * `Activity.rep` = `admin`, never `worked_at`. The reply carries only that site's card, or { ok: false, message }.
 * @param {any} k his link code
 * @param {any} siteId
 * @param {any} input { name, buyerType, contactName, phone, products, area, seen, saveId }
 */
function adminPageEditSite(k, siteId, input) {
  return forAdminPage_(() => {
    const { diary } = requireAdminLink_(k);
    return withVersion_(diary, saveDetails_(diary, { admin: true }, siteId, input, new Date(), saveIdOf_(input)).result);
  });
}

const NO_PARTY_MESSAGE = "That customer isn't in the diary.";
const PARTY_CHANGED_MESSAGE = 'This customer was changed a moment ago. Here it is now: check it and save again.';

/**
 * Checks and saves the Admin's Edit party (spec 017 §5.2), **inside the lock**: name, buyer type, contact person, number and
 * default area of a customer. Writes only the changed cells of its `Parties` row (and, when the contact changes and
 * `keepOld` is not false, the old contact goes to Earlier contacts), then one `party_edited` row in `Activity`
 * (`rep` = `admin`) LAST (the marker). Refused with the customer as it is now if a field he changed was changed by someone
 * else since his form opened (`seen`).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {any} partyId
 * @param {any} input { name, buyerType, contactName, phone, area, keepOld?, seen?, saveId }
 * @param {Date} now
 * @param {string} saveId
 * @returns {SaveOutcome}
 */
function saveAdminEditParty_(diary, partyId, input, now, saveId) {
  return oncePerSave_(ADMIN_ACTOR, saveId, fingerprintOf_(String(partyId), input), 'redo', (redo, gate) => {
    const parties = readTab_(diary, DIARY_TABS.parties);
    const activity = readActivityTail_(diary, Infinity);
    const lists = readTab_(diary, DIARY_TABS.lists);
    const row = typeof partyId === 'string' && /^P\d{6,}$/.test(partyId) ? parties.rows.find((r) => text_(r.party_id) === partyId) : undefined;
    if (!row) return fail_(NO_PARTY_MESSAGE);
    const saved = redo ? { ...activity, rows: [] } : savedRows_(activity, ADMIN_ACTOR, saveId);
    if (savedRow_(saved, ADMIN_ACTOR, saveId)) return { ok: true, party: partyCardOf_(row) };
    if (!redo && gate.pending) return { ok: false, unsure: true, message: NOT_SURE_MESSAGE, party: partyCardOf_(row) };
    if (!input || typeof input !== 'object') return fail_('Something went wrong. Try again.');
    const cur = partyCardOf_(row);
    const choices = choicesFor_(lists, cur.region);
    const name = tidyText_(input.name, LIMITS.siteName);
    if (name === null) return fail_(`The name is too long (${LIMITS.siteName} letters at most).`);
    if (!name) return fail_('Type the name.');
    if (typeof input.buyerType !== 'string' || !(choices.buyerTypes.includes(input.buyerType) || input.buyerType === cur.buyerType)) return fail_('Tap a buyer type.');
    const contactName = tidyText_(input.contactName, LIMITS.contactName);
    if (contactName === null) return fail_(`Contact name is too long (${LIMITS.contactName} letters at most).`);
    const tidy = tidyPhone_(input.phone);
    if (!tidy.ok) return fail_('Check the number.');
    if (cur.phone && !tidy.phone) return fail_("A number can be changed, not removed.");
    const area = tidyText_(input.area, LIMITS.area);
    if (area === null) return fail_(`Area is too long (${LIMITS.area} letters at most).`);
    const next = { name, buyerType: input.buyerType, contactName, phone: tidy.phone, area };
    // Someone changed a field he is changing since his form opened (what it saw is `seen`).
    const seen = input.seen && typeof input.seen === 'object' ? input.seen : null;
    if (seen) {
      for (const key of /** @type {const} */ (['name', 'buyerType', 'contactName', 'phone', 'area'])) {
        if (next[key] !== (typeof seen[key] === 'string' ? seen[key] : next[key]) && cur[key] !== seen[key]) {
          return { ok: false, changed: true, message: PARTY_CHANGED_MESSAGE, party: cur };
        }
      }
    }
    /** @type {string[]} */
    const changes = [];
    /** @type {Object<string, any>} */
    const cells = {};
    if (next.name !== cur.name) { changes.push('Name'); cells.party_name = next.name; }
    if (next.buyerType !== cur.buyerType) { changes.push('Buyer type'); cells.buyer_type = next.buyerType; }
    if (next.contactName !== cur.contactName) { changes.push('Contact name'); cells.contact_name = next.contactName; }
    if (next.phone !== cur.phone) {
      changes.push(cur.phone ? `Phone ${cur.phone} → ${next.phone}` : `Phone added ${next.phone}`);
      cells.contact_phone = next.phone;
    }
    if (next.area !== cur.area) { changes.push('Area'); cells.default_area = next.area; }
    if (!changes.length) return fail_('Nothing to save.');
    // The contact moves on: the old one stays as an Earlier contact (unless he says not), and a number that is main now
    // is never also an earlier one (as on a site, spec 011).
    if ('contact_name' in cells || 'contact_phone' in cells) {
      const main = { name: cur.contactName, phone: cur.phone };
      const after = { name: next.contactName, phone: next.phone };
      if (input.keepOld !== false && (main.name || main.phone) && !samePerson_(after, main)) {
        cells.earlier_contacts = earlierAfter_(row.earlier_contacts, main, after, dayKey_(now));
      } else if (next.phone) {
        const earlier = earlierWithout_(row.earlier_contacts, next.phone);
        if (earlier !== null) cells.earlier_contacts = earlier;
      }
    }
    cells.updated_at = now;
    // A one-site customer's number is its site's number (the reverse of v2PlanParty_): the site follows, the site's old main number
    // going to its Earlier contacts (ADR-0011) unless he says not. A customer with several sites leaves each site its own.
    const sites = readTab_(diary, DIARY_TABS.sites);
    const own = sites.rows.filter((r) => text_(r.party_id) === text_(row.party_id));
    const siteRow = ('contact_phone' in cells || 'contact_name' in cells) && own.length === 1 && cur.phone && phoneText_(own[0].contact_phone) === cur.phone ? own[0] : null;
    /** @type {Object<string, any>} */
    const siteCells = {};
    if (siteRow) {
      const mainS = mainPerson_(siteRow);
      const afterS = { name: next.contactName, phone: next.phone || cur.phone };
      siteCells.contact_name = next.contactName;
      siteCells.contact_phone = afterS.phone;
      if (input.keepOld !== false && (mainS.name || mainS.phone) && !samePerson_(afterS, mainS)) {
        siteCells.earlier_contacts = earlierAfter_(siteRow.earlier_contacts, mainS, afterS, dayKey_(now));
      } else if (afterS.phone) {
        const earlier = earlierWithout_(siteRow.earlier_contacts, afterS.phone);
        if (earlier !== null) siteCells.earlier_contacts = earlier;
      }
      siteCells.updated_at = now;
      changes.push('Its site follows');
    }
    const [ids] = activityIds_(activity, 1); // before any write
    const edited = [rowFor_(activity.columns, textify_({
      activity_id: ids[0], timestamp: now, rep: ADMIN_ACTOR, site_id: '', action: 'party_edited', note: changes.join('; '),
      save_id: saveId || '', party_id: text_(row.party_id),
    }))];
    gate.begin({ siteId: siteRow ? text_(siteRow.site_id) : '', ids });
    writeRowPatch_(parties, row, textify_(cells), ['contact_phone']);
    if (siteRow) writeRowPatch_(sites, siteRow, textify_(siteCells), ['contact_phone']);
    appendRows_(activity.sheet, edited); // last: the marker
    return { ok: true, party: partyCardOf_({ ...row, ...cells }) };
  });
}

/**
 * The Admin's Edit party (spec 017 §5.2). The reply carries only that customer, or { ok: false, message }.
 * @param {any} k his link code
 * @param {any} partyId
 * @param {any} input { name, buyerType, contactName, phone, area, keepOld, seen, saveId }
 */
function adminPageEditParty(k, partyId, input) {
  return forAdminPage_(() => {
    const { diary } = requireAdminLink_(k);
    return withVersion_(diary, saveAdminEditParty_(diary, partyId, input, new Date(), saveIdOf_(input)).result);
  });
}

/**
 * The Admin's Fix of any order (owner S17-10): Rs., Cash / Credit, products, note or order day; `Activity` row
 * `order_edited` with `rep` = `admin`. The reply carries the order (and its site's card if the display copy changed).
 * @param {any} k his link code
 * @param {any} orderId
 * @param {any} input { value?, terms?, products?, note?, orderDay?, saveId }
 */
function adminPageFixOrder(k, orderId, input) {
  return forAdminPage_(() => {
    const { diary } = requireAdminLink_(k);
    return withVersion_(diary, saveFixOrder_(diary, { admin: true }, orderId, input, new Date(), saveIdOf_(input)).result);
  });
}

/**
 * The Admin's Cancel of any order (owner S17-10): it counts nowhere from then on; `Activity` row `order_cancelled` with
 * `rep` = `admin`. The reply carries the order.
 * @param {any} k his link code
 * @param {any} orderId
 * @param {any} input { saveId }
 */
function adminPageCancelOrder(k, orderId, input) {
  return forAdminPage_(() => {
    const { diary } = requireAdminLink_(k);
    return withVersion_(diary, saveCancelOrder_(diary, { admin: true }, orderId, input, new Date(), saveIdOf_(input)).result);
  });
}
