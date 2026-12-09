// @ts-check
// The functions a salesman's page calls (spec 003). Public, so ANYONE can call them with any
// arguments: each one first checks the link code and accepts only a working salesman link.
// Who he is (code, region) always comes from the server, never from the page. Replies hold
// only his own sites; about other salesmen, only yes/no (ADR-0004). No Dates in replies.

const NO_LINK_MESSAGE = "This link doesn't work. Ask the admin for a new one.";
const TRY_AGAIN_MESSAGE = 'Something went wrong. Try again in a minute.';

/** The Sales Diary the running salesman call opened (requireRep_), for the version stamp. @type {GoogleAppsScript.Spreadsheet.Spreadsheet | null} */
let stampDiary_ = null;

/**
 * Runs a salesman function so that only our own plain messages reach his page; Google's own
 * error text (which can name sheets or IDs) becomes "Something went wrong".
 * @template T
 * @param {() => T} work
 * @returns {T}
 */
function forSalesman_(work) {
  stampDiary_ = null;
  try {
    return stamped_(work());
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    throw new Error([NO_LINK_MESSAGE, BUSY_MESSAGE, NOT_YOURS_MESSAGE].includes(message) ? message : TRY_AGAIN_MESSAGE);
  }
}

/**
 * Once the sheet is on v2, every reply of an object carries the page version this server goes with and the web app's address
 * (spec 017 §8.2.7a): a page built with another version shows "New version — tap to reload" once its saves have gone.
 * Until then replies are exactly what they always were. The address holds no code (the page adds its own).
 * @template T
 * @param {T} reply
 * @returns {T}
 */
function stamped_(reply) {
  if (!reply || typeof reply !== 'object' || Array.isArray(reply)) return reply;
  // (the same v2 test as doGet and `withVersion_`: the flag AND both tabs; the diary this call opened)
  if (!stampDiary_ || !schemaV2_(stampDiary_)) return reply;
  return { ...reply, appVersion: APP_VERSION, appUrl: WEB_APP_URL };
}

/**
 * The salesman behind a link code (with his own target this month, spec 006), and the Sales
 * Diary opened once for the whole call (spec 005), or an error with the "doesn't work" message.
 * @param {any} k
 * @returns {{ salesman: HisSelf, diary: GoogleAppsScript.Spreadsheet.Spreadsheet, same: string[] }} `same`: the
 *   scrambles of his working links (spec 015 fix round 3)
 */
function requireRep_(k) {
  if (!isWellFormedCode_(k)) throw new Error(NO_LINK_MESSAGE); // no sheet opened for junk
  const diary = openSalesDiary_();
  const visitor = whoIsVisiting_(k, diary);
  if (visitor.kind !== 'rep') throw new Error(NO_LINK_MESSAGE);
  stampDiary_ = diary;
  return { salesman: { rep: visitor.rep, region: visitor.region, target: visitor.target }, diary, same: visitor.same };
}

/** @typedef {{ rep: string, region: string, target: MonthTarget | null }} HisSelf */

/**
 * Everything his page needs: his sites, the pick-lists, his own target this month (spec 006),
 * Google's clock, so his page knows "today" even if the phone's clock is wrong, and (spec 017 M1) his
 * scoreboard, worked out from the same `Sites` read (the page used to ask for it in a second trip).
 * A scoreboard that can't be worked out is left out: it never stops his list from opening.
 * @param {HisSelf} salesman
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 */
function loadFor_(salesman, diary) {
  const lists = readTab_(diary, DIARY_TABS.lists);
  const sitesTab = readTab_(diary, DIARY_TABS.sites);
  const now = new Date();
  /** @type {ReturnType<typeof scoreboardFor_> | undefined} */
  let scoreboard;
  try {
    scoreboard = scoreboardFor_(diary, salesman, now, sitesTab);
  } catch (e) { /* left out */ }
  return {
    ok: true,
    rep: salesman.rep,
    region: salesman.region,
    today: dayKey_(now),
    now: now.getTime(),
    target: salesman.target,
    sites: sitesOf_(sitesTab, salesman.rep),
    ...choicesFor_(lists, salesman.region),
    rules: pageRules_(),
    ...(scoreboard ? { scoreboard } : {}),
  };
}

/**
 * The stage rules, so a page asks for the same things the server checks (spec 004). The same for
 * the salesman's page and the admin's (spec 008).
 */
function pageRules_() {
  return {
    stages: STAGES, valueStages: VALUE_STAGES, numberStages: NUMBER_STAGES,
    closedStages: CLOSED_STAGES, lostStage: LOST_STAGE, paymentTerms: PAYMENT_TERMS, hotStages: HOT_STAGES,
    coldDays: COLD_DAYS,
  };
}

/**
 * His page's data.
 * @param {any} k his link code
 */
function repLoad(k) {
  return forSalesman_(() => {
    const { salesman, diary, same } = requireRep_(k);
    // Spec 015 fix round 3: the scrambles of his working links, so his page takes over (and stops)
    // only a link of his that no longer works, never another working one.
    // Spec 017 M3: on a v2 sheet his customers, orders and context tags come too.
    return { ...(schemaV2_(diary) ? loadV2_(salesman, diary) : loadFor_(salesman, diary)), links: same };
  });
}

/**
 * Checks a number as he types it: is it a real number, does someone else in the team have it
 * (yes/no only), and which of his own sites have it, as a main or an earlier contact (spec 011).
 * The site he is changing (`siteId`, one of his own) is never matched.
 * @param {any} k his link code
 * @param {any} phone
 * @param {any} [siteId]
 */
function repCheckPhone(k, phone, siteId) {
  return forSalesman_(() => {
    const tidy = tidyPhone_(phone);
    const { salesman, diary } = requireRep_(k);
    if (!tidy.ok) return { ok: true, valid: false, team: false, mine: [] };
    if (!tidy.phone) return { ok: true, valid: true, team: false, mine: [] };
    const sites = readTab_(diary, DIARY_TABS.sites);
    // Only one of his own sites can be skipped: skipping another salesman's would tell him its number.
    const skip = findHisRow_(sites, siteId, salesman.rep) ? String(siteId) : '';
    const owners = phoneOwners_(sites, tidy.phone, salesman.rep, skip);
    return { ok: true, valid: true, team: owners.team, mine: owners.mine };
  });
}

/**
 * Saves a new site for him. The reply carries only the new site's card (and his areas if one was
 * added), or { ok: false, message } if something he typed needs fixing. `warning` repeats the
 * duplicate check, in case he tapped Save before the check while typing came back.
 * @param {any} k his link code
 * @param {any} input { name, buyerType, contactName, phone, products, area, followUp, saveId }
 */
function repAddSite(k, input) {
  return forSalesman_(() => {
    const { salesman, diary } = requireRep_(k);
    const outcome = saveNewSite_(diary, salesman, input, new Date(), saveIdOf_(input));
    if (!outcome.result || !outcome.result.ok) return outcome.result;
    // The same form sent again with changes after its first save landed: never make the site
    // twice; tell him it's already saved.
    const notice = outcome.repeat && outcome.changed
      ? 'This site was already saved. Open it from your list to change anything.' : '';
    return { ...outcome.result, notice };
  });
}

/**
 * A one-time save ID from the page, or '' if it isn't one.
 * @param {any} input
 */
function saveIdOf_(input) {
  return input && typeof input.saveId === 'string' && /^[A-Za-z0-9]{8,40}$/.test(input.saveId) ? input.saveId : '';
}


/**
 * Saves an Update to one of his sites (spec 004). The reply carries only that site's card, or
 * { ok: false, message }. Checks run inside the lock (saveUpdate_). Spec 015: ✓ Met is an Update
 * with the note "Met"; No answer one with `noAnswer: true` (the card keeps its last note); both
 * send the exact follow-up date. + New order (`order: { value, terms }`) goes here too (saveOrder_).
 * @param {any} k his link code
 * @param {any} siteId
 * @param {any} input { stage, value, terms, lostReason, followUp, note, phone, saveId, noAnswer } or
 *   { order: { value, terms }, note, saveId }
 */
function repUpdateSite(k, siteId, input) {
  return forSalesman_(() => {
    const { salesman, diary } = requireRep_(k);
    // Spec 017 M3: a Log outcome (`outcome`) on a v2 sheet: the honest-work rules, on the server (outcome.js).
    if (input && typeof input === 'object' && input.outcome !== undefined) {
      if (!schemaV2_(diary)) return fail_(OLD_DIARY_MESSAGE);
      return replyOf_(saveOutcome_(diary, salesman, siteId, input, new Date(), saveIdOf_(input)));
    }
    const order = input && typeof input === 'object' && input.order;
    const outcome = (order ? saveOrder_ : saveUpdate_)(diary, salesman, siteId, input, new Date(), saveIdOf_(input));
    // + New order sent again changed: never run again (report), and he is told (spec 015).
    return order && outcome.repeat && outcome.changed && outcome.result && outcome.result.ok
      ? { ...outcome.result, notice: ALREADY_SAVED_MESSAGE } : outcome.result;
  });
}

/**
 * Saves Edit details for one of his sites (spec 004). The reply carries only that site's card
 * (and his areas if one was added), or { ok: false, message }. Checks run inside the lock.
 * @param {any} k his link code
 * @param {any} siteId
 * @param {any} input { name, buyerType, contactName, phone, products, area, saveId }
 */
function repEditSite(k, siteId, input) {
  return forSalesman_(() => {
    const { salesman, diary } = requireRep_(k);
    // Only Edit details' own shape: a save of another kind (an order, a customer) that reached here by mistake (a page
    // from before the new kinds) is refused, never taken for a site edit (spec 017 M3 fix round 1).
    if (!input || typeof input !== 'object' || typeof input.name !== 'string' ||
      ['outcome', 'orderDay', 'value', 'terms', 'partyId', 'order', 'stage', 'followUp', 'lostReason', 'buyer'].some((key) => key in input)) {
      return fail_('This save does not belong here. Reload the page and do it again.');
    }
    return saveDetails_(diary, salesman, siteId, input, new Date(), saveIdOf_(input)).result;
  });
}

/**
 * Saves a Snooze for one of his sites (spec 007): its follow-up moves to Tomorrow, 3 days or
 * 1 week from today, without the Update screen. The reply carries only that site's card, or
 * { ok: false, message }. Checks run inside the lock (saveSnooze_).
 * @param {any} k his link code
 * @param {any} siteId
 * @param {any} input { followUp: 'tomorrow' | '3days' | '1week', saveId }
 */
function repSnoozeSite(k, siteId, input) {
  return forSalesman_(() => {
    const { salesman, diary } = requireRep_(k);
    return saveSnooze_(diary, salesman, siteId, input, new Date(), saveIdOf_(input)).result;
  });
}

/**
 * Which of his recent saves already reached the sheet (spec 005): asked when his page reopens with
 * saves it never heard back about, and before each save is sent again by itself (spec 015), so
 * none is shown as unsaved or run twice. Only his own save IDs can match (keyed by his code).
 * Sends nothing new. `since` (spec 015, ADR-0014): when a save waited longer than the 6-hour
 * memory may keep it, the time (ms, Google's clock) from which `Activity` is also searched for its
 * `save_id`; `from` in the reply says from when it was searched.
 * @param {any} k his link code
 * @param {any} saveIds up to 50 one-time save IDs
 * @param {any} [since]
 * @returns {{ ok: true, landed: string[], from?: number }}
 */
function repSaveStatus(k, saveIds, since) {
  return forSalesman_(() => {
    const { salesman, diary } = requireRep_(k);
    return { ok: true, ...landedSaves_(salesman.rep, saveIds, diary, since, new Date()) };
  });
}

/**
 * Which of up to 50 one-time save IDs were saved under `who` (a salesman's code, or the admin's
 * key): nobody can learn about anyone else's saves. The 6-hour memory first; then, only if `since`
 * is a time that has come and some ID is not found, `Activity`'s `save_id` column, wherever the rows are
 * (spec 017: narrow, order-independent). `from: 0` says "searched for certain", and is given only while
 * `since` is no older than PENDING_KEEP_MS less a day (a save older than that may have left a pending
 * entry that has since been purged: the page then says "Not sure"). An ID that isn't found but has a
 * durable `pending:` entry (it began writing, fix round 4) is listed in `unsure`: only that ID is
 * non-committal; the page says "Not sure" for it.
 * @param {string} who
 * @param {any} saveIds
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {any} since
 * @param {Date} now
 * @returns {{ landed: string[], from?: number, unsure?: string[] }}
 */
function landedSaves_(who, saveIds, diary, since, now) {
  const ids = (Array.isArray(saveIds) ? saveIds.slice(0, 50) : [])
    .filter((id) => typeof id === 'string' && /^[A-Za-z0-9]{8,40}$/.test(id));
  const cache = CacheService.getScriptCache();
  const inCache = new Set(ids.filter((id) => cache.get(`save:${who}:${id}`) !== null));
  if (inCache.size === ids.length || typeof since !== 'number' || !isFinite(since) || since > now.getTime()) {
    return { landed: ids.filter((id) => inCache.has(id)) };
  }
  const found = landedIds_(diary, who, ids.filter((id) => !inCache.has(id)));
  const props = PropertiesService.getScriptProperties();
  // (an entry younger than 6 minutes may be a save still running: not "unsure" yet)
  const unsure = ids.filter((id) => {
    if (inCache.has(id) || found.has(id)) return false;
    const kept = props.getProperty(`pending:${who}:${id}`);
    if (kept === null) return false;
    let at = 0;
    try { at = Number(JSON.parse(kept).at) || 0; } catch (e) { at = 0; }
    return now.getTime() - at >= 6 * 60 * 1000;
  });
  const certain = since >= now.getTime() - PENDING_KEEP_MS + 24 * 60 * 60 * 1000;
  return {
    landed: ids.filter((id) => inCache.has(id) || found.has(id)),
    ...(certain ? { from: 0 } : {}),
    ...(unsure.length ? { unsure } : {}),
  };
}
