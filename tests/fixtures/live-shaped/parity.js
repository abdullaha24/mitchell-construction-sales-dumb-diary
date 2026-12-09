'use strict';
// What spec 017 M2 must keep identical (§8.2.5): every figure the app shows about won Rs. and won counts, worked
// out by whichever code `world` holds, for every salesman x every finished week and month (and this week / this
// month, now), the team and region views, his scoreboard and the Daily message of every day.
//
//   node tests/fixtures/live-shaped/expected.js <folder with the pre-M2 src/*.js>   (writes v17-expected.json)
//
// The committed v17-expected.json was made once by the v17 code (before M2); tests/migrate-parity.test.js runs
// the same extraction over the MIGRATED fixture with the current code and compares.

const crypto = require('node:crypto');
const { TEAM } = require('./world');

const REPS = TEAM.map(([rep]) => rep);
const pk = (y, m, d, h = 12, min = 0) => new Date(Date.UTC(y, m - 1, d, h - 5, min));
/** "Now": Wednesday 9 Dec 2026, 18:00 in Pakistan: the live sheet's day of the audit. */
const NOW = pk(2026, 12, 9, 18, 0);
const FIRST_DAY = '2026-11-05';
const LAST_DAY = '2026-12-09';

/** Saturdays that start the finished weeks of the fixture (the week of 31 Oct holds 5 and 6 Nov). */
const WEEK_STARTS = ['2026-10-31', '2026-11-07', '2026-11-14', '2026-11-21', '2026-11-28'];

const addDays = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const noon = (key) => { const [y, m, d] = key.split('-').map(Number); return pk(y, m, d, 12, 0); };

/** The (period, now) pairs: finished weeks from the Tuesday after, last month from 9 Dec, the running ones at NOW. */
function views() {
  return [
    ...WEEK_STARTS.map((start) => ({ id: `week:${start}`, period: 'last-week', now: noon(addDays(start, 10)) })),
    { id: 'last-month', period: 'last-month', now: NOW },
    { id: 'this-month', period: 'this-month', now: NOW },
    { id: 'this-week', period: 'this-week', now: NOW },
  ];
}

const digest = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 20);
const clone = (value) => JSON.parse(JSON.stringify(value));

/** The won-related parts of one summary (the tiles' Won, the target bar, the Won table), plus a digest of the rest. */
function wonPart(summary) {
  const { at, ...rest } = summary;
  const tile = (rest.tiles || []).find((t) => t.l === 'Won');
  const table = (rest.tables || []).find((t) => t.h === 'Won');
  return {
    won: tile ? { n: tile.n, rs: tile.rs || '', ids: tile.ids.slice().sort(), p: (tile.p || []).slice().sort(),
      o: (tile.o || []).map((x) => `${x.id} ${x.p}`).sort() } : null,
    target: rest.target || null,
    table: table ? { n: table.n, rows: table.rows.map((r) => r.c.join(' | ')).sort() } : null,
    digest: digest(rest),
  };
}

/**
 * Every figure, as plain data, for the code in `w` (loadWorld).
 * @param {{ s: any, diary: any }} w
 */
function extract(w) {
  const { s, diary } = w;
  const plain = (x) => clone(x);
  const out = { summaries: {}, teams: {}, scoreboards: {}, admin: {}, daily: {} };
  for (const view of views()) {
    for (const rep of REPS) {
      out.summaries[`${view.id}|${rep}`] = wonPart(plain(s.repSummaryFor_(diary, rep, view.period, view.now)));
    }
    const team = plain(s.teamSummaryFor_(diary, view.period, view.now));
    const teamTable = team.tables[0];
    out.teams[view.id] = {
      ...wonPart(team),
      rows: teamTable.rows.map((r) => r.c.join(' | ')),
      salesmen: Object.fromEntries(team.salesmen.map((x) => [x.rep, wonPart(x)])),
      regions: Object.fromEntries(team.regions.map((x) => [x.reg, wonPart(x)])),
    };
  }
  for (const rep of REPS) {
    const region = TEAM.find(([r]) => r === rep)[1];
    out.scoreboards[rep] = plain(s.scoreboardFor_(diary, { rep, region, target: null }, NOW)).won;
  }
  // The admin's screen (Team and This month cards): the closed sites with the Rs. and day each shows, the month's repeat
  // orders, and each salesman's snooze count (spec 017 M2 fix round 1).
  const admin = plain(s.adminDataFor_(diary, [], NOW));
  out.admin = {
    closed: admin.sites.filter((c) => c.closed).map((c) => `${c.id}|${c.rep}|${c.stage}|${c.value}|${c.terms}|${c.closed}`).sort(),
    orders: admin.orders.map((o) => `${o.site}|${o.rep}|${o.value}|${o.day}`).sort(),
    salesmen: admin.salesmen.map((x) => `${x.rep}|${x.snoozes}|${x.last}`),
  };
  for (let day = FIRST_DAY; day <= LAST_DAY; day = addDays(day, 1)) {
    const now = day === LAST_DAY ? NOW : noon(addDays(day, 1));
    const reply = plain(s.dailyFor_(diary, day, now));
    out.daily[day] = Object.fromEntries(reply.regions.map((r) => [r.region, r.text]));
  }
  return out;
}

module.exports = { REPS, NOW, FIRST_DAY, LAST_DAY, views, extract };
