# 017: Sales Diary v2 — Speed, Parties/Sites/Orders, Outcome-First Logging & Admin Review Powerhouse

- **Status:** **Done: live as deployment @23** (2026-12-10; the owner ran *Move to v2* the same day). M1–M5 built and live; see `docs/plans/handoff.md`.
- **Owner approval:** Approved via 7-question interview on 2026-12-09 (`S17-1`–`S17-7` in
  [open questions](../product/open-questions.md)) and explicit handoff to build on `main`.
- **Grounded in:** [Month-one adversarial audit](../reports/2026-12-09-month-one-adversarial-audit.md)
  (full v17 code review + 34 days of live production usage: 271 sites, 647 activity rows, Nov 5 – Dec 9, 2026).
- **Supersedes:** Reserved **spec 013** (speed pass) — Milestone 1 absorbs and exceeds it.
- **Related ADRs:** ADR-0001 (Apps Script + Sheets), ADR-0002 (private links), ADR-0004 (strict per-rep
  isolation), ADR-0005 (Meta-Data read-only), ADR-0008 (same web app deployment URL), ADR-0010 (admin link),
  ADR-0011 (earlier contacts), ADR-0014 (offline queue & resend), ADR-0015 (site history).
  **New ADRs to write during M1/M2:**
  - `ADR-0017`: Local `esbuild` build & minification step (`client/` → `dist/`, `.clasp.json` `rootDir: "dist"`),
    superseding ADR-0003's "no build step" for client HTML/JS/CSS.
  - `ADR-0018`: Two-level data model (`Parties` → `Sites` & `Orders`) + in-place migration, superseding
    ADR-0016's repeat-order columns on `Sites`.

---

## 1. Mission & Locked Owner Decisions

Transform Sales Diary from a single-table Apps Script prototype (~166 bytes from its size ceiling) into
a **10× faster, genuinely indispensable daily tool** for 7 field salesmen and a **command-and-review
powerhouse** for the directors — staying **100% inside Google Apps Script + Google Sheets** with zero
external servers, zero external AI APIs, and **zero broken links**.

### Locked Decisions (`S17-1` – `S17-7`)

| # | Area | Locked Decision |
| --- | --- | --- |
| **S17-1** | **Platform** | **100% Google Apps Script + Google Sheets.** Same `Sales Diary` + read-only `Meta-Data` sheets, same deployment ID (`clasp update-deployment`, never `create-deployment`). Add a local build/minifier + backend speed rewrite to reclaim 40–50+ KB and eliminate full-`Activity` scans. |
| **S17-2** | **Data Model** | **Two-level linked schema: `Parties` → `Sites` & `Orders`.** Contractors, Dealers, Consultants, and Project Owners live in `Parties`; multiple `Sites` (pipeline opportunities) and `Orders` (first & repeat orders) nest underneath. Migrate all 271 live sites in place with automatic backup tabs. |
| **S17-3** | **Logging & Anti-Gaming** | **Pure offline Outcome-first 2-tap logging + anti-gaming (no AI).** Big outcome chips + 1-tap context tags, honest Snooze-vs-Work rules (date-only pushes log as `snooze`, never "Sites worked"), and a 3+ push Zombie prompt (*"Still alive or mark Lost?"*). Zero external AI calls or keys. |
| **S17-4** | **Daily Planner** | **No route planning bloat.** Keep `Today's Chase` razor-sharp: **Overdue + Due Today** only. No Area filters or "Plan Today" morning shortlist on Chase. |
| **S17-5** | **Admin Experience** | **Search/History/Edit + Red-Flag Radar + Laptop-First Weekly & Monthly Review Powerhouse.** Global Search & Filters, full Site & Party History + Edit Details, automated Red-Flag Hygiene Radar, and rich desktop Review Mode (`≥ 900px`: funnel, product mix, lost reasons, side-by-side rep scorecards, inline timeline drawer). Keep Reassign & Link Management in Google Sheets. |
| **S17-6** | **Commercial Scope** | **Lean Sales & Orders only.** Keep `Cash / Credit` tap on Quotes & Orders. **Explicitly out of scope:** Ugrahi / credit payment recovery, `< Rs. 5,000` sanity warning nags, Actual Invoiced vs. Logged comparison, Admin Nudges, and Spec 014 (Quotes from the diary stays separate/on hold). |
| **S17-7** | **Salesman IA & Migration** | **4 tabs (`Today's Chase` · `Pipeline` · `Parties` · `Orders`)** + prominent `+ Order` and `+ Site` top actions + **Party Profile** screen + idempotent in-place migration preserving all 7 live links and history. |

### Measurable Targets vs. Live v17 Baseline

| Metric | Live v17 Baseline | v2 Target |
| --- | --- | --- |
| Served HTML size (Salesman / Admin) | 100.1 KB / 117.6 KB (~166 B left) | **≤ 65 KB / ≤ 85 KB** (≥ 35% smaller, huge headroom) |
| Cold-open round-trips & sheet reads | 3 calls (`doGet` → `repLoad` → `repScoreboard`); `Sites` 2×, `Links` 3× | **1 data call** (`repLoad` includes scoreboard); `Sites` read once |
| `Activity` cells read per save | **100% of tab** (`readTab_(Activity)` in `src/sites.js`) | **the `save_id` column (1 of 13 columns, one cell a row) + one 60-row block**; never the whole tab; no per-row scan of the other columns |
| Write API calls per save | 8–12 individual cell writes (`setCells_`) | **≤ 2** (1 batched row patch + 1 `Activity` append) |
| Duplicate Won rows for repeat phones | 14 repeat phones → 32 extra Won rows | **~0** (Party auto-match + top-level `+ Order` + `Orders` tab) |
| Empty date-push "fake work" updates | 162 / 219 updates (74%) counted as work | **0%** (auto-demoted to `snooze`) |
| Context captured on updates | 7.7% real notes (50 / 647 saves) | **> 70%** via 1-tap outcome/context chips |
| Admin lookup & review | No Search, no History, no Funnel/Product Mix | **Instant Search + Full History + Split-Pane Review Powerhouse** |

---

## 2. Architecture & Performance Overhaul (Milestone 1)

### 2.1 Local Build & Minification Pipeline (`esbuild`)
- Add `esbuild` as a devDependency and `scripts/build.js` (`npm run build`).
- Move client HTML/CSS/JS source out of monolithic inline files into clean, readable modules under `client/`
  (`client/shared/`, `client/rep/`, `client/admin/`, `client/review/`, `client/styles.css`).
- `npm run build` bundles & minifies JS + CSS into `dist/App.html`, `dist/Rep.html`, `dist/Admin.html`,
  `dist/Page.html`, `dist/Links.html`, and copies `src/*.js` and `src/appsscript.json` into `dist/`.
- Update `.clasp.json` `"rootDir": "dist"` (add `dist/` to `.gitignore`; `npm run check` and push flows
  run `npm run build` first).
- Remove runtime regex stripping (`servedHtml_`, `servedCss_`, `servedCode_`, `servedMarkup_`) from
  `src/webapp.js` — `doGet` serves pre-minified templates directly with zero regex CPU overhead.
- Update `tests/served.test.js` to validate built `dist/` sizes against new pins:
  **Salesman ≤ 65,000 bytes**, **Admin ≤ 85,000 bytes**.

### 2.2 Backend Speed Unlock (Eliminate Full-`Activity` Scans & Cell-by-Cell Writes)
1. **O(1) ID Generation (`nextIdFast_`):**
   - Persist `{ P, S, O, A }` high-water counters in `PropertiesService.getScriptProperties()` (`id_counters`).
   - Inside `withScriptLock_`: if a counter is missing, seed it once by reading **only the single ID column**
     (`getRange(2, col, lastRow - 1, 1).getValues()`); thereafter increment in memory and persist atomically.
   - **Never** read `Activity` whole to compute `nextId_`.
2. **O(1) Save Idempotency (`savedRowFast_`):**
   - Check 6-hour `CacheService.getScriptCache()` (`save:<who>:<saveId>`) first (0 sheet reads on normal saves/retries).
   - Only when a client marks a save as a late retry (`input.lateRetry === true`, e.g. > 5 h old or recovered from
     an older session), scan `Activity` **bottom-up in bounded blocks** (`activitySince_(diary, now - 14d)`).
3. **Batched Row Updates (`writeRowPatch_`):**
   - Replace cell-by-cell loop in `setCells_` (`src/sites.js` L148–154): read the single row (`1 × lastCol`),
     patch changed columns in memory (leaving any extra owner-added columns untouched), and write back in
     **one `setValues()` call** (plus at most one `setNumberFormat('@')` when `contact_phone` changes).
4. **Single-Round-Trip Cold Open (`repLoad`):**
   - Fold `scoreboard` (this month's won Rs., target, working-day streak) into `repLoad` (retiring the separate
     `repScoreboard` round-trip on open).
   - Compute `wonRs` directly from `Orders` (this month) and streak from `activitySince_(diary, today - 50d)`
     inside the single `openSalesDiary_()` call.
   - Update `tests/speed.test.js` to assert: **0 full-`Activity` reads** on happy-path saves, **≤ 2 write calls**
     per save, and **1 `openById`** per `repLoad`.

---

## 3. Data Model v2 (`Parties` → `Sites` & `Orders`) & Safe In-Place Migration (Milestone 2)

> All columns resolved **by header name**, never by position. Every user-typed or picked string goes
> through `asText_` / `textify_`. `Mitchell Sales Meta-Data` remains strictly **read-only** (ADR-0005).
> Update `docs/architecture/data-model.md` in the same change.

### 3.1 Tab Schemas (`Sales Diary`)

#### Tab `Parties` *(NEW — one row per customer/account owned by one salesman)*
| Column | Example | Notes |
| --- | --- | --- |
| `party_id` | `P000001` | Monotonic, never reused. |
| `rep` | `AUR` | Owning salesman code (ADR-0004). |
| `region` | `North` | Copied from `Rep_Mapping`. |
| `party_name` | `Al-Noor Builders` | Contractor, Dealer, Consultant, or Project Owner name. |
| `buyer_type` | `Contractor / Applicator` | Active `buyer_type` from `Lists`. |
| `contact_name` | `Asif (thekedar)` | Main contact person. |
| `contact_phone` | `923001234567` | Plain-text (`@`), tidy digits, optional (required for Sample / Quote / Won / Order). |
| `default_area` | `DHA 2` | Optional default area; pre-fills new Sites under this Party. |
| `earlier_contacts` | `923331112222 · Bilal · 2026-11-11` | Moved from `Sites` (ADR-0011; max 20, newest first). |
| `orders_count` | `4` | Denormalized count of `Orders` rows for fast cards. |
| `orders_rs` | `1250000` | Denormalized lifetime Rs. of `Orders` rows. |
| `last_order_at` | *(timestamp)* | Timestamp of most recent Order. |
| `created_at` / `updated_at` | *(timestamps)* | Server timestamps. |

#### Tab `Sites` *(EVOLVED — construction projects / pipeline deals linked to a Party)*
Keep all existing columns (so nothing breaks for hand-inspected sheets) and add:
- `party_id` (`P000042` — FK to `Parties.party_id`)
- `last_outcome` (`Waiting consultant` — latest selected outcome/context tag, shown on card)
- `push_count` (`2` — consecutive snoozes or non-advancing follow-up pushes since last stage advance; resets to `0` on any stage change; drives the 3+ push Zombie Prompt & Red-Flag Radar)

Existing `site_id` values (`S000001`–`S000283+`) are **preserved verbatim**.

#### Tab `Orders` *(NEW — single source of truth for all confirmed sales, first & repeat)*
| Column | Example | Notes |
| --- | --- | --- |
| `order_id` | `O000001` | Monotonic, never reused. |
| `party_id` | `P000042` | Required FK to `Parties`. |
| `site_id` | `S000123` | Optional FK to `Sites` (set when converted from a Site; blank for direct repeat orders). |
| `rep` | `SH` | Owning salesman code. |
| `region` | `Center` | Region at time of order. |
| `order_date` | `2026-12-08` | Midnight PKT date; drives monthly/weekly Won Rs. cleanly. |
| `value_rs` | `280000` | Whole Rs. (1 to 1,000,000,000). **No `< Rs. 5,000` nag** (S17-6). |
| `payment_terms` | `Cash` | `Cash` or `Credit` (no Ugrahi fields, S17-6). |
| `products` | `Floor Hardeners` | Active `product_category` values (` \| ` separated). |
| `note` | `150 bags dispatched` | Optional (up to 500 chars). |
| `source` | `pipeline` / `direct` / `repeat` | Server-classified: `pipeline` (Site existed in Lead/Sample/Quote before Won), `direct` (brand-new straight-to-Won), `repeat` (2nd+ order for an existing Party). |
| `created_at` | *(timestamp)* | Server timestamp. |
| `save_id` | `Xb3kP9…` | One-time idempotency ID. |

#### Tab `Activity` *(append-only, backward-compatible)*
Append optional columns on the right edge: `party_id`, `order_id`, `outcome_tag`.  
Actions: `created`, `stage_change`, `update`, `order`, `snooze`, `details`, `contact`, `party_created`, `party_edited`.

#### Tab `Lists`
Add editable `outcome_tag` rows (seeded by `Check setup` / migration only when absent):
`Met on site` · `Rate shared` · `Sample promised` · `Waiting consultant` · `Site not ready` ·
`Decision pending` · `Price discussion` · `Callback requested` · `No answer`.

#### Tab `Links` *(unchanged)*
Exact same 64-hex private link codes. **All 7 salesmen's and Admin's links keep working seamlessly.**

### 3.2 Safe, Idempotent In-Place Migration (`menuMigrateV2`)
Exposed under `Sales Diary → Preview move to v2` (`menuPreviewV2`: writes only the `Migration_Preview` tab, holds no
lock while he reads) and `Sales Diary → Move to v2` (`menuMigrateV2`: plans again, one last Yes / No with the headline
numbers, then runs); both with the signed-in owner check; **requires owner's OK before running on the live sheet**
(M2 fix round 1, S17-8 .. S17-12 and §8.2):
1. **Dry-run preview first:** exact counts (`Parties` to create, sites joined, `Orders` to extract, pre-migration vs.
   post-migration Won Rs. check per salesman per month: the gate), plus: the Won sites with no win in `Activity` (no
   order), groups one number joins although the names differ, the name-and-near-number merges, same name on different
   numbers, and won Rs. and count per salesman per week before / after with the weeks that change (information only).
   Stand-in numbers (all-same digits, short) never merge.
2. **Automatic backups:** Duplicates `Sites` → `Backup_Sites_v1` and `Activity` → `Backup_Activity_v1`
   (skips if backup tabs already exist; never overwrites existing backups).
3. **Create tabs & append headers:** Creates `Parties` and `Orders` tabs; appends new right-edge columns
   to `Sites` and `Activity`; seeds `outcome_tag` rows in `Lists`.
4. **Collapse `Sites` → `Parties`:**
   - Group existing `Sites` rows by `(rep, tidyPhone)` when `contact_phone` is non-blank; blank-phone rows
     each get their own Party.
   - Create 1 `Party` row per group (`party_name` = most recent non-blank `site_name`, `buyer_type` &
     `contact_name` = most recent non-blank, `default_area` = most frequent non-blank area, `earlier_contacts`
     = deduped union max 20). Write `party_id` back to every `Sites` row in the group.
5. **Extract Historical Wins & Repeat Orders → `Orders`:**
   - Every `Sites` row currently at `Won (Order)` → 1 `Orders` row with `order_date` from its `Activity`
     move to `Won (Order)` and `source = 'pipeline'` (had prior stage) or `'direct'` (created straight Won).
   - Every `Activity` row with `action = 'order'` → 1 `Orders` row with `source = 'repeat'`.
   - Recompute `Parties.orders_count`, `Parties.orders_rs`, `Parties.last_order_at` from `Orders`.
   - Backfill `Sites.push_count` from trailing consecutive `snooze` or empty-note `update` rows per open site.
6. **Seed `id_counters`** in `ScriptProperties` to max existing `P`, `S`, `O`, `A` IDs.
7. **Idempotency & parity invariant:** Re-running `menuMigrateV2` is a clean no-op (skips rows already linked).
   Automated test asserts **exact rupee parity** per rep per month before vs. after migration.

---

## 4. Salesman Experience v2 (Milestone 3)

Visual language stays faithful to `DESIGN.md` (Mitchell logo strip, ink `#1e2124`, forest green `#2b5945`,
hairlines, small corners, red/orange/amber status signals, WhatsApp green).

### 4.1 4-Tab Navigation & Header Actions

```text
┌─────────────────────────────────────────────┐
│ [MITCHELL LOGO]                 Sales Diary │
├─────────────────────────────────────────────┤
│ AUR                     [+ Order]  [+ Site] │
│ Dec: Rs. 1,450,000 of 3,000,000 (48%)       │
│ ██████████░░░░░░░░░░░░   Worked 6 days row  │
│ [Summary]                                   │
├──────────┬──────────┬──────────┬────────────┤
│  Chase   │ Pipeline │ Parties  │   Orders   │
│   (7)●   │    12    │    65    │     14     │
└──────────┴──────────┴──────────┴────────────┘
```

1. **Tab 1 — `Today's Chase` (Default — Overdue + Due Today ONLY, S17-4):**
   - Strictly **no route planning and no area filter pills**.
   - Visually grouped into **Overdue** (red left border, oldest first, `N days late`) and **Due Today**.
   - Card shows: Site name + Party name (if different) · Buyer type · Area, Stage tag, Quoted Rs. (if Rate Quoted),
     Going Cold amber badge (Hot ≥ 7 days), Push warning (`Pushed 3×` in orange when `push_count >= 3`),
     last context/note line (or `Tried <day> · no answer`).
   - Action row: `[Call]` `[WhatsApp]` **`[Log outcome]`** *(primary ink button)* `[Snooze]`.
2. **Tab 2 — `Pipeline` (`Sample / Trial` & `Rate Quoted`):**
   - Sorted biggest Rs. first (Rate Quoted), then Sample / Trial soonest follow-up first.
   - Compact header pill: `12 hot sites · Rs. 4,200,000 quoted`.
3. **Tab 3 — `Parties` (Account Directory + Party Profile):**
   - Fast client-side search (matches party name, contact name, phone, earlier contacts, area, site names, products)
     + buyer-type filter chips (`All` · `Contractors` · `Dealers` · `Consultants` · `Owners`).
   - Party card shows: Party name · Buyer type · Contact + Phone, open site count, lifetime orders (`4 orders · Rs. 1.25M`),
     and `[Call]` `[WhatsApp]` `[+ Order]`.
   - **Party Profile screen** (tapping a Party): Header with main contact + Call/WhatsApp + collapsible
     `Earlier contacts (N)` + `[Edit Party]` + `[+ Order]` + `[+ Site]`, followed by sections:
     **Open Sites**, **Orders (chronological)**, **Closed Sites**.
4. **Tab 4 — `Orders` (Dedicated Chronological Order Book, S17-7):**
   - Month switcher (`This month` · `Last month` · `All`) + live header total (`14 orders · Rs. 2,840,000`).
   - Searchable by party/site/product; tapping an order opens its Party Profile.

### 4.2 Outcome-First 2-Tap Logging & Anti-Gaming Rules (S17-3)

Tapping **`[Log outcome]`** opens a fast, offline-first **Outcome Sheet**:
1. **What happened?** Big outcome chips:
   `✓ Met / Progress` · `Sample Sent` · `Rate Quoted` · `★ Won Order` · `No Answer` · `✕ Lost / Dead`
2. **Quick context (1 tap, from `Lists.outcome_tag`):**
   `Met on site` · `Rate shared` · `Sample promised` · `Waiting consultant` · `Site not ready` ·
   `Decision pending` · `Price discussion` · `Callback requested`
3. **Conditional fields:**
   - `Rate Quoted` / `★ Won Order`: Total Rs. + `Cash` / `Credit` tap (and Products pre-filled for Order).
     `★ Won Order` creates an `Orders` row (`source = 'pipeline'`) and closes the Site to `Won (Order)`.
   - `✕ Lost / Dead`: Required `lost_reason` pills (`Other` requires a short note).
4. **Next follow-up** (hidden for Won/Lost; Tomorrow / 3 days / 1 week / Pick date; quick buttons skip Sunday;
   due-today sites require picking a new date as in v15).
5. **Optional Note** (growing textarea, 500 chars; placeholder reminds he can tap keyboard mic).

#### Anti-Gaming & Honest Work Rules
- **Real Work** (`worked_at` updated, resets Going Cold, counts in `Sites worked` and working-day streak) requires
  **at least one of**:
  - a **stage move**, OR
  - a **confirmed Order**, OR
  - **`✓ Met / Progress` WITH a context tag OR a typed note**, OR
  - **`No Answer`** (sets `no_answer_at`, preserves `last_note`, schedules next workday).
- **Empty Date-Push = Snooze:** Attempting to save an open site with **no stage change, no value change,
  no context tag, and no note** automatically logs as **`action = 'snooze'`** (increments `push_count`,
  never sets `worked_at`, never counts in `Sites worked`, never resets Going Cold, toast:
  *"Saved as Snooze (no note or tag added)"*).
- **3-Push Zombie Prompt (`push_count >= 3`):** When tapping `Snooze` or `✓ Met / Progress` without advancing
  stage on a site with `push_count >= 3`, show an inline decision bar inside the sheet:
  > **Pushed 3 times with no progress.** Still alive?  
  > `[Still alive — pick context & date]` · `[Mark Lost / Dead]`

### 4.3 Fast `+ Order` & Slimmed `+ Site` Flows
- **`+ Order` (header action):**
  - Step 1: Instant search over his `Parties` (name/phone) + top 5 recent Parties as 1-tap chips + `[+ New Party]`.
  - Step 2: If Party has open Sites, tap which Site won (closes Site + creates `pipeline` Order) OR tap
    `Direct / Repeat Order` → Rs. + `Cash`/`Credit` + Products (pre-filled) + optional note → **Save**.
- **`+ Site` (header action):**
  - Step 1: Pick existing Party (or type new Party; typing an existing phone offers `[Use existing: <Party>]`
    immediately) → Step 2: Site name, Stage (default `Visited / Lead`), Follow-up, Products, optional Area
    (6 most-used + search/add), optional Note → **Save**.
  - Contact phone stays optional for `Visited / Lead` (2nd-tap confirm), required for `Sample / Trial`,
    `Rate Quoted`, `Won (Order)`, and `Orders`.

### 4.4 Preserved Reliability Superpowers
- Offline save queue, auto-resend on signal/visibility/60s interval, multi-tab lock, `save_id` idempotency,
  phone hardware Back (`google.script.history`), instant cached list from `localStorage` on open.

---

## 5. Admin Command Center & Laptop-First Review Powerhouse (Milestones 4 & 5)

### 5.1 Mobile Admin Tabs (`< 900px`)
1. **`Today`** — Real work vs. snoozes clearly split per salesman, idle-reps banner, chronological feed,
   and **`Daily Message`** button (unchanged region WhatsApp format, updated to read from `Orders` + `Activity`
   so wins & repeat orders match exact rupee totals).
2. **`Search`** *(NEW)* — Global instant search across all Parties, Sites, Orders, Contact Names, and Phones
   company-wide, with filter pills: **Rep**, **Region**, **Stage**, **Buyer Type**, **Product Category**.
   Tapping any item opens its full Site/Party screen with **History** and **Edit Details** unlocked.
3. **`Red Flags`** *(NEW — replaces/upgrades `Late & Cold`)* — 5 tappable filter pills:
   - **Late** (overdue follow-ups, oldest first)
   - **Going Cold** (Sample / Quote untouched ≥ 7 days)
   - **Zombies** (open sites with `push_count >= 3`)
   - **Pipeline Gaps** (reps with `> 75%` straight-to-Won orders this month, OR `0` Lost logged over 14+ active
     days, OR `Snoozes > Real Updates` this month)
   - **Clashes & Missing** (cross-rep shared phone numbers — Admin-only visibility, ADR-0004 intact — plus
     open sites missing a phone number)
   *(Per S17-6: NO `< Rs. 5,000` flag, NO Ugrahi flag, NO Invoiced variance flag.)*
4. **`Team`** — Region & Rep progress against Meta-Data targets (`logged, not invoiced`), open pipeline stages
   & Quoted Rs., Won / Repeat Orders / Lost counts.
5. **`Summary / Review`** — Weekly & Monthly summaries (on phone: tiles + tables + WhatsApp share; on laptop
   `≥ 900px`: auto-switches to **Review Powerhouse Mode**).

### 5.2 Admin Site & Party History + Edit Details
- Unlock `History` and `Edit Details` on Admin screens (previously hidden at `src/Admin.html` L177).
- Add `adminPageSiteHistory`, `adminPagePartyHistory`, `adminPageEditSite`, `adminPageEditParty`
  (all behind `requireAdminLink_`). Admin edits write `Activity.rep = 'admin'` and never update `worked_at`.
- **Keep Reassign and Links in Google Sheets**; skip Admin Nudges (S17-5, S17-6).

### 5.3 Laptop-First Weekly & Monthly Review Powerhouse (`≥ 900px`)

> **Pace to date (owner, 2026-12-10):** there are no weekly targets. This week, Last week and This month show *this month's pace*: won Rs. so far this month against the monthly target × working days so far ÷ working days in the month (Monday–Saturday; Sundays off). On a week the scorecard's Target % column is **Pace %**. Last month shows its target only. (`workingDays_`, `paceOf` in `src/review.js`.)

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ [MITCHELL LOGO]   Admin · Review Mode    [This Wk|Last Wk|This Mo|Last Mo] │
│ Scope: [Team ▾] [North] [Center] [South]  ‹ Prev Rep │ Next Rep › [Share]  │
├──────────────────────────────────────────────┬─────────────────────────────┤
│  KPI STRIP (with vs. Last Period ▲/▼ delta)  │  SLIDE-OVER DETAIL DRAWER   │
│  [Worked 42 ▲12%] [New 18] [Samples 9]       │  (opens when any site,      │
│  [Quoted 11 · 4.2M] [Won 19 · 6.8M] [Lost 4] │   party, or tile clicked)   │
│  Target: ████████████░░░░░ 68% of 10.0M      │                             │
│                                              │  F-11 Commercial Tower      │
│  SIDE-BY-SIDE REP SCORECARD (sortable)       │  Party: Al-Noor Builders    │
│  Rep  Days Work Pipe% Quo  Won   Tgt%  Zmb   │  Rep: WAK · North           │
│  North ─── 18   62%   5   2.8M   70%   3     │  Stage: Rate Quoted · 450K  │
│   AR    4   7  100%   1   0.0M    —    0     │  Pushed: 4×  Cold: 9 days   │
│   AUR   6  11   15%   1   2.4M   82%   1     │  [Edit Details]             │
│   WAK   6  14   80%   3   0.4M   25%   2     │                             │
│                                              │  TIMELINE (newest first)    │
│  CONVERSION FUNNEL     │  PRODUCT MIX (Rs.)  │  • Dec 8 · Snoozed → Dec 11 │
│  New Leads    48  100% │  Tile Adh.   3.1M   │  • Dec 5 · Waiting consult. │
│  → Samples    14   29% │  Floor Hard. 1.9M   │  • Nov 29 · Quoted 450K Cr  │
│  → Quoted     11   23% │  Waterproof  1.1M   │  • Nov 22 · Sample sent     │
│  → Won (Pipe)  6   13% │  Grouts      0.7M   │  • Nov 18 · Created         │
│  + Direct/Rep 13 orders│                     │                             │
│                        │  LOST REASONS       │  OTHER SITES FOR PARTY (2)  │
│                        │  Site Delayed  7    │  • Bahria Villa (Won 320K)  │
│                        │  Price High    4    │                             │
│                        │  Competitor    3    │                             │
└────────────────────────┴─────────────────────┴─────────────────────────────┘
```

- **Slide-over Detail Drawer (`≥ 900px`):** Clicking any tile, funnel step, product category, lost reason,
  or site opens the filtered list / full **Site + Party Timeline Drawer** on the right without losing scroll
  or table context on the left.
- **Period-over-Period Deltas:** Compare `This week` vs. `Last week` (and `This month` vs. `Last month`)
  on every headline KPI (`▲ +18%` / `▼ -12%`).
- **Conversion Funnel + `Pipe%`:** Separates `pipeline` wins from `direct` and `repeat` orders so directors
  see who is building future business vs. logging walk-in orders.
- **Product-Category Mix:** Aggregates `Orders` count & Rs. (plus active `Rate Quoted` Rs.) by product category.
  *(Default for multi-category orders: attribute full order Rs. + order count to each tagged category with a
  short footnote "Multi-category orders appear under each tagged category"; confirm with owner before M5 if
  splitting evenly is preferred — see `S17-8` in `open-questions.md`.)*
- **Lost-Reason Deep Dive:** Count + total quoted Rs. lost per reason, clickable to inspect timelines.
- **WhatsApp Share / Copy:** Monospace summary export preserved for Team, Region, and individual Salesmen.

---

## 6. Security, Privacy & Public Function Allow-List

All existing security invariants remain enforced by `tests/menu.test.js` and `tests/`:
- **Public functions (exact allow-list to update in `tests/menu.test.js`):**
  - **Sheet menu / Owner (signed-in check):** `onOpen`, `menuCheckSetup`, `menuRefreshSalesmen`, `menuLinks`,
    `menuPreviewV2`, `menuMigrateV2`, `menuHandOver`, `ownerListLinks`, `ownerNewLink`, `ownerCancelLink`,
    `ownerHandOverOptions`, `ownerHandOverList`, `ownerHandOver`. (After M2 the list in `tests/menu.test.js` is 29:
    the 23 of spec 015 plus these six; **M3 (built) makes it 34** with `repEditParty`, `repAddOrder`, `repFixOrder`,
    `repCancelOrder`, `repPartyHistory`; M4 adds the `adminPage…` ones below.)
  - **Salesman (`requireRep_` inside `forSalesman_`):** `repLoad` (includes scoreboard), `repCheckPhone`,
    `repEditParty`, `repAddSite`, `repUpdateSite`, `repEditSite`, `repSnoozeSite`,
    `repAddOrder`, `repSiteHistory`, `repPartyHistory`, `repSaveStatus`, `repSummary`.
  - **Admin (`requireAdminLink_` inside `forAdminPage_`):** `adminPageLoad`, `adminPageUpdateSite`,
    `adminPageEditSite`, `adminPageEditParty`, `adminPageSiteHistory`, `adminPagePartyHistory`,
    `adminPageSaveStatus`, `adminPageSummary`, `adminPageDaily`.
  - **Web entry:** `doGet`.
- **No PII or real targets in git/logs/errors;** link codes never leave `Links` / holder's own page (ADR-0002).
- **Strict per-rep isolation (ADR-0004):** Salesman RPCs return only that rep's Parties, Sites, Orders, and
  site/party history while owned by him. Cross-rep clashes return only boolean `team: true` to salesmen.
- **UI copy:** Always say **"Admin"**, never **"owner"** (P7-7); `Links.role` stays `owner`.
- **Manifest:** `appsscript.json` stays `ANYONE_ANONYMOUS`, timezone `Asia/Karachi`.

---

## 7. Phased Build & Verification Plan (Milestones M1–M5)

Build sequentially on `main` (per `AGENTS.md`: no feature branches/PRs; use cold reviewer subagent on each
milestone; run `npm run check` + `npm run check:browser` before every commit/deploy):

| Milestone | Scope | Exit Gate |
| --- | --- | --- |
| **M1: Build & Speed Foundation** | Add `esbuild` + `scripts/build.js` (`client/` → `dist/`), update `.clasp.json` (`rootDir: "dist"`), write `ADR-0017`, remove `servedHtml_` runtime regexes, add `id_counters` + `savedRowFast_` + `writeRowPatch_`, fold `repScoreboard` into `repLoad`. | All 503 unit + 14 browser checks pass; `tests/speed.test.js` proves **0 full-`Activity` reads** on happy-path saves and **≤ 2 write calls** per save; served size drops ≥ 35%. Deployable standalone! |
| **M2: Data Model v2 & Migration** | Implement `Parties`, `Orders`, updated `Sites`/`Activity`/`Lists`, write `ADR-0018`, update `docs/architecture/data-model.md`, build `menuMigrateV2` (dry-run preview + automatic `Backup_*_v1` tabs + idempotent execution). | Migration test on anonymized live-shaped fixture proves **exact rupee parity** per rep per month, zero lost `site_id`s, repeat phones collapsed, and 2nd run is a clean no-op. |
| **M3: Salesman v2 (4 Tabs + Outcome-First + Anti-Gaming)** | Build `Today's Chase` (Overdue + Due Today), `Pipeline`, `Parties` + `Party Profile`, `Orders` tab; `+ Order` fast picker; Outcome-first bottom sheet + context tags; empty-push → `snooze` enforcement; 3-push Zombie prompt; keep offline queue, auto-resend, hardware Back. | `tests/interleave.test.js` + 120-seed `resend-random.check.js` + new Playwright mobile (390px) tests for Party Profile, repeat `+ Order`, anti-gaming snooze demotion, and 3-push Zombie prompt all green. |
| **M4: Admin Search, History, Edit & Red-Flag Radar** | Unlock Admin global Search & Filters, `adminPageSiteHistory` / `adminPagePartyHistory`, `adminPageEditSite` / `adminPageEditParty`, and 5-pill `Red Flags` radar (Late, Cold, Zombies, Pipeline Gaps, Clashes/Missing). | Security tests prove salesmen cannot invoke any `adminPage*` RPC; Playwright mobile (390px) checks verify Search, History, Edit, and Red Flags accuracy. |
| **M5: Laptop Review Powerhouse & Live Cutover** | Build `≥ 900px` split-pane Review Mode (KPI WoW/MoM deltas, sortable Rep Scorecard, Conversion Funnel with `Pipe%`, Product Mix, Lost-Reason Rs. deep dive, slide-over Timeline Drawer); cold adversarial review; **get owner OK for live `menuMigrateV2` run**; `clasp push --force` + `clasp update-deployment`; live verification. | Desktop (1280px) + Mobile (390px) Playwright checks green; served sizes under pins (`≤ 65 KB` / `≤ 85 KB`); secrets sweep clean; live migration rupee totals match `Backup_Sites_v1` exactly. |

---

## 8. Session-13 amendments (2026-12-09): adversarial review + owner answers `S17-8` – `S17-12`

**Where this section and §1–§7 disagree, this section wins.** It was written after a cold review of
§1–§7 against the v17 code and the live sheet (read only).

### 8.1 Owner decisions (see `docs/product/open-questions.md`)
| # | Decision | Where it lands |
| --- | --- | --- |
| S17-8 | Product Mix: a multi-category order's **full Rs. and count go under each tagged category**, footnote *"Orders with several products show under each"*. | M5 |
| S17-9 | Migration merge rule: within **one salesman**, rows join one Party when the **phone is identical** (after `tidyPhone_`), **or** when the **normalized names match** (lower-case; strip `sb`, `shb`, `sahab`, `sahib`, `mr`, `mr.`, dots, apostrophes, extra spaces) **and** the two phones have the same length and **differ in ≤ 2 digit positions**. Merging is transitive (union-find). The Party's main phone = the most-used number in the group (tie: most recent); every other number becomes an `earlier_contacts` line. The dry-run lists every name+near-number merge (site IDs only, phones masked to last 3 digits) before anything is written. | M2 |
| S17-10 | **A salesman can fix (Rs., Cash/Credit, products, note, order day) or cancel his own orders any time**; the Admin can too. Every fix / cancel writes an `Activity` row (`order_edited` / `order_cancelled`, `rep` = who did it, `note` = old → new). A cancelled order counts nowhere. | M2 (server), M3 (salesman), M4 (Admin) |
| S17-11 | **Sheet menu → `Hand over customers…`** (`menuHandOver`, signed-in owner check, in the public allow-list): opens a window like Links (`client/handover/`; `ownerHandOverOptions` / `ownerHandOverList` / `ownerHandOver`, each owner-checked): From (any code that holds customers) and To (a salesman now), then *all his customers* or tick chosen parties (area, phone …last 3, open sites, orders), a confirm tap and a result line; moves `Parties.rep/region` and **all** those parties' `Sites.rep/region` in one locked write; one `Activity` row per party (`action` `handover`, `rep` `admin`, `note` `AUR → AR`). Orders keep their `rep` (credit stays with who won). | M2 |
| S17-12 | **Order day:** `Today` (default) · `Yesterday` · pick a day **up to 7 days back**; never a future date (server re-checks in PKT). `Orders.order_date` = that day; `Orders.created_at` = when typed. Summaries, targets, Daily message and scoreboard count an order on its `order_date`. | M2, M3 |

### 8.2 Engineering corrections (agent's calls; no owner decision needed)
1. **Save idempotency never trusts the cache alone.** `CacheService` can drop an entry long before 6 h,
   which would let a resent order count twice. Order of checks inside the lock: (a) cache
   `save:<who>:<saveId>`; (b) on a miss, a **bounded bottom-up tail** of `Activity` (and of `Orders` for
   order saves) covering the last 6 h (`activitySince_`-style blocks — never the whole tab); (c) only for
   `repSaveStatus` / `input.lateRetry`, the 14-day bounded scan. The speed test still proves no
   **whole-tab** read on any save. **M1 fix rounds 1–2:** (b) is now a **narrow read of
   `Activity`'s `save_id` column** (one single-column `getValues`, rows 2..last; only matched rows are then read
   in full), wherever the rows are, so a tab the owner sorted still finds a late resend and no age limit matters
   (the page's `lateRetry` is still accepted, ignored). A 14-day bottom-up tail would have read most of the live tab
   (~20 rows a day) on every save and assumed append order. The tab's bottom is read only as one 60-row block, for
   ID allocation's last-block guard. The page also keeps the first-send time across re-saves of one save ID (`first`).
   (d) **Half-written saves (fix rounds 4-5: never guess what landed):** right before its first write a save stores
   a durable Script Property `pending:<who>:<saveId>` (`{ at, siteId, ids }` only), deleted only when the save is done
   and kept on any failure after it. **A save that began writing and then failed is never run again under its ID**: a
   retry that finds the entry and no `Activity` row answers `{ ok: false, unsure: true, message: "Not sure it was
   saved. Open it to check.", site }` with the site as the sheet has it. The page replaces its copy with that card:
   a new site that landed is just his real card ("Saved earlier — here it is.", no banner); one that never landed stays
   a dead entry whose form opens with a new save ID; a dead Update / ✓ Met / order opens the site screen as the sheet
   has it ("Not sure it was saved. Check the site, then save again if needed."), with his note and picks kept in the site's Update draft (an order: its note and Cash / Credit, the Rs. left blank) under a new save ID. A save found by the "which landed" question to have a pending entry is simply sent: Google answers `unsure` with the site. A dead new site that never landed keeps its card (renamed to the new ID) until he saves it again.
   Entries are purged after 30 days, once a day. `repSaveStatus` answers from the `save_id` column in any row order,
   certain (`from: 0`) only while `since` is within 29 days; an ID with a pending entry at least 6 minutes old is listed
   in `unsure`, and only that ID is non-committal. `activitySince_` stops at a block whose newest time is old.
2. **IDs:** `id_counters` in Script Properties as §2.2, **but** each allocation takes
   `max(counter, highest ID in the tab's last row block)` so a hand-added or restored row can never be
   reused. Never read a whole tab for an ID.
3. **No stored totals on `Parties`.** Drop `orders_count`, `orders_rs`, `last_order_at` from §3.1: they
   would go stale the first time anyone hand-edits `Orders`. Compute them from `Orders` when building
   the page (the tab is small: ~150 rows a month).
4. **`Orders` gets `status`** (`ok` / `reopened` / `cancelled`), `updated_at`, `cancelled_at`. `ok` rows count; a
   `reopened` row counts only in periods that ended on or before `cancelled_at`; `cancelled` never.
   Moving a Won site back to an open stage marks its pipeline order **`reopened`** (ADR-0018; no `Activity` row of its
   own: the move's `stage_change` row is the record; a user's cancel writes `order_cancelled`); winning it again makes
   a new order.
5. **`Orders` is the only source of won Rs.** after cutover: summaries (spec 009/010), the Team tab,
   scoreboard, Daily message (spec 012) and targets read `Orders`; `Sites.value_rs` on a Won site is a
   display copy of its pipeline order; v17's `Sites.orders` / `Sites.orders_rs` and `Activity` `order`
   rows stay in the sheet as history but are **never counted again** (they are migrated into `Orders`).
   **Parity test:** the v17 summary code and the v2 summary code, run on the same anonymized live-shaped
   fixture (before / after migration), give identical won Rs. and won counts per rep per month.
6. **A Site with a blank `party_id`** (typed by hand, or saved by an old page during cutover) never
   crashes anything: the server links it to a new or phone-matching Party of the same salesman on its next
   save, and lists show it as its own Party until then.
7. **Cutover safety (open old pages and waiting saves).** Phones will have v17 pages open and v17-shaped
   saves waiting in `salesdiary.queue.<kh>`. (a) Every v2 reply carries `appVersion`; a page whose own
   build version differs shows a sticky *"New version — tap to reload"* bar (a `target="_top"` link to the
   same address) once its queue is empty. (b) The server keeps accepting the v17 save shapes
   (`repAddSite`, `repUpdateSite`, `repEditSite`, `repSnoozeSite`, `repAddOrder`-style + New order on a
   site) and maps them onto v2 (a v17 + New site makes or matches a Party; a v17 + New order on a site makes
   a `repeat` order). (c) `repScoreboard` stays callable for one version, returning what `repLoad` now
   carries. Tested in `tests/interleave.test.js` with v17-shaped queued saves.
8. **The Admin's Plan tab and Daily message stay** (spec 011, spec 012): §5.1 silently dropped Plan —
   its "last save day this month" moves into the Team tab, nothing is lost.
9. **Size pins.** Salesman ≤ 65,000 B and Admin ≤ 85,000 B for what a **phone** downloads. The laptop
   Review Powerhouse code may be fetched on demand at ≥ 900 px (one extra `adminPage…` call behind
   `requireAdminLink_`, added to the allow-list) if it doesn't fit. Pins are tightened to measured + ~3 KB
   at the end of each milestone.
10. **Words on screen:** "Party" stays (the salesmen already say it; v17's tab is *All My Parties*).
    "Admin", never "owner". No "pipeline" on salesman screens: the tab is **`Hot`** with the sub-line
    *"Samples & quotes"* (product rule: no jargon). The Admin's laptop Review may say "Pipeline" (he
    asked for it).

### 8.3 Build order and gates (unchanged in spirit)
M1 deploys on its own (no sheet change). M2's schema and migration are built and tested but **not run on
the live sheet**; M3–M5 build on top and deploy **together** at cutover, after the owner's OK to run
`menuMigrateV2` live (dry-run shown to him first). Every milestone: builder → `npm run check` +
`npm run check:browser` → cold review → fix rounds re-reviewed until clean.

**Cutover order (fix round 2).** Deploy this code (`clasp update-deployment`) **days before** the migration: nothing changes for
anyone while the sheet is v17 (`schema_version` unset serves the v18 page and the v17 Admin page), and every phone and the
Admin's laptop gets this build when it next opens. Then run `menuMigrateV2`: from the first reply of a v2 sheet every old page
shows "New version — tap to reload" (a TAP reloads; the app runs in a frame of Google's page and top navigation without a tap is
blocked there, so nothing reloads by itself) once its own saves have gone. A page left open anyway keeps working on the v17 shapes
(an old page's Update that is not real work is saved as a Snooze; its saves are never lost).

---

## 9. Milestone 3 as built (2026-12-09)

The salesman's v2 page is a **separate built page**, `client/rep2/` → `dist/RepPage2.html`. `doGet` serves it only when
`schema_version` = `2` (`schemaV2_`); otherwise the v18 page (`RepPage.html`), which got one change: the "New version — tap to
reload" bar (`client/shared/version.js`; its own build version is `18`). Once the sheet is on v2 every salesman reply carries
`appVersion` (`APP_VERSION` in `src/config.js`, put into `RepPage2` by the build) and `appUrl`; a page with another version shows the
bar (a `target="_top"` link to the same address with his code) as soon as its queue is empty. **Bump `APP_VERSION` with any change
to `client/rep2/` that must reach open phones.**

**Public functions (34 in all):** `repLoad` (v2 payload: `parties`, `sites` (cards with `party`, `pushes`, `tag`), `reopened` (his orders whose Won site was moved back since: they count only in a month that had already ended then, S9-14; `rc` = when), `orders` (his
own, and his customers' while they are his: `mine` marks the ones he can fix; newest first, 600 at most), `outcomeTags`, `rules`
with `zombiePushes` / `orderDaysBack`, scoreboard), `repUpdateSite` with `input.outcome` (Log outcome), `repSnoozeSite` (a 3rd empty push is refused
whatever page sends it), `repAddSite` (+ `partyId` or `partyName`: his customer, or a new one in the same save; the reply carries
`party`), `repAddOrder` (`partyId` or `party`, optional `siteId`, `orderDay`), `repFixOrder`, `repCancelOrder`,
`repEditParty`, `repPartyHistory` (a customer on its own is saved inside `repAddSite` / `repAddOrder`; no `repAddParty`, M3 fix round 1). The v17 shapes keep working (old pages, saves waiting at cutover).

**M3 fix round 1 (cold review of 7951722):** the page and the server share ONE honest-work rule (`workVerdict` in
`client/shared/work-rule.js` = `workVerdict_` in `src/outcome.js`; `tests/workrule.test.js` runs both over a table and through the real save):
a blank Rs. is "unchanged"; a push that keeps its date is "Nothing to save"; "Still alive?" also for an empty quote / sample push, and
again on a retry. An old page's Update on a v2 sheet that is not real work (a date only, or the exact note 'Met') is saved as a
Snooze, and every snooze gets the zombie check. A customer's History shows a row matched by the customer only when it has no site
(ADR-0004: a site moved to someone else keeps its notes private). A save that names a customer by its temporary ID (`p-<save id>`)
gets the customer that save made (`realPartyId_`: Activity, or the pending entry's site), and the page also holds such saves until the
customer's own save is done and then renames them. The v2 page keeps its saves under `salesdiary.queue2.<kh>` and adopts the v18 queue
once. Orders carry the exact day key. `repEditSite` refuses other kinds of save. The duplicate-number note of the v18 page is on every
number box of the v2 page, and the saved toast shows it for quick saves. The Orders tab total is his own orders only (equal to the
header's), orders handed over from before are listed "(before it was yours)" outside it. Edit customer: a changed buyer type is written
to his sites of that customer too (one source of truth). The v18 page shows the "New version — tap to reload" bar once its saves have gone (a tap reloads; fix round 2 removed the automatic reload). `RepPage2.html` is
pinned at 106,500 bytes (103,521 after fix round 6, 105,297 after round 7: the opt-in single-flight loads) (`tests/served.test.js`; aim 65,000 not reached: the shared v18 code is most of it).

**Rules on the server (`src/outcome.js`), never trusted to the page:** the stage comes from the outcome (`met`, `noanswer` stay;
`sample`, `quote`, `won`, `lost` move). Real work = a stage move, a changed quote Rs., a note, a context tag (`Lists.outcome_tag`), a
number added, No answer. A save with none of them is **saved as a `snooze`** (`push_count` + 1, no `worked_at`, no note; reply
`demoted: true` and the notice "Saved as Snooze — add a note or tag to count it as work."). A site with `push_count` >= 3: a ✓ Met
(or an empty push) with no stage move is refused (`zombie: true`) unless `alive: true` **and** a tag; Snooze (`v2`) is refused.
Real work resets `push_count` (as M2 keeps it) and sets `Sites.last_outcome` = the tag and `Activity.outcome_tag`. `fromStage` that
differs from the sheet = `changed` (he sees the site and decides again). Won makes the `pipeline` order (products, order day).
Every save follows M1's rules (reads and IDs first, `gate.begin`, party / site / order writes, `Activity` rows last).

**Page (390 px first):** header (code, Summary, `+ Order`, `+ Site`, target and scoreboard), tabs **Chase** (Overdue then Due today
only), **Hot** (pill "N sites · Rs. X quoted", sub-line "Samples & quotes"), **Parties** (instant search, type chips), **Orders**
(This month / Last month / All, total, search; a tap opens the customer). Site card: Log outcome (+ Snooze when due) over Call /
WhatsApp. Log outcome is one bottom sheet; the zombie prompt shows when Snooze or ✓ Met is chosen on a site pushed 3 times. ✓ Met and
No answer are chips there (a one-tap "Met" would be the empty push the rules exist to stop). Customer profile, site screen, History
(site and customer), Edit customer / Edit details, Fix / Cancel order, + Order (picker with his 5 latest, which site won or Direct /
repeat, order day), + Site (customer picker, "Use existing: …" at once).

**Size:** `RepPage2.html` is 101,025 B after fix round 3 against the 65,000 B aim (pin 103,000; before fix round 1 about 88 KB): the shared save queue, sync and summary code (about 25 KB
of source), `client/rep2/` (about 70 KB of source), 13 KB of styles and the 5.7 KB logo. The v18 page is 77 KB.

**M3 fix round 2 (cold review of the merged branch, bef7833).**
1. **One Edit customer core** (`saveEditParty_(diary, saver, …)` in `src/partysave.js`; `repEditParty` and `adminPageEditParty` both call it;
   `saveAdminEditParty_` is gone). Buyer type goes to all the customer's sites; every site (the Admin: all, a salesman: his) that carries
   the old number follows it, the old contact kept as an earlier contact by default (`keepOld`, a form choice on both pages, default Yes);
   a number the owning salesman already has on another customer is refused in the same words; `Activity.rep` is `admin` for the Admin and
   `worked_at` is never touched. Both pages send `seen`: only fields he changed are written, and a field he changed that moved
   meanwhile refuses the save ("changed a moment ago", the customer as it is now; the v2 page opens the form again on what the sheet has).
2. **Fix order** sends only what changed (both pages) and accepts products the order already holds even if Lists turned them off;
   **Cancel order** refuses unless the order is `ok` (a `reopened` one counts in a finished month, S9-14).
3. **A site added offline and an order on it** (the "+ Order" picker offers the temporary `new-<save id>` site): any save naming it
   waits for the site's own save and is renamed to the real ID (`realSite`, `tempSiteOf`); the server also resolves `new-<save id>`
   (`realSiteId_`: Activity, else the pending entry). Edit customer on a `p-…` customer waits too (`tempPartyOf` sees `siteId`); after
   "Not sure" and a re-save under a new save ID, what waited is renamed to the new temporary customer (and then to the real one).
4. Edit details sends `seen.contact`. **Reload is a tap only** (no timer; the Apps Script frame blocks top navigation without a tap);
   the v17 Admin page has the bar too. **Two tabs:** one claim key per queue key (`tab` / `tab2`), claimed only when the tab has something
   to send; saves a v18 tab writes back under the old queue key are adopted again (storage event). **Rollback:** a v2 page that gets
   a v17-shaped load shows the bar and "The diary was changed" instead of throwing; ADR-0018 lists what happens to waiting v2 saves.
5. Nits: dead `saveAddParty_` removed; `realPartyId_` finds an order-made customer by the narrow `save_id` read;
   `stamped_` uses the same `schemaV2_` test as `withVersion_` / `doGet`; whether a bare No answer resets the 3-push zombie count is ONE
   switch, `NO_ANSWER_RESETS_PUSHES` (set to `false` by the owner's answer S17-13, 2026-12-09, "work, not progress": a No answer is a day worked but adds 1 to `push_count`, and 3 in a row meets "Still alive?"; server; sent to the page as `rules.noAnswerResets`; both `workVerdict` copies read it).

**M3 fix round 3 (cold review of dfbb3c1).**
1. After a "changed" refusal the Edit customer / Edit details form is REBASED: a field he left as the form saw it takes the sheet's value, his own
   changes stay, `seen` becomes what the sheet has (`changedParty` / `changedSite`): saving again never writes the other person's change
   back. Edit details now sends `touched` and a full `seen` like the Admin's form. (Fix order already sent only changed fields; the
   Admin's forms reset to the sheet's values on "changed", so they cannot write back.)
2. No storage loop between a v18 tab and a v2 tab: the old queue key is emptied only when something NEW was adopted
   (`tests/browser/v2-tabs.check.js` counts storage events of a real v18 page next to a v2 page).
3. A temporary customer / site is named by the FIRST save ID of its form (`p-<origin>`, `new-<origin>`, kept in the form's state),
   so a re-save under a new save ID (after "Not sure", a refusal, or any keystroke) keeps what waits for it attached; what waited for a
   save that is gone carries `waitFor` in the queue (kept across a reload, seen by other tabs, 10 minutes at most). Picking an existing
   customer instead renames the waiting saves to it. The save that makes the customer never waits for itself.
4. The rollback bar stays shown once shown; the Admin's Edit customer words and search index follow the server (every site carrying the old
   number, buyer type to all sites). Nits: `seen` is compared tidied; an untouched inactive buyer type is not refused; the number box of
   Log outcome counts only when shown; one `Sites` read per new-site save. **Not changed (claim checked, wrong):** the duplicate-number
   check for Edit customer matches main numbers and earlier contacts, exactly the numbers `repCheckPhone` matches (`phoneOwners_`).

**M3 fix round 4 (cold review of 6bdcf99).** (1) A creator re-saved under a new save ID and confirmed without its reply (found landed, an
"unsure" reply with the site, sent by another tab, a reload between) left what waited naming `p-<origin>` and the order was refused. Now
the creating saves send `origin` and Google notes, before the first write, what the origin made (Script Property `origin:<rep>:<origin>`,
30 days; chosen over a column: no schema change, durable inside the lock like `pending:`); `realPartyId_` / `realSiteId_` try it, so every
page path, tab and reload is covered at once, and only his own origins resolve (the rep is in the key). The page also ends a `waitFor`
when a creator other than the dead one leaves the queue (`creatorGone`, `wfDone`). (2) Adopted v18 IDs are remembered 30 days. (3) Another tab's
`waitFor` and renames are merged by `addStored`. (4) The form never offers its own temporary customer as "Use existing". Nits: the minute
timer calls `sendNext`; `waitFor` is set after "Not sure" for order-made customers too; Edit details compares trimmed values and products
as a set.

**M3 fix round 5.** (1) **Ghost customer** (seed 57 of the random check, 1 run in 3: a temporary `p-…` customer left in his list with an empty
queue). Cause: the optimistic copy of a save can be put back by a list that loaded while the save was still queued, and the save then
left the queue by a path that never replaced it (found landed, a repeat answer without the customer, sent by another tab). Fixed at the root
three ways: a repeat reply of `repAddOrder` carries the customer again, a reply without one replaces the temporary customer from the
order's / site's real customer ID, and a sweep (`sweepGhosts`, a moment after every queue change and every list load) removes a temporary
customer, site or order that no queued save names any more. (2) `wfDone` is the TIME a wait ended and a wait that began after it wins, so a
second "Not sure" is not ended by this tab's own earlier stored copy. (3) A copy from another tab only gives a real ID (`P…`/`S…`) over a
temporary one, never a newer temporary pick. (4) The daily purge reads all Script Properties once (`getProperties`), not once per key.

**M3 fix round 6.** Round 5's sweep hid the cause. **Root cause of the seed-57 ghost:** after a save was found "landed", `resend` asks for
a list load (`refreshAll`), and if THAT load lost its reply nothing ever asked again, so the optimistic copy stayed. Now a load a save
needs is OWED (`loadOwed`, set when a load starts, cleared by the first success): the minute timer and 'online' ask again until one
comes. The sweep (`sweepGhosts`) never deletes any more (his order would vanish until he reopened the app, and he would type it again):
it only asks for a load, whose data replaces the temporary copy. A repeat answer without the customer renames the temporary customer in
place (`becameReal`: waiting saves, an open form, the open profile and the page's orders / sites follow). The "Saved earlier — here it
is" path (unsure with the site) now also names the real IDs and asks for a load; the + Order / + Site / Edit customer forms never throw
when their customer is not on the page yet ("One moment: your customer is still loading"). `wfDone` is the START time of the wait it
ended, so a stale tab can never end a newer wait. The random check now asserts that every order and customer he saved is on his page,
real or temporary, after the queue drains and before any reload (half the list loads are lost on purpose); it fails on rounds 4 and 5.

**M3 fix round 7.** **Principle: shared behaviour is opt-in.** The Admin's v17 page and the live v18 salesman page share `client/shared/` with
the v2 page, so anything only the v2 page needs is behind `owesLoads` (set in `client/rep2/start.js`); the others behave as on `main`.
Round 6 broke this: its owed load ran on the v18 page too, so after "online" a load read before a ✓ Met could land after it and put the old
follow-up back (`tests/browser/v18-race.check.js` drives the real v18 page through that and fails on round 6). **What differs from `main` in
the shared code and why:** the version bar is tap-only (deliberate, owner); `gs` calls `hooks.reply`, the `hooks` object, `queue`/`queue2`
storage keys and the tab-claim per queue key (so the v2 page can sit beside v18 in one browser); a save is claimed only when it is sent and
released when its status ask fails; `addStored` merges `waitFor` and real IDs; `removeEntry`/`syncQueue` call `hooks.removed`; `rep/kept.js`
`verStart`. **v2 only (behind `owesLoads`):** owed loads, single-flight loads, the re-apply of saves over a stale load reply, the load after
"unsure + site", `sendNext` from the minute timer / 'online'. **Loads:** one list load at a time (a second ask while one is on its way, under
2 minutes, makes ONE more follow it, never a pile); a load is owed until one that STARTED after the last applied save comes back; a reply
older than something applied since it started has those replies applied again over it (`applied` counter, `appliedLog`, `reapplyLogged`)
and the load stays owed. **A win** carries its real order in the reply and the temporary order stays until that replaces it; a failed win
tapped in the red banner puts the site back as it was (`entry.before`), so Save is a real change (no "Nothing to save"). **Forms** keep a
temporary customer (`tempCache`, `pOf`) after a load replaced the list, so Save works from an open form; `+ Order` for a customer not on
the page says "One moment". **A load** puts back the temporary customer of a waiting + Site (`restoreTemps`) and drops a temporary order
when the real one with its `save_id` is there (`dedupeOrders`, so Rs. are never counted twice; orders carry `sid`); `becameReal` drops the
temporary customer when the real ID is already on the page. Admin pages no longer retry failed loads every minute. **Tests:**
`v2-fix1` sections 30-37 (37 and 31-36 fail on round 6; 30 is a guard that passed there too), new `v18-race.check.js`, and
`v2-race-random.check.js` (60 seeds: replies held 0-900 ms and so reordered, `refreshAll` at random during saves; at most one load in
flight, no order twice, and the page equals what Google would send it with no reload; fails on round 6 at seed 1). RepPage2 105,297 bytes
(pin 106,500).

**M3 fix round 8.** Round 7 fixed one race and opened others, so this round starts from a written model (it is also the block comment at
the top of `client/shared/sync.js`). **A load** is idle (`loadBusy` 0), in flight (under 2 minutes) or stuck (2 minutes or more).
`refreshAll` while one is in flight only sets `loadAgain` (a real new ask); a stuck one is replaced and its late reply is ignored.
`loadOwed` is set by a failed load, a stale reply, or a `loadAgain` seen at a reply; it is cleared only by a reply that is not stale and
had no `loadAgain`. `loadAgain` is cleared when a load starts (it serves the asks so far) and at every reply. **The owed ask** (`sendNext`,
nothing being sent) starts a load only when none is in flight or the one in flight is stuck, so loads never chain. **Stale** means
something was applied after the load started; its reply may not undo that: what was applied since is applied again over it and the load
stays owed; the first load (no data yet) is never stale. **After a load** the queue shows its live cards again (waiting or no-signal saves);
a dead entry (refused or "Not sure") is not shown again: its site and order are what the sheet says. **`before`** (a retry of a Met / No
answer / win) is the site as he saw it when he made it; when Google answers "changed" or "Not sure" it becomes the sheet's current card, so
the retry sends the current stage (round 7's retry sent the old stage and got "changed" for ever). **Invariants:** at most one load in flight;
a reply never leaves older data than a save already applied; loads stop once one succeeds with nothing applied since; nothing dead is shown
again from the queue; an order is on his page once. **Also:** a stuck load (2 minutes) leads to a new ask; the customer is never shown twice
while a + Site for a new customer is unconfirmed (what waits names the real customer of that number); `becameReal`'s drop branch moves the
orders and sites to the real ID; `sid` goes only with his own orders; v2 `loadOwed`, `loadBusy`, `loadAgain`, `asking` are page globals for
the checks. **Remaining v18-vs-main differences added to the list:** `savedToast` / `warned` in `client/shared/queue.js` (the "Saved" and
"Saved as Snooze" notices, the same on every page). **Tests:** `v2-fix1` sections 38-42 (38-41 fail on round 7; 42 is a guard that passed
there too), `v2-race-random` now also asserts that loads stop, runs a hung load on a fake clock in one sequence in five, drives half of the
sequences by the page's timer alone, compares a dead entry's site and order with Google's, and clears the phone between sequences (before,
dead entries of an earlier sequence leaked into the next); it fails on round 7 (seed 13, Rs. counted once); a unit test for `sid`.

## 10. M4 as built (Admin's v2 screen, 2026-12-09)

**Where this section and §5 / §6 disagree, this section wins.** Built as its own page, `client/admin2/` → `dist/AdminPage2.html`;
`doGet` serves it to the owner's link **only when `schema_version` = 2** (else the v17 `AdminPage.html`, unchanged). It reuses
`client/shared/` (site screen, Update form, save queue, summaries) and the v17 Daily message module (`client/admin/daily.js`).

- **Tabs** (phone and laptop, same tabs; wider layout from 900 px): **Today** (per salesman *real work* — new site, Update / stage move,
  order — apart from *snoozes* and other edits; the idle banner counts real work only, "(only snoozes)"; feed with orders, fixes, cancels,
  new customers; Daily message unchanged), **Search**, **Red flags**, **Team** (v17 Team + each salesman's last save day = the old Plan
  tab, + Repeat orders), **Summary** (opens the shared summary screen; WhatsApp share, ‹ Prev / Next ›).
- **Search**: `adminPageSearchIndex` is fetched when Search (or a customer) is first needed and kept (asked again after Refresh or 5 min).
  Matches customers / sites / orders on names, contact names, phones (also earlier contacts), area, products, notes; Urdu works. Pills as
  selects: Salesman · Region · Stage · Buyer type · Product. Results grouped Customers / Sites / Orders (6 each, "Show all").
- **Red flags** (pills with the number each list holds): **Late** (oldest first; no date counts), **Going cold** (Sample / Quote, no real
  update ≥ 7 days), **Zombies** (open, `push_count` ≥ 3), **Habits**, **Clashes & missing**. Habits (this month, per salesman, numbers in
  plain words): `direct` = more than 75% of **at least 3** orders (all counted orders, `source = direct`; the minimum is my call: one order
  of the month is not a habit); `noLost` = ≥ 14 distinct days of real work and no Lost move; `snooze` = snoozes > real updates (new site,
  stage move, Update, order). Clashes: one number on **open** sites of ≥ 2 salesmen, main or earlier contact (stand-in numbers ignored),
  Admin only; plus open sites with no number. No Rs. 5,000, Ugrahi or invoiced flags.
- **Customer screen** (Party) and **site screen** for the Admin: Call / WhatsApp, Earlier contacts, open sites, orders (Fix / Cancel
  order), closed sites, **History** (everyone's rows with who; 15 a page, More), **Edit customer**, **Edit details**, the existing Admin Update.
  Reassign / Links stay in the Sheets menu; no nudges.
- **Saves**: Update is the queue as in v17. Edit details, Edit customer, Fix and Cancel are **direct calls** (not queued) under one save ID
  that changes with every edit; no signal keeps the ID (a resend is never run twice); a refusal, "changed a moment ago" and "Not sure it
  was saved" show under the button with the record as the sheet has it. All follow the M1 rules (reads and IDs first, `gate.begin`, writes,
  the `Activity` row last, `save_id` on every row). Edit details is `saveDetails_` run as `{ admin: true }` (any site; `Activity.rep` =
  `admin`; never `worked_at`); Edit customer is the ONE `saveEditParty_` core the salesman's `repEditParty` shares (M3 fix round 2; `party_edited`; the old contact goes to Earlier contacts unless "No").
- **Public functions** (all `requireAdminLink_` inside `forAdminPage_`): `adminPageLoad` (v2 parts when on v2), `adminPageSearchIndex`,
  `adminPageSiteHistory`, `adminPagePartyHistory`, `adminPageEditSite`, `adminPageEditParty`, `adminPageFixOrder`, `adminPageCancelOrder`,
  plus `adminPageUpdateSite`, `adminPageSaveStatus`, `adminPageSummary`, `adminPageDaily` (§6's list; the allow-list is 36).
- **Version bar**: `APP_VERSION` in `src/config.js`; `doGet` puts it in the v2 admin page (`v`) with the web app address (`u`); every v2
  reply carries `appVersion`; a differing one shows "New version — tap to reload" (`target="_top"`) once the queue is empty.
- **Size**: `AdminPage2.html` measured **107,000 bytes** against the 85,000 aim (v17 admin page 88,013): the new tabs add about 19 KB
  minified on top of a shared base that is already the whole of v17. Pinned at 110,000. Cutting it needs the shared salesman-only modules
  split out of the admin build (M5 / cutover, with the laptop code on demand per §8.2.9).
- Cards of the Admin's lists gain `party` and `push` on the v2 sheet; this month's `orders` list also holds a customer's orders with no site.

## 11. M5 as built (the laptop Review + M4 polish, 2026-12-09)

**Where this section and §5.3 / §10 disagree, this section wins.** The allow-list is 38 (§6 plus `adminPageReview`, `adminPageReviewCode`).

**M4 polish.** (1) Search results are compact two-line scan rows with no buttons (Call / WhatsApp stay on the customer and site screens), ≥ 8 per
844 px screen, the found text marked: Customers `Name · type` / `AUR · North · 0300 …4567 · 3 orders · Rs. 425,000`; Sites `Name · stage · follow-up (red when late)` /
`AUR · customer · area`; Orders `Rs. 110,000 Cash · Wed 9 Dec` / `AUR · customer · site · products`. Ten rows per group, then "Show all". (2) Today's feed is
one list, newest first across everyone (`feedOf_` sorts by the time of each save; a `contact` row stays with its save). (3) Size: the admin pages' script is built with
`ADMIN` fixed to `true` and unused top-level code removed (`shakeScript` in `scripts/build.js`: v17 admin 88,013 → 86,514); the Review's code is **not in any page**.
`AdminPage2.html` is **109,700 B** (aim 85,000 **not met**; gzip ≈ 39,700): the rest is the shared salesman half (New Site form, areas, snooze, drafts, the form markup)
that the site screen and save queue are entangled with; cutting it needs the shared modules split by marker (not done: shared files are being changed for the salesman's v2).
Pinned at 111,000; 112,500 after merging M3 (111,370 measured: the shared save queue grew). 114,000 after fix round 5 (112,532 measured: the shared queue and sweep).

**Review (≥ 900 px).** The Summary tab opens the Review; the tabs stay. The page asks `adminPageReviewCode` (the built `dist/ReviewCode.html`, ≤ 30,000 B, about 9,000 gzip)
and `adminPageReview(k, period)` together; a phone never asks for either. One reply holds every scope (Team, North / Center / South, each salesman), so changing scope, Prev / Next
and the scorecard need no trip. The phone Summary's own reply (`adminPageSummary`) is fetched too: Share on WhatsApp / Copy send its text for the period and scope, and its
cards open the lists. Numbers are `summary.js`'s facts, so they equal the phone Summary's; Review adds only what it has no number for:
- **Period** This week · Last week · This month · Last month; **deltas** against the period before: for a running period the **same number of days** of the one before ("last week, same days"),
  for a finished one the whole one before. Up / down with the whole %, nothing before = "new" (never ∞), equal = "no change". Lost going up is red.
- **KPI strip** Worked · New sites · Samples · Quoted (count, Rs.) · Won (count, Rs.; the phone's Won: sites won, Rs. including repeat orders) · Lost; target bar (months only).
- **Scorecard** per salesman under his region's subtotal, Team last, sortable on every column (inside each region): **Days worked** = days with real work (a snooze-only day is not one);
  Sites worked; **Pipe %** = share of won Rs. from `pipeline` orders; Quotes; Won Rs.; Target % (months); Zombies (open sites pushed ≥ 3 times now); Snoozes / real updates.
- **Funnel** New leads → Samples → Quoted → Won (pipeline), % of new leads (counted in the period, not followed one by one); "+ N direct / repeat orders · Rs." apart.
- **Product mix** (S17-8): an order with several categories counts, with its full Rs., under each; "Not tagged" for none; open Rate Quoted Rs. by category (now). Footnote on screen.
- **Lost reasons** count and quoted Rs. lost per reason.
- **Drawer** (right, 500 px): any tile, funnel step, product, reason or scorecard cell opens its list; a row opens the site (facts, pushes, cold days, follow-up, **Timeline** from
  `adminPageSiteHistory` / `adminPagePartyHistory`, the customer's other sites and orders, Edit details, Open site screen) or the customer. The page behind keeps its scroll. Esc, ✕ and the
  browser's Back close it. Edit details / Edit customer / Open site screen go full screen and come back to the Review with the drawer on the record as it is now (Back steps are kept).
- The word "pipeline" appears only on this screen (the Admin asked for it).

**Deviation:** Edit details runs in the existing full-screen form (then returns), not inline in the drawer.

**After merging M3 with M4 / M5 (2026-12-09):** the allow-list is **43** (§9's 34 + the 9 admin ones of §10 / §11). One `APP_VERSION` (`src/config.js`, `'19.2'`) serves both v2 pages: the build puts it into `RepPage2`, `doGet` gives it to `AdminPage2`. `doGet` picks `RepPage2` / `AdminPage2` only when the sheet is on v2. Only the admin builds are tree-shaken with `ADMIN` = `true`.
