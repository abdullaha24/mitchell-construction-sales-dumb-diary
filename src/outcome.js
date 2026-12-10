// @ts-check
// Log outcome (spec 017 M3, §4.2, owner S17-3): the salesman's v2 save of what happened on a site, with the honest-work
// rules enforced HERE, never trusted to the page. `repUpdateSite` sends it (`input.outcome`); the old Update shape
// (no `outcome`) still runs through saveUpdate_.
//
// What counts as real work (worked_at, "sites worked", resets going cold and the push count):
//   a stage move, a confirmed order, a changed quote Rs., a typed note, a context tag, a number added, No answer.
// An update with none of those is an empty date push: it is saved as a `snooze` (push_count + 1, no worked_at, no note),
// and the reply says so. A site pushed 3 times with no progress (ZOMBIE_PUSHES) is a zombie: a ✓ Met / Progress or an
// empty push on it, with no stage move, is refused unless he answered "Still alive" (`alive: true`) AND gave a context
// tag; Snooze (repSnoozeSite with `v2`) is refused outright (saveSnooze_). Every write follows M1's rules: all reads and
// IDs first, the durable `pending:` entry, the writes (party, site, order), the `Activity` rows LAST (the marker).

/** What each outcome chip moves a site to ('' = it stays where it is). A function: a top-level const may not use another file's. */
function outcomeStage_(/** @type {string} */ outcome) {
  /** @type {Object<string, string>} */
  const stages = { met: '', noanswer: '', sample: STAGES[1], quote: STAGES[2], won: STAGES[3], lost: STAGES[4] };
  return Object.prototype.hasOwnProperty.call(stages, outcome) ? stages[outcome] : null;
}

/**
 * THE honest-work rule of Log outcome (spec 017 §4.2), as one pure function. The page has a twin (`workVerdict` in
 * client/shared/work-rule.js, between its BEGIN / END markers); tests/workrule.test.js runs both over a table of inputs and
 * through saveOutcome_ itself, so the page shows what the server will do. A blank Rs. (`w.value` null) on the stage a site
 * is at means "unchanged", never 0.
 * @param {{ valueStages: string[], closedStages: string[], zombiePushes: number, noAnswerResets: boolean }} r
 * @param {{ stage: string, value: number | null, terms: string, followUp: string, pushes: number }} b the site now
 * @param {{ outcome: string, stage: string, value: number | null, terms: string, followUp: string, tag: string, note: string, phone: string, alive: boolean }} w what he sends
 * @returns {{ stageChanged: boolean, money: boolean, real: boolean, zombie: boolean, nothing: boolean, push: boolean }}
 */
function workVerdict_(r, b, w) {
  const valued = r.valueStages.includes(w.stage);
  const same = w.stage === b.stage;
  const unchanged = valued && same && w.value === null;
  const value = unchanged ? b.value : w.value;
  const terms = unchanged ? b.terms : w.terms;
  const stageChanged = !same;
  const money = valued && (value !== b.value || terms !== b.terms);
  const real = stageChanged || money || !!w.tag || !!w.note || w.outcome === 'noanswer' || !!w.phone;
  // A bare No answer is work (worked_at); whether it also resets the push count is ONE switch (NO_ANSWER_RESETS_PUSHES): when
  // it does not, it counts as one more push and meets the zombie question like an empty push does.
  const push = w.outcome === 'noanswer' && !stageChanged && !money && !w.tag && !w.note && !w.phone && !r.noAnswerResets;
  // (a push that keeps its date is "nothing to save" first: checkUpdate_ says so before anything else is asked)
  const nothing = !real && w.followUp === b.followUp;
  // pushed 3 times with no progress: a ✓ Met or an empty push that moves nothing, unless he said it is still alive
  const zombie = !nothing && b.pushes >= r.zombiePushes && !stageChanged && (w.outcome === 'met' || !real || push) && !w.alive;
  return { stageChanged, money, real, zombie, nothing, push };
}

/** The rule's stage lists, from the server's constants. */
/** Does a bare No answer reset the 3-push zombie count? (the owner's call; the one place it is decided) */
const NO_ANSWER_RESETS_PUSHES = false;
function workRules_() { return { valueStages: VALUE_STAGES, closedStages: CLOSED_STAGES, zombiePushes: ZOMBIE_PUSHES, noAnswerResets: NO_ANSWER_RESETS_PUSHES }; }

/** A context tag as the Lists have it: spaces tidied the same way on both sides, so a tag never fails on its spacing. */
function tagKey_(/** @type {any} */ v) { return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''; }

const SNOOZED_NOTICE = 'Saved as Snooze — add a note or tag to count it as work.';
const NOTHING_NOTICE = 'Nothing to save. Add a note or tag, or pick a new date.';
const ZOMBIE_MESSAGE = 'Pushed 3 times with no progress. Still alive?';
const TAG_MESSAGE = 'That tag is not in the list. Reload and try again.';

/**
 * The active `outcome_tag` values of `Lists` (the one-tap context tags), in sheet order.
 * @param {Tab} lists
 * @returns {string[]}
 */
function outcomeTagsOf_(lists) {
  return lists.rows
    .filter((r) => looseText_(r.list) === 'outcome_tag' && isActiveCell_(r.active) && !isBlank_(r.value))
    .map((r, i) => ({ value: tagKey_(String(r.value)), sort: Number(r.sort), i }))
    .sort((a, b) => (isFinite(a.sort) ? a.sort : Infinity) - (isFinite(b.sort) ? b.sort : Infinity) || a.i - b.i)
    .map((r) => r.value)
    .filter((v, i, all) => all.indexOf(v) === i);
}

/**
 * The refusal that makes the page ask "Still alive?" (the site as it is, so his card is right).
 * @param {Object<string, any>} row
 */
function zombieReply_(row) {
  return { ok: false, zombie: true, message: ZOMBIE_MESSAGE, site: repCardOf_(row) };
}

/**
 * Saves a Log outcome for one of his sites **inside the lock** (see the file's header for the rules).
 * `input`: { outcome: 'met' | 'noanswer' | 'sample' | 'quote' | 'won' | 'lost', tag, value, terms, lostReason, followUp
 * (an exact day), note, phone, products (Won), alive, fromStage, saveId }. The stage comes from the outcome, never from
 * the page. A save sent again with the same ID is never run twice.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {{ rep: string, region: string }} salesman
 * @param {any} siteId
 * @param {any} input
 * @param {Date} now
 * @param {string} saveId
 * @returns {SaveOutcome}
 */
function saveOutcome_(diary, salesman, siteId, input, now, saveId) {
  const key = salesman.rep;
  return oncePerSave_(key, saveId, fingerprintOf_(siteId, input), 'report', (_redo, gate) => {
    const sites = readTab_(diary, DIARY_TABS.sites);
    const activity = readActivityTail_(diary, Infinity);
    const lists = readTab_(diary, DIARY_TABS.lists);
    const row = hisRow_(sites, siteId, key);
    if (savedRow_(savedRows_(activity, key, saveId), key, saveId)) return { ok: true, site: repCardOf_(row), warning: noWarning_() };
    const unsure = unsureReply_(gate, false, () => repCardOf_(row));
    if (unsure) return unsure;
    if (!input || typeof input !== 'object') return fail_('Something went wrong. Try again.');
    const outcome = typeof input.outcome === 'string' ? input.outcome : '';
    const target = outcomeStage_(outcome);
    if (target === null) return fail_('Something went wrong. Try again.');
    const before = currentSiteOf_(row);
    const today = dayKey_(now);
    // He was looking at another stage than the sheet has (the Admin moved it): he sees the site as it is and decides again.
    if (typeof input.fromStage === 'string' && input.fromStage !== before.stage) {
      return { ok: false, changed: true, message: CHANGED_MESSAGE, site: repCardOf_(row) };
    }
    const choices = choicesFor_(lists, salesman.region);
    const stage = target || before.stage;
    const noAnswer = outcome === 'noanswer';
    if ((outcome === 'met' || noAnswer) && CLOSED_STAGES.includes(before.stage)) return fail_('Won and Lost sites have no follow-up.');
    if (input.tag !== undefined && input.tag !== null && typeof input.tag !== 'string') return fail_(TAG_MESSAGE);
    const tag = tagKey_(input.tag);
    if (tag && !outcomeTagsOf_(lists).includes(tag)) return fail_(TAG_MESSAGE);
    const note = tidyText_(input.note, LIMITS.note);
    if (note === null) return fail_(`The note is too long (${LIMITS.note} letters at most).`);
    // Staying at a Rs. stage (Met on a quote): the Rs. stay unless he sent new ones.
    const keepsMoney = stage === before.stage && VALUE_STAGES.includes(stage) && isBlank_(input.value);
    // (the tag or "No answer" stands in for a note so a bare tag is "something to save"; the real note is set below)
    const checked = checkUpdate_({
      stage, value: keepsMoney ? before.value : input.value, terms: keepsMoney ? before.terms : input.terms,
      lostReason: input.lostReason, followUp: input.followUp, phone: input.phone,
      note: stage === LOST_STAGE ? note : note || tag || (noAnswer ? 'No answer' : ''),
    }, before, choices, today);
    if (!checked.ok) return checked;
    const update = { ...checked.update, note };
    const pushes = countOf_(row.push_count);
    const verdict = workVerdict_(workRules_(), { stage: before.stage, value: before.value, terms: before.terms, followUp: before.followUp, pushes }, {
      outcome, stage: update.stage, value: isBlank_(input.value) ? null : update.value, terms: update.terms, followUp: update.followUp, tag, note,
      phone: update.phone, alive: input.alive === true,
    });
    const { stageChanged, real } = verdict;
    const moneyChanged = verdict.money;
    // The zombie rule (S17-3), on the server: a ✓ Met (or an empty push) with no stage move on a site pushed 3 times.
    if (verdict.zombie) return zombieReply_(row);
    if (pushes >= ZOMBIE_PUSHES && !stageChanged && (outcome === 'met' || !real || verdict.push) && !tag) return fail_('Tap a tag to show it is still alive.');
    const followUp = update.followUp ? dayStart_(update.followUp) : '';
    const warning = update.phone ? phoneOwners_(sites, update.phone, tidyCode_(row.rep), text_(row.site_id)) : noWarning_();

    // Nothing to save: an empty push that keeps the follow-up he already has is not a push either.
    if (verdict.nothing) return { ok: true, site: repCardOf_(row), warning, nothing: true, notice: NOTHING_NOTICE };
    // An empty date push: a snooze (never work, never resets going cold, one more push).
    if (!real) {
      const v2 = v2PlanParty_(diary, row, sites, activity, now, saveId || '');
      /** @type {Object<string, any>} */
      const snoozeCells = { next_followup: followUp, updated_at: now, ...(v2 ? v2.siteCells : {}), ...v2PushCell_(row, pushes + 1) };
      const [ids] = activityIds_(activity, 1 + (v2 ? v2.extra : 0));
      const snoozed = [rowFor_(activity.columns, textify_({
        activity_id: ids[0], timestamp: now, rep: key, site_id: text_(row.site_id), action: 'snooze', next_followup: followUp,
        save_id: saveId || '', ...(v2 ? v2.activity : {}),
      }))].concat(v2 ? v2.extraRows(ids.slice(1), key, text_(row.site_id)) : []);
      gate.begin({ siteId: text_(row.site_id), ids });
      writesV2_(v2, text_(row.site_id), () => writeRowPatch_(sites, row, textify_(snoozeCells)));
      appendRows_(activity.sheet, snoozed);
      return { ok: true, site: repCardOf_({ ...row, ...snoozeCells }), warning, demoted: true, notice: SNOOZED_NOTICE };
    }

    // Real work. Products of a Won order (his pick; the site's own if he sent none).
    /** @type {string | undefined} */
    let products;
    if (outcome === 'won' && input.products !== undefined) {
      const own = choices.categories.concat(before.products.filter((p) => !choices.categories.includes(p)));
      if (!Array.isArray(input.products) || input.products.some((/** @type {any} */ p) => typeof p !== 'string' || !own.includes(p))) {
        return fail_('A product is not in the list. Reload and try again.');
      }
      products = own.filter((c) => input.products.includes(c)).join(PRODUCTS_SEPARATOR);
    }
    /** @type {Object<string, any>} */
    const cells = { updated_at: now, worked_at: now };
    if (stageChanged) cells.stage = update.stage;
    if (moneyChanged) {
      cells.value_rs = update.value;
      cells.payment_terms = update.terms;
    }
    if (update.lostReason !== before.lostReason) cells.lost_reason = update.lostReason;
    if (update.followUp !== before.followUp) cells.next_followup = followUp;
    if (note) {
      cells.last_note = note;
      cells.note_at = now;
    }
    if (tag) cells.last_outcome = tag;
    if (noAnswer) cells.no_answer_at = now;
    else if (!isBlank_(row.no_answer_at)) cells.no_answer_at = '';
    if (update.phone) {
      cells.contact_phone = update.phone;
      const earlier = earlierWithout_(row.earlier_contacts, update.phone);
      if (earlier !== null) cells.earlier_contacts = earlier;
    }
    if (products !== undefined && products !== before.products.join(PRODUCTS_SEPARATOR)) cells.products = products;
    const v2 = v2PlanUpdate_(diary, key, row, before, update, {
      orderDay: input.orderDay, noAnswer, tag, orderNote: note, ...(products !== undefined ? { orderProducts: products } : {}),
    }, activity, now, saveId || '');
    if (!v2.ok) return v2;
    Object.assign(cells, v2.siteCells);
    const [ids] = activityIds_(activity, 1 + v2.extra);
    const money = VALUE_STAGES.includes(update.stage) && (stageChanged || moneyChanged);
    const rows = [rowFor_(activity.columns, textify_({
      activity_id: ids[0], timestamp: now, rep: key, site_id: text_(row.site_id), action: stageChanged ? 'stage_change' : 'update',
      from_stage: stageChanged ? before.stage : '', to_stage: stageChanged ? update.stage : '',
      value_rs: money && update.value !== null ? update.value : '', payment_terms: money ? update.terms : '',
      lost_reason: update.lostReason, note: [note, noAnswer && !note ? 'No answer' : '', update.phone ? `Phone added ${update.phone}` : ''].filter(Boolean).join(' · '),
      next_followup: followUp, save_id: saveId || '', outcome_tag: tag, ...v2.activity,
    }))].concat(v2.extraRows(ids.slice(1), key, text_(row.site_id)));
    gate.begin({ siteId: text_(row.site_id), ids });
    writesV2_(v2, text_(row.site_id), () => writeRowPatch_(sites, row, textify_(cells), ['contact_phone']));
    appendRows_(activity.sheet, rows); // last: the marker
    // (a win's order comes with the reply: the page puts the real order where its temporary one was)
    return { ok: true, site: repCardOf_({ ...row, ...cells }), warning, ...(v2.order ? { order: orderCard_(orderFactOf_({ ...v2.order, _row: 0 })) } : {}) };
  });
}
