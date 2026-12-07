# Handoff: start here

> Updated 2026-12-07, session 11. **Every session: read this first, and update it before you
> finish.** Rules and commands are in `AGENTS.md`; owner decisions in `docs/product/open-questions.md`.

## Where we are
**Live: deployment version 17** (2026-12-07), same address since phase 1. Launched to the 7 salesmen
on 2026-11-05. `main` = GitHub = what is deployed.

- **Salesman** (his private link): Today's Chase / Hot Pipeline / All My Parties (search, area
  filter), his target and scoreboard, cards with Call / WhatsApp / ✓ Met / No answer / Snooze,
  going cold; + New Site, Update, + New order, History, Edit details; saves queue and resend by
  themselves; his last list kept on the phone. **Summary**: This week · Last week · This month ·
  Last month (week = Saturday to Friday); every tile and NOW row taps through; Share on WhatsApp / Copy.
- **Admin** (screens say "Admin", never "owner"): tabs Today · Plan · Team · Late & cold · This
  month; Updates any site (history `rep` = `admin`); team Summary (regions, salesmen, ‹ Prev / Next ›,
  wide layout ≥ 900 px); **Daily message** per region for the WhatsApp groups (spec 012). Links are
  made / cancelled on the computer only (Sales Diary → Links).
- **Look** (spec 016, `DESIGN.md` at the repo root): Mitchell logo strip, ink `#1e2124` main
  colour, one green accent `#2b5945`, hairlines, small corners, small-capital tags with a dot,
  numbered form fields; red / orange / amber status colours and WhatsApp green kept.
- **Team** (2026-12-04): RIA left, Asif Raza (`AR`) joined North (owner made every sheet edit).
  `Links`: row 2 the admin link (`role` `owner`), rows 3–10 salesmen (row 3 RIA cancelled, row 10
  AR), row 11 the test salesman `DSS`.
- Specs 001–008 Done; 009–012, 015, 016 In progress (only checks left); 014 on hold. ADRs 0001–0016
  Accepted. Tests: 503 unit + 14 browser checks (full browser run ~5 min). Served pages: salesman
  ~100,100 bytes (pin 100,300), admin ~117,600 (pin 117,800): **no room left**, spec 013 must make
  room before anything is added.
- Live usage (read only, 2026-11-17): `docs/reports/2026-11-17-first-week-usage.md`. **The repo is
  public:** reports carry no customer names, phones or Rs. amounts.

## Next
1. **Owner's look at version 17 on his phone** (spec 016): his admin link and a salesman's page.
   Then spec 016 Done. The agent's live browser check with the admin link is blocked by the
   session's permissions; the live address was checked without a link code (new styles served).
2. **Spec 015 live checks** (owner testing v16 himself first, 2026-12-04): Back in Google's frame,
   Android Chrome and WhatsApp's browser (the double step back after "Is this a new person?", Save
   from two screens deep), then re-test live as `DSS`. Kept as is (spec's Build notes): one dead Back
   on the list after a reload; a resend counts as work on the day it lands.
3. **`DSS` test salesman (Center) still live on purpose** (owner: don't clean up yet; he shows in
   Center's daily message and team numbers). `Rep_Mapping` row 9, `Links` row 11, 12 TEST sites
   S000218–S000229, 2 TEST areas in `Lists`, phones `030000001xx`. Cleanup needs the owner's OK:
   delete his rows in `Sites`, `Activity`, `Lists`, remove him from `Rep_Mapping`, cancel his link.
4. **Owner's checks, then Done:** spec 012 (paste a Daily message into a region group; deferred idea
   S12-1: add today's plan), spec 011 (a review call from Summary on a laptop; a salesman tries
   + New contact person), specs 009 / 010 (the WhatsApp summary's numbers line up, Copy says "Copied").
5. **Speed pass (spec 013, to write)**: where the salesman's open time goes (server / download /
   page script); target ≤ ~3.9 s warm. Must also win back page bytes (see the pins above).
6. **ON HOLD (owner, 2026-12-04): spec 014, quotes from the diary** (Approved 2026-11-16, ADR-0013).
   Two repos: this one and the private `abdullaha24/mcc-quotations` (`docs/specs/diary-requests.md`).
   Order when he says go: download proof on a real Android phone first (if it fails, ask him; no
   public links, S14-6); quotation side; diary side; he sets up the routine + key; live test on a
   TEST site, then all seven at once. AR gets Make quote (S14-19): check the roster lists AR, not RIA.
   New `Quotes` / `Products` tabs and `Lists` rows are live data changes: confirm with him.
7. **Bugs** from salesmen arrive via the owner in chat. Watch usage through the Sheets connector
   (read only). Owner to check: SH's S000082 / S000083 (likely one order twice); IB's per-unit rates
   as totals (S000001, S000002).

Ideas not asked yet: contact roles (site engineer / thekedar / procurement); a home-screen icon
(needs a hosted image).

**PDF guides** (`docs/guide/`): still the version 13 look; rebuild only if the owner asks.
`scripts/guide/shots.js` fails at the New Site area step since spec 015 (fix it before rebuilding).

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
1. `npm run check` and `npm run check:browser` green; cold review clean; secrets sweep (no real
   targets, link codes or `.clasprc.json`).
2. A new `Sites` / `Activity` column: add its header on the live sheet **first** (old code ignores
   extra columns), then push.
3. `npx clasp push --force` → pull back into a scratch folder and compare (copy `.clasp.json` with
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
  (App.html + Admin.html) catch it. `clasp pull` can overwrite `src/appsscript.json`: git wins.
- **Styles:** `servedCss_` leaves a `<style>` block untightened if it holds two quoted strings with
  `;` between them: no `content: "…"` (use gradients / counters). A value with `var()` is kept as
  raw text by Chrome, so write it with no spaces after commas (`easier-hard` compares parsed rules).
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
