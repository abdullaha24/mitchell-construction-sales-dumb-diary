# 015: An easier diary (fixes from the DSS test)

- **Status:** In progress (built and reviewed 2026-12-04; not live yet: the live `Sites` / `Activity` columns first, see Data)
- **Owner approval:** **Approved 2026-12-04** as a whole, after a cold review; every item was
  approved one by one in the owner interview the same day (S15-1 … S15-21).
- **Related:** the DSS usability test (2026-12-04: a tester agent used the live app as test
  salesman `DSS`, Center); specs 003–012; ADR-0002, ADR-0004, ADR-0009, ADR-0010, ADR-0012; new
  ADR-0014 (opening, kept list, saves resend), ADR-0015 (site history), ADR-0016 (repeat orders).
  Spec 013 (speed pass) follows this one.

## Why
A tester used the live app for 30 minutes as a salesman on a cheap phone with a weak signal. The app
is solid (instant saves, strong search, no double saves), but everyday jobs cost too many taps, saves
made without signal quietly never arrive, the Back button throws him out, the first open is a blank
white screen, and a site forgets its own past. The owner wants every approved fix in one release, so
the diary is something a salesman wants to open and the owner's numbers are right.

## What the salesman sees and does

### 1. Saves that never get lost (S15-1; ADR-0014)
- A save that failed **without a refusal from the server** (no signal, Google's own passing errors,
  "Busy right now", the 2-minute give-up) is **sent again by itself**: when the phone gets signal
  back, each time the app opens, and every 60 seconds while any wait. One at a time, oldest first,
  through the existing queue. Only **one open tab** sends (the others wait).
- A save the **server refused** (the reply says why: "changed a moment ago", a rule he broke, "not
  your site") is **never** resent by itself: it stays orange with its reason, as today. *"Something
  went wrong"* is resent at most 3 times, then treated as refused.
- Saves already in a phone's queue from the old version are sorted the same way on first open.
- A **red banner** at the top of every tab, only for saves that have **failed at least once**:
  *"2 not sent yet. They'll go when you have signal."*; with refused ones *"1 not saved · 2 not sent
  yet. Tap to see."* Tapping lists those sites. It disappears when all are sent.
- A save that has waited **more than 5 hours** is not resent blindly: the page first asks whether it
  landed (see Rules); if that can't be told, its card says *"Not sure it was saved. Open it to
  check."*
- The card's tags stay: *Saving…* / *Still sending…* / orange *Not saved. Tap to try again.*
- The admin's page shares the queue code: it gets the auto-resend and the banner too.

### 2. The phone's Back button (S15-2)
- Back goes back **one screen**: Update / Edit details / New Site / History / All areas → where he
  came from; a summary's site list → that summary; Summary → his list; the banner's list → his list;
  any open question (Sunday, Clear form, duplicate, Save without a number) or the Snooze sheet
  closes. *Open <site>* from New Site → Back returns to the New Site form. On his main list, Back
  leaves the app as now.
- Every way back inside the app (✕, Cancel, Save) also steps the phone's history back, so the main
  list is always one Back from leaving. The link's code always stays in the address.
- What he typed stays as a draft (as now). Built on Apps Script's history API
  (`google.script.history`) plus the page's own `history.back()`.
- Salesman's page and the admin's page alike. Checked live in Android Chrome and in WhatsApp's
  in-app browser.

### 3. Opening: never a blank screen (S15-3, S15-18; ADR-0014)
- Today Google builds the page **with his list inside** before sending anything, so nothing can
  show early. From now on the link first gets a **light page with no data**: the Mitchell logo strip
  and *"Opening your diary…"*. The page then asks for his list (`repLoad`).
- If this phone kept his list from last time, it shows **at once**, greyed, with *"Updating…"* on
  top. He can scroll, search, open a site, Call and WhatsApp; **anything that saves waits**: it goes
  in the queue (shown on its card at once) and is sent only once the fresh list lands (fix round 1:
  the first build said *"One moment, updating…"* and saved nothing; see Build note 13). A form
  opened on the kept list is re-checked against the fresh site when it lands.
- Today's date on a kept list comes from the phone's clock plus the clock gap kept with the list, so
  an overnight list shows today's Chase, not yesterday's.
- If the fresh list can't be fetched: *"No signal. Showing your list from Sat 5 Dec."* and **Try
  again**.
- The kept list is his own data only, stored under a one-way scramble (hash) of his link code. It is
  wiped only when `repLoad` says **that same code** no longer works (cancelled, or he left), along
  with his drafts and waiting saves for that code. A mistyped link never wipes anything.
- First open on a new phone: about 1–2 s later to the list than today (owner S15-18 accepted this);
  every later open shows the kept list within a few seconds even on a weak signal.
- The admin's page keeps no list on the phone; it loads in two steps the same way.

### 4. A visit on a site due today leaves Today's Chase (S15-4)
- On the Update screen, a site whose follow-up is **today** shows the follow-up buttons with
  **nothing picked** (*Keep* is not offered for today). Save says *"Pick when to follow up"* until he
  taps one.
- Not asked when the Update only changes the contact person (a contact-only save keeps the date),
  or when the stage moves to Won or Lost.
- Unchanged: a future date pre-picks *Keep <date>*; a late site or one with no date pre-picks
  Tomorrow. Salesman's page and the admin's Update alike.

### 5. One-tap "✓ Met" and "No answer" (S15-5, S15-19, S15-20)
- Every card on **Today's Chase** (open sites only) gets two big buttons beside Snooze: **✓ Met**
  and **No answer**. One tap saves at once; a toast says *"Met · next Mon 7 Dec"*.
- **✓ Met**: an Update with note *"Met"*, next follow-up **3 days** from today.
  **No answer**: next follow-up **tomorrow**.
- The page sends the **exact date** shown at the tap (so a resend a day later keeps it). *(Changed in
  build; owner confirmed 2026-12-04, S15-22:)* a resend that arrives after that day, 1 to 14 days late, saves with
  **today** as the follow-up (a Sunday: Monday); 15 or more days late it is refused. The same holds
  for an Update's and a New Site's exact day; Snooze is unchanged (Build note 23).
- **No answer keeps the real last note** (S15-20): the card still shows the last conversation, with
  *"Tried Fri 4 Dec · no answer"* under it, until his next save with a note or any other work.
- Both count as **work** (sites worked, days worked, going cold reset, `worked_at`), show as
  *Followed up* in the daily message and summaries, and go through the queue (fix 1).
- Not offered on a card that has a save waiting or failed (its tag shows instead), so a quick tap
  can't overtake an older save of the same site.
- If the server refuses one, the card goes orange; tapping opens the Update screen with *Met* (or
  *No answer*) and the date already filled in.

### 6. Sundays (S15-19)
- **Tomorrow / 3 days / 1 week**, **Snooze** and **✓ Met / No answer** never land on a Sunday: they
  move to Monday, and the button shows the real day (*"Tomorrow · Mon 7 Dec"*).
- **Pick date** on a Sunday asks *"Sunday is the day off. Pick it anyway?"* (**Yes** / **Pick
  another**).

### 7. Notes: see what you type, 500 letters (S15-7)
- The note box (Update, New Site, + New order, the admin's Update) grows as he types (2 to 4 lines).
- Limit **500** letters (was 200). From 450 a counter shows *"470 / 500"*. A line break he types is
  kept as a space (notes stay one line in the sheet and on cards).

### 8. Site history (S15-8, S15-9; ADR-0015)
- The Update screen gets a **History** button. One tap fetches the site's last **10** history rows,
  newest first, one line each with its day: *"Wed 2 Dec · Rate Quoted Rs. 42,000 Credit · rate zyada
  hai"*, *"Sat 28 Nov · Sample / Trial · sample diya"*, *"Fri 27 Nov · New site"*, *"Thu 3 Dec ·
  Order Rs. 15,000 Cash"*, *"Mon 30 Nov · Snoozed to Tue 1 Dec"*, *"Tue 1 Dec · Details: phone 0300…
  → 0321…"*, contact changes as their note.
- Rows by someone else show who: *"· by AUR"*; the admin's rows *"· by Admin"* (and drop the
  *"Admin: "* note prefix, so it isn't said twice).
- *"Loading history…"* while it loads; on no signal *"No signal. Try again."*; **More** loads the
  next 10. A site still waiting to be saved: *"Not saved yet."*
- Only for a site that is **his now**; a handed-over site shows its full past (S15-9).

### 9. Repeat orders (S15-10; ADR-0016)
- On a **Won (Order)** site the Update screen shows **+ New order** (and under the Won Rs. box the
  hint *"Another order? Use + New order."*). It opens: **Rs.** and **Cash / Credit** (both required)
  and the note box. No stage, no follow-up. Save logs the order; the site stays Won.
- The card shows *"2 orders · Rs. 50,000"*: orders = 1 + `orders`; Rs. = `value_rs` + `orders_rs`.
  The site's own Rs. stays the first order's (correcting it works as today).
- The order's note becomes the site's last note (and `note_at`), like an Update with a note.
- Each repeat order counts on **its own day** as won Rs. (Rules). Not on the admin's Update (the
  button is hidden there and the server refuses an order from the admin link).

### 10. No accidental second site (S15-11)
- When the number he types matches one of **his own** sites (main or earlier contact; matched on
  the page against his own list, so it works without signal), the orange line becomes a button
  **Open <site name>** (several: one button each, at most 3). Opening keeps the New Site draft;
  Back returns to it.
- If he taps Save anyway, the app asks once, like *Save without a number?*: *"You already have this
  number on <site>. Add a second site anyway?"* · **Yes, add it** · **Open <site>**.
- The team-wide warning is unchanged (yes / no only, no names, ADR-0004).

### 11. A shorter New Site form (S15-12)
- Order: Site name · Contact · Phone · **Stage** (with Rs. / terms / reason when needed) · **Next
  follow-up** · Area · Buyer type · Products · Note.
- **Area**: his **6 most-used areas** (how many of his sites use each, by tidy name; ties A–Z;
  fewer if he has fewer, none for a new salesman) as buttons, and a **Search or add area** box:
  typing filters all of the region's areas; *Did you mean …?* stays; **All areas** opens the full
  list A–Z. Edit details gets the same picker.

### 12. Small fixes (S15-14, S15-15)
- **Weekday on dates**: every date on his screens reads *"Sat 5 Dec"* (cards, follow-up buttons,
  Keep, Snooze, history, summary lists). WhatsApp texts keep their current format (30-character
  lines). The admin's screens share the same helper and change the same way.
- **Clear form** on New Site: empties the draft after *"Clear everything you typed?"*.
- **All My Parties order**: open sites first, **most recently worked** on top (`worked_at`, else
  `created_at`; ties: newest added); then a **Closed** heading with Won and Lost sites by the day
  last worked, newest first. Search results keep this order.
- **Lost reason on the card**: *"Lost · Price Too High"*.

### 13. His scoreboard (S15-16, S15-21)
- Top of his main page, under his name: **"December: Rs. 90,000 of 450,000 (20%)"** with a thin
  bar, and **"Worked 6 days in a row"** (hidden at 0 or 1).
- No target this month: *"December: Rs. 90,000 won"*, no bar.
- Fetched right after his list shows (its own call, `repScoreboard`), and again after a save that
  adds won Rs. Until it arrives the line shows his target as today.
- This reverses Q12c, P5-2, S9-6 (his main page shows won Rs. and %) and S9-9 (he sees his own
  day count), for **his own numbers only**.

## Rules
- **Refused vs. not sent:** a save counts as refused only when the server answered: a reply with
  `ok: false`, or an error carrying one of the app's own messages. The queue stores this as a flag
  on the save, never by matching its text. Everything else is "not sent" and is resent.
- **No double saves:** before resending, the page asks `repSaveStatus` whether the save landed. The
  server checks its 6-hour memory first and then the new **`Activity.save_id`** column (every save
  already reads `Activity` inside the lock, so this costs nothing). A save found there is never run
  again. + New order is never re-run, even with changed content (like a new site: `'report'` mode).
- **✓ Met / No answer** are `update` rows: `note` = *Met* / *No answer*, `next_followup` = the date
  sent, no Rs. / terms. Met writes `worked_at`, `note_at`, `last_note`. No answer writes
  `worked_at` and the new `Sites.no_answer_at`, **not** `last_note` / `note_at`. `no_answer_at`
  is cleared by any other work save on the site.
- **Repeat orders** (`Activity.action` = `order`):
  - An `order` row **never** changes a site's won or quoted Rs. in any count. Only `created`,
    `stage_change` and `update` rows do (the admin's same-day correction included, S12-10).
  - **Won Rs.** in a period = sites won as today (spec 009 / P7-1, S9-14) **plus** every `order`
    row in the period, for the site's current salesman (results rule, spec 009). In the **daily
    message** it counts for **whoever saved it** (as daily wins do, spec 012).
  - **Won** (the count) = sites won as today. Where Rs. shows only when the count is above 0
    (summary tile and text, daily total line), it now shows when there is any won Rs.:
    *"Won 0 · Rs. 15,000 (repeat orders)"*.
  - Lists: a repeat order is its own line, *"Askari Homes · repeat order Rs. 15,000"*; the tap
    lists keep "list + no longer yours = the tile" (spec 011).
  - Daily message: under *Won:* as *"Askari Homes Rs. 15,000 (repeat)"*, biggest first with the
    rest; that site counts as named under Won (not also *Followed up*, S12-9).
  - An order on a site that was reopened later still counts: the order happened.
  - `order` is **work**: sites worked, days worked, going cold (`worked_at`), Plan *done*.
  - **Admin's Team and This month tabs** add this month's orders: the admin's data
    (`adminDataFor_`) now also sends this month's `order` rows (site, the site's salesman now, Rs.,
    day) and the cards of their sites. The **Today** feed shows *"Order Rs. 15,000 Cash"* and its
    count line says *"1 order"*.
- **Quotes given Rs.** (S15-13; changes S9-13's Rs. part only): still one quote per site moved to
  Rate Quoted in the period; its Rs. = the last value saved for that site inside the period by a
  `created`, `stage_change` or `update` row (never an `order` row). A revised price is still not
  another quote.
- **Streak** (S15-21) = working days in a row on which he saved **work** (`created`,
  `stage_change`, `update`, `order`; not snoozes, details or contacts). Skipped, never breaking it:
  Sundays, and any day on which **nobody** in the team saved work (holidays). Today counts once he
  has worked today; otherwise it runs to yesterday. At most **30 working days** back (*"30+"*;
  reads about 36 days of `Activity`, bottom-up).
- **Scoreboard Rs.** = his This month Won Rs. exactly as his Summary's This month shows it.
- **History** (`repSiteHistory(k, siteId, before)`): only when the site is his now (`Sites.rep`),
  else nothing. Reads `Activity` **bottom-up in blocks** (never whole) until it has 11 rows of that
  site (10 + "is there more") or has passed the site's `created_at` by 5 minutes; a row with no
  date is skipped. `before` = the `activity_id` of the oldest row shown.
- **Most-used areas** count his own sites only (ADR-0004).
- Times are Pakistan time; money whole Rs.; every typed text through `asText_` / `textify_`.

## Data
- `Activity`: new `action` value **`order`** (`value_rs`, `payment_terms`, `note`; other detail
  columns blank). New column **`save_id`** (the save's one-time ID, written on every row a save
  writes). `note` up to 500 letters.
- `Sites`: **three new columns**: `orders` (repeat orders, blank = 0), `orders_rs` (their total
  Rs., blank = 0), `no_answer_at` (server time of the last No answer, blank = none).
  `last_note` up to 500 letters.
- New `Sites` / `Activity` columns are added to the **live sheet before the push** (old code ignores
  them): **a live data change, needs the owner's OK** at that step.
- Phone storage (ADR-0014): his last list, under a hash of his link code, besides today's drafts
  and queue.
- Public functions: **`repSiteHistory`** and **`repScoreboard`** join the allow-list (**21 → 23**),
  each with `requireRep_(k)` inside `forSalesman_`, returning only his data; `repLoad` is now how
  the page gets its list; + New order goes through `repUpdateSite`. `tests/speed.test.js` gains
  entries for the light first page, `repLoad`, `repSiteHistory`, `repScoreboard`.
- **Page sizes:** the salesman-only parts (kept list, Met / No answer, History, + New order, area
  picker, duplicate buttons, Clear form, scoreboard) go in a block the admin's page never gets (the
  reverse of `adminParts`). Salesman's page cap **84,000 → 100,000** (S15-17); if the build
  measures more, the owner is told before raising it again. The admin's pin is set from a
  measurement after the build (shared parts: resend, banner, Back, weekdays, notes, Sundays,
  orders in counts) and stated in this spec. **As built:** salesman's page 99,677 bytes served
  (`App.html` 88,908 + `Rep.html` 10,769; 323 bytes left under 100,000); admin's page 118,964
  (`App.html` + `Admin.html`), pinned at 119,500 (was 111,800). **After fix round 1:** salesman's
  page 99,499 (`App.html` 88,986 + `Rep.html` 10,513; 501 bytes left); admin's 117,469, pinned at
  117,500. **After fix round 2** (styles served tighter, Build note 29): salesman's page 98,886
  (`App.html` 88,195 + `Rep.html` 10,691; 1,114 bytes left); admin's 116,343, pinned at 116,400. **After
  fix round 3:** salesman's page 98,951 (`App.html` 88,252 + `Rep.html` 10,699; 1,049 bytes left);
  admin's 116,400, pinned at 116,450. **After fix round 4:** salesman's page 99,073 (`App.html` 88,364
  + `Rep.html` 10,709; 927 bytes left); admin's 116,512, pinned at 116,550. **After fix round 5:**
  salesman's page 99,218 (`App.html` 88,400 + `Rep.html` 10,818; 782 bytes left); admin's 116,548,
  pinned at **116,600**.
- Docs in the same change: `data-model.md`, AGENTS.md (allow-list 23, page caps, the ADR-0004 line
  "his own sites' activity"), ADR-0004 gets a pointer to ADR-0015, `handoff.md`.

## Acceptance criteria
- [x] No signal / passing Google error / Busy → the save lands by itself once; a refused save is
      never resent; "Something went wrong" at most 3 times; old-version queue entries sorted right;
      only one tab sends; > 5 h waits ask first; a landed save found by `save_id` after the 6-hour
      memory is gone is never run again (test).
- [x] Banner only after a failure, counts right (mixed text), vanishes; admin page too.
- [ ] Back on every screen and question listed; main list one Back from leaving after Save/Cancel;
      code kept in the address; drafts kept; checked live in Chrome and WhatsApp's browser.
- [ ] Light first page: logo + "Opening your diary…" shows before the list (checked live in
      Google's frame); kept list at once, greyed, saves wait; overnight list shows today; no-signal
      message; wiped only when `repLoad` refuses that same code; a mistyped link wipes nothing.
- [x] Due today: no pre-pick, no Keep; Save blocked until picked; not for contact-only, Won, Lost.
- [x] ✓ Met / No answer: right dates (exact date sent, Sunday → Monday), count as work, Followed up
      in the daily message; No answer keeps the last note and shows "Tried …"; hidden on a card
      with a waiting save; refused → Update filled in; cases in `interleave.test.js`.
- [x] Sundays skipped on every quick date and Snooze; Pick date asks.
- [x] Notes: grows, counter from 450, 500 kept whole (server, both pages), line breaks → space.
- [x] History: 10 newest + More, who-did-it, nothing for a site not his (test), handed-over site
      full; `Activity` never read whole (speed test).
- [x] + New order: `order` row, never re-run; counted on its own day in summaries (running and
      finished), daily message (by who saved it), admin Team / This month / Today, scoreboard,
      % of target; never changes a won or quoted Rs. (tests in summary and daily); card total
      right; Won 0 + Rs. shown; refused from the admin link.
- [x] Own duplicate: Open buttons (≤ 3), one question before a second site, Back to the draft;
      team warning unchanged.
- [x] New Site order and area picker (6 most-used or fewer, search, All areas A–Z); Edit details.
- [x] Weekday dates (not in WhatsApp texts); Clear form; All My Parties order; lost reason on cards.
- [x] Scoreboard: Rs. = his Summary's This month; streak rules (Sunday, team-idle days, today,
      30+); refreshed after a win or order.
- [x] Quotes given Rs. = last value inside the period from created / stage_change / update rows.
- [x] `npm run check` and `npm run check:browser` green; allow-list 23 with privacy tests; served
      pages within their caps; a seeded random browser check for auto-resend and the kept list.
- [ ] Live: re-tested as `DSS` by a tester agent before the test data is cleaned up.

Not ticked yet: Back and the light first page are built and checked in Chromium on fake sheets
(`tests/browser/easier.check.js`), but their **live** checks (Android Chrome, WhatsApp's browser,
Google's frame) are still to do.

## Build notes
Choices the build made where the spec left room (2026-12-04; closest to the owner's intent):
1. **Refused links.** `doGet` still checks the link, but every code shaped like ours that isn't the
   admin's (working, cancelled, unknown, a salesman no longer in `Rep_Mapping`) gets the same light
   salesman page; its `repLoad` refuses a code that no longer works, which wipes what the phone kept
   for that code and shows *"This link doesn't work. Ask the admin for a new one."* in the page. If
   `doGet` refused with the old no-script page, the phone could never wipe the list. Junk codes still
   get that page with no sheet opened; nothing hints whether a link existed.
2. **What the phone keeps** sits under a one-way scramble of the code (`kh`: SHA-256, 32 hex digits,
   worked out by the server and sent with the light page): his list, and since spec 015 also his
   drafts and waiting saves (they used to be under his salesman code), so "wiped for that code"
   touches only that code's. The version before's keys are moved the first time Google's data comes.
   The code itself is never stored.
3. **The 6-hour memory comes first.** Within it, a save sent again with the same ID but changed
   content still runs again (spec 008's `redo`); after it, `Activity.save_id` says it landed and it is
   never run again. + New order is never run again, even changed (`report`). Fix round 1: a save
   found that way (or a changed + New order within the 6 hours) whose note or Rs. differs from what
   was saved answers *"This was already saved earlier. Open the site to change it."*, shown as its
   toast. A fingerprint the version before wrote (keys in the order sent) still counts as the same save.
4. **> 5 hours.** `repSaveStatus(k, ids, since)` searches `Activity` only when a save is older than
   5 hours, from **10 minutes before** the oldest such save (the page's clock and Google's differ a
   little) and at most **14 days** back; the server says from when it looked, and a save older than
   that is *"Not sure it was saved. Open it to check."* (never sent by itself). Fix round 1: a save
   kept by the version before that **may have reached Google** (on its way when the app closed, *"Not
   sure"*, or a new site whose reply never came: an old save has no `save_id` to look for) is *"Not
   sure…"* unless the 6-hour memory says it landed; one known never to have reached Google (no
   signal on an Update, Busy, *"Something went wrong"*) goes again by itself.
5. **His tabs share one queue** (fix round 1). The stored queue is the truth: every write merges it by
   save, with a list of saves gone (sent or dropped, kept a day) so another tab's copy never brings
   one back (deletions win); a tab hears the others' writes (`storage` events), writes back what their
   write missed, and every minute and when it closes writes its saves again (stamped, so a write the
   same as it last saw still reaches the others: two tabs writing at once can each be left seeing
   only its own). **One tab sends by itself**: the resends, for every tab's waiting saves. A save he
   taps in a tab is sent by that tab. The claim lasts 2.5 minutes and is given up when the page
   closes. A save he has open (retrying it) is never sent behind his back. Waiting saves also go
   after any save that went through.
6. The **"Checking…"** tag is gone: a save kept from last time, being asked about, shows *Saving…*
   (the spec's three tags).
7. **✓ Met / No answer** sit in their own row with Snooze, under Call / WhatsApp, so all stay big
   at 360 px; their toast is the only one (no second "Saved"). The scoreboard is also asked for
   again after his first work save of the day (so the streak counts today).
8. **Repeat orders on screen**: the Won tile counts sites won; its Rs. adds the orders and its tap
   list shows each order after the sites (*"Repeat order Rs. 15,000 · Cash · Thu 3 Dec"*); the Won
   table's count reads *"1 + 2 repeat orders"*; the WhatsApp text adds *"Won Rs. includes 2 repeat
   orders"* (or *"Won 0 · Rs. 15,000 (repeat orders)"*); the daily total *"Won 0 Rs. 15,000 (repeat
   orders)"*. The admin's This month lists them under *"Repeat orders · 1 · Rs. 15,000"*.
9. **Quotes given Rs.** is the last value saved for the site inside the period by any created,
   stage_change or update row, as written (a later move to Won at another price counts too).
10. **History lines**: an Update shows its note (Met, No answer…) or its Rs., else *"Follow-up <day>"*;
    numbers as he knows them (0300 1234567).
11. **Page size**: to fit 100,000, the team-table styles moved to `Admin.html`, some page code was
    shared, and (fix round 1) page functions became arrow functions where nothing else changes. The
    salesman's page is **99,218 bytes** served (pin 100,000), the admin's **116,548** (pin 116,600;
    after fix round 5; styles served tighter since fix round 2, Build note 29):
    the speed pass (spec 013) should find room before anything else is added.
12. The PDF user guides were not rebuilt (owner: only when asked); `scripts/guide/shots.js` still
    taps *+ New area* and needs updating when the guide is next built.

Fix round 1 (two cold reviews, 2026-12-04):
13. **Saves on the kept list** are not held back with *"One moment, updating…"*: Save, ✓ Met, No
    answer and Snooze go in the queue at once (shown on the card) and are sent only once Google's
    data has come (rule 6). Back on the kept list never drops a typed Update.
14. **No answer at all**: the opening (`repLoad`) and *"which already landed"* (`repSaveStatus`) are
    given up on like a save (2 minutes): the opening shows *Try again*, a late reply still counts.
    *"Something went wrong"* waits 1, then 5, then 15 minutes before going again by itself (at most
    3 resends), then is shown as not saved.
15. **Exact days**: Update, Snooze, ✓ Met / No answer and New Site send the day the button showed
    (a late resend keeps it). The server still takes Tomorrow / 3 days / 1 week (saves kept from
    before) and, for Snooze, a date from tomorrow up to 8 days ahead.
16. **A link made again**: on the new link's first good open, the saves waiting and the drafts kept
    for any other link of the same salesman (its kept list says whose it is) move over, and that
    link's keys are forgotten. (Fix round 1 also had a dead link with no kept list forget the version
    before's keys under any salesman code; fix round 2 undid that: see Build note 24.)
17. **History** reads only `activity_id`, `timestamp` and `site_id` in blocks from the bottom, then
    only the rows of the site; it looks at most 6,000 rows per tap (*More* goes on from there).
    Rows with no date or no proper `activity_id` are skipped.
18. **The streak** reads 50 days of `Activity` and shows *"30+"* only when there are more than 30.
    ✓ Met / No answer is refused on a Won or Lost site; a reopened site's card shows no repeat orders.
19. **The phone's Back**: the page, opened again where it was, starts on his list; a step left from
    before is passed over. The app's own steps back are matched by depth and forgotten after 2 s, so
    one never swallows a real Back. The admin's tapped list stays one step deep after a site's
    Cancel / Save; a tab tapped from it takes its step away.
20. **Check setup** also names any data-model column missing from `Sites`, `Activity` (e.g.
    `save_id`) and `Links`; `Lists` is checked as before.

Fix round 2 (two more cold reviews, 2026-12-04):
21. **History's More** uses one cursor: the server answers `next` = *"@<sheet row>"* whenever there
    may be more (above the oldest line shown, or above the 6,000 rows looked at) and the page sends
    it back, so More gets past the cap, never repeats a line and ends. A page from before (an
    `activity_id`) still works.
22. **"This was already saved earlier"** compares what is sent again with the save's Update / stage
    change / order row (never its `contact` row: a contact-only save sent again the same says
    nothing): the stage it moved to, the Rs. and Cash / Credit (or what his form saw, when the row
    says they didn't change), an exact follow-up day and the note. Edit details sent again says it
    when its fields differ from the site now.
23. **A late resend's follow-up day**: an exact day up to 14 days past saves as today (a Sunday:
    Monday) instead of being refused (New Site, Update, ✓ Met / No answer). Snooze is unchanged.
24. **A mistyped link never wipes anything** but its own (nothing): what the version before kept
    under a salesman code is forgotten with a dead link only when his kept list says whose it is;
    otherwise it waits for his first good open.
25. **A dead link with other tabs open**: the refusal first writes a mark for that link
    (`salesdiary.dead.<scramble>`); every tab of it checks the mark before it writes anything (and
    on any other tab's write), forgets what it kept and shows the message; nothing is written back.
    The next good open of that link clears the mark. Taking over a link made again marks the old
    one, so its open tabs stop too; its saves refused there with *"This link doesn't work…"* are sent
    normally on the new link.
26. **A save on its way in another tab** is left to that tab until it would have given up (2
    minutes from when it was made), so it is never sent twice at once. The same wait applies to a
    save that was on its way when the app closed and is opened again within those 2 minutes.
27. A refusal (and the count of *"Something went wrong"*) in one tab counts in the others, and so
    does *"not sent"* for a save this tab only knew as on its way there. Each *"which landed"* ask is
    tagged: a late answer to one given up on never ends a newer one. Saves made on the kept list
    count in the red banner as *"not sent yet"* once the opening has failed.
28. **Left as they are** (owner's reviewers agreed): the list of sent saves is kept a day; phone
    storage shared by tabs is not written atomically (the merges above make up for it); one Back on
    the list may do nothing after the page is opened again with screens open; a save kept by the
    version before as *"no signal"* that in fact landed more than 6 hours earlier may write a
    second Update row (no Rs.); a resend counts as work on the day it lands.
29. **Page size**: style blocks are served tighter (`servedCss_`: no spaces around `{ } ; ,` and
    after a declaration's `:`; a block with a quoted string holding one of those, or a scriptlet,
    is left alone). A browser check compares every element's computed style on each page served
    both ways: identical. (Only pages served through `servedHtml_`: the salesman's and the admin's;
    Links and Page are served as they are.)

Fix round 3 (2026-12-04):
30. **"Already saved" on an identical resend says nothing**: the follow-up day is worked out as the
    server did on the day the save landed (a late exact day saved as today); the note is compared
    without the *"Phone added …"* the server adds (with or without a note before it) and without
    *"Admin: "* only at the start of an admin row (a salesman's own note may begin with it). Also
    compared now: the Lost reason, and the new contact person against the save's `contact` row
    (changed or dropped: he is told).
31. **One time base** for a save's waits: the hands-off for a save another tab had on its way (2
    minutes from when it was made) and the waits after *"Something went wrong"* are kept and
    compared in Google's time, only once Google's data has come; a phone clock hours slow or fast
    never holds a save back (checked 3 hours either way, salesman and admin).
32. **A tab that missed the dead-link mark** learns of it at its next write and stops there: his
    data stays in the page (hidden), so what was running ends quietly instead of failing.
33. **Two working links** of the same salesman on one phone (the admin made a second without
    cancelling the first): `repLoad` names the scrambles of his working links (never a code), and a
    link's first open takes over and stops only a link of his that Google no longer names. A page
    from before (no names) behaves as before: any other link of his.

Fix round 4 (2026-12-04):
34. **A dead tab stays dead**: once a tab has found its link no longer works, no screen, question,
    step of the phone's Back, save or late answer brings anything back: only *"This link doesn't
    work…"* shows. What he typed while the link still worked is a draft, taken over by his new link.
    Fix round 5: an open Snooze sheet or question and a toast close with it; a tap on them does
    nothing.
35. **The opening's answer arriving after the mark** is ignored: the mark stays and his list is not
    written back under the dead link.
36. **"Already saved"** compares the follow-up day only when his form changed it (or the page sent
    no list of changed parts): a day left as it was may have been moved by the admin meanwhile.

## Out of scope
Note phrases (S15-6: no); area clean-up and a house-number hint (S15-12: leave); "45k" / "lac" in
the Rs. box, the two-phone clash message, renaming Hot Pipeline, area buttons on Today's Chase
(S15-14, S15-15: no); Share my day, WhatsApp ready message, payment reminders (S15-16: no);
+ New order from the admin's screen; correcting a repeat order in the app (the owner fixes the
sheet); a holiday list. The speed pass itself (spec 013, next).

## Open questions
_None._ Answers: [open questions](../product/open-questions.md) S15-1 … S15-21.
