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
   once, exactly what v17 showed. Winning the site again makes a new order (one order per move to Won).
4. **Source.** `pipeline` (an open site moved to Won), `direct` (a site or party straight at Won),
   `repeat` (a later order). A repeat order is also counted as won Rs. on its day, as in ADR-0016.
5. **Order day (S17-12).** Today by default, Yesterday, or a day up to 7 days back; never the future;
   decided on the server in Pakistan time.
6. **Parties from sites (S17-9).** Per salesman, sites join one party by the same number, or by the same
   name (lower case; `sb`, `shb`, `sahab`, `sahib`, `mr`, dots and apostrophes left out) on two numbers
   of the same length at most 2 digits apart; joining is transitive. The most used number is the main
   one (a tie: the most recent); the others become earlier contacts. The dry run lists each name-and-near-number merge
   (site IDs, phones by their last 3 digits) and each same-name-different-numbers case left apart.
7. **The migration (`menuMigrateV2`)**, in the script lock, in this order, each step safe to run again:
   copies (`Backup_Sites_v1`, `Backup_Activity_v1`, never overwritten) → tabs, columns, outcome tags →
   `Sites.party_id` for every site in one write, then a `Parties` row for each party that has none →
   an `Orders` row for each win and each repeat order not yet made (found by `save_id`
   `migrate-v2:<activity_id>`) → `push_count` where empty → the **check** (won Rs. and wins per
   salesman per month, by the v17 rules from `Sites` + `Activity` and by the new rules from `Orders`,
   with the code the pages run; any difference stops the migration) → the Script Property
   `schema_version = 2`, **last**. Until that property is set every summary counts the v17 way, so code
   pushed before the migration, or a migration cut off half way, changes nothing anybody sees.
8. **Saves keep their old shapes.** After the migration `repAddSite`, `repUpdateSite` (a stage,
   `+ New order`) and `adminPageUpdateSite` still work, and make parties and orders underneath: a new
   site finds a party of the salesman by number or makes one (`party_created` in `Activity`); a move
   to Won makes a `pipeline` order; a move back marks it `reopened`; a Rs. revised on a Won site
   corrects its order; `+ New order` makes a `repeat` order. A site with no `party_id` (typed by hand)
   gets one on its next save. Phones with an old page open and saves waiting on them keep working.
9. **The order core** (`saveAddOrder_`, `saveFixOrder_`, `saveCancelOrder_`): a salesman fixes or
   cancels his own orders any time, the Admin any; each writes an `Activity` row (`order_edited`,
   `order_cancelled`; `rep` = who did it, `note` = old → new). The pages that call them are M3 / M4.
10. **Hand over (`menuHandOver`, S17-11).** From the sheet's menu: moves chosen parties (or all of one
    salesman's) and all their sites to another salesman in one locked write, one `handover` `Activity`
    row per party (`rep` `admin`, `note` `AUR → AR`). Orders keep their `rep`.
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
