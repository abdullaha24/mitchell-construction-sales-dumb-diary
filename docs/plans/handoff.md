# Handoff: start here

> Updated 2026-12-04, session 10. **Every session: read this first, and update it before you
> finish.** Rules and commands are in `AGENTS.md`; owner decisions in `docs/product/open-questions.md`.

## Where we are
**Live: deployment version 17** (2026-12-07, spec 016's look on spec 015), same address since phase 1. Launched to the 7 salesmen
on 2026-11-05. `main` = GitHub = what is deployed.

- **Salesman** (his private link): Today's Chase / Hot Pipeline / All My Parties (search, area
  filter), his monthly target, cards with Call / WhatsApp, last-spoken line, going cold, Snooze;
  + New Site, Update, Edit details; instant saves with a queue (failed saves orange). **Summary**:
  This week · Last week · This month · Last month (week = **Saturday to Friday**); every tile and
  NOW row taps through to its sites; Share on WhatsApp / Copy.
- **Admin** (the owner; screens say "Admin", never "owner"): tabs **Today · Plan · Team · Late &
  cold · This month**; he can Update any site (history `rep` = `admin`). **Summary**: team tiles,
  target bar, team table (tap a region or salesman for its own summary, ‹ Prev / Next ›), lost
  reasons; wide layout at ≥ 900 px for screen share. Links are made / cancelled on the computer
  only (Sales Diary → Links). **Daily message** (spec 012, ADR-0012): a button on Today; the last
  working day (Sunday skipped; ‹ › up to 31 days back and today *(so far)*) as a WhatsApp text per
  region (North / Center / South) for the region's group: a total line, then each salesman in fixed
  order with Won (Rs.) · Lost (reason) · Quoted · Sample given · New · Followed up, or "no activity".
  Never quote Rs., notes or contacts. Server: `adminPageDaily` (`src/daily.js`).
- **Contacts** (spec 011): + New contact person in Update; old ones kept under Earlier contacts
  (`Sites.earlier_contacts`, ADR-0011); `Activity.action` `contact` is a save, never work.
- **Look** (spec 016, `DESIGN.md`): Mitchell logo strip, ink `#1e2124` main colour, one green accent `#2b5945`, hairlines, small corners.
- Specs 001–008 Done; 009, 010, 011, 012 In progress (only the owner's own checks left). ADRs
  0001–0012 Accepted. Tests: 454 unit + 11 browser checks (`daily-random.check.js`: 300 seeded
  random sequences on the Daily screen; the full browser run takes ~4 min). Served pages: salesman
  82,530 bytes (pin 84,000), admin 111,726 (pin 111,800; spec 012 allows up to 114,000).

### Live data (2026-11-17, session 9: usage analysis for the owner, read only)
- 100 sites, 143 `Activity` rows (no `admin` rows). **RIA still nothing.** SJ quiet since Fri 13,
  IB since Thu 12, SH since Fri 13 night. AUR logs every working day at ~9 am; WAK twice a day
  (~9 am, ~5–6 pm); SH and SM late at night; IB through the day with notes.
- 35 orders logged, **28 of them entered straight as Won** (the app is used as an order book more
  than a chase list). **No Lost / Dead yet.** Notes on 20 of 119 work saves (13 by IB).
  30 open sites past their follow-up date (AUR 14, IB 7, WAK 5, SJ 3, SH 1, SM 0). Snoozes come in
  bursts (6 sites in 30 s), i.e. clearing the list.
- For the owner to check (not changed): SH's S000082 / S000083 (same customer and amount, 4 min
  apart: likely one order entered twice); IB typed per-unit rates as the total (S000001, S000002).
- Full write-up, per salesman: `docs/reports/2026-11-17-first-week-usage.md`. **The repo is
  public** (checked 2026-11-17): reports carry no customer names, phones or Rs. amounts.
- Two salesmen overwrote a contact through Edit details in week 1 (owner S11-7: leave them).
- `Links`: row 2 the admin link (`role` `owner`), rows 3–9 the first 7 salesmen; row 3 (RIA)
  cancelled 2026-12-04, row 10 AR's link (2026-12-04). 7 working salesman links.
- Speed (agent, Chromium, warm, v14): admin's page opens in ~4.7 s; a summary in 2–3.5 s.

## Next
00000. **Spec 016, the `DESIGN.md` look: LIVE as version 17** (2026-12-07). `DESIGN.md` (repo root) is the
   design reference. Look only (styles; no script or server change): ink main colour, one green
   accent, hairlines, small corners, small-capital tags with a dot, numbered form fields; status
   colours and WhatsApp green kept. Owner approved it from before / after screenshots. Size pins raised
   with his OK: salesman 100,300 (100,134 served), admin 117,800. `#sumView` turns off Chrome's
   scroll anchoring (the summary list kept its place after a save). The PDF guides still show the old
   look (rebuild only if he asks; `scripts/guide/shots.js` fails at the New Site area step since spec 015).
   Deployed 2026-12-07: pushed, pulled back (22 files match git), `update-deployment` @17. The live
   address serves the new styles (checked with no link code: the restyled error page). The agent's
   live browser check with the admin link was blocked by the session's permissions again.
   Left: the owner opens his admin link and a salesman's page on his phone; then spec 016 Done.
0000. **Spec 015 (Approved 2026-12-04): an easier diary**, from the DSS usability test (owner answers
   S15-1 … S15-21 in `open-questions.md`; ADRs 0014–0016 Accepted). **Built, reviewed and LIVE as version 16**
   (2026-12-04): one builder subagent, then two cold reviewers (server / pages) over
   5 fix rounds until both came back clean. 503 unit tests + 14 browser checks (new: `easier`,
   `easier-hard`, `resend-random`). Served: salesman 99,218 (cap 100,000, ~780 bytes left: spec 013
   must make room before anything else is added), admin 116,548 (pin 116,600). Deviations: the
   spec's "Build notes" (36). Live columns added with the owner's OK (2026-12-04): `Sites` U–W
   `orders`, `orders_rs`, `no_answer_at`; `Activity` M `save_id`. Pushed, pulled back (all files
   match git), `update-deployment` @16. Live smoke as `DSS`: opens in ~3 s, list in ~6 s, ✓ Met /
   No answer shown, scoreboard *"December: Rs. … won"* (no target), no errors. §5 changed in build (a follow-up day 1–14 days past saves as today instead of being
   refused): **owner confirmed 2026-12-04 (S15-22)**. **Owner is testing v16 himself first** (2026-12-04; he chose that over the agent's DSS live test).
   Then: live check of Back in Google's frame, Android
   Chrome and WhatsApp's browser (esp. the double step back after "Is this a new person?" and
   Save from two screens deep), then re-test live as `DSS`. Left as is (Build notes): one dead
   Back on the list after a reload; a resend counts as work on the day it lands.
   **Test salesman `DSS` (Center) is still live on purpose** (owner: don't clean up yet):
   `Rep_Mapping` row 9, `Links` row 11; 12 TEST sites S000218–S000229, 2 TEST areas in `Lists`, fake
   phones `030000001xx`. **Until cleanup DSS shows in Center's daily message and team numbers.**
   Cleanup (needs the owner's OK): delete DSS's rows in `Sites`, `Activity`, `Lists`, remove `DSS`
   from `Rep_Mapping`, cancel his link.
000. **Done 2026-12-04: RIA left, Asif Raza (`AR`) joined North.** No code change (RIA had 0 sites,
   0 `Activity` rows). The owner made every sheet edit himself: North targets rebalanced from Dec
   2026 (AR's Dec = 0, i.e. no target; North adds up Dec–Jun), RIA out of `Rep_Mapping`, AR in,
   RIA's link cancelled, AR's made. Checked by the agent in the sheets (read only); a live browser
   check was blocked by the session's permissions, so the owner opens his admin link to see AR on
   Team. **AR gets Make quote** (owner, S14-19, 2026-12-04): spec 014 updated; at build, check the
   roster in `mcc-quotations` (`docs/specs/diary-requests.md`) lists AR and not RIA.
00. **ON HOLD (owner, 2026-12-04): don't build spec 014 until he says so.** Spec 014: quotes from
   the diary (Approved 2026-11-16; ADR-0013 Accepted). Two repos:
   this one (form, card, Admin's Quotes waiting, `Quotes` / `Products` tabs, timed job) and the
   private `abdullaha24/mcc-quotations` (`docs/specs/diary-requests.md`: the routine run, the code
   checks, roster, product seed list `config/diary-products-seed.csv`). Attach it with `add_repo`.
   **Order:** (1) **download proof**: a throw-away page in Google's frame saves a PDF on a real
   Android phone (owner tests it); if it fails, stop and ask the owner (no public links, S14-6);
   (2) quotation side: `mcc from-request`, `mcc check-request`, skill, roster, tests;
   (3) diary side with tests and browser checks; (4) owner sets up the routine + API trigger and
   pastes its key into Script Properties; (5) live test on a **TEST** site (owner's OK), then all
   seven quote salesmen at once (S14-16). Creating the live `Quotes` / `Products` tabs and `Lists`
   rows is a live data change: confirm with the owner when you get there.
0. **Owner's check of spec 012**: he pastes a Daily message into a region group from his phone
   (Share on WhatsApp opens the app; Copy works). Then spec 012 Done, roadmap 7e. Live v15 checked by
   the agent (Tue 10 / Wed 11 Nov matched the sheet). Idea he deferred (S12-1): add *today's plan*
   to the message.
1. **Owner's check of spec 011**: a review call from Summary on a laptop (tiles, regions, Prev /
   Next, Plan tab); a salesman tries + New contact person. Then spec 011 Done, roadmap 7d.
   Not yet checked live by the agent: a salesman's own page (no salesman link) and a contact save
   on live data (would write; covered by tests).
2. **Owner's phone check of the WhatsApp summary** (specs 009 / 010): the numbers block lines up,
   Copy says "Copied". If it doesn't line up: bold labels instead (spec 010). Then 009 / 010 Done.
3. **Speed pass (spec 013, to write)**: measure where the salesman's open time goes (server /
   download / page script), shrink what runs at open. Target ≤ ~3.9 s warm. The salesman's page
   has ~1.7 KB left under its pin.
4. **Bugs** from salesmen arrive via the owner in chat. Watch usage through the Sheets connector
   (read only).
5. **Phase 8 done when** all 7 have logged at least one site.

Ideas not asked yet: contact roles (site engineer / thekedar / procurement); a home-screen icon
(needs a hosted image).

**PDF guides** (`docs/guide/`): still the version 13 look. Owner (2026-11-11): "no need to build the
pdfs". Don't rebuild unless he asks.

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
