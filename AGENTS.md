# AGENTS.md

Instructions for AI coding agents working in this repo. Keep this file short and true.
If something here is out of date, fix it in the same change.

## Start of every session

0. **clasp is signed in for you** by the SessionStart hook (`.claude/hooks/session-start.sh`): it
   copies the owner's clasp login from his private repo `abdullaha24/tony-ngo`
   (`context/secrets/clasprc.json`) to `~/.clasprc.json`. Look for "clasp … ready; login restored".
   If it says NOT restored: attach that repo with the `add_repo` tool (`read` access), clone it to
   `/home/user/tony-ngo`, then run the hook again. **Never ask the owner to sign in, never
   `clasp logout`, never copy the login into this repo** (owner, 2026-11-11).
1. Read **`docs/plans/handoff.md`**: current state, next step, and questions for the owner.
2. If it lists open questions, **ask the owner those first**, in the way it describes
   (one at a time, tappable options, recommended option marked).
3. Before you finish, update `handoff.md` so the next session can pick up cold.

## What this is

**Sales Diary** (working name): a phone-first pocket diary for the 7 field salesmen of a small
Pakistani construction-chemicals company, in three regions (North, Center, South).
Each salesman opens a personal link, sees who to chase today, and logs visits, quotes, wins and
losses in a few taps. The owner gets his own screen plus a written record in Google Sheets.

Read before any product or UI work:
- `docs/product/vision.md`: what we're building and why
- `docs/product/glossary.md`: domain words (thekedar, ugrahi, the sales stages, buyer types)
- `docs/product/open-questions.md`: owner decisions (Answered) and what's still open
- `DESIGN.md` (repo root): the visual design reference (colours, type, spacing, components) for
  any look-and-feel work. A third-party analysis: keep its `analyzedBy` and `license` lines. The
  Mitchell logo stays; plain words, phone-first and the size caps below still win over it.

## Status

**Live as deployment version 18** (2026-12-09: spec 017 M1 — esbuild-built pages, faster saves). Before that v17 (2026-12-07): phases 0–7 (specs 001–008), summaries (009–010),
spec 011 (Mitchell look, tappable summaries for the review meeting, Plan tab, new contact person),
spec 012 (the Admin's daily region message for the WhatsApp groups), spec 015 (an easier diary:
saves resend by themselves, Back, last list on the phone, ✓ Met / No answer, history, repeat orders,
his scoreboard) and spec 016 (the `DESIGN.md` look).
Launched to the 7 salesmen on 2026-11-05; bugs are fixed as they come in. Spec 014 (quotes from the
diary, Approved 2026-11-16) is **on hold** (owner, 2026-12-04). **Next build (Approved 2026-12-09):**
**[`docs/specs/017-sales-diary-v2.md`](docs/specs/017-sales-diary-v2.md)** (Sales Diary v2 — supersedes
reserved spec 013: `esbuild` minification & backend speed unlock, `Parties` → `Sites` & `Orders` schema
with in-place migration, 4-tab outcome-first Salesman UX with anti-gaming, Admin Search/History/Edit &
Red-Flag Radar, and Laptop-first Weekly & Monthly Review Powerhouse). Current state, exact build order
(M1–M5) and IDs: `docs/plans/handoff.md`. **M2 (data model v2: `Parties`, `Orders`, `menuMigrateV2`,
`menuHandOver`; ADR-0018) is built but not run on the live sheet**: everything new switches on the Script
Property `schema_version` = `2`, which the migration sets last, so until the Admin says yes to a dry run the app counts
the v17 way. Won Rs. and counts come only from `Orders` after it.

## Commands

Node 22 or newer. All checks run locally with no Google account.

| Command | Does |
| --- | --- |
| `npm install` | Installs the pinned tools (clasp, esbuild, TypeScript, Apps Script types). `npm ci` on a clean clone. |
| `npm run build` | `scripts/build.js` (ADR-0017): `client/` (readable page sources) + `src/` (server code) → `dist/`, the folder clasp pushes: the server `.js` copied as it is, the pages built whole and minified (`RepPage.html`, `RepPage2.html`, `AdminPage.html`, `AdminPage2.html`, `Page.html`, `Links.html`, `HandOver.html`, and `ReviewCode.html`, the laptop Review's code). No Google account. |
| `npm test` | Build, then all tests: `node --test "tests/**/*.test.js"`. |
| `npm run typecheck` | `tsc -p .`: type-checks `src/` (plain JS with JSDoc). |
| `npm run check` | Type check, then build and tests. **Must pass before every commit.** |
| `npm run check:browser` | Builds, then drives the owner's Links window, the salesman's page, the admin's screen, both summary screens, the Daily message (also in 300 seeded random sequences) and spec 015's screens, with saves going again by themselves and the list kept on the phone in 120 seeded random sequences, in Chromium (the pages run against the real server code and fake sheets). Needs Playwright; skips if it isn't installed. Run it when anything in `client/` changes. |
| `npm run check:browser` (spec 017 M3) | also runs `v2.check.js` (the salesman's v2 page at 390 px on a migrated fake world) `v2-random.check.js` (its save queue in 120 seeded random sequences), `v2-race-random.check.js` (list loads and saves with replies held and reordered, 60 seeded sequences) and `v18-race.check.js` (the live v18 page starts no load of its own). |
| `npm run guide` | Rebuilds the PDF user guides (`docs/guide/`: salesmen's and Admin's) from fresh screenshots on fake data. Needs Playwright. **Only when the owner asks** (2026-11-11: not wanted for now). |
| `npm run push` | `npm run build`, then `clasp push --force`: sends **`dist/`** to Apps Script. Always use it (never a bare `clasp push`, which would send a stale `dist/`) and always `--force`: without it, in a non-interactive shell clasp **silently skips** the push. Git is the source of truth. |
| `npx clasp show-file-status` | Lists the files a push would send (should be `appsscript.json`, the server `.js` files and the eight built `.html` files: `RepPage`, `RepPage2`, `AdminPage`, `AdminPage2`, `Page`, `Links`, `HandOver`, `ReviewCode`, all in `dist/`). Build first. |
| `npx clasp create-deployment -d "<note>"` | Creates the web app. **Once only**: each run makes a new address. |
| `npx clasp update-deployment <deploymentId> -d "<note>"` | Puts the latest pushed code live **at the same address**. Use this for every update after the first. The deployment ID is in `docs/plans/handoff.md`. |

Code rules that tests enforce (the tests are the source of truth; keep this list short):
- **Public functions** (any page can call them, with any arguments) are an allow-list in
  `tests/menu.test.js` (43 after M3 + M5: the 23 of spec 015, `menuPreviewV2`, `menuMigrateV2`, `menuHandOver`, the three `ownerHandOver…` of its window, M3's `repEditParty`, `repAddOrder`, `repFixOrder`, `repCancelOrder`, `repPartyHistory`, and the nine v2 admin ones: `adminPageSearchIndex`, `adminPageSiteHistory`, `adminPagePartyHistory`, `adminPageEditSite`, `adminPageEditParty`, `adminPageFixOrder`, `adminPageCancelOrder`, and M5's `adminPageReview`, `adminPageReviewCode`). Helpers end in `_`. Every `menu…` / `owner…` function (run from the
  sheet) starts with the signed-in-owner check; every `rep…` function with `requireRep_(k)` inside
  `forSalesman_`, and returns only that salesman's data: his own sites and their activity (ADR-0004,
  ADR-0015); every `adminPage…` function
  (the owner's screen, opened by link) with `requireAdminLink_(k)` inside `forAdminPage_`
  (ADR-0010). A test checks each kind. Adding one: update the allow-list and the spec.
- **No function name in two `src/` files** (tsc doesn't catch it for JS), **nor in two modules of one page's script** (`client/`; `tests/served.test.js`).
- Only `src/metadata.js` opens Meta-Data (read-only); only `src/diary.js` opens Sales Diary by ID.
- **The v2 switch** (`schemaV2_`): code that counts or writes `Orders` / `Parties` runs only when `schema_version` is `2`
  and both tabs exist. A change to the migration (`src/migrate.js`) or to what counts as won (`orderCounts_`) must keep
  `tests/migrate-parity.test.js` green (every v17 figure on the migrated fixture identical, a cut-off run finishing
  when run again) and `planMigration_(...).differences` empty.
- **Every typed or picked text written to a sheet goes through `asText_` / `textify_`** (no
  formulas); an existing row gets only its changed cells written (`writeRowPatch_`: one write per row;
  a formula or an unknown text between two changed cells is never written over).
- A salesman call opens Sales Diary once and a save reads each tab once, inside the lock
  (`tests/speed.test.js`; `Sites` whole, `Activity` only its bottom rows); replies carry only the
  changed card; a save makes at most one write to its site row and one append. `Activity` is never
  read whole (bottom-up blocks: `activitySince_`, `readActivityTail_`). New IDs come from
  `id_counters` in Script Properties (`allocateIds_`, `src/ids.js`). `repLoad` carries his scoreboard.
  **Pages are built, not stripped at request time** (ADR-0017): `npm run build` turns `client/` into
  `dist/RepPage.html` and `dist/AdminPage.html` (one minified page each), and `doGet` only fills in the
  data; the built salesman's page stays ≤ 79,000 bytes, the v2 salesman's page (`RepPage2.html`) ≤ 106,500, the admin's ≤ 90,000, the v2 admin's ≤ 114,000 (a phone downloads only that; the laptop Review's ≤ 30,000-byte code, `dist/ReviewCode.html`, is fetched by `adminPageReviewCode` at ≥ 900 px only) (`tests/served.test.js`;
  spec 017's aim was 65,000 / 85,000). Every link first gets a light page with no data; the page asks
  for it (`repLoad` / `adminPageLoad`, ADR-0014).
- **A page's names are shortened by the build.** A browser check that needs a page variable or function
  from outside lists its name in `client/globals.txt` (or the variant's own `globals.txt`).
- Every row a save writes carries its `save_id`; a save found there is never run again (ADR-0014):
  the 6-hour cache first, then on a miss the tab's `save_id` column (one narrow read, wherever the rows
  are: a sorted tab still works; never the whole tab). A save that began writing leaves a durable
  `pending:<who>:<saveId>` Script Property (site, IDs, time; deleted only when the save is done): a save that
  began writing and then failed is never run again under its ID; he is shown the site as the sheet has it
  ("Not sure", a new site that landed is just his card) and saves again if needed. Never guess what landed.
  `repSaveStatus` uses the same `save_id` column lookup (certain up to 29 days).
  Changes to the page's save queue get a case in `tests/interleave.test.js` and the seeded
  `tests/browser/resend-random.check.js`.
- Link codes never go into git, logs or errors, and onto no page except the owner's Links
  window and the code holder's own page.
- **Words on screen say "Admin", never "owner"** (owner P7-7). In code and docs "owner" is fine;
  the `Links.role` value stays `owner`.
- `src/appsscript.json` is pinned by a test: access `ANYONE_ANONYMOUS`, never `ANYONE`.

**Git:** `main` is the only branch and holds the live code. **Work, commit and push on `main`
directly**: no feature branches, no PRs, even if a session's setup names another branch (owner,
2026-11-11: he is the only maintainer). If a session starts on another branch, check it is fully in
`main` (`git merge-base --is-ancestor`), switch to `main` and ignore it.

**Deploying:** the owner gave a **standing OK** (2026-11-11) for the agent to push to `main`,
`npm run push` (build + `clasp push --force`; never a bare `clasp push`, which would send a stale
`dist/`) and `clasp update-deployment` on the existing deployment ID without asking each time, once
`npm run check` (and `check:browser` when anything under `client/` changed) pass. **Never
`create-deployment`**: a new address breaks every salesman's link. Data changes to the live sheets
and anything that touches Meta-Data still need his OK.

## Where things live

| Path | What goes there |
| --- | --- |
| `DESIGN.md` | The visual design reference (tokens + components) the pages' look follows. |
| `docs/product/` | Vision, glossary, open questions. The owner's intent. |
| `docs/specs/` | One spec per feature, written **before** the code. Copy `_template.md`. |
| `docs/architecture/` | How the system fits together, and the Google Sheet data model. |
| `docs/decisions/` | ADRs: one file per significant decision. Copy `_template.md`. |
| `docs/guide/` | The PDF user guides, salesmen's and Admin's (built by `npm run guide`; don't edit by hand). |
| `docs/plans/` | `handoff.md` (start here), roadmap, step-by-step build plans. |
| `docs/reports/` | Usage analyses of the live data for the owner. **The repo is public:** no customer names, phone numbers or Rs. amounts (use `site_id`s and counts). |
| `src/` | Apps Script server code (plain JavaScript) and `appsscript.json`. Copied as it is into `dist/`. What each file holds: `src/README.md`. |
| `client/` | The pages' readable sources (ADR-0017): `page.html` (the skeleton), `rep/` and `admin/` (each page's own markup, styles, script modules), `shared/` (script modules both pages share), `styles.css`, `links/` (the Links window), `error/` (the "doesn't work" page), `globals.txt`. Edit pages here, never in `dist/`. |
| `dist/` | **Built, not in git** (`npm run build`): what clasp pushes (`.clasp.json` `rootDir`). The server `.js` as it is, the built pages (`RepPage`, `RepPage2`, `AdminPage`, `AdminPage2`, `Page`, `Links`, `HandOver`) and `ReviewCode.html`. |
| `tests/` | Automated tests (no Google account needed) and browser checks; see `tests/README.md`. |
| `scripts/` | `build.js` (the build) and helper scripts; `scripts/README.md` lists them (e.g. the user guide builder). |

## How to work

0. **Brainstorm the owner's way** (owner, 2026-11-12). For any new idea, put on the product-manager
   hat and **interview him before any code**: **one question at a time** (never a batch), each with
   **4 tappable options** and **your recommended one first, marked "(Recommended)"**; he picks, you
   ask the next. Ground recommendations in the live data where you can (read only). Show a mockup
   (a picture, or the exact message text) for anything he will see. No code until he expressly
   approves the spec.
1. **Spec first.** No feature code without a spec in `docs/specs/` that the owner has approved
   (status `Approved`). If none exists, write a `Draft` spec and stop for review.
2. **Decisions go in ADRs.** Choosing a library, changing the data model, changing how links or
   auth work: write an ADR in `docs/decisions/`. Don't silently reverse an `Accepted` ADR.
3. **Data model changes** update `docs/architecture/data-model.md` in the same change.
4. **Unknowns go in `docs/product/open-questions.md`.** Don't guess about the business. Ask.

## Product rules (non-negotiable)

- **Stupidly simple.** The users are not tech people. They use WhatsApp, not spreadsheets.
- **Plain words in the UI.** No jargon ("pipeline", "CRM", "lead score" stay out of screens).
  Use the words in the glossary. English UI for now; content may be Urdu, English or Roman Urdu.
- **Taps over typing.** Big buttons, pick-lists, at most ~5 visible inputs per screen.
- **Never make them type the same thing twice.** Pick existing sites; don't re-enter them.
- **Phone first.** Design for a cheap Android phone on a weak mobile connection.
- **Built for the salesman, not just the boss.** Every screen must help the salesman do his day.

## Technical guardrails

- Backend is Google Sheets + Google Apps Script web app (ADR-0001). Don't add servers or paid services.
- Never commit secrets or credentials: `.clasprc.json`, OAuth tokens, rep link tokens, phone lists.
- Rep links are secrets. See ADR-0002 before touching identification or links.
- A salesman only ever gets his own sites and his own sites' activity (ADR-0004, ADR-0015: a
  site's history, others' rows included, only while it is his). The yes/no duplicate-phone check
  is the only exception. Test this on every new server function.
- Salesmen and targets are **read** from the owner's "Mitchell Sales Meta-Data" sheet. **Never
  write to it.** App data goes in the "Sales Diary" sheet (ADR-0005).
- Times are Pakistan time (`Asia/Karachi`). Money is PKR (Rs.).

## Definition of done

- The linked spec's acceptance criteria are met.
- Tests (once they exist) pass locally, and new logic has tests.
- Docs touched by the change are updated: spec status, data model, ADRs, this file.
- No regressions to existing flows.
