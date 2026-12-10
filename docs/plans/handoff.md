# Handoff: start here

> Updated 2026-12-10, end of session 13. **Every session: read this first, and update it before you
> finish.** Rules and commands: `AGENTS.md`. Owner decisions: `docs/product/open-questions.md`.

## Where we are
- **Live: deployment @23** (2026-12-10), same address since phase 1. `main` = GitHub = what is deployed.
  It's the only branch; no worktrees are left.
- **Spec 017 (Sales Diary v2) is done and live.** M1 is the built pages and faster saves. M2 is the `Parties` and `Orders`
  tabs and the migration. M3 is the salesman's 4-tab page (Chase · Hot · Parties · Orders, + Order). M4 is the Admin's Search,
  Red flags, Edit and Team tabs. M5 is the laptop Review (≥ 900 px) with this month's **pace to date**.
- **The owner ran *Move to v2* on 2026-12-10.** `schema_version` = `2`, with 239 parties and 150 orders. Monthly won Rs. was
  identical before and after. `Backup_Sites_v1` / `Backup_Activity_v1` are on the sheet. Rollback: delete the Script
  Property `schema_version` (ADR-0018).
- The salesmen got a WhatsApp note about the update on 2026-12-10, with no instructions.
- Fixes after the move: @21 laptop Review code is served as one `<script>`; @22 no "undefined%"; @23 pace to date.

## Next
1. **Watch the first real v2 saves.** No salesman's save on the v2 page had been seen live at the end of session 13.
   Check `Activity` / `Orders` for new rows, and that they show on the Admin screen. Fix only what real users hit.
2. Ask the owner, one at a time:
   - OK to mark ADR-0017 and ADR-0018 `Accepted`? Both are live, and the agent writes `Proposed`.
   - OK to clean up the `DSS` test salesman and his TEST rows?
3. Known gaps, accepted for now:
   - RepPage2 is ~105.7 KB (aim 65 KB) and AdminPage2 ~112.5 KB (aim 85 KB).
   - `v2-random.check.js` once hung with no output: the machine was idle, and it was killed after 20 min. It was never
     reproduced; `v2-race-random` and everything else pass. If it hangs again, run it with `V=1` to see the seed.

## Held items (don't touch without the owner's OK)
- **`DSS` test salesman (Center):** `Rep_Mapping` row 9, `Links` row 11, TEST sites S000218–S000229, 2 TEST areas
  in `Lists`, phones `030000001xx`.
- **Spec 014** (quotes from the diary) is **on hold** (owner, 2026-12-04).
- **PDF guides** (`docs/guide/`) still show the old look. Rebuild only if the owner asks; `scripts/guide/shots.js` needs v2 screens.
- **Old sheet items:** SH S000082/S000083 and IB S000001/S000002.

## How we work (the owner likes it)
- **Be quick and practical** (owner, 2026-12-10: "we're not building for IBM"). Do one build, one cold review, fix what
  it finds that is must-fix, then ship. **Don't loop review rounds chasing rare timing cases.** Fix what real users hit.
  Watch his usage.
- **New ideas:** interview him first, one question at a time with 4 tappable options, the **(Recommended)** one first
  (AGENTS.md → How to work, step 0). Ground recommendations in live data (read only), and show a mockup for anything he'll see.
- He works **from his phone**: brisk, plain-English updates.
- **Standing OK** to push `main` and update the deployment once the checks pass. Live **data** changes need his OK.
- **Link codes:** read only the one `token` cell needed. Keep codes in a `chmod 700` scratch folder, never in git,
  logs, docs or chat, and delete them after. His admin link is OK'd for live tests; a salesman's link needs his OK.
- Test rows are named **TEST …**; delete them only with his OK.

## How a change goes live
1. `npm run check` is green, and so is `npm run check:browser` when anything under `client/` changed (run the long random
   checks in the background, with a timeout over 30 min). Secrets sweep: no real targets, link codes or `.clasprc.json`.
2. A new `Sites` / `Activity` column: add its header on the live sheet **first**, then push.
3. `npm run push` (build + `clasp push --force`), then `npx clasp update-deployment
   AKfycbwmWhxLQfpkQRfFIfdv9tZD4CvZfeWEB__YiXnGTSk7-6mlZVZUvLEp2aJDwey0HXaF -d "<note>"`. **Never `create-deployment`.**
4. **Open every changed screen on the live link** before calling it done (see the first item under Things learned).
   Then update this file.

## Things learned
- **Google is stricter than the fakes** (2026-12-10, both bugs hit only live):
  - `google.script.run` turns a `null` property into `undefined`, so check `== null`. The admin2 browser stub now does
    the same.
  - `HtmlService.createHtmlOutputFromFile` refuses a file that isn't HTML ("Malformed HTML content"), so
    `ReviewCode.html` is one `<script>` element.
  - `forAdminPage_` / `forSalesman_` hide the real error behind "Try again in a minute". To find a live-only error, let
    the Admin's own screen show `error.stack` for one deploy, then revert. `clasp logs` doesn't work: there's no GCP project.
- **Page screens that fetch by tap:** number every request and act only on the latest reply. Back it with a seeded
  random browser check.
- **Saves:** checks re-run inside the script lock, there's a one-time `saveId` per form, and replies carry only the saved
  card. The save queue is where bugs hide: every change there gets a case in `tests/interleave.test.js`.
- **`Activity` rows can land a few seconds out of order:** `activitySince_` reads bottom-up, past `ACTIVITY_SKEW_MS`.
- **Hand-edited sheet rows** must never crash a screen. **Formula injection:** every typed text goes through `asText_`.
- **WhatsApp:** no tables, monospace lines ≤ 30 chars, `waSafe_` for names.
- `tsc` misses a function defined twice; `tests/load-src.test.js` and `tests/served.test.js` catch it.
  `clasp pull` can overwrite `src/appsscript.json`: git wins.
- **Browser checks:** a Playwright `page.click` scrolls to its target. Where a check asserts the page kept its scroll,
  tap in place (`$eval(sel, (e) => e.click())`).
- **Never `git checkout <rev> -- path` over uncommitted work.** Commit WIP first, or use a separate worktree.

## Useful facts
- **Meta-Data** "Mitchell Sales Meta-Data": `11rcjx1eZA9BqwSTIoK66hrs7M8rYisL12GirSzLyrkc`. Read only. Targets are in
  `Targets` (region, month) and `Rep-Targets` (rep, month); they're monthly only.
- **Sales Diary**: `1tuyVPDB33x1Vw8JQYashM4PRQSjGjQq8MBs7l4cJn5Y` (never share: link codes). Tabs: Sites, Activity,
  Lists, Links, Parties, Orders, Migration_Preview, Backup_Sites_v1, Backup_Activity_v1.
- **Web app**: deployment `AKfycbwmWhxLQfpkQRfFIfdv9tZD4CvZfeWEB__YiXnGTSk7-6mlZVZUvLEp2aJDwey0HXaF`,
  https://script.google.com/macros/s/AKfycbwmWhxLQfpkQRfFIfdv9tZD4CvZfeWEB__YiXnGTSk7-6mlZVZUvLEp2aJDwey0HXaF/exec
- **Team** (2026-12-04): North AR, AUR, WAK · Center SH, SJ, SM (+ test DSS) · South IB. RIA left. AR's December target is 0.
- The salesman's page says **Parties** for customers. Screens say "Admin", never "owner".
