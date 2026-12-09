# 0016: Repeat orders are `order` rows in `Activity`, totalled on the site

- **Status:** Accepted (owner, 2026-12-04, with spec 015); its repeat-order columns are superseded by [0018](0018-parties-and-orders-two-level-model.md) once the sheet is migrated
- **Date:** 2026-12-04
- **Deciders:** owner (S15-10) / agent (storage)

## Context
Salesmen use the diary as an order book (28 of 35 orders were logged straight as Won). A second
order on a won site today overwrites the site's Rs., the summaries keep the first amount, and the
new order is counted nowhere.

## Decision
"+ New order" on a won site writes an `Activity` row with `action` = `order` (`value_rs`,
`payment_terms`, `note`). The site's `stage` and `value_rs` (the first order, as today) don't
change. Two new `Sites` columns, `orders` (count) and `orders_rs` (total Rs.) of repeat orders,
let the card show "2 orders · Rs. 50,000" without reading `Activity`. Every won Rs. count (summaries,
Team / This month tabs, daily message, scoreboard, % of target) adds the `order` rows of its period,
and an `order` row **never** changes a site's won or quoted Rs. in any existing rule (only
`created`, `stage_change` and `update` rows do). The won **count** stays sites won. A New order save
is never re-run (`'report'` mode), and every save now writes its `save_id` to `Activity`, so a late
resend can't log an order twice (ADR-0014). The admin's page gets this month's `order` rows, since
its Team and This month tabs add won Rs. on the page.

## Options considered
- **`order` rows + two site totals (chosen)**: every existing won rule stays exactly as it is;
  repeat orders add on top; the history keeps each order with its day.
- **A copy of the site per order**: no data change, but his list fills with copies and duplicate
  warnings.
- **An `Orders` tab**: cleanest later for payment collection (ugrahi), but another tab read on
  every load and save. Can be built from the `order` rows when that phase comes.

## Consequences
- The counting code (summaries, admin tabs, daily message) gains one rule, tested in each.
- The two columns are added to the live `Sites` sheet before the push (old code ignores them).
- Correcting a repeat order is done in the sheet by the owner for now (`Activity` row and the two
  totals).
