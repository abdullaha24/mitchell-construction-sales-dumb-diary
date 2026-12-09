// @ts-check
// Hand over customers (owner S17-11, spec 017 §3.3): Sales Diary → Hand over customers opens a window like the
// Links window. The Admin picks who from and who to, then all his customers or the ones he ticks, confirms, and
// they move with all their sites in one locked run. Orders keep their `rep`: the credit stays with whoever won them.
//
// Order of the writes (so a cut-off run is finished by running the same hand-over again): one `handover` row per
// customer in `Activity` first (they carry the run's `save_id`, so a run again does not write them twice); then
// the sites' `rep` and `region`; the parties' `rep` and `region` LAST, so a customer that was not finished still
// shows under the first salesman and is found again.
//
// SAFETY: `ownerHandOver…` are public (the window calls them with google.script.run); each first checks that the
// signed-in owner is running it. Values returned to the window are plain (no Dates). A phone shows only as its
// last 3 digits.

/** A hand-over run's ID from the window (one per tap, kept when a tap is repeated after a failure). */
const HANDOVER_SAVE_ID = /^[A-Za-z0-9-]{6,60}$/;

/**
 * Who the window offers. From: every salesman code that holds a customer or a site (in `Parties` or `Sites`), whether
 * or not he is in Rep_Mapping now (a man who has left must be handed over from). To: the salesmen in Rep_Mapping now.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Date} now
 * @returns {{ ok: true, from: Array<{ rep: string, label: string, parties: number, sites: number }>, to: Array<{ rep: string, region: string, label: string }> } | Failure}
 */
function handOverOptions_(diary, now) {
  if (!schemaV2_(diary)) return fail_('Hand over customers works after Move to v2.');
  const known = knownSalesmen_(now);
  if (!known.ok) return known;
  /** @type {Map<string, { parties: number, sites: number }>} */
  const held = new Map();
  const bump = (/** @type {any} */ code, /** @type {'parties' | 'sites'} */ what) => {
    const rep = tidyCode_(code);
    if (!rep) return;
    const entry = held.get(rep) || { parties: 0, sites: 0 };
    entry[what]++;
    held.set(rep, entry);
  };
  for (const r of readTab_(diary, DIARY_TABS.parties).rows) if (text_(r.party_id)) bump(r.rep, 'parties');
  for (const r of readTab_(diary, DIARY_TABS.sites).rows) if (text_(r.site_id)) bump(r.rep, 'sites');
  const current = new Set(known.salesmen.map((s) => s.rep));
  return {
    ok: true,
    from: [...held.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([rep, n]) => ({
      rep, label: `${rep}${current.has(rep) ? '' : ' (not in the list now)'}: ${n.parties} customers, ${n.sites} sites`, parties: n.parties, sites: n.sites,
    })),
    to: known.salesmen.map((s) => ({ rep: s.rep, region: s.region, label: `${s.rep} (${s.region})` })),
  };
}

/**
 * One salesman's customers for the tick list: name, area, phone as its last 3 digits, how many open sites and
 * orders it holds.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {any} from a salesman's code
 * @returns {{ ok: true, parties: Array<{ id: string, name: string, area: string, phone: string, openSites: number, orders: number }> } | Failure}
 */
function handOverList_(diary, from) {
  if (!schemaV2_(diary)) return fail_('Hand over customers works after Move to v2.');
  const rep = typeof from === 'string' ? tidyCode_(from) : '';
  if (!rep) return fail_('Pick who the customers are handed over from.');
  const st = summaryStages_();
  /** @type {Map<string, number>} */
  const open = new Map();
  for (const r of readTab_(diary, DIARY_TABS.sites).rows) {
    const id = text_(r.party_id);
    if (id && text_(r.stage) !== st.won && text_(r.stage) !== st.lost) open.set(id, (open.get(id) || 0) + 1);
  }
  /** @type {Map<string, number>} */
  const counted = new Map();
  for (const o of readOrderFacts_(diary)) if (o.status === 'ok' && o.party) counted.set(o.party, (counted.get(o.party) || 0) + 1);
  const parties = readTab_(diary, DIARY_TABS.parties).rows.filter((r) => text_(r.party_id) && tidyCode_(r.rep) === rep).map((r) => {
    const id = text_(r.party_id);
    return { id, name: text_(r.party_name) || id, area: text_(r.default_area), phone: maskPhone_(phoneText_(r.contact_phone)),
      openSites: open.get(id) || 0, orders: counted.get(id) || 0 };
  });
  return { ok: true, parties };
}

/**
 * Moves customers from one salesman to another (owner S17-11): the parties and all their sites change `rep` and
 * `region` in one locked run; one `handover` row per party in `Activity` (`rep` admin, `note` "FROM → TO"). Orders
 * keep their `rep`. A cut-off run is finished by running it again (with the same `saveId`: no row twice).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {string} from the code the customers are with now (any code that holds some)
 * @param {{ rep: string, region: string }} to a salesman in Rep_Mapping now
 * @param {string[] | null} partyIds the customers to move; null: all of his
 * @param {Date} now
 * @param {string} [saveId]
 * @returns {{ ok: true, parties: number, sites: number } | Failure}
 */
function handOverParties_(diary, from, to, partyIds, now, saveId = '') {
  return withScriptLock_(() => {
    if (!schemaV2_(diary)) return fail_('Hand over customers works after Move to v2.');
    if (from === to.rep) return fail_('Pick two different salesmen.');
    // "All his customers" includes his sites that have no customer yet (hand-typed ones): they get theirs first, then move with it.
    if (!partyIds) linkBlankSites_(diary, now, from);
    const parties = readTab_(diary, DIARY_TABS.parties);
    const sites = readTab_(diary, DIARY_TABS.sites);
    const his = parties.rows.filter((r) => tidyCode_(r.rep) === from && text_(r.party_id));
    const chosen = partyIds ? his.filter((r) => partyIds.includes(text_(r.party_id))) : his;
    if (partyIds && chosen.length !== new Set(partyIds).size) return fail_("Some of those customers aren't his.");
    if (!chosen.length) return fail_('He has no customers to hand over.');
    const moving = new Set(chosen.map((r) => text_(r.party_id)));
    const mine = sites.rows.filter((r) => moving.has(text_(r.party_id)));
    // 1. The record first (not twice for one run), 2. the sites, 3. the parties last.
    const activity = readActivityTail_(diary, Infinity);
    const written = saveId ? new Set(columnValues_(activity.sheet, activity.columns.save_id).map(text_)) : new Set();
    const rows = chosen.filter((r) => !written.has(`${saveId}:${text_(r.party_id)}`));
    if (rows.length) {
      const [ids] = activityIds_(activity, rows.length);
      appendRows_(activity.sheet, rows.map((r, i) => rowFor_(activity.columns, textify_({
        activity_id: ids[i], timestamp: now, rep: ADMIN_ACTOR, site_id: '', action: 'handover', party_id: text_(r.party_id),
        note: `${from} → ${to.rep}`, save_id: saveId ? `${saveId}:${text_(r.party_id)}` : '',
      }))));
    }
    // (`rep` is the key a cut-off run is found by, so it is written after `region`, parties last of all.)
    writeColumnCells_(sites, 'region', new Map(mine.map((r) => [/** @type {number} */ (r._row), asText_(to.region)])));
    writeColumnCells_(sites, 'rep', new Map(mine.map((r) => [/** @type {number} */ (r._row), asText_(to.rep)])));
    writeColumnCells_(parties, 'region', new Map(chosen.map((r) => [/** @type {number} */ (r._row), asText_(to.region)])));
    writeColumnCells_(parties, 'rep', new Map(chosen.map((r) => [/** @type {number} */ (r._row), asText_(to.rep)])));
    return { ok: true, parties: chosen.length, sites: mine.length };
  });
}

/**
 * Sales Diary → Hand over customers: opens the window.
 */
function menuHandOver() {
  requireOwner_('do this');
  const page = HtmlService.createHtmlOutputFromFile('HandOver').setWidth(760).setHeight(640);
  SpreadsheetApp.getUi().showModalDialog(page, 'Hand over customers');
}

/**
 * The window's From and To lists.
 * @returns {ReturnType<typeof handOverOptions_>}
 */
function ownerHandOverOptions() {
  requireOwner_('do this');
  return handOverOptions_(openSalesDiary_(), new Date());
}

/**
 * The customers of the salesman picked as From.
 * @param {any} from
 * @returns {ReturnType<typeof handOverList_>}
 */
function ownerHandOverList(from) {
  requireOwner_('do this');
  return handOverList_(openSalesDiary_(), from);
}

/**
 * Does the hand-over the window asked for (after its confirm step). To must be a salesman in Rep_Mapping now;
 * From any code that holds customers.
 * @param {any} from a salesman code
 * @param {any} to a salesman code in Rep_Mapping
 * @param {any} partyIds an array of party IDs, or null for all of his customers
 * @param {any} saveId the window's ID for this run
 * @returns {{ ok: true, parties: number, sites: number, message: string } | Failure}
 */
function ownerHandOver(from, to, partyIds, saveId) {
  requireOwner_('do this');
  const now = new Date();
  const diary = openSalesDiary_();
  if (typeof from !== 'string' || typeof to !== 'string' || (partyIds !== null && !Array.isArray(partyIds)) ||
      (partyIds && partyIds.some((/** @type {any} */ id) => typeof id !== 'string')) || typeof saveId !== 'string' || !HANDOVER_SAVE_ID.test(saveId)) {
    return fail_('Pick who from, who to and the customers again.');
  }
  const known = knownSalesmen_(now);
  if (!known.ok) return known;
  const target = known.salesmen.find((s) => s.rep === tidyCode_(to));
  if (!target) return fail_("That isn't one of your salesmen now.");
  const done = handOverParties_(diary, tidyCode_(from), { rep: target.rep, region: target.region }, partyIds, now, saveId);
  if (!done.ok) return done;
  return { ...done, message: `Done: ${done.parties} customer(s), ${done.sites} site(s) now with ${target.rep}. Their past orders stay with ${tidyCode_(from)}.` };
}
