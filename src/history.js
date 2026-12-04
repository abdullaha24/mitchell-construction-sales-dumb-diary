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
 * (an `activity_id` of the oldest line shown) if given, and whether there are more. Nothing for a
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

/**
 * A site's history lines, read from `Activity` **from the bottom up in blocks** (never whole, as
 * activitySince_), until it has HISTORY_PAGE + 1 rows of the site (one more says "there are more")
 * or has passed a row from more than ACTIVITY_SKEW_MS before the site was added (no row of the site
 * can be above it). Rows with no date are skipped. Older than `before` means a smaller
 * `activity_id` (IDs only grow down the tab).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {Object<string, any>} row the site's `Sites` row (his)
 * @param {string} rep
 * @param {any} before
 * @returns {{ rows: Array<{ id: string, t: string }>, more: boolean }}
 */
function siteHistory_(diary, row, rep, before) {
  const tabName = DIARY_TABS.activity;
  const sheet = diary.getSheetByName(tabName);
  if (!sheet) throw new Error(`The Sales Diary sheet has no '${tabName}' tab. Run Check setup.`);
  const width = Math.max(sheet.getLastColumn(), 1);
  const found = findColumns_(sheet.getRange(1, 1, 1, width).getValues(), DIARY_HEADERS[tabName], tabName);
  if (!found.ok) throw new Error(found.message);
  const c = found.columns;
  const id = text_(row.site_id);
  const stop = isDate_(row.created_at) && !isNaN(row.created_at.getTime()) ? row.created_at.getTime() - ACTIVITY_SKEW_MS : -Infinity;
  const below = typeof before === 'string' && /^A\d+$/.test(before) ? Number(before.slice(1)) : Infinity;
  /** @type {Array<{ id: string, t: string }>} */
  const rows = [];
  for (let bottom = sheet.getLastRow(); bottom >= 2 && rows.length <= HISTORY_PAGE;) {
    const top = Math.max(2, bottom - ACTIVITY_BLOCK + 1);
    const lines = sheet.getRange(top, 1, bottom - top + 1, width).getValues();
    let past = false;
    for (let i = lines.length - 1; i >= 0 && rows.length <= HISTORY_PAGE; i--) {
      const line = lines[i];
      const when = line[c.timestamp];
      if (!isDate_(when) || isNaN(when.getTime())) continue;
      if (when.getTime() < stop) past = true;
      const activityId = text_(line[c.activity_id]);
      if (text_(line[c.site_id]) !== id || !((Number(activityId.slice(1)) || 0) < below)) continue;
      rows.push({ id: activityId, t: historyLine_(line, c, rep) });
    }
    if (past) break;
    bottom = top - 1;
  }
  return { rows: rows.slice(0, HISTORY_PAGE), more: rows.length > HISTORY_PAGE };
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
