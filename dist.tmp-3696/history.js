// @ts-check
// A site's history for its salesman (spec 015, owner S15-8, S15-9; ADR-0015): the Update screen's
// History button. One line per `Activity` row, newest first, 10 at a time.
//
// SAFETY: repSiteHistory is public, so ANYONE can call it with any arguments. It first checks a
// working salesman link (requireRep_), then returns rows only for a site that is his NOW
// (`Sites.rep`), and then all of that site's rows, his own and anyone else's (the admin's, an
// earlier salesman's), each marked with who made it. A site that is not his gets nothing. No Dates
// in replies.

/** History lines per page (spec 015): "More" fetches the next ones. */
const HISTORY_PAGE = 10;

/**
 * His site's history (spec 015): the 10 newest `Activity` rows of the site, older than `before`
 * (an `activity_id` of the oldest line shown, or the reply's `next`) if given, and whether there are more. Nothing for a
 * site that is not his now.
 * @param {any} k his link code
 * @param {any} siteId
 * @param {any} [before]
 */
function repSiteHistory(k, siteId, before) {
  return forSalesman_(() => {
    const { salesman, diary } = requireRep_(k);
    const row = findHisRow_(readTab_(diary, DIARY_TABS.sites), siteId, salesman.rep);
    if (!row) return { ok: true, rows: [], more: false };
    return { ok: true, ...siteHistory_(diary, row, salesman.rep, before) };
  });
}

/** At most this many `Activity` rows are looked at per History tap (spec 015): More goes on from there. */
const HISTORY_SCAN = 6000;

/**
 * A site's history lines, read from `Activity` **from the bottom up in blocks** (never whole), looking
 * only at the columns that find its rows (`activity_id`, `timestamp`, `site_id`); then only those
 * rows are read whole. It stops at HISTORY_PAGE + 1 rows of the site (one more says "there are
 * more"), at a row from more than ACTIVITY_SKEW_MS before the site was added (no row of the site can
 * be above it), or after HISTORY_SCAN rows. Whenever there may be more, `next` is '@<sheet row>':
 * More sends it back and the scan goes on above that row (the oldest row shown, or the top of the
 * rows looked at): one row cursor throughout (fix round 2; rows are only ever added below). Rows
 * with no date or no proper `activity_id` are skipped. An `activity_id` as `before` (a page from
 * before) still works: older means a smaller ID.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Object<string, any>} row the site's `Sites` row (his)
 * @param {string} rep
 * @param {any} before
 * @returns {{ rows: Array<{ id: string, t: string }>, more: boolean, next?: string }}
 */
function siteHistory_(diary, row, rep, before) {
  const tabName = DIARY_TABS.activity;
  const sheet = diary.getSheetByName(tabName);
  if (!sheet) throw new Error(`The Sales Diary sheet has no '${tabName}' tab. Run Check setup.`);
  const width = Math.max(sheet.getLastColumn(), 1);
  const found = findColumns_(sheet.getRange(1, 1, 1, width).getValues(), DIARY_HEADERS[tabName], tabName);
  if (!found.ok) throw new Error(found.message);
  const c = found.columns;
  const from = Math.min(c.activity_id, c.timestamp, c.site_id);
  const span = Math.max(c.activity_id, c.timestamp, c.site_id) - from + 1;
  const id = text_(row.site_id);
  const stop = isDate_(row.created_at) && !isNaN(row.created_at.getTime()) ? row.created_at.getTime() - ACTIVITY_SKEW_MS : -Infinity;
  const below = typeof before === 'string' && /^A\d+$/.test(before) ? Number(before.slice(1)) : Infinity;
  // More after the cap: '@<sheet row>' goes on above the rows already looked at (rows are only ever added below).
  const above = typeof before === 'string' && /^@\d+$/.test(before) ? Number(before.slice(1)) : Infinity;
  /** @type {number[]} sheet rows of the site, newest first */
  const hits = [];
  let scanned = 0;
  let top = 2;
  let done = false;
  for (let bottom = Math.min(sheet.getLastRow(), above - 1); bottom >= 2 && hits.length <= HISTORY_PAGE && scanned < HISTORY_SCAN;) {
    top = Math.max(2, bottom - ACTIVITY_BLOCK + 1);
    const lines = sheet.getRange(top, from + 1, bottom - top + 1, span).getValues();
    scanned += lines.length;
    let past = false;
    for (let i = lines.length - 1; i >= 0 && hits.length <= HISTORY_PAGE; i--) {
      const when = lines[i][c.timestamp - from];
      const activityId = text_(lines[i][c.activity_id - from]);
      if (!isDate_(when) || isNaN(when.getTime()) || !/^A\d+$/.test(activityId)) continue;
      if (when.getTime() < stop) past = true;
      if (Number(activityId.slice(1)) >= below) continue;
      if (text_(lines[i][c.site_id - from]) === id) hits.push(top + i);
    }
    if (past) { done = true; break; }
    bottom = top - 1;
    if (bottom < 2) done = true;
  }
  const rows = hits.slice(0, HISTORY_PAGE).map((n) => {
    const line = sheet.getRange(n, 1, 1, width).getValues()[0];
    return { id: text_(line[c.activity_id]), t: historyLine_(line, c, rep) };
  });
  // More goes on above the oldest row shown, or (stopped at the cap) above the rows looked at.
  if (hits.length > HISTORY_PAGE) return { rows, more: true, next: `@${hits[HISTORY_PAGE - 1]}` };
  return !done && scanned >= HISTORY_SCAN ? { rows, more: true, next: `@${top}` } : { rows, more: false };
}

/**
 * One history line (spec 015): its day, what happened, the note, and who if it wasn't him:
 * "Wed 2 Dec · Rate Quoted Rs. 42,000 Credit · rate zyada hai", "Thu 3 Dec · Order Rs. 15,000 Cash",
 * "Mon 30 Nov · Snoozed to Tue 1 Dec", "… · by AUR", "… · by Admin" (the "Admin: " note prefix
 * dropped, so it isn't said twice). Numbers as he knows them (0300 1234567).
 * @param {any[]} line an `Activity` row
 * @param {Object<string, number>} c its columns
 * @param {string} rep the salesman asking
 */
function historyLine_(line, c, rep) {
  const by = actorOf_(line[c.rep]);
  const action = looseText_(line[c.action]);
  const to = text_(line[c.to_stage]);
  const value = parseRs_(typeof line[c.value_rs] === 'number' ? line[c.value_rs] : text_(line[c.value_rs]));
  const money = value ? `${formatRs_(value)}${text_(line[c.payment_terms]) ? ` ${text_(line[c.payment_terms])}` : ''}` : '';
  const followUp = dayText_(line[c.next_followup]);
  let note = text_(line[c.note]).replace(/\s+/g, ' ');
  if (by === ADMIN_ACTOR && note.startsWith(ADMIN_NOTE_PREFIX)) note = note.slice(ADMIN_NOTE_PREFIX.length);
  note = note.replace(/\b92(3\d{2})(\d{7})\b/g, '0$1 $2');
  let what = '';
  if (action === 'created') what = `New site${to && to !== FIRST_STAGE ? ` · ${[to, money].filter(Boolean).join(' ')}` : ''}`;
  else if (action === 'stage_change') what = [to, money].filter(Boolean).join(' ');
  else if (action === 'order') what = `Order ${money}`;
  else if (action === 'snooze') what = followUp ? `Snoozed to ${weekdayDay_(followUp)}` : 'Snoozed';
  else if (action === 'details') { what = `Details: ${note}`; note = ''; }
  else if (action === 'contact') { what = note; note = ''; }
  else what = money || (note ? '' : followUp ? `Follow-up ${weekdayDay_(followUp)}` : 'Update');
  const lost = (action === 'created' || action === 'stage_change') ? text_(line[c.lost_reason]) : '';
  const who = by === rep ? '' : `by ${by === ADMIN_ACTOR ? 'Admin' : by}`;
  const day = dayText_(line[c.timestamp]);
  return [day ? weekdayDay_(day) : '', what, lost, note, who].filter(Boolean).join(' · ');
}
