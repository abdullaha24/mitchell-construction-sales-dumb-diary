// @ts-check
// A salesman's customers (`Parties`, spec 017 M3, ADR-0018): adding and editing one, and how the page reads one.
// Every save here follows M1's rules (all reads and IDs first, the durable `pending:` entry, the writes, the `Activity`
// row LAST as the marker) and reaches only his own parties (ADR-0004: a party is one salesman's).

/**
 * A party as his page holds it (no totals: those are worked out from his orders). Works on a `Parties` row and on
 * the values of a row about to be written.
 * @param {Object<string, any>} r
 */
function partyCoreOf_(r) {
  return {
    id: text_(r.party_id), name: text_(r.party_name), buyerType: text_(r.buyer_type), contactName: text_(r.contact_name),
    phone: phoneText_(r.contact_phone), area: text_(r.default_area),
    earlier: earlierContacts_(r.earlier_contacts).map((e) => ({ name: e.name, phone: e.phone, till: e.till })),
  };
}

/**
 * A customer named by the temporary ID its page gave it ("p-<save id>": the save that makes it was still on its way when
 * he used it) is the customer THAT save made (found by its save_id in `Activity`, his own rows only); anything else is
 * returned as it is. Whatever the page's state, a later save of his never misses the customer (M3 fix round 1).
 * @param {any} ref
 * @param {Tab} activity
 * @param {string} rep
 * @param {Tab[]} [others] `Sites` as the caller read it
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} [diary] to look in the bottom of `Orders` too
 * @returns {any}
 */
function realPartyId_(ref, activity, rep, others, diary) {
  if (typeof ref !== 'string' || !/^p-[A-Za-z0-9_-]{8,}$/.test(ref)) return ref;
  const saveId = ref.slice(2);
  const made = savedRows_(activity, rep, saveId).rows.find((r) => text_(r.party_id));
  if (made) return text_(made.party_id);
  // the save began writing and failed before its Activity row (the marker): its durable `pending:` entry names the site it
  // wrote, and that site names the customer
  /** @type {any} */
  let kept = {};
  try { kept = JSON.parse(PropertiesService.getScriptProperties().getProperty(`pending:${rep}:${saveId}`) || '{}'); } catch (e) { kept = {}; }
  // (an order that made the customer: its `Orders` row carries the save ID: a narrow read of that one column)
  if (diary) {
    const order = orderSaved_(readOrdersTail_(diary, 0), rep, saveId);
    if (order && text_(order.party_id)) return text_(order.party_id);
  }
  for (const tab of others || []) {
    const row = typeof kept.siteId === 'string' && kept.siteId ? tab.rows.find((r) => text_(r.site_id) === kept.siteId && tidyCode_(r.rep) === rep && text_(r.party_id)) : undefined;
    if (row) return text_(row.party_id);
  }
  return ref;
}

/**
 * A site named by the temporary ID its page gave it ("new-<save id>": the save that adds it was still on its way when he
 * saved an order on it) is the site THAT save made (its Activity row, or the pending entry of one that began writing);
 * anything else is returned as it is.
 * @param {any} ref
 * @param {Tab} activity
 * @param {string} rep
 * @returns {any}
 */
function realSiteId_(ref, activity, rep) {
  if (typeof ref !== 'string' || !/^new-[A-Za-z0-9_-]{8,}$/.test(ref)) return ref;
  const saveId = ref.slice(4);
  const made = savedRows_(activity, rep, saveId).rows.find((r) => text_(r.site_id));
  if (made) return text_(made.site_id);
  /** @type {any} */
  let kept = {};
  try { kept = JSON.parse(PropertiesService.getScriptProperties().getProperty(`pending:${rep}:${saveId}`) || '{}'); } catch (e) { kept = {}; }
  return typeof kept.siteId === 'string' && kept.siteId ? kept.siteId : ref;
}

/**
 * One of his parties by its ID, or undefined.
 * @param {Tab} parties
 * @param {any} partyId
 * @param {string} rep
 */
function hisParty_(parties, partyId, rep) {
  return typeof partyId === 'string' && /^P\d{6,}$/.test(partyId)
    ? parties.rows.find((r) => text_(r.party_id) === partyId && tidyCode_(r.rep) === rep) : undefined;
}

/**
 * Adds a customer on its own (name, buyer type, contact, number, usual area). A customer he already has with that
 * number is returned instead (nothing is written twice).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {{ rep: string, region: string }} salesman
 * @param {any} input { name, buyerType, contactName, phone, area, saveId }
 * @param {Date} now
 * @param {string} saveId
 * @returns {SaveOutcome}
 */
function saveAddParty_(diary, salesman, input, now, saveId) {
  const key = salesman.rep;
  return oncePerSave_(key, saveId, fingerprintOf_('', input), 'report', (_redo, gate) => {
    const parties = readTab_(diary, DIARY_TABS.parties);
    const activity = readActivityTail_(diary, Infinity);
    const lists = readTab_(diary, DIARY_TABS.lists);
    if (savedRow_(savedRows_(activity, key, saveId), key, saveId)) {
      const done = savedRows_(activity, key, saveId).rows.find((r) => text_(r.party_id));
      const row = done ? hisParty_(parties, text_(done.party_id), key) : undefined;
      return { ok: true, party: row ? partyCoreOf_(row) : null, repeat: true };
    }
    const unsure = unsureReply_(gate, false, () => undefined);
    if (unsure) return unsure;
    const checked = checkSiteFields_({ ...(input && typeof input === 'object' ? input : {}), products: [] }, choicesFor_(lists, salesman.region));
    if (!checked.ok) return checked;
    const f = checked.fields;
    const hit = f.phone ? partyWithPhone_(parties, key, f.phone) : null;
    if (hit) {
      const row = parties.rows.find((r) => text_(r.party_id) === hit.id);
      return { ok: true, party: partyCoreOf_(row || {}), existing: true };
    }
    const [id] = nextIds_('P', parties, 'party_id', 1);
    const values = partyValues_(id, draftOfNewSite_(salesman, f, now), now);
    const [ids] = activityIds_(activity, 1);
    const created = [partyCreatedRow_(activity, ids[0], now, key, '', values, saveId || '')];
    gate.begin({ siteId: '', ids });
    appendParty_(parties, values);
    appendRows_(activity.sheet, created); // last: the marker
    return { ok: true, party: partyCoreOf_(values) };
  });
}

const NO_PARTY_MESSAGE = "That customer isn't in the diary.";
const PARTY_CHANGED_MESSAGE = 'This customer was changed a moment ago. Here it is now: check it and save again.';

/**
 * Edit customer, ONE core for the salesman (his own customers) and the Admin (any): name, buyer type, contact person,
 * number, usual area. Spec 017 M3 fix round 2 rules:
 *  - what he changed is what is written: the form sends `seen` (what it opened with); a field he left as seen is never
 *    written, and a field he changed that someone else changed meanwhile refuses the save (`changed`, the customer as it is now);
 *  - a changed buyer type goes to all the customer's sites; every site of the customer that carries the old number follows it
 *    (the site's old contact kept as its earlier contact unless `keepOld` is false);
 *  - the old contact is kept as an Earlier contact of the customer by default (`keepOld` !== false; a v17-shaped
 *    `newPerson: false` means the same as `keepOld: false`);
 *  - a number the owning salesman already has on another of his customers is refused, the same words for both;
 *  - `Activity.rep` is `admin` for the Admin; never `worked_at`.
 * The salesman reaches only his own customers and his own sites of them (ADR-0004).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Saver} saver
 * @param {any} partyId
 * @param {any} input { name, buyerType, contactName, phone, area, keepOld?, seen?, saveId }
 * @param {Date} now
 * @param {string} saveId
 * @returns {SaveOutcome}
 */
function saveEditParty_(diary, saver, partyId, input, now, saveId) {
  const admin = 'admin' in saver;
  const key = actorOfSaver_(saver);
  return oncePerSave_(key, saveId, fingerprintOf_(String(partyId), input), 'redo', (redo, gate) => {
    const parties = readTab_(diary, DIARY_TABS.parties);
    const sites = readTab_(diary, DIARY_TABS.sites);
    const activity = readActivityTail_(diary, Infinity);
    const lists = readTab_(diary, DIARY_TABS.lists);
    const card = (/** @type {Object<string, any>} */ r) => (admin ? partyCardOf_(r) : partyCoreOf_(r));
    const row = admin
      ? (typeof partyId === 'string' && /^P\d{6,}$/.test(partyId) ? parties.rows.find((r) => text_(r.party_id) === partyId) : undefined)
      : hisParty_(parties, realPartyId_(partyId, activity, key, [sites], diary), key);
    if (!row) return fail_(admin ? NO_PARTY_MESSAGE : NOT_YOUR_PARTY_MESSAGE);
    const saved = redo ? { ...activity, rows: [] } : savedRows_(activity, key, saveId);
    if (savedRow_(saved, key, saveId)) return { ok: true, party: card(row), sites: [] };
    const unsure = unsureReply_(gate, redo, () => undefined);
    if (unsure) return { ...unsure, party: card(row) };
    if (!input || typeof input !== 'object') return fail_('Something went wrong. Try again.');
    const cur = partyCardOf_(row);
    const owner = tidyCode_(row.rep);
    const choices = choicesFor_(lists, cur.region);
    const name = tidyText_(input.name, LIMITS.siteName);
    if (name === null) return fail_(`The name is too long (${LIMITS.siteName} letters at most).`);
    if (!name) return fail_('Type the name.');
    if (typeof input.buyerType !== 'string' || !(choices.buyerTypes.includes(input.buyerType) || input.buyerType === cur.buyerType)) return fail_('Tap a buyer type.');
    const contactName = tidyText_(input.contactName, LIMITS.contactName);
    if (contactName === null) return fail_(`Contact name is too long (${LIMITS.contactName} letters at most).`);
    const tidy = tidyPhone_(input.phone);
    if (!tidy.ok) return fail_('Check the number.');
    const area = tidyText_(input.area, LIMITS.area);
    if (area === null) return fail_(`Area is too long (${LIMITS.area} letters at most).`);
    /** @type {Object<string, string>} */
    const his = { name, buyerType: input.buyerType, contactName, phone: tidy.phone, area };
    // What he changed is what is written. `seen`: what his form opened with (none: an older page, the customer as it is now).
    const seen = input.seen && typeof input.seen === 'object' && !Array.isArray(input.seen) ? input.seen : null;
    /** @param {string} v */
    const seenPhone = (v) => { const p = tidyPhone_(v); return p.ok ? p.phone : v; };
    /** @type {Object<string, string>} */
    const next = {};
    for (const field of ['name', 'buyerType', 'contactName', 'phone', 'area']) {
      const saw = seen && typeof seen[field] === 'string' ? (field === 'phone' ? seenPhone(seen[field]) : seen[field]) : cur[/** @type {'name'} */ (field)];
      const changed = his[field] !== saw;
      if (changed && cur[/** @type {'name'} */ (field)] !== saw && cur[/** @type {'name'} */ (field)] !== his[field]) {
        return { ok: false, changed: true, message: PARTY_CHANGED_MESSAGE, party: card(row) };
      }
      next[field] = changed ? his[field] : cur[/** @type {'name'} */ (field)];
    }
    if (cur.phone && !next.phone) return fail_(admin ? 'A number can be changed, not removed.' : "A customer's number can be changed, not removed.");
    if (next.phone && next.phone !== cur.phone) {
      const other = partyWithPhone_(parties, owner, next.phone);
      if (other && other.id !== cur.id) return fail_(`You already have this number on ${other.name}.`);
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
    // The old contact stays as an Earlier contact (unless he says not); a number that is main now is never also an earlier one.
    const keepOld = input.keepOld !== false && input.newPerson !== false;
    const contactMoved = 'contact_name' in cells || 'contact_phone' in cells;
    if (contactMoved) {
      const main = mainPerson_(row);
      const after = { name: next.contactName, phone: next.phone };
      if (keepOld && (main.name || main.phone) && !samePerson_(after, main)) {
        cells.earlier_contacts = earlierAfter_(row.earlier_contacts, main, after, dayKey_(now));
      } else if (next.phone) {
        const earlier = earlierWithout_(row.earlier_contacts, next.phone);
        if (earlier !== null) cells.earlier_contacts = earlier;
      }
    }
    cells.updated_at = now;
    // His sites of this customer (the Admin: all): a changed buyer type goes to every one; every one that carries the old number follows it.
    const own = sites.rows.filter((r) => text_(r.party_id) === cur.id && (admin || tidyCode_(r.rep) === key));
    const followers = contactMoved && cur.phone ? own.filter((r) => phoneText_(r.contact_phone) === cur.phone) : [];
    const retyped = 'buyer_type' in cells ? own : [];
    /** @type {Array<{ site: Object<string, any>, cells: Object<string, any> }>} */
    const writes = [];
    for (const site of own) {
      if (!followers.includes(site) && !retyped.includes(site)) continue;
      /** @type {Object<string, any>} */
      const siteCells = { updated_at: now };
      if (retyped.includes(site)) siteCells.buyer_type = next.buyerType;
      if (followers.includes(site)) {
        const mainS = mainPerson_(site);
        const afterS = { name: next.contactName, phone: next.phone };
        siteCells.contact_name = next.contactName;
        siteCells.contact_phone = next.phone;
        if (keepOld && (mainS.name || mainS.phone) && !samePerson_(afterS, mainS)) {
          siteCells.earlier_contacts = earlierAfter_(site.earlier_contacts, mainS, afterS, dayKey_(now));
        } else if (afterS.phone) {
          const earlier = earlierWithout_(site.earlier_contacts, afterS.phone);
          if (earlier !== null) siteCells.earlier_contacts = earlier;
        }
      }
      writes.push({ site, cells: siteCells });
    }
    if (writes.length) changes.push(writes.length === 1 ? '1 site follows' : `${writes.length} sites follow`);
    const [ids] = activityIds_(activity, 1); // before any write
    const edited = [rowFor_(activity.columns, textify_({
      activity_id: ids[0], timestamp: now, rep: key, site_id: '', action: 'party_edited', note: changes.join('; '), save_id: saveId || '',
      party_id: cur.id,
    }))];
    gate.begin({ siteId: '', ids });
    writeRowPatch_(parties, row, textify_(cells), ['contact_phone']);
    /** @type {any[]} */
    const cards = [];
    for (const w of writes) {
      writeRowPatch_(sites, w.site, textify_(w.cells), ['contact_phone']);
      cards.push(admin ? adminReplyCard_(diary, saver, { ...w.site, ...w.cells }, now) : repCardOf_({ ...w.site, ...w.cells }));
    }
    appendRows_(activity.sheet, edited); // last: the marker
    return { ok: true, party: card({ ...row, ...cells }), sites: cards,
      ...(!admin && next.phone && next.phone !== cur.phone ? { warning: phoneOwners_(sites, next.phone, key, '') } : {}) };
  });
}

/**
 * A customer's history for his salesman: its `Activity` rows (the customer's own, and every one of its sites'), 10 at a
 * time, newest first; nothing for a party that is not his now. Same safety as repSiteHistory.
 * @param {any} k his link code
 * @param {any} partyId
 * @param {any} [before]
 */
function repPartyHistory(k, partyId, before) {
  return forSalesman_(() => {
    const { salesman, diary } = requireRep_(k);
    if (!schemaV2_(diary)) return { ok: true, rows: [], more: false };
    const row = hisParty_(readTab_(diary, DIARY_TABS.parties), partyId, salesman.rep);
    if (!row) return { ok: true, rows: [], more: false };
    const own = readTab_(diary, DIARY_TABS.sites).rows.filter((r) => text_(r.party_id) === text_(row.party_id) && tidyCode_(r.rep) === salesman.rep);
    const times = own.concat([row]).map((r) => (isDate_(r.created_at) && !isNaN(r.created_at.getTime()) ? r.created_at.getTime() : -Infinity));
    const earliest = Math.min(...times);
    const created = earliest === -Infinity ? Infinity : earliest;
    return { ok: true, ...scanHistory_(diary, new Set(own.map((r) => text_(r.site_id))), text_(row.party_id), created, salesman.rep, before) };
  });
}
