// @ts-check
// The Admin's laptop Review (spec 017 M5, §5.3): one period of the team in one reply: for the team, each region and each
// salesman, the headline numbers with the previous period beside them, the funnel, the product mix, the lost reasons and
// the target; the scorecard (a row per salesman, a subtotal per region); and the lists the slide-over drawer opens (each
// entry carries its salesman, so the page filters them by scope with no further trip).
//
// The numbers are the summaries' own: the same facts (summaryFacts_, summaryNumbers_) the phone Summary uses, so the Review
// and the phone Summary agree to the rupee for the same period and scope. Nothing here counts on its own, except what the
// summary has no number for (Pipe %, product mix, zombies, snoozes against real updates).
//
// A win or repeat order of a site now with another salesman (a hand-over) keeps its site ID here: the Admin may open any site
// (the salesmen's summaries still send none, ADR-0004).
//
// SAFETY: adminPageReview and adminPageReviewCode are public, so ANYONE can call them with any arguments. Each one first checks
// the Admin's link (requireAdminLink_); a salesman's code, a cancelled code or junk gets "This link doesn't work." and nothing
// else (ADR-0010). Writes nothing. No link codes and no Dates in replies.

/**
 * What a running period is compared with (spec 017 §5.3 "Period-over-Period Deltas"): the period before it of the same kind. A
 * running period (This week, This month) is compared with the same number of days of the one before ("last week, same days"),
 * so a Wednesday is not weighed against a whole week; a finished one with the whole one before it.
 * @param {SummaryPeriod} period
 * @returns {SummaryPeriod}
 */
function comparePeriod_(period) {
  const startKey = dayKey_(new Date(period.start));
  const weekly = period.key === 'this-week' || period.key === 'last-week';
  const from = weekly ? addDays_(startKey, -7) : `${previousMonthKey_(startKey.slice(0, 7))}-01`;
  let to = startKey;
  if (period.running) {
    const clip = addDays_(from, daysBetween_(startKey, period.today) + 1);
    if (clip < to) to = clip;
  }
  const month = weekly ? '' : from.slice(0, 7);
  const name = weekly ? (period.running ? 'last week, same days' : 'the week before') : period.running ? 'last month, same days' : MONTH_NAMES[Number(month.slice(5)) - 1];
  return { key: `before-${period.key}`, running: false, start: dayStart_(from).getTime(), end: dayStart_(to).getTime(), month, title: name, name, days: '', today: period.today };
}

/**
 * How a number moved since the period before (spec 017 §5.3): `up` / `down` with the whole percent, `same`, or `new` when
 * there was nothing before (never a percentage of zero).
 * @param {number} now
 * @param {number} before
 * @returns {{ k: 'up' | 'down' | 'same' | 'new', p?: number }}
 */
function deltaOf_(now, before) {
  if (now === before) return { k: 'same' };
  if (!before) return { k: 'new' };
  const p = Math.round(Math.abs(now - before) * 100 / before);
  return p === 0 ? { k: 'same' } : { k: now > before ? 'up' : 'down', p };
}

/**
 * The headline numbers of one scope: what the phone Summary's six tiles show.
 * @param {SummaryNumbers} n
 */
function kpiOf_(n) {
  return { worked: n.worked, created: n.created, samples: n.samples, quotes: n.quotes, quoteRs: n.quoteRs, won: n.won, wonRs: n.wonRs, lost: n.lost };
}

/**
 * Where the won Rs. of a scope came from: sites won after a sample or quote (`pipeline`), sites won straight away (`direct`)
 * and repeat orders (`repeat`): counts and Rs., so the three add up to the phone's Won Rs.
 * @param {SummaryNumbers} n
 */
function wonBySource_(n) {
  const sum = (/** @type {number[]} */ list) => list.reduce((a, b) => a + b, 0);
  const of = (/** @type {string} */ source) => n.results.filter((r) => r.won && r.won.source === source);
  const pipe = of('pipeline');
  const direct = of('direct');
  const value = (/** @type {SiteResult} */ r) => (r.won ? r.won.value : 0);
  return {
    pipe: { n: pipe.length, rs: sum(pipe.map(value)) },
    direct: { n: direct.length, rs: sum(direct.map(value)) },
    repeat: { n: n.orders.length, rs: sum(n.orders.map((o) => o.value)) },
  };
}

/**
 * The tagged categories of an order (`products` is "A | B"); an order with none is "Not tagged".
 * @param {string} products
 */
function categoriesOf_(products) {
  const list = products.split(PRODUCTS_SEPARATOR).map((p) => p.trim()).filter(Boolean);
  return list.length ? list : ['Not tagged'];
}

/**
 * Product mix (owner S17-8): an order with several categories counts, with its FULL Rs., under each of them; plus the
 * Rs. of the open Rate Quoted sites by category (a site with several categories shows under each too).
 * @param {OrderFact[]} orders the counted orders of the scope
 * @param {SummarySite[]} quoted its open Rate Quoted sites now
 * @returns {Array<{ name: string, n: number, rs: number, qn: number, qrs: number }>}
 */
function productMix_(orders, quoted) {
  /** @type {Map<string, { name: string, n: number, rs: number, qn: number, qrs: number }>} */
  const by = new Map();
  const row = (/** @type {string} */ name) => {
    let r = by.get(name);
    if (!r) by.set(name, r = { name, n: 0, rs: 0, qn: 0, qrs: 0 });
    return r;
  };
  for (const o of orders) for (const c of categoriesOf_(o.products)) { const r = row(c); r.n += 1; r.rs += o.value; }
  for (const s of quoted) for (const c of s.products.length ? s.products : ['Not tagged']) { const r = row(c); r.qn += 1; r.qrs += s.value || 0; }
  return [...by.values()].sort((a, b) => b.rs - a.rs || b.qrs - a.qrs || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * Lost reasons of a scope: how many sites and how much quoted Rs. was lost for each, biggest count first.
 * @param {SummaryNumbers} n
 * @returns {Array<{ reason: string, n: number, rs: number }>}
 */
function lostReasons_(n) {
  /** @type {Map<string, { reason: string, n: number, rs: number }>} */
  const by = new Map();
  for (const r of n.results) {
    if (!r.lost) continue;
    const reason = r.lost.reason || 'Other';
    const at = by.get(reason) || { reason, n: 0, rs: 0 };
    at.n += 1;
    at.rs += r.lost.value;
    by.set(reason, at);
  }
  return [...by.values()].sort((a, b) => b.n - a.n || b.rs - a.rs || (a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : 0));
}

/**
 * Working days (Monday to Saturday) of a month: all of them, and those up to and including `today` (owner 2026-12-10: the
 * month's pace spreads its target over these).
 * @param {string} month yyyy-MM
 * @param {string} today yyyy-MM-dd
 * @returns {{ done: number, all: number }}
 */
function workingDays_(month, today) {
  let done = 0;
  let all = 0;
  for (let day = `${month}-01`; day.slice(0, 7) === month; day = addDays_(day, 1)) {
    if (weekdayOf_(day) === 0) continue;
    all += 1;
    if (day <= today) done += 1;
  }
  return { done, all };
}

/** A scorecard row's pace %: null when there is no pace or no target. @param {any} g */
function paceRowPct_(g) {
  return g && !g.none ? g.pct : null;
}

/**
 * Everything the Review shows for one period (spec 017 §5.3). Reads `Sites` once, `Orders`, `Activity` from the earlier of the
 * two periods' starts (bottom up) and Meta-Data through the kept copy.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 * @param {any} periodKey
 * @param {Date} now
 */
function reviewFor_(diary, periodKey, now) {
  if (!schemaV2_(diary)) return { ok: false, message: 'Review works after Move to v2.' };
  const period = summaryPeriod_(periodKey, now);
  const before = comparePeriod_(period);
  const kept = knownSalesmen_(now);
  if (!kept.ok) throw new Error(kept.message);
  const sitesTab = readTab_(diary, DIARY_TABS.sites);
  const orders = readOrderFacts_(diary);
  // Pace to date (owner 2026-12-10: no weekly targets; a week shows this month's pace): this month's won Rs. so far against
  // the monthly target spread over its working days (Monday to Saturday) up to today. Not for Last month.
  const paced = period.key !== 'last-month';
  const mtd = paced ? (period.key === 'this-month' ? period : summaryPeriod_('this-month', now)) : null;
  const moves = activitySince_(diary, Math.min(period.start, before.start, mtd ? mtd.start : period.start));
  const cur = summaryFacts_(sitesTab.rows, moves, period, orders);
  const was = summaryFacts_(sitesTab.rows, moves, before, orders);
  const mtdFacts = mtd ? (mtd === period ? cur : summaryFacts_(sitesTab.rows, moves, mtd, orders)) : null;
  const month = period.month;

  const salesmen = REGIONS.flatMap((region) => kept.salesmen.filter((s) => s.region === region));
  const known = new Set(salesmen.map((s) => s.rep));
  const stages = summaryStages_();
  const startKey = dayKey_(new Date(period.start));
  const endKey = dayKey_(new Date(period.end));
  const counted = orders.filter((o) => known.has(o.rep) && ['pipeline', 'direct', 'repeat'].includes(o.source) &&
    orderCounts_(o, startKey, endKey, period.end));

  /** @type {Map<string, { snoozes: number, real: number, days: Set<string> }>} */
  const effort = new Map();
  for (const m of moves) {
    const at = m.when.getTime();
    if (at < period.start || at >= period.end || !known.has(m.by)) continue;
    const e = effort.get(m.by) || { snoozes: 0, real: 0, days: new Set() };
    if (m.action === 'snooze') e.snoozes += 1;
    else if (WORK_ACTIONS.includes(m.action)) { e.real += 1; e.days.add(dayKey_(m.when)); }
    effort.set(m.by, e);
  }
  /** @type {Array<[string, string, number, string, string]>} id, rep, pushes, name, stage of every open zombie site */
  const zombies = [];
  for (const r of sitesTab.rows) {
    const id = text_(r.site_id);
    const rep = tidyCode_(r.rep);
    const pushes = 'push_count' in r ? countOf_(r.push_count) : 0;
    if (id && known.has(rep) && pushes >= 3 && !CLOSED_STAGES.includes(text_(r.stage))) zombies.push([id, rep, pushes, text_(r.site_name), text_(r.stage)]);
  }

  const regionTargets = REGIONS.map((region) => (month ? shownTarget_(kept.regionTargets, region, month) : null));
  const teamTarget = regionTargets.some((t) => t !== null) ? regionTargets.reduce((sum, t) => (sum || 0) + (t || 0), 0) : null;
  /** @param {string} rep */
  const repTarget = (rep) => (month ? shownTarget_(kept.repTargets, rep, month) : null);
  const paceMonth = mtd ? mtd.month : '';
  const workDays = mtd ? workingDays_(paceMonth, mtd.today) : { done: 0, all: 0 };
  const paceRegionTargets = REGIONS.map((region) => (paceMonth ? shownTarget_(kept.regionTargets, region, paceMonth) : null));
  const paceTeamTarget = paceRegionTargets.some((t) => t !== null) ? paceRegionTargets.reduce((sum, t) => (sum || 0) + (t || 0), 0) : null;
  /** @param {string} rep */
  const paceRepTarget = (rep) => (paceMonth ? shownTarget_(kept.repTargets, rep, paceMonth) : null);
  /** This month's pace for a scope, or null (Last month) / { none } (no target). @param {Set<string>} reps @param {number | null} target */
  const paceOf = (reps, target) => {
    if (!mtdFacts) return null;
    const won = summaryNumbers_(mtdFacts, reps).wonRs;
    if (!target || !workDays.all) return { none: true, name: MONTH_NAMES[Number(paceMonth.slice(5)) - 1] };
    const expected = Math.round(target * Math.max(1, workDays.done) / workDays.all); // a month's first day on a Sunday counts as one
    return { name: MONTH_NAMES[Number(paceMonth.slice(5)) - 1], won, expected, target, pct: pctOf_(won, expected), done: workDays.done, all: workDays.all };
  };

  /** One scope: its reps, its target, this month's target for the pace. @param {Set<string>} reps @param {number | null} target @param {number | null} [paceTarget] */
  const scopeOf = (reps, target, paceTarget) => {
    const n = summaryNumbers_(cur, reps);
    const p = summaryNumbers_(was, reps);
    const kpi = kpiOf_(n);
    const prev = kpiOf_(p);
    const src = wonBySource_(n);
    const quoted = cur.sites.filter((s) => reps.has(s.rep) && s.stage === stages.quote);
    const pct = pctOf_(n.wonRs, target);
    return {
      kpi, prev,
      delta: Object.fromEntries(Object.keys(kpi).map((key) => [key, deltaOf_(/** @type {any} */ (kpi)[key], /** @type {any} */ (prev)[key])])),
      target: month ? (pct === null || !target ? { none: true } : { pct, won: n.wonRs, of: target }) : null,
      pace: paceOf(reps, paceTarget === undefined ? null : paceTarget),
      funnel: { leads: kpi.created, samples: kpi.samples, quoted: kpi.quotes, pipe: src.pipe, direct: src.direct, repeat: src.repeat },
      products: productMix_(counted.filter((o) => reps.has(o.rep)), quoted),
      lost: lostReasons_(n),
    };
  };
  /** One scorecard row. @param {string} kind @param {string} name @param {string} region @param {Set<string>} reps @param {number | null} target @param {number | null} [paceTarget] */
  const rowOf = (kind, name, region, reps, target, paceTarget) => {
    const n = summaryNumbers_(cur, reps);
    const src = wonBySource_(n);
    const pct = pctOf_(n.wonRs, target);
    let snoozes = 0;
    let real = 0;
    /** @type {Set<string>} */
    const days = new Set();
    for (const rep of reps) { const e = effort.get(rep); if (e) { snoozes += e.snoozes; real += e.real; e.days.forEach((d) => days.add(d)); } }
    return {
      kind, name, region, days: days.size, worked: n.worked, pipe: n.wonRs ? Math.round(src.pipe.rs * 100 / n.wonRs) : null, quotes: n.quotes,
      wonRs: n.wonRs, tgt: pct, pace: paceRowPct_(paceOf(reps, paceTarget === undefined ? null : paceTarget)), zombies: zombies.filter((z) => reps.has(z[1])).length, snoozes, real,
    };
  };

  /** @type {Object<string, any>} */
  const scopes = { team: scopeOf(known, teamTarget, paceTeamTarget) };
  const rows = [];
  REGIONS.forEach((region, i) => {
    const reps = salesmen.filter((s) => s.region === region);
    scopes[region] = scopeOf(new Set(reps.map((s) => s.rep)), regionTargets[i], paceRegionTargets[i]);
    rows.push(rowOf('region', region, region, new Set(reps.map((s) => s.rep)), regionTargets[i], paceRegionTargets[i]));
    for (const s of reps) {
      scopes[s.rep] = scopeOf(new Set([s.rep]), repTarget(s.rep), paceRepTarget(s.rep));
      rows.push(rowOf('rep', s.rep, region, new Set([s.rep]), repTarget(s.rep), paceRepTarget(s.rep)));
    }
  });
  rows.push(rowOf('team', 'Team', '', known, teamTarget, paceTeamTarget));

  // The lists a drawer opens (each entry has its salesman). Site names and stages once, by ID.
  /** @type {Object<string, [string, string]>} */
  const sites = {};
  /** @type {(id: string) => void} */
  const known1 = (id) => { const s = id ? cur.byId.get(id) : undefined; if (s) sites[id] = [s.name, s.stage]; };
  const lists = {
    worked: /** @type {Array<[string, string]>} */ ([]), made: /** @type {Array<[string, string]>} */ ([]),
    samples: /** @type {Array<[string, string]>} */ ([]), quoted: /** @type {Array<[string, string, number]>} */ ([]),
    won: /** @type {Array<[string, string, number, string, string, string]>} */ ([]),
    repeats: /** @type {Array<[string, string, number, string, string, string]>} */ ([]),
    lost: /** @type {Array<[string, string, number, string, string]>} */ ([]),
    snoozed: /** @type {Array<[string, string, number]>} */ ([]),
    zombies,
    orders: /** @type {Array<Array<string | number>>} */ ([]),
  };
  /** @type {Map<string, number>} */
  const snoozedAt = new Map();
  for (const m of moves) {
    const at = m.when.getTime();
    if (m.action === 'snooze' && at >= period.start && at < period.end && known.has(m.by) && m.site) snoozedAt.set(`${m.by}|${m.site}`, (snoozedAt.get(`${m.by}|${m.site}`) || 0) + 1);
  }
  for (const [key, count] of snoozedAt) { const [rep, id] = key.split('|'); lists.snoozed.push([id, rep, count]); known1(id); }
  for (const rep of known) {
    const w = cur.work.get(rep);
    if (w) {
      for (const id of w.worked) { lists.worked.push([id, rep]); known1(id); }
      for (const id of w.made) { if (id) { lists.made.push([id, rep]); known1(id); } }
    }
  }
  for (const r of cur.results) {
    if (!known.has(r.rep)) continue;
    if (r.sample) { lists.samples.push([r.site.id, r.rep]); known1(r.site.id); }
    if (r.quote !== null) { lists.quoted.push([r.site.id, r.rep, r.quote || 0]); known1(r.site.id); }
    if (r.won) { const id = r.site.id || r.site.orderSite || ''; lists.won.push([id, r.rep, r.won.value, r.won.terms, r.won.source || '', r.site.name]); known1(id); }
    if (r.lost) { lists.lost.push([r.site.id, r.rep, r.lost.value, r.lost.reason || 'Other', r.site.name]); known1(r.site.id); }
  }
  for (const o of cur.orders) {
    if (!known.has(o.rep)) continue;
    const id = o.site.id || o.site.orderSite || '';
    lists.repeats.push([id, o.rep, o.value, o.terms, o.day, o.site.name]);
    known1(id);
  }
  for (const z of zombies) known1(z[0]);
  for (const o of counted) {
    lists.orders.push([o.id, o.party, o.site, o.rep, o.value, o.terms, o.day, o.source, o.products]);
    known1(o.site);
  }

  return {
    ok: true, period: period.key, title: period.title, name: period.name, days: period.days, running: period.running, month,
    vs: before.name, at: Utilities.formatDate(now, APP_TIME_ZONE, 'HH:mm'),
    order: ['team', ...REGIONS, ...salesmen.map((s) => s.rep)], regions: REGIONS, reps: salesmen.map((s) => ({ rep: s.rep, region: s.region })),
    scopes, rows, lists, sites,
  };
}

/**
 * The Review's numbers for a period (spec 017 §5.3), Admin link only. Writes nothing.
 * @param {any} k his link code
 * @param {any} period 'this-week' | 'last-week' | 'this-month' | 'last-month'
 */
function adminPageReview(k, period) {
  return forAdminPage_(() => {
    const { diary } = requireAdminLink_(k);
    return withVersion_(diary, reviewFor_(diary, period, new Date()));
  });
}

/**
 * The Review's code, for the laptop only (spec 017 §8.2.9): the page asks for it when the Admin opens Summary on a wide
 * screen, so the phone never downloads it. Admin link only. Writes nothing.
 * @param {any} k his link code
 */
function adminPageReviewCode(k) {
  return forAdminPage_(() => {
    requireAdminLink_(k);
    // The file is one <script> element (Google refuses bare code as HTML); the page gets the code inside it.
    const html = HtmlService.createHtmlOutputFromFile('ReviewCode').getContent();
    return { ok: true, js: html.replace(/^\s*<script>/, '').replace(/<\/script>\s*$/, '') };
  });
}
