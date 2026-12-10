# Handoff: start here

> Updated 2026-12-09, session 13. **Every session: read this first, and update it before you
> finish.** Rules and commands are in `AGENTS.md`; owner decisions in `docs/product/open-questions.md`.

## NOW (2026-12-10, session 13 end): spec 017 is LIVE (deployment @23, migrated)
- **After the move (2026-12-10):** @21 laptop Review code served as one `<script>` (Google refused bare code); @22 no "undefined%" (google.script.run turns null into undefined; the browser stub now does too); @23 this month's pace to date on weeks and This month (owner's pick; spec 017 §5.3).
- **Done 2026-12-10:** `main` deployed as @19; owner ran *Preview move to v2* (239 customers, 150 orders, monthly won Rs. identical; 4 launch weeks differ, months decide) and then *Move to v2* himself. Sheet checked: `Parties` 239 rows, `Orders` 150, both backups there.
- **Next:** owner's look at the Admin screen (phone + laptop Review) and one salesman's new page; fix only what real users hit.

### Before the move (kept for reference)
- **Live is still v18 (M1).** `main` now holds M2–M5 as well (M3 after 8 fix rounds; the owner ended the
  review loop on 2026-12-10: "not building for IBM"; **no more review rounds on M3: ship and fix what the
  salesmen actually hit**). `npm run check` 672/0 and the full `check:browser` pass on that code.
- Everything new switches on `schema_version` = `2`, so pushing `main` changes nothing anyone sees except
  the v18 page's tap-only "New version" bar.
- **Next = cutover, in this order:** (1) `npm run push` + `clasp update-deployment` on the existing ID (standing OK);
  (2) live smoke check of the v18 pages; (3) `menuPreviewV2` dry run, show the owner `Migration_Preview`;
  (4) **owner's explicit OK**, then `menuMigrateV2`; (5) check figures vs `Backup_Sites_v1`, open
  RepPage2 / AdminPage2 / Review live. Rollback: delete Script Property `schema_version` (ADR-0018).
- Known, accepted: RepPage2 ~105.7 KB (aim 65 KB), AdminPage2 ~112.5 KB (aim 85 KB).

## M5 built (2026-12-09, worktree `worktree-agent-aac1b7be88ee10156`, on top of M4): the Admin's laptop Review + M4 polish
See spec 017 §11. New: `src/review.js` (`adminPageReview`, `adminPageReviewCode`; allow-list 38), `client/review/` (built to `dist/ReviewCode.html`, fetched at ≥ 900 px only),
compact Search rows, newest-first Today feed, `shakeScript` in the build. `AdminPage2.html` 109.7 KB (aim 85 KB not met: needs the shared salesman half split out). NOT merged / pushed / deployed.
Still to do for cutover: cold review, merge with the salesman v2 (M3), owner OK for the live `menuMigrateV2`, push + `update-deployment`, live check.

## Where we are
**Live: deployment version 18** (2026-12-09, session 13: spec 017 **M1** — built pages, faster saves,
never-guess save recovery; 6 review rounds), same address since phase 1. Launched to the 7 salesmen
on 2026-11-05. `main` = GitHub = what is deployed (2603ae2). Live check after deploy: the no-code page
serves the new build and all 22 pulled-back files match `dist/`; **owner's phone check of v18 pending**
(Admin link + DSS: a ✓ Met on a TEST site). M2 (Parties/Orders + migration + Hand over) is on branch
`worktree-agent-acc4d27ae2e5e0612` (local worktree), in review; merges to `main` gated by `schema_version`.

- **Session 12 (2026-12-09):** Completed a full adversarial codebase review + 34-day live production
  audit (`docs/reports/2026-12-09-month-one-adversarial-audit.md`, 271 real sites, 647 activity rows),
  ran a 7-question owner alignment interview (`S17-1`–`S17-7` in `docs/product/open-questions.md`),
  and committed the **Approved** builder spec brief: **[`docs/specs/017-sales-diary-v2.md`](../specs/017-sales-diary-v2.md)**.
  The owner handed off building to Claude on `main` starting at **Milestone 1**.
- **Current live app (v17):**
  - **Salesman** (private link): Today's Chase / Hot Pipeline / All My Parties (search, area filter),
    target & scoreboard, Call / WhatsApp / ✓ Met / No answer / Snooze, going cold; + New Site, Update,
    + New order, History, Edit details; offline queue + auto-resend; cached list; Summary + WhatsApp share.
  - **Admin** (screens say "Admin", never "owner"): tabs Today · Plan · Team · Late & cold · This month;
    team Summary (wide layout ≥ 900 px); Daily message per region (spec 012). Links in Sheets menu only.
  - **Look** (spec 016, `DESIGN.md`): Mitchell logo strip, ink `#1e2124`, green accent `#2b5945`,
    hairlines, small corners, numbered form fields.
- **Team** (2026-12-04): RIA left, Asif Raza (`AR`) joined North. `Links`: row 2 admin (`role` `owner`),
  rows 3–10 salesmen (row 3 RIA cancelled, row 10 AR), row 11 test salesman `DSS`.
- Specs 001–008 Done; 009–012, 015, 016 In progress (live, owner checks pending); 014 Approved (on hold);
  **017 Approved (ready to build — supersedes reserved spec 013)**. ADRs 0001–0016 Accepted.
  Tests: 583 unit + 16 browser checks (full browser run ~8 min). Served pages in v17: salesman ~100,100 B,
  admin ~117,600 B. **M1 of spec 017 is live as v18:** salesman 75,072 B
  (pin 78,000; spec aim 65,000 missed), admin 86,803 B (pin 90,000; aim 85,000 missed).

## Next (Claude: start here — Spec 017, Milestones M1 → M5)
Read **[`docs/specs/017-sales-diary-v2.md`](../specs/017-sales-diary-v2.md)** in full before writing code.
Execute sequentially on `main` (standing OK to commit, push, `npm run push` (build + `clasp push --force`, never a bare
`clasp push`) and `clasp update-deployment` once checks + cold review pass; **live sheet data migration in M2/M5 needs
owner OK first**):

1. **M1 — Build & Speed Foundation (LIVE as v18, 2026-12-09, after 6 cold-review rounds; zero live sheet schema change; ADR-0017 is Proposed):**
   - Write `ADR-0017` (`esbuild` build pipeline `client/` → `dist/`, `.clasp.json` `rootDir: "dist"`).
   - Split client HTML/CSS/JS into modular `client/` files, add `scripts/build.js` (`npm run build`),
     remove runtime regex stripping (`servedHtml_`) from `src/webapp.js`, tighten pins (`≤ 65 KB` / `≤ 85 KB`).
   - Fix backend bottlenecks in `src/sites.js` / `src/salesman.js`: O(1) monotonic `id_counters` in
     `ScriptProperties` (taken before any write of a save), `CacheService` dedup with, on a miss, a narrow
     read of `Activity`'s `save_id` column (`savedRows_`, order-independent; fix round 2) plus one 60-row block at the
     bottom for the ID guard (`readActivityTail_`); `lateRetry` no longer matters; a durable `pending:` Script Property
     (IDs and time): a save that began writing and then failed is never run again under its ID; he is shown the site and saves again if needed; 0 whole-`Activity` reads on saves,
     batched `writeRowPatch_` (replacing cell-by-cell `setCells_`; two runs share one write only across
     known number / Date / blank cells, never a text, the phone or an owner's column), and fold `repScoreboard` into `repLoad` (1 open round-trip).
   - Run `npm run check` + `npm run check:browser` + cold review → push & deploy M1!
2. **M2 — Data Model v2 (`Parties` → `Sites` & `Orders`) + Safe In-Place Migration (BUILT, fix rounds 1-2 done, merged into `main` 2026-12-09 behind `schema_version` (inert until the migration); final re-review pending; NOT run on the live sheet; NOT deployed; ADR-0018 is Proposed):**
   - **M2 fix round 2 (2026-12-09):** `ensureV2Columns_` puts new columns right of everything in use (a headerless column with notes is never written over); Move to v2 again after a rollback plans no order for an `Activity` row whose `order_id` is already in `Orders` (the figures check counts the v2-era orders); a move to Won marks every still-open win of the site `reopened`; Hand over window keeps its run ID after a failure and re-lists after a refusal; All his customers links his blank-`party_id` sites first (`linkBlankSites_`, which also finishes parties a cut-off run named but did not write); a cancel cut off after its patch is Not sure; the Admin's Won cards carry the win's salesman and region; `writeColumnCells_` writes only contiguous changed cells; `menuMigrateV2` takes its time inside the lock; order-core wording / neutral not-found / unchanged old day.
   - **Merge of M1 fix rounds 3-5 (2026-12-09):** one rule for every save, v2 ones too: all reads and IDs first, then `gate.begin({ siteId, ids })` (a durable `pending:` entry), then the writes in this order: party row (and a lone site's number moving its customer's), site, order, and **the `Activity` rows LAST** (the marker: found = everything landed; `healV2_` is gone; `writesV2_` in `src/sites.js`). The entry stays on ANY throw after `begin` and is deleted only when the save is done. A retry that finds the entry and no marker answers "Not sure it was saved. Open it to check." (`unsureReply_`) and writes nothing; the page then uses a new save ID. Known and accepted: the new save may duplicate a party or order the first one wrote; the Admin sees it in Orders / History.
   - **Fix round 1 (2026-12-09):** `main` merged in (M1 fix rounds 1-2). A re-run now **puts the orders an earlier try made in line with the plan** or voids them (no more stuck final check); the backup is renamed the moment `copyTo` returns it and a stray "Copy of …" is never adopted; a Won move while a win is open ends it as `reopened`; the v17-shape saves and the order core follow M1's discipline (all reads and IDs first, party row first, **Orders last**, `healV2_` finishes a cut-off save on resend, `Orders.save_id` read narrowly); the order core never patches or returns a site the saver no longer owns (ADR-0004); `order_edited` on every Rs. / Cash-Credit change; `push_count` kept after the migration; Edit details moves a one-site customer's main number; Snooze / Edit details link a site with no party; a re-run joins new sites to existing customers; stand-in numbers never merge; the dry run lists Won sites with no win, one-number-different-names groups and the weeks that change; **menu split** into *Preview move to v2* (`menuPreviewV2`, writes only `Migration_Preview`) and *Move to v2* (`menuMigrateV2`, one Yes / No); **Hand over customers** is now a window (`client/handover/` → `dist/HandOver.html`, `src/handover.js`: `ownerHandOverOptions` / `ownerHandOverList` / `ownerHandOver`, From = every code that holds customers, Activity written first so a cut-off run is finished by the same run). The allow-list is **29**. The parity extract now includes `adminDataFor_` (v17 figures regenerated from `main`'s code; every old section identical).
   - **Cutover order (M3 fix round 2):** deploy the code days BEFORE the migration (nothing changes while the sheet is v17), so open phones get the "New version — tap to reload" bar (tap only, never automatic); then migrate with the owner's OK.
   - **Rollback of a finished migration:** delete the Script Property `schema_version` (counting returns to the v17 way at once; the new tabs and columns stay unused); to also undo `Sites` / `Activity`, copy `Backup_Sites_v1` / `Backup_Activity_v1` back (saves made since are not in them). Details in ADR-0018.
   - **Built:** `src/parties.js` (S17-9 grouping), `src/orders.js` (order facts, counting rule, order day, v2 hooks for the v17 save shapes, `saveAddOrder_` / `saveFixOrder_` / `saveCancelOrder_`), `src/migrate.js` (`menuPreviewV2` / `menuMigrateV2`: dry run to the `Migration_Preview` tab, then the locked, re-runnable migration), `src/handover.js` (`menuHandOver` window), Orders as the won source in `summary.js` / `daily.js` / `admin.js`, setup creating the tabs and columns. Everything switches on the Script Property `schema_version` = `2`, which the migration sets **last**: until then the code counts the v17 way, so pushing M2 before the migration changes nothing anyone sees. Parity gate: `tests/migrate-parity.test.js` (fixture `tests/fixtures/live-shaped/`, v17 figures frozen in `v17-expected.json`).
   - **Still to do in M3–M5:** pages and public functions for orders / parties (the order core is server-only until M3), `repAddParty` etc. The allow-list is 29 now (23 + `menuPreviewV2`, `menuMigrateV2`, `menuHandOver`, `ownerHandOverOptions`, `ownerHandOverList`, `ownerHandOver`).
   - **Spec's original M2 list, for reference:**
   - Write `ADR-0018`, update `docs/architecture/data-model.md`, implement `Parties` & `Orders` tabs +
     new right-edge columns on `Sites` (`party_id`, `last_outcome`, `push_count`) & `Activity`
     (`party_id`, `order_id`, `outcome_tag`) + `outcome_tag` in `Lists`.
   - Build `menuMigrateV2` with dry-run preview modal, automatic `Backup_Sites_v1` / `Backup_Activity_v1`
     snapshots, `(rep, tidyPhone)` collapse into `Parties`, historical Won + `order` extraction into
     `Orders`, and exact rupee-parity + idempotency unit tests.
   - **STOP before running `menuMigrateV2` on the live sheet**: get owner OK when M2–M5 are ready to cut over
     (or run additive M2 schema setup with owner OK).
   **M4 — BUILT (worktree builder, 2026-12-09; not merged, not deployed):** the Admin's v2 screen as its own page `client/admin2/` → `dist/AdminPage2.html`, served to the owner's link only when `schema_version` = 2; `src/adminv2.js` (+ `saveDetails_` run as the admin in `sites.js`); 7 new public functions (allow-list 36); `APP_VERSION` + version bar; tests `adminv2.test.js`, `browser/admin2.check.js` (390 / 1280 px, in `check:browser`). Details and my calls (Habits minimum 3 orders; Clashes over open sites; direct saves for edits): spec 017 §10. `AdminPage2.html` is 107 KB vs the 85 KB aim (pin 110,000). Merge notes: `APP_VERSION` is in `config.js` (the salesman builder may add the same: keep one); `menu.test.js` list/count; `webapp.js` `renderLight_` and `doGet`.
3. **M3 — Salesman v2 (BUILT 2026-12-09; fix round 1 done; merged with M4/M5 on its branch; see spec 017 §9):** `client/rep2/` -> `RepPage2.html` (served only when `schema_version` = `2`), `src/outcome.js`, `src/partysave.js`, `src/salesman2.js`, the "New version" bar on the v18 page. Allow-list 43 after the M3 + M4/M5 merge. 97.7 KB (aim 65; fix round 1 added the shared rule, queue2, notes, totals; design pass 2026-12-09: dense cards, one action row, compact order rows, Cancel inside Fix, thousands separators in Rs. boxes). Deploy M3 BEFORE the migration so open phones get the bar; then migrate (owner OK). Original list:
   - 4 tabs: `Today's Chase` (strictly Overdue + Due Today, **no route planning/area filter** per `S17-4`),
     `Pipeline`, `Parties` + `Party Profile`, `Orders` (chronological order book).
   - Header actions: `+ Order` (2-tap existing Party picker) & `+ Site`; pure offline Outcome-first
     bottom sheet + 1-tap `outcome_tag` chips; empty date-push auto-demoted to `snooze` (never counts as
     work / never resets Going Cold); 3-push Zombie prompt (*"Still alive or mark Lost?"*).
   - Keep offline queue, auto-resend, `save_id`, hardware Back, and `DESIGN.md` styling; update
     `interleave.test.js` + `resend-random.check.js` + mobile (390px) Playwright checks.
4. **M4 — Admin Search, History, Edit & Red-Flag Radar:**
   - Unlock Admin global Search + multi-facet Filters, `adminPageSiteHistory` / `adminPagePartyHistory`,
     `adminPageEditSite` / `adminPageEditParty`, and 5-pill `Red Flags` radar (Late, Cold, Zombies,
     Pipeline Gaps, Clashes/Missing). No `< Rs. 5,000` nag, no Admin Nudges, Reassign/Links stay in Sheets.
5. **M5 — Laptop-First Weekly & Monthly Review Powerhouse + Live Cutover:**
   - Confirm tiny open question `S17-8` (multi-category Product Mix attribution; recommended default already
     in spec) before finalizing M5 UI.
   - Build `≥ 900px` split-pane Review Mode (KPI WoW/MoM deltas, sortable Rep Scorecard, Conversion Funnel
     with `Pipe%`, Product Mix, Lost-Reason Rs. deep dive, slide-over Timeline Drawer).
   - Cold adversarial review → owner OK to run `menuMigrateV2` on live sheet → deploy via
     `clasp update-deployment` → verify rupee parity against `Backup_Sites_v1`.

### Background / held items (do not touch without owner OK)
- **`DSS` test salesman (Center) still live on purpose:** `Rep_Mapping` row 9, `Links` row 11, 12 TEST
  sites S000218–S000229, 2 TEST areas in `Lists`, phones `030000001xx`. Keep until owner OKs cleanup.
- **Spec 014 (quotes from the diary, Approved 2026-11-16):** **ON HOLD** (owner, 2026-12-04 & 2026-12-09).
- **PDF guides (`docs/guide/`):** still version 13 look; rebuild only if owner asks (`scripts/guide/shots.js`
  needs updating after v2 lands).
- **Previous owner checks still open (low priority vs. spec 017):** v17 phone look, spec 015 live checks,
  spec 009–012 checks; sheet data items SH S000082/S000083 and IB S000001/S000002.

Known limits kept on purpose: a phone clock changed while the app is open can make "today" off
until reload; a lost reply retried after midnight, or a retried Update after his own snooze landed,
can be refused once (he taps Save again; nothing lost).

## How we work (the owner likes it)
- Interview the owner first (tappable questions, **one at a time, 4 options**, **(Recommended)** option first;
  AGENTS.md → How to work, step 0), grounding recommendations in live data (read only),
  show a **mockup picture** for look-and-feel, write the spec, have it reviewed cold, fold in fixes.
- **Builder subagents** build from the spec with tests (separate worktrees when two run in
  parallel; the main agent merges). A **cold reviewer** reviews every build and **re-reviews every
  fix round** (each round in session 6 found real bugs). The main agent re-runs all checks, pushes,
  deploys and tests live itself.
- When a fix area keeps producing bugs: simplify and add a randomized invariant test.
- Live testing: `chromium.launch({ proxy: { server: process.env.HTTPS_PROXY } })`; the app is in a
  nested Google frame (find the frame with `#who`); use a tall window for full-page screenshots.
  Sessions 10–11: the session's permissions blocked opening a link code in a browser; check without a
  code (the restyled error page) and ask the owner to look.
- Before / after screenshots on fake data for a look change: copy `scripts/guide/shots.js`'s world
  (everything above its `(async () => {`) and drive the screens yourself.

## Owner's working rules
- Works **from his phone**: brisk plain-English updates, tappable questions.
- **clasp signs in by itself** (AGENTS.md step 0). **Standing OK** to push to `main` and update
  the deployment once checks pass. No branches, no PRs. Live **data** changes still need his OK.
- Link codes: read `Links` columns A, B, D first, then **only the needed `token` cell** (one cell,
  never a range). His admin link is OK'd for live tests; a salesman's link needs his OK. Keep codes
  in a `chmod 700` scratch folder, never in git, logs, docs or chat; delete after.
- Test rows are named **TEST …**; delete only with his OK.

## How a change goes live
1. `npm run check` green, and `npm run check:browser` green whenever anything under `client/` changed; cold review clean; secrets sweep (no real
   targets, link codes or `.clasprc.json`).
2. A new `Sites` / `Activity` column: add its header on the live sheet **first** (old code ignores
   extra columns), then push.
3. `npm run push` (= `npm run build` + `clasp push --force`; pushes `dist/`) → pull back into a scratch folder and compare with `dist/` (copy `.clasp.json` with
   `rootDir` `.`, run the repo's `node_modules/.bin/clasp pull`) → `npx clasp update-deployment
   AKfycbwmWhxLQfpkQRfFIfdv9tZD4CvZfeWEB__YiXnGTSk7-6mlZVZUvLEp2aJDwey0HXaF -d "<note>"`.
   **Never `create-deployment`.**
4. Test live (admin link), check numbers against the sheet; close the spec; update this file.

## Things learned
- **Page screens that fetch by tap** (spec 012's Daily screen took 3 review rounds): number every
  request and act only on the latest one's reply or failure; keep only what can't go stale; back it
  with a seeded random browser check (`daily-random.check.js`) and mutation-check its invariants.
- **Formula injection:** every typed or picked text goes through `asText_` / `textify_`.
- **Saves:** checks re-run inside the script lock; one-time `saveId` per form (`repSaveStatus`);
  replies carry only the saved card; one Sales Diary open, one read per tab (`tests/speed.test.js`).
- **The save queue** is where bugs hide (carried saves, retries, contacts): every change there gets
  a case in `tests/interleave.test.js`, and lists kept per queued save must never grow per chain.
- **`Activity` rows can land a few seconds out of order**: `activitySince_` reads bottom-up and stops
  only past `ACTIVITY_SKEW_MS` (5 min).
- **Hand-edited sheet rows** (blank `site_id`, duplicates, odd cells) must never crash a screen.
- **WhatsApp:** no tables; monospace lines ≤ 30 chars; `waSafe_` for names; `wa.me/?text=` link.
- `tsc` misses a function defined twice; `tests/load-src.test.js` (src) and `tests/served.test.js`
  (client modules) catch it. `clasp pull` can overwrite `src/appsscript.json`: git wins.
- **Styles** are minified by esbuild (`client/*.css`); `easier-hard`'s `css` case compares the computed
  style of every element, built page against readable page, at 360 and 1280 px.
- Real target amounts never go in git. `npm audit`'s 8 issues are inside clasp (local tool only).

## Useful facts
- **Meta-Data** "Mitchell Sales Meta-Data": `11rcjx1eZA9BqwSTIoK66hrs7M8rYisL12GirSzLyrkc` (read
  only; never edit without the owner's OK in that session).
- **Sales Diary**: `1tuyVPDB33x1Vw8JQYashM4PRQSjGjQq8MBs7l4cJn5Y` (never share: link codes).
- **Apps Script**: script ID in `.clasp.json`. **Web app**: deployment
  `AKfycbwmWhxLQfpkQRfFIfdv9tZD4CvZfeWEB__YiXnGTSk7-6mlZVZUvLEp2aJDwey0HXaF`,
  https://script.google.com/macros/s/AKfycbwmWhxLQfpkQRfFIfdv9tZD4CvZfeWEB__YiXnGTSk7-6mlZVZUvLEp2aJDwey0HXaF/exec
- **Git:** only `main` matters. Leftover remote branches (e.g. `claude/exciting-cray-58kmmu`) are
  fully inside `main`; a cloud session can't delete them (403); the owner may delete them on GitHub.
