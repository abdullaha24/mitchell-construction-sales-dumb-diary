# 0018: Two levels: `Parties` above `Sites`, and `Orders` as the one place a win is counted

- **Status:** Proposed (spec 017, approved by the owner 2026-12-09; agent writes `Proposed`)
- **Date:** 2026-12-09
- **Deciders:** owner (S17-9 to S17-12) / agent (how)
- **Supersedes:** the repeat-order columns of [ADR-0016](0016-repeat-orders.md) (`Sites.orders`,
  `Sites.orders_rs` and the `order` rows of `Activity` as the place repeat orders are counted).

## Context
A customer (a thekedar, a builder) is today several `Sites` rows when he is typed again, and a win is
a *state* of a site: "this site is at Won (Order)" with one Rs. value. That cannot say "he ordered
three times", cannot be corrected after the month was shared, and counts a repeat order through a
separate rule (ADR-0016). Spec 017 asks for the customer as a thing of its own, and for orders as rows.
The app is in daily use by 7 salesmen, so the change has to go in without a break: the live sheet is
migrated **in place**, and every figure the salesmen and the Admin saw must stay the same.

## Decision
1. **Two new tabs.** `Parties` (one row per customer of one salesman: name, buyer type, contact, main
   number, default area, earlier contacts) and `Orders` (one row per order: party, site, salesman, day,
   Rs., Cash / Credit, products, note, `source`, `status`). `Sites` and `Activity` get right-edge
   columns (`Sites.party_id`, `last_outcome`, `push_count`; `Activity.party_id`, `order_id`,
   `outcome_tag`), added where missing and never in `DIARY_HEADERS` (old rows and old code read as
   before). No stored totals on a party: they are worked out from `Orders`.
2. **`Orders` is the only source of won Rs. and won counts**, counted on `order_date`, for the salesman
   in `Orders.rep` (credit stays with who won). Summaries, the Team tab, the scoreboard, the Daily
   message and the admin's data all read it. Every other rule (samples, quotes, lost, work) is
   unchanged. `Sites.value_rs` on a Won site is a display copy of its pipeline order; `Sites.orders` /
   `orders_rs` are a display copy of its repeat orders; the old `order` rows stay as history, never
   counted again.
3. **Status.** `ok` counts. `cancelled` (a user's cancel, S17-10) counts nowhere. `reopened` (the Won
   site was moved back to an open stage) counts **only in periods that ended on or before `cancelled_at`**,
   so a finished week or month never changes after it was shared (S9-14) and the running one drops it at
   once, exactly what v17 showed. Winning the site again makes a new order (one order per move to Won). Marking an
   order `reopened` writes **no** `Activity` row (the `stage_change` row of the move back is the record); a cancel does
   (`order_cancelled`). A move to Won while a win is still open (the stage was changed by hand in the sheet between)
   ends the open win as `reopened` at that move and starts the next one.
4. **Source.** `pipeline` (an open site moved to Won), `direct` (a site or party straight at Won),
   `repeat` (a later order). A repeat order is also counted as won Rs. on its day, as in ADR-0016.
5. **Order day (S17-12).** Today by default, Yesterday, or a day up to 7 days back; never the future;
   decided on the server in Pakistan time.
6. **Parties from sites (S17-9).** Per salesman, sites join one party by the same number, or by the same
   name (lower case; `sb`, `shb`, `sahab`, `sahib`, `mr`, dots and apostrophes left out) on two numbers
   of the same length at most 2 digits apart; joining is transitive. The most used number is the main
   one (a tie: the most recent); the others become earlier contacts. The dry run lists each name-and-near-number merge
   (site IDs, phones by their last 3 digits) and each same-name-different-numbers case left apart. A stand-in
   number (fewer than 10 digits, or a mobile number whose last 9 digits are all the same, like 923000000000) is no
   number at all: it never joins two sites, nor is it a party's main number. The dry run also lists groups that one
   number joins although the sites' names differ.
7. **The migration (`menuMigrateV2`)**, in the script lock, in this order, each step safe to run again:
   copies (`Backup_Sites_v1`, `Backup_Activity_v1`, never overwritten; the copy is renamed the moment `copyTo`
   returns it, and a tab already called "Copy of …" is never taken for a backup) → tabs, columns, outcome tags →
   `Sites.party_id` for every site in one write (a site whose number a customer already has, from an earlier try,
   joins that customer; the others make new ones), then a `Parties` row for each party that has none →
   an `Orders` row for each win and each repeat order not yet made (found by `save_id`
   `migrate-v2:<activity_id>`); one an earlier try made is **put in line with the plan as it is now** (Rs., Cash /
   Credit, status, `cancelled_at`, salesman, day: a v17 save may have changed them meanwhile), and one the plan has
   dropped is voided (`cancelled`, with a note) → `push_count` where empty → the **check** (won Rs. and wins per
   salesman per month, by the v17 rules from `Sites` + `Activity` and by the new rules from `Orders`,
   with the code the pages run; any difference stops the migration) → the Script Property
   `schema_version = 2`, **last**. Until that property is set every summary counts the v17 way, so code
   pushed before the migration, or a migration cut off half way, changes nothing anybody sees. The gate's "before"
   figures read `Activity` in sheet order, as v17's own read does.
   The menu is two items: **Preview move to v2** (plans and writes only `Migration_Preview`, no lock held while the
   Admin reads; sections: counts, Won sites with no win in `Activity` (they get no order), one number joining
   different names, name-and-near-number merges, same-name-different-numbers, won Rs. per salesman per month and per
   week, before and after, the weeks that change marked) and **Move to v2** (plans again, one last Yes / No with the
   headline numbers, then runs, which plans and checks once more inside the lock). Only months decide; weeks are for
   information.
   **Rollback:** before the flag is set nothing changes for anyone, so stopping is free. After it: delete the Script
   Property `schema_version` (the code counts the v17 way again at once; the new tabs and columns stay, unused), and
   if `Sites` / `Activity` themselves must go back, copy the `Backup_Sites_v1` / `Backup_Activity_v1` tabs over them
   (they are the tabs as they were before the migration; saves made since are not in them).
   **Warning (M3 fix round 2): saves of the v2 page still waiting on phones are refused after a rollback.** The v2 page keeps its
   waiting saves under `salesdiary.queue2.<kh>` (orders, customers, Log outcome, fixes, cancels); once the flag is gone the server
   refuses those kinds ("The diary is being updated…"), and a v2 page that is open shows "The diary was changed" and a reload bar
   instead of its list (it cannot show v17 data); its waiting saves stay on the phone and are not lost. Before rolling back: ask
   the salesmen to open their link while there is signal (the page sends what waits), wait for the Daily's saves to land, and
   after the rollback tell them to reload. A save that was refused stays in the red banner of the v2 page, which only a new
   v2 deployment can show again; if the migration is rolled back for long, the Admin enters those orders himself (Edit / Fix).
   **Rollback is an emergency step, not a routine one.** Move to v2 again goes through only when nothing has changed the
   figures meanwhile; it never hides a difference. An order a v2 save made is never made again; if a v17 save moved its
   site back meanwhile, **that same order** is set to `reopened` at that move (a site won again after it gets its own
   new order). An `Activity` row is tied to an order only on the SAME site that made it (or with its `save_id`): an
   `order_id` pasted onto another site's row ties nothing. A migration-made order that a v2 save worked on (fixed,
   cancelled, moved back, its customer handed over) is left exactly as it is, never put back. The full check then
   runs as always; if the figures differ (Rs. changed after the rollback, a site removed, an order fixed or cancelled
   in v2, a site handed over) it **refuses**, writes nothing, and lists each difference in plain words (month,
   salesman, Rs. before / after, the site and order IDs, the likely cause) in the message and in `Migration_Preview`.
   The developer then resolves those rows by hand and runs it again.
8. **Saves keep their old shapes.** After the migration `repAddSite`, `repUpdateSite` (a stage,
   `+ New order`) and `adminPageUpdateSite` still work, and make parties and orders underneath: a new
   site finds a party of the salesman by number or makes one (`party_created` in `Activity`); a move
   to Won makes a `pipeline` order; a move back marks it `reopened`; a Rs. revised on a Won site
   corrects its order; `+ New order` makes a `repeat` order. A site with no `party_id` (typed by hand)
   gets one on its next save of any kind (Update, Snooze, Edit details, + New order). Phones with an old page open
   and saves waiting on them keep working. **Write order of such a save:** every read and every ID (`P`, `O`, `A`)
   first; then the pending entry; then the new party's row, the site, the `Orders` row or patch (a move to Won also
   marks any still-open win of the site `reopened`), and the `Activity` rows **last**: they are the marker, so a save
   found by its `Activity` row has everything. A retry that finds the pending entry and no marker is told "Not sure"
   and writes nothing (M1 fix rounds 4-5); the page then uses a new save ID. `Orders.save_id` is also read (one narrow column) by the order core.
   **`order_edited`:** whenever an order's Rs. or Cash / Credit changes, by any path (a revised Rs. on a Won site in an
   Update, the Admin's Update, the order core) an `order_edited` row (old → new) is written in the same save.
   **`Sites.push_count`** (S17-3) after the migration: Snooze +1; an Update with no stage change, no note, no Rs. /
   Cash-Credit change, no number and no contact is +1; a stage change, a closed site or any real work sets it to 0;
   the Admin's saves leave it alone. The migration's backfill counts the trailing `snooze` / empty-note `update`
   rows, passing over `contact` and `details` rows and the Admin's. **A customer's main number** follows Edit details
   when the customer has only that site and its main number was the site's old one; with two or more sites it is
   never changed by one site's edit.
9. **The order core** (`saveAddOrder_`, `saveFixOrder_`, `saveCancelOrder_`): a salesman fixes or
   cancels his own orders any time, the Admin any; each writes an `Activity` row (`order_edited`,
   `order_cancelled`; `rep` = who did it, `note` = old → new). The pages that call them are M3 / M4. A salesman is
   never given or made to change a site that is not his now (ADR-0004): after a hand-over the old salesman can still
   fix or cancel the order he won (credit stays), the order changes, and no site card comes back and no site row is
   touched; the Admin gets and changes the site's copy.
10. **Hand over (`menuHandOver`, S17-11).** From the sheet's menu a window like the Links window (source in
    `client/handover/`, built to `dist/HandOver.html`; it calls `ownerHandOverOptions`, `ownerHandOverList`,
    `ownerHandOver`, each starting with the signed-in-owner check): From (every salesman code that holds a
    customer or a site, also one who has left) and To (a salesman in Rep_Mapping now), then all his customers or the
    ones ticked (area, number's last 3 digits, open sites, orders), a confirm tap, a result line. It moves the chosen
    parties and all their sites in one locked run, one `handover` `Activity` row per party (`rep` `admin`, `note`
    `AUR → AR`, `save_id` = the window's run ID + `:` + the party). **Write order:** the `Activity` rows first (a run
    again does not write one twice), then the sites, then the parties, `region` before `rep` each time, so a
    customer a cut-off run did not finish still shows under the first salesman and the same run finishes it. Orders
    keep their `rep`.
11. **IDs.** `id_counters` (ADR-0017 / M1) gains `P` (`P000001`) and `O` (`O000001`), both 6 digits.

## Options considered
- **`Parties` + `Orders` with an in-place migration (chosen).** The only way to keep the 7 links, the
  history and every past figure; the flag makes the cut-over a single property.
- **A new sheet and a copy of the data.** Breaks nothing but moves the web app's sheet ID (ADR-0008) and
  the links' `Links` tab; a second source of truth for a month.
- **Keep wins as a site state and add customers only.** Cannot correct, cancel or date an order.
- **Counting both ways during a transition.** Risks counting a win twice; the flag means one way at a time.

## Consequences
- The migration is built and tested on a live-shaped fixture (306 sites, 592 activity rows) whose v17
  figures were frozen before the change (`tests/fixtures/live-shaped/v17-expected.json`); the migrated
  fixture must reproduce every one (every salesman x week and month, team and region views, scoreboard,
  the Daily message of every day).
- **Weekly and daily figures can move by a later correction**: an order has one Rs. value, the last saved
  in the month it was won; v17 showed a week by the last Rs. saved inside that week. (The month, which the
  check compares, is exact.)
- It is **not run on the live sheet** until the owner says yes after reading the dry run (spec 017 M5).
- ADR-0016's `Sites.orders` / `orders_rs` stay as display copies; its `order` rows are history.

**Write order of a v2 save (2026-12-09, with M1 fix round 3).** Reads and IDs first, then the pending entry, then the
party row, the site, the order, and the `Activity` rows last. The `Activity` row is the marker: found means everything
landed. A pending entry with no marker means "Not sure it was saved" and nothing is written again (so no duplicate
party or order). The entry stays on any throw after it is made (M1 fix round 5), the first write included.
