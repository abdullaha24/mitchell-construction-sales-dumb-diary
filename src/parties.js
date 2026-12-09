// @ts-check
// Parties (spec 017 M2, ADR-0018): one row per customer of one salesman, above his sites and orders.
// This file holds the rules that make them: which `Sites` rows are the same party (the migration's merge
// rule, owner S17-9), what a party row is made of, and finding or making the party of a site on a save
// (§8.2.6). Pure functions over rows already read; nothing here opens a sheet.

/** Words left out of a name before two names are compared (S17-9). */
const NAME_NOISE_WORDS = ['sb', 'shb', 'sahab', 'sahib', 'mr'];

/** Two phone numbers are "near" when they have the same length and differ in at most this many digits (S17-9). */
const NEAR_PHONE_DIGITS = 2;

/**
 * A name as the merge compares it (S17-9): lower case; dots and apostrophes removed; the words sb, shb,
 * sahab, sahib and mr left out; extra spaces gone. "Atcon Sb." and "atcon" are the same name.
 * @param {any} name
 * @returns {string}
 */
function nameKey_(name) {
  const words = (isBlank_(name) ? '' : String(name)).toLowerCase().replace(/[.'’‘`]/g, '').split(/\s+/)
    .filter((w) => w && !NAME_NOISE_WORDS.includes(w));
  return words.join(' ');
}

/**
 * Two tidy phone numbers that are probably one number typed twice: both there, the same length and at most
 * NEAR_PHONE_DIGITS digits apart (the same number is near too).
 * @param {string} a
 * @param {string} b
 */
function nearPhones_(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let apart = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && ++apart > NEAR_PHONE_DIGITS) return false;
  return true;
}

/**
 * A number that is a stand-in, not a person's (spec 017 §3.2, S17-9): fewer than 10 digits, or a mobile number
 * whose last 9 digits are all the same (923000000000, 923333333333). It never joins two sites into one party.
 * @param {string} phone tidy
 */
function isPlaceholderPhone_(phone) {
  const digits = phone.replace(/\D/g, '').replace(/^92/, '');
  return digits.length < 10 || /^(\d)\1+$/.test(digits.slice(1));
}

/**
 * A number for a list on screen or in the preview: only its last 3 digits.
 * @param {string} phone
 */
function maskPhone_(phone) {
  return phone ? `…${phone.slice(-3)}` : '(no number)';
}

/**
 * One `Sites` row as the party merge sees it.
 * @typedef {{
 *   id: string, rep: string, region: string, name: string, key: string, phone: string, contact: string, buyerType: string,
 *   area: string, earlier: string, created: number, updated: number, row: number, order: number,
 * }} PartySite
 */

/**
 * A number as the merge sees it: a stand-in (isPlaceholderPhone_) is no number at all.
 * @param {string} phone
 */
function partyPhone_(phone) {
  return phone && !isPlaceholderPhone_(phone) ? phone : '';
}

/**
 * @param {Object<string, any>} r a `Sites` row (readTab_)
 * @returns {PartySite}
 */
function partySiteOf_(r) {
  const ms = (/** @type {any} */ d) => (isDate_(d) && !isNaN(d.getTime()) ? d.getTime() : 0);
  return {
    id: text_(r.site_id), rep: tidyCode_(r.rep), region: text_(r.region), name: tidyText_(r.site_name, Infinity) || '',
    key: nameKey_(r.site_name), phone: partyPhone_(phoneText_(r.contact_phone)), contact: tidyText_(r.contact_name, Infinity) || '',
    buyerType: text_(r.buyer_type), area: text_(r.area), earlier: isBlank_(r.earlier_contacts) ? '' : String(r.earlier_contacts),
    created: ms(r.created_at), updated: ms(r.updated_at) || ms(r.created_at), row: /** @type {number} */ (r._row), order: 0,
  };
}

/**
 * The party a group of sites makes (before it has an ID).
 * @typedef {{
 *   rep: string, region: string, name: string, buyerType: string, contactName: string, phone: string, area: string,
 *   earlier: string, created: number, updated: number, sites: PartySite[], near: boolean,
 * }} PartyDraft
 */

/**
 * "More recent" for sites: added later; the same moment: further down the sheet.
 * @param {PartySite} a
 * @param {PartySite} b
 */
function newerSite_(a, b) {
  return a.created - b.created || a.row - b.row;
}

/**
 * The most frequent key among sites (ties: the one seen most recently); null if no site has one. `get` gives
 * a site's key ('' = none), `min` how often it must occur.
 * @param {PartySite[]} members oldest first
 * @param {(s: PartySite) => string} get
 * @param {number} min
 * @returns {{ key: string, latest: PartySite } | null}
 */
function topKey_(members, get, min) {
  /** @type {Map<string, { n: number, latest: PartySite }>} */
  const seen = new Map();
  for (const s of members) {
    const key = get(s);
    if (!key) continue;
    const entry = seen.get(key) || { n: 0, latest: s };
    entry.n++;
    entry.latest = s;
    seen.set(key, entry);
  }
  let best = null;
  for (const [key, e] of seen) {
    if (e.n < min) continue;
    if (!best || e.n > best.n || (e.n === best.n && newerSite_(e.latest, best.latest) > 0)) best = { key, n: e.n, latest: e.latest };
  }
  return best ? { key: best.key, latest: best.latest } : null;
}

/**
 * The earlier-contacts cell of a merged party (ADR-0011 format, S17-9): every number in the group but the
 * main one (with the contact's name and the day it was last used) plus the sites' own earlier contacts,
 * one line per person, the main number never listed, newest first, at most EARLIER_CONTACTS_MAX people; a
 * line typed by hand (it doesn't parse) is kept after them.
 * @param {PartySite[]} members oldest first
 * @param {string} main the party's main number
 * @returns {string}
 */
function mergedEarlier_(members, main) {
  /** @type {Map<string, { name: string, till: string, line: string }>} */
  const people = new Map();
  /** @param {string} phone @param {string} name @param {string} till */
  const add = (phone, name, till) => {
    const k = phone || `name:${looseName_(name)}`;
    const old = people.get(k);
    if (old && old.till >= till) return;
    people.set(k, { name, till, line: `${phone || '-'} · ${name} · ${till}` });
  };
  for (const s of members) {
    if (s.phone && s.phone !== main) add(s.phone, s.contact || s.name, dayKey_(new Date(s.updated || s.created)));
    for (const e of earlierContacts_(s.earlier)) {
      if (e.till && e.phone !== main) add(e.phone, e.name, e.till);
    }
  }
  const dated = [...people.values()].sort((a, b) => (a.till < b.till ? 1 : a.till > b.till ? -1 : 0)).slice(0, EARLIER_CONTACTS_MAX);
  /** @type {string[]} */
  const typed = [];
  for (const s of members) {
    for (const e of earlierContacts_(s.earlier)) if (!e.till && e.line && !typed.includes(e.line)) typed.push(e.line);
  }
  return dated.map((e) => e.line).concat(typed).join('\n');
}

/**
 * The party made by a group of sites (S17-9). Its name: a site name (compared as nameKey_) that occurs on at
 * least two sites, the most frequent, as spelled most recently; else a contact name on at least two sites;
 * else the most recent site name. Its main number: the most used in the group (tie: the most recent). Buyer
 * type and contact name: the most recent that isn't blank. Area: the most frequent (tie: most recent).
 * @param {PartySite[]} group
 * @param {boolean} near some of its sites joined it by name + near number, not by the same number
 * @returns {PartyDraft}
 */
function draftOfGroup_(group, near) {
  const members = group.slice().sort(newerSite_);
  const newest = members[members.length - 1];
  const bySiteName = topKey_(members, (s) => s.key, 2);
  const byContact = topKey_(members, (s) => looseName_(s.contact), 2);
  const named = members.filter((s) => s.name);
  const name = bySiteName ? bySiteName.latest.name
    : byContact ? byContact.latest.contact
      : named.length ? named[named.length - 1].name : newest.id;
  const phones = topKey_(members, (s) => s.phone, 1);
  const phone = phones ? phones.key : '';
  const withContact = members.filter((s) => s.contact);
  const withType = members.filter((s) => s.buyerType);
  const area = topKey_(members, (s) => s.area, 1);
  const regions = members.filter((s) => s.region);
  return {
    rep: newest.rep, region: regions.length ? regions[regions.length - 1].region : '', name,
    buyerType: withType.length ? withType[withType.length - 1].buyerType : '',
    contactName: withContact.length ? withContact[withContact.length - 1].contact : '',
    phone, area: area ? area.key : '', earlier: mergedEarlier_(members, phone),
    created: Math.min(...members.map((s) => s.created)), updated: Math.max(...members.map((s) => s.updated)),
    sites: members, near,
  };
}

/**
 * Which sites are one party (S17-9), per salesman: the same number (after tidyPhone_), or the same name
 * (nameKey_) on two numbers that are near each other. Joining is transitive (union-find), so "Atcon" typed
 * on …656, …858 and …859 is one party. A site with no number joins nothing by number. Never across salesmen.
 * @param {PartySite[]} sites in sheet order
 * @returns {{ drafts: PartyDraft[], notMerged: Array<{ rep: string, name: string, parties: PartySite[][] }> }}
 *   `drafts` in the order of each party's first site; `notMerged`: a name that stayed on several parties
 */
function groupIntoParties_(sites) {
  const parent = sites.map((_, i) => i);
  const find = (/** @type {number} */ i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (/** @type {number} */ a, /** @type {number} */ b) => {
    const x = find(a);
    const y = find(b);
    if (x !== y) parent[Math.max(x, y)] = Math.min(x, y);
  };
  /** @type {Set<number>} sites that joined a group by a near number (not the same number) */
  const nearJoined = new Set();
  /** @type {Map<string, number[]>} */
  const byRep = new Map();
  sites.forEach((s, i) => byRep.set(s.rep, (byRep.get(s.rep) || []).concat([i])));
  for (const indexes of byRep.values()) {
    /** @type {Map<string, number>} */
    const firstOfPhone = new Map();
    /** @type {Map<string, number[]>} */
    const byName = new Map();
    for (const i of indexes) {
      const s = sites[i];
      if (s.phone) {
        if (firstOfPhone.has(s.phone)) union(i, /** @type {number} */ (firstOfPhone.get(s.phone)));
        else firstOfPhone.set(s.phone, i);
      }
      if (s.key) byName.set(s.key, (byName.get(s.key) || []).concat([i]));
    }
    for (const same of byName.values()) {
      for (let a = 0; a < same.length; a++) {
        for (let b = a + 1; b < same.length; b++) {
          const x = sites[same[a]];
          const y = sites[same[b]];
          if (x.phone && y.phone && x.phone !== y.phone && nearPhones_(x.phone, y.phone)) {
            union(same[a], same[b]);
            nearJoined.add(same[a]);
            nearJoined.add(same[b]);
          }
        }
      }
    }
  }
  /** @type {Map<number, number[]>} */
  const groups = new Map();
  sites.forEach((_, i) => groups.set(find(i), (groups.get(find(i)) || []).concat([i])));
  const drafts = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([, indexes]) =>
    draftOfGroup_(indexes.map((i) => sites[i]), indexes.some((i) => nearJoined.has(i))));
  // A name that stayed on more than one party of the same salesman.
  /** @type {Map<string, Map<PartyDraft, PartySite[]>>} */
  const spread = new Map();
  for (const d of drafts) {
    for (const s of d.sites) {
      if (!s.key) continue;
      const k = `${s.rep}\u0000${s.key}`;
      const parts = spread.get(k) || new Map();
      parts.set(d, (parts.get(d) || []).concat([s]));
      spread.set(k, parts);
    }
  }
  const notMerged = [...spread.entries()].filter(([, parts]) => parts.size > 1).map(([k, parts]) => {
    const [first] = [...parts.values()][0];
    return { rep: first.rep, name: first.name, parties: [...parts.values()].map((p) => p.slice().sort((a, b) => a.row - b.row)) };
  });
  return { drafts, notMerged };
}

/**
 * The values of a `Parties` row for a draft (typed texts through textify_ by the caller).
 * @param {string} id
 * @param {PartyDraft} d
 * @param {Date} now used for a draft with no dates
 * @returns {Object<string, any>}
 */
function partyValues_(id, d, now) {
  return {
    party_id: id, rep: d.rep, region: d.region, party_name: d.name, buyer_type: d.buyerType, contact_name: d.contactName,
    contact_phone: d.phone, default_area: d.area, earlier_contacts: d.earlier,
    created_at: d.created ? new Date(d.created) : now, updated_at: d.updated ? new Date(d.updated) : now,
  };
}

/**
 * A party as the code reads it.
 * @typedef {{ id: string, rep: string, region: string, name: string, phone: string, earlier: string, row: number }} PartyFact
 */

/**
 * @param {Object<string, any>} r a `Parties` row
 * @returns {PartyFact}
 */
function partyFactOf_(r) {
  return {
    id: text_(r.party_id), rep: tidyCode_(r.rep), region: text_(r.region), name: text_(r.party_name), phone: phoneText_(r.contact_phone),
    earlier: isBlank_(r.earlier_contacts) ? '' : String(r.earlier_contacts), row: /** @type {number} */ (r._row),
  };
}

/**
 * The party of one salesman that has this number, as its main number or an earlier contact (§8.2.6; the
 * main number first, then the lowest row).
 * @param {Tab} parties
 * @param {string} rep
 * @param {string} phone tidy, not blank
 * @returns {PartyFact | null}
 */
function partyWithPhone_(parties, rep, phone) {
  if (!phone || isPlaceholderPhone_(phone)) return null;
  const mine = parties.rows.map(partyFactOf_).filter((p) => p.id && p.rep === rep);
  return mine.find((p) => p.phone === phone) || mine.find((p) => earlierContacts_(p.earlier).some((e) => e.phone === phone)) || null;
}

/**
 * The draft of a party for one new site (a site typed now, or a hand-typed one with no `party_id`).
 * @param {{ rep: string, region: string }} who
 * @param {{ name: string, buyerType: string, contactName: string, phone: string, area: string }} fields
 * @param {Date} now
 * @returns {PartyDraft}
 */
function draftOfNewSite_(who, fields, now) {
  return {
    rep: who.rep, region: who.region, name: fields.name, buyerType: fields.buyerType, contactName: fields.contactName,
    phone: partyPhone_(fields.phone), area: fields.area, earlier: '', created: now.getTime(), updated: now.getTime(), sites: [], near: false,
  };
}
