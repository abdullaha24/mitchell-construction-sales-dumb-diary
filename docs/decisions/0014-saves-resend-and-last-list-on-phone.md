# 0014: Saves resend themselves; the page opens light and shows his kept list

- **Status:** Accepted (owner, 2026-12-04, with spec 015)
- **Date:** 2026-12-04
- **Deciders:** owner (S15-1, S15-3, S15-18, after the DSS test) / agent (how)

## Context
Spec 003 (owner P3-3) chose "no automatic sending": a save made without signal turns orange and he
taps Save again. The DSS test showed the cost: the card says "Not saved" even after signal returns
and after a reload, salesmen won't notice, and visits never reach the owner's numbers. Separately,
on a weak signal the app shows a blank white screen for about 10 seconds before his list appears.

## Decision
1. A save that failed **without a refusal from the server** (no signal, Google's passing errors,
   Busy, the 2-minute give-up) is sent again by the page itself (signal back, app opened, every
   60 s), one at a time, oldest first, from one tab only. A save the server refused (`ok: false`
   or one of the app's own messages; stored as a flag on the save) is never resent automatically.
   Before each resend the page asks `repSaveStatus`, which checks the 6-hour cache and then a new
   `Activity.save_id` column, so a save that landed is never run twice, however late the resend.
   (Spec 017: found by reading that column alone, in any row order. A save that began writing and never
   finished leaves a durable `pending:` Script Property: a save that began writing and then failed is never run
   again under its ID; he is shown the site as the sheet has it and saves again if needed.)
   A red banner counts saves that failed at least once. This replaces P3-3.
2. `doGet` sends a **light page with no data** (logo, "Opening your diary…"); the page then loads
   its data with `repLoad` (the admin's page likewise). Today the data is built into the page, so
   nothing can show until all of it is ready.
3. The salesman's page keeps **his last list** in the phone's storage under a hash of his link code
   and shows it greyed at once on the next open; nothing is sent until the fresh list lands (saves
   he makes meanwhile wait in the queue: spec 015, fix round 1). The
   kept list, drafts and waiting saves for a code are wiped only when `repLoad` says that same code
   no longer works. The admin's page keeps no list.

## Options considered
- **Resend by itself + banner (chosen)**: nothing for him to remember. Con: the save queue (where
  bugs hide) gets a new path; needs interleave tests and a seeded random browser check.
- **Banner with "Send all"**: simpler, but still relies on him noticing.
- **Keep P3-3**: no work; visits keep getting lost.
- For opening: **keep the data built into the page** (one trip, but a blank screen until all of
  it is ready); **a separate free start page** (e.g. GitHub Pages) would open instantly and offline,
  but changes how links open and adds a second place to host code. Not now.

## Consequences
- His own sites (names, contacts, numbers) sit in his phone's browser storage between visits.
  Same exposure as today's drafts; anyone holding his unlocked phone and his link sees them anyway.
- A list shown from storage can be a day old: it is marked "Updating…" and saves wait until fresh;
  today's date comes from the phone's clock plus the kept clock gap.
- Opening costs one more round trip: the first open on a new phone reaches the fresh list ~1–2 s
  later than today (owner S15-18 accepted); later opens show the kept list within seconds.
- `tests/speed.test.js` changes: the first page opens no sheet beyond the link check (or none);
  `repLoad` keeps the one-open rule.

## Note: the v2 salesman page's queue (spec 017 M3)

The v2 page (`client/rep2/`) uses this queue as it is (`client/shared/queue.js`, `sync.js`), extended, not rewritten, in ways the
v18 and admin pages never notice: `hooks` (`reply`, `queue`, `retry`, `redraw`, `x`) that only the v2 page sets; a save with no
site card of its own (an order, a customer) is an entry whose `card` is `{ id: 'x-<save id>', x: 1, ... }` (what to show meanwhile);
`sendNext` also sends `repAddOrder`, `repAddParty`, `repEditParty`, `repFixOrder`, `repCancelOrder` (the ID the call is about is in
`siteId`). A Log outcome carries no `seen` / `touched`: it is a fact ("what happened"), refused only when its `fromStage` is not the
sheet's. The v18 page's kept list and waiting saves (the v17 shapes, same `kh`) are picked up by the v2 page; its drafts are left.
Covered by `tests/browser/v2.check.js` and the 120-sequence `tests/browser/v2-random.check.js`.
