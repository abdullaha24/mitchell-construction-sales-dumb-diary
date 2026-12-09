# Month-one adversarial audit: live usage & codebase teardown (v17)

> 2026-12-09, session 12. Read-only forensics of the live Sales Diary sheet (`Sites`, `Activity`,
> `Lists`) from launch (Thu 5 Nov) to Wed 9 Dec 2026 PKT (271 real sites, 647 real activity rows;
> `DSS` and `TEST` rows excluded), combined with a full adversarial code review of `src/` (v17).
> **This repo is public:** no customer names, phone numbers or rupee amounts are included. Sites
> are named by `site_id`.

## 1. Live usage forensics (34 days: 271 sites, 647 saves)

| Metric (Nov 5 – Dec 9, 2026) | Live reality | Impact |
| --- | --- | --- |
| **Straight-to-Won orders** | **120 of 134 Won sites (90%)** were created straight as `Won (Order)` — only **17** progressed through the pipeline (`SH`: 36/36; `AUR`: 69/76; `SJ`: 8/8) | Forward pipeline visibility is largely missing; the app is used mainly as an after-the-fact order ledger. |
| **Empty date-push updates** | **162 of 219 `update` rows (74%)** had **zero note and zero value change** (`WAK`: 113, `AUR`: 37, `IB`: 5, `SM`: 4, `SJ`: 3) | **Metric distortion:** Snooze (`SM`: 58) does not count as "Sites worked" or reset Going Cold. An empty Update changing only the follow-up date **does** count as work, resets Going Cold, and keeps the streak alive. |
| **Zombie open sites** | **23 open sites** touched/snoozed **4 to 9 times** without closing (`S000054`: 9×, `S000070`: 7×, `S000027` / `S000024` / `S000138`: 6×) | Stale leads are repeatedly kicked forward instead of closed or reviewed. |
| **Lost deals captured** | Only **15 Lost / Dead** across 7 reps in 34 days (**11** from `WAK`, **4** from `IB`, **0** from `AUR`, `SH`, `SJ`, `SM`, `AR`) | Dead-lead visibility is blind for 5 of 7 salesmen. |
| **Typed notes** | Only **50 real typed notes** in 647 saves (**7.7%**). `SH`: 0/42 sites, `AUR`: 2/92, `SJ`: 1/18, `SM`: 3/36 | Site cards and reviews lack context on what happened during visits. |
| **Repeat-customer duplicates** | **14 repeat phones** created **32 extra Won rows**; even **after** v16's `+ New order` (Dec 5–9), **6 of 19** new straight-Won rows were repeat phones while `+ New order` was used only **2 times** | `+ New order` is buried at the bottom of `All My Parties → Closed`, whereas `+ New Site` sits in the top-right header. |
| **Area neglect & noise** | `AUR` (92/92) and `IB` (21/21) have **0% areas** filled; `Lists` has **65 areas** including house numbers (`120 A Cantt`, `522 PCSIR 2`, `485p dha rahbar`), typos (`DH 2`, `Baidian riad`), and out-of-region cities | Half the team ignores Area entirely; the other half pollutes the shared region list. |
| **Cross-rep phone clashes** | **1 live clash** (`WAK` and `AR` holding the same phone on open leads) | Currently invisible on the Admin screen. |
| **Credit share** | **62 of 146** Won/Quoted sites (**42%**) are on **Credit** (`84` Cash, `62` Credit) | Context recorded; credit recovery remains out of scope for v2 (owner decision S17-6). |
| **Adoption & batch logging** | Active working days in last 15 (Nov 23 – Dec 9): `WAK` 15/15, `AUR` 12/15, `SM` 8/15, `SH` 6/15, `SJ` 5/15, `IB` 1/15, `AR` 1/15 (new). **100%** of multi-save sittings have ≤ 2 min gaps between saves | Salesmen batch-log in bursts rather than live between visits. |
| **Admin actions** | **0 Admin updates** in 34 days (`Activity.rep === 'admin'` count = **0**) | Admin Update form is unused; the Admin features actually needed on phone and laptop are missing. |

### Per-salesman snapshot (as of 2026-12-09 PKT)

| Rep | Sites (Open / Won / Lost) | Straight Won vs. Pipeline Won | Updates (Empty / Met / NoAns / Real note) | Snoozes | Active days (last 15) |
| --- | --- | --- | --- | --- | --- |
| **WAK** | 55 (39 / 5 / 11) | 1 vs. 4 | 134 (**113** / 14 / 1 / 6) | 21 | 15/15 |
| **AUR** | 92 (17 / 75 / 0) | 69 vs. 7 | 43 (**37** / 1 / 0 / 1) | 0 | 12/15 |
| **SM** | 36 (30 / 6 / 0) | 4 vs. 4 | 7 (4 / 1 / 0 / 0) | **58** | 8/15 |
| **SH** | 42 (6 / 36 / 0) | 36 vs. 0 | 7 (0 / 0 / 0 / 0; 7 value edits) | 0 | 6/15 |
| **SJ** | 18 (10 / 8 / 0) | 8 vs. 0 | 15 (3 / 0 / 0 / 0; 12 value edits) | 3 | 5/15 |
| **IB** | 21 (13 / 4 / 4) | 2 vs. 2 | 13 (5 / 2 / 4 / 1) | 5 | 1/15 |
| **AR** | 7 (7 / 0 / 0) | 0 vs. 0 | 0 | 0 | 1/15 (joined Dec 4) |

## 2. Adversarial code & UX teardown (v17)

### A. Apps Script & Sheets bottlenecks
1. **Zero page-size headroom:** `tests/served.test.js` pins Salesman at `100,300` bytes (~100,134 measured) and Admin at `117,800` bytes (~117,600 measured) — ~166 bytes left. Inline HTML templates are stripped at runtime via regex (`servedHtml_` in `src/webapp.js`) on every `doGet`.
2. **3 sequential cold-open round-trips:** `doGet` (opens Diary, reads `Links`, regex-strips HTML) → `repLoad` (opens Diary again, reads `Links`, `Sites`, `Lists`) → `repScoreboard` (opens Diary a 3rd time, reads `Links`, `Sites`, and 50 days of `Activity`).
3. **Full-`Activity` tab scan on every write (`src/sites.js`):** `saveNewSite_` (L346), `saveUpdate_` (L504), `saveDetails_` (L641), `saveSnooze_` (L712), and `saveOrder_` (L750) all call `readTab_(diary, DIARY_TABS.activity)` inside `LockService.getScriptLock()`, reading the entire `Activity` tab just for `nextId_` and `savedRow_`.
4. **Cell-by-cell sheet writes (`setCells_` in `src/sites.js` L148–154):** Loops through changed fields issuing individual `getRange(...).setValues()` API calls per cell inside the lock.

### B. Salesman UX gaps
1. **Party vs. Site conflation:** Contractors (69/134 wins) and Dealers (16/134 wins) are repeat accounts working across multiple jobs, yet forced into flat `Sites` rows with `+ New order` buried inside `All My Parties → Closed`.
2. **10-field `+ New Site` form (`src/App.html` L285–339):** Heavy for field use or fast batch entry.
3. **No structured 1-tap outcomes or anti-gaming rules:** Empty follow-up date pushes masquerade as real work; no prompt on repeatedly pushed zombie deals.
4. **No dedicated `Orders` ledger:** Order-heavy reps (`SH`, `AUR`, `SJ`) cannot scroll their logged orders chronologically without digging through `Closed`.

### C. Admin UX gaps
1. **No Search or Filters (`src/Admin.html` L290–291):** `$('searchBox').hidden = true; $('areaRow').hidden = true;`. Admin cannot search for a site, party, phone, or product in the app.
2. **No Site History or Edit Details (`src/Admin.html` L177):** `$('editDetails').hidden = $('history').hidden = true;`.
3. **No Red-Flag / Hygiene Radar:** Zombies, snooze-heavy reps, straight-to-Won %, 0-loss reps, and cross-rep phone clashes are invisible.
4. **Weekly / Monthly Review gaps:** No conversion funnel (Lead → Sample → Quote → Won), no Pipeline-vs-Direct split, no product-category mix, no period-over-period delta, and no desktop slide-over timeline drawer during screen-shared review calls.

## 3. Resulting build plan

Reviewed with the owner in a 7-question interview on 2026-12-09 (answers `S17-1` to `S17-7` in `docs/product/open-questions.md`). Approved build brief: **[`docs/specs/017-sales-diary-v2.md`](../specs/017-sales-diary-v2.md)**.
