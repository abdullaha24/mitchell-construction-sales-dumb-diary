# 015: An easier diary (fixes from the DSS test)

- **Status:** Draft
- **Owner approval:** _pending_. Every item below was approved one by one in the owner interview of
  2026-12-04 (S15-1 … S15-17); this spec needs his OK as a whole before any code.
- **Related:** the DSS usability test (2026-12-04, a tester agent using the live app as test
  salesman `DSS`, Center); specs 003–007, 009, 011, 012; ADR-0004, ADR-0009; new ADR-0014
  (saves resend themselves, last list kept on the phone), ADR-0015 (site history for the site's
  salesman), ADR-0016 (repeat orders). Spec 013 (speed pass) follows this one.

## Why
A tester used the live app for 30 minutes as a salesman on a cheap phone with a weak signal. The
app is solid (instant saves, strong search, no double saves), but everyday jobs cost too many taps,
saves made without signal quietly never arrive, the Back button throws him out, the first open is a
blank white screen, and a site forgets its own past. The owner wants all approved fixes in one
release, so the diary is something a salesman wants to open, and the owner's numbers are right.

## What the salesman sees and does

### 1. Saves that never get lost (S15-1; ADR-0014)
- A save that failed **for lack of signal** is **sent again by itself**: when the phone gets signal
  back, each time the app opens, and every 60 seconds while any are waiting. Saves go one at a time,
  oldest first, exactly as now (the queue, `saveId`, `repSaveStatus`).
- A save the **server refused** (e.g. "this site was changed a moment ago", a rule he broke) is
  **never** resent by itself: it stays orange with its reason, as today.
- While anything is waiting or failed, a **red banner** shows at the top of every tab:
  *"2 not sent yet. They'll go when you have signal."* (1: *"1 not sent yet…"*). Tapping it shows
  the list (All My Parties filtered to those sites). It disappears when all are sent. A refused save
  makes the banner say *"1 not saved. Tap to fix."*
- The card's tags stay: *Saving…* / *Still sending…* / orange *Not saved. Tap to try again.*

### 2. The phone's Back button (S15-2)
- Back goes back **one screen**: Update / Edit details / New Site → the list he came from; a
  summary's site list → that summary; Summary → his list; the Snooze sheet closes. On his main list,
  Back leaves the app as now.
- What he typed stays as a draft (as now), so Back never loses anything.
- Built on Apps Script's own history API (`google.script.history`), since the page sits inside
  Google's frame.

### 3. Opening: never a blank screen (S15-3; ADR-0014)
- The page's first bytes draw the Mitchell logo strip and *"Opening your diary…"* before any script
  runs.
- If this phone has his list from last time, it shows **at once**, slightly greyed, with
  *"Updating…"* at the top; taps that would save wait until the fresh list lands (a tap shows
  *"One moment, updating…"*). The fresh list replaces it within the normal load time.
- The kept list is his own data only, on his own phone, under his link (as drafts are today). If
  the server says his link doesn't work, the kept list and drafts on that phone are wiped.

### 4. A visit on a site due today leaves Today's Chase (S15-4)
- On the Update screen, a site whose follow-up is **today** pre-picks **nothing** (no *Keep*).
  Save then says *"Pick when to follow up"* until he taps Tomorrow / 3 days / 1 week / Pick date.
- Unchanged: a future date pre-picks *Keep <date>*; a late site or one with no date pre-picks
  Tomorrow; Won and Lost have no follow-up.

### 5. One-tap "✓ Met" and "No answer" (S15-5)
- Every open card on **Today's Chase** gets two big buttons next to Snooze: **✓ Met** and
  **No answer**.
- **✓ Met** saves an Update with note *"Met"* and next follow-up **in 3 days**; **No answer** saves
  an Update with note *"No answer"* and next follow-up **tomorrow**. Same stage, Rs. and terms.
  One tap, no screen; a toast says *"Met · next Mon 7 Dec"*.
- Both are ordinary Updates: they count as work (sites worked, going cold reset, `worked_at`,
  `note_at`), show as *Followed up* in the daily message and in summaries, and go through the save
  queue like any save (so fix 1 covers them).
- A date that would land on Sunday moves to Monday.

### 6. Notes: see what you type, 500 letters (S15-7)
- The note box (Update, New Site, the admin's Update) grows as he types (2 to 4 lines visible).
- Limit **500** letters (was 200). From 450 a counter shows *"470 / 500"*.

### 7. Site history (S15-8, S15-9; ADR-0015)
- The Update screen gets a **History** button. One tap fetches the site's last **10** history rows,
  newest first, one line each: *"Wed 2 Dec · Rate Quoted · Rs. 42,000 Credit · rate zyada hai"*,
  *"Sat 28 Nov · Sample / Trial · sample diya"*, *"Fri 27 Nov · New site"*, *"Order Rs. 15,000
  Cash"*. Snoozes show as *"Snoozed to Tue 1 Dec"*; contact changes as their note.
- Rows by someone other than him show who: *"· by Admin"*, *"· by AUR"* (a site handed over to
  him shows its full past, S15-9).
- While it loads: *"Loading history…"*; on no signal: *"No signal. Try again."* with a button.
- **More** loads the next 10.

### 8. Repeat orders (S15-10; ADR-0016)
- On a **Won (Order)** site the Update screen shows **+ New order**: Rs. amount and Cash / Credit
  (both required), and the note box. Save logs the order; the site stays Won.
- The card then says *"2 orders · Rs. 50,000"* (all orders' total); the site's own Rs. stays the
  first order (its correction works as today).
- Each repeat order counts on **its own day** as won Rs. (see Rules).

### 9. No accidental second site (S15-11)
- When the number he types is already on one of **his own** sites, the orange line becomes a button
  **Open <site name>** (opens that site's Update; the new-site draft is kept).
- If he taps Save anyway, the app asks once, like *Save without a number?*: *"You already have this
  number on <site>. Add a second site anyway?"* · **Yes, add it** · **Open <site>**.
- The team-wide warning is unchanged (yes / no only, no names, ADR-0004).

### 10. A shorter New Site form (S15-12)
- Order: Site name · Contact · Phone · **Stage** (with Rs. / terms / reason when needed) ·
  **Next follow-up** · Area · Buyer type · Products · Note.
- **Area**: his **6 most-used areas** (by how many of his sites use them, ties A–Z) as buttons, and
  a **Search or add area** box: typing filters all of the region's areas; *Did you mean …?* stays;
  **All areas** opens the full list A–Z. Edit details gets the same picker.

### 11. Small fixes
- **Weekday on dates** (S15-14): every date the salesman sees reads *"Sat 5 Dec"* (cards, follow-up
  buttons, Keep, Snooze, history). **Pick date** on a Sunday asks *"Sunday is the day off. Pick it
  anyway?"* (Yes / Pick another).
- **Clear form** button on New Site (S15-14): empties the draft after *"Clear everything you
  typed?"*.
- **All My Parties order** (S15-15): open sites first, **most recently worked** on top
  (`worked_at`, else `created_at`); then a **Closed** heading with Won and Lost sites, most recently
  closed first. Search results keep this order.
- **Lost reason on the card** (S15-15): *"Lost · Price Too High"*.

### 12. His scoreboard (S15-16)
- Top of his main page, under his name: **"December: Rs. 120,000 of 600,000 (20%)"** with a thin
  bar, and **"Logged 6 days in a row"** (hidden when 0 or 1).
- No target this month: *"December: Rs. 120,000 won"*, no bar.
- Fetched right after his list shows (its own call), so opening is not slower; until it arrives the
  line shows his target as today.

## Rules
- **Auto-resend** only after a network failure (the reply never came: the same test the page uses
  for *"Not saved: no signal."*). Before resending, the page asks `repSaveStatus` whether it landed
  (as it does today for saves left over from last time), so nothing is saved twice.
- **"Met" / "No answer"** are `update` rows: `note` = *Met* / *No answer*, `next_followup` = the new
  date, no Rs. / terms (unchanged). They write `worked_at` and `note_at` and replace `last_note`.
- **Repeat orders:** an `Activity` row with `action` = `order`, `value_rs`, `payment_terms`, `note`.
  The site's `stage` and `value_rs` don't change. In every count (summaries, Team / This month tabs,
  daily message, scoreboard, % of target):
  - **Won Rs.** in a period = the site wins as today (spec 009 / P7-1) **plus** every `order` row
    in the period, counted for the site's current salesman (results rule, spec 009);
  - **Won** (the count) = sites won as today; repeat orders add Rs. only, and show as their own
    lines in lists: *"Askari Homes · repeat order Rs. 15,000"*;
  - an order row whose site is no longer Won (reopened) still counts: the order happened;
  - daily message: under *Won:* as *"Askari Homes Rs. 15,000 (repeat)"*, biggest first with the
    rest; the region total line's Won Rs. includes it.
  - `order` is **work** (sites worked, days logged, going cold, Plan *done*).
- **Quotes given Rs.** (S15-13; changes S9-13's Rs. part only): still one quote per site moved to
  Rate Quoted in the period; its Rs. = the **last value saved for that site inside the period**
  (the move row's, or a later same-stage `update` row with a new value in the period). Running
  periods: the same rule up to now. A revised price is still not another quote.
- **Streak** = working days in a row (Sunday skipped; today counts once he has saved something
  today, otherwise the count runs to yesterday) with at least one work row by him (`created`,
  `stage_change`, `update`, `order`). Counted at most 30 days back (*"30+ days"*).
- **Scoreboard Rs.** = his This month Won Rs. exactly as his Summary's This month shows it.
- **History** shows rows of the site from `Activity` (newest first), only when the site is his now
  (`Sites.rep`); a site that isn't his returns nothing (ADR-0004, ADR-0015).
- **Most-used areas** count his own sites only (no other salesman's data, ADR-0004).
- Times are Pakistan time; money whole Rs.; every typed text through `asText_` / `textify_`.

## Data
- `Activity`: new `action` value **`order`** (repeat order; `value_rs`, `payment_terms`, `note`
  filled; other detail columns blank). `note` up to 500 letters.
- `Sites`: **two new columns**, added to the live sheet **before** the push (old code ignores
  extra columns): `orders` (number of repeat orders, blank = 0) and `orders_rs` (their total Rs.,
  blank = 0); written only by + New order. `last_note` up to 500 letters.
- `Lists`: unchanged.
- Phone storage (ADR-0014): his last loaded list, per link, besides the drafts already kept there.
- Public functions: **`repSiteHistory(k, siteId, before)`** and **`repScoreboard(k)`** join the
  allow-list (21 → 23), each with `requireRep_(k)` inside `forSalesman_`, returning only his data.
  + New order goes through `repUpdateSite` (same queue, `saveId`, lock).
- `docs/architecture/data-model.md` updated in the same change.
- Served salesman's page cap raised **84,000 → 100,000 bytes** (S15-17); the admin's page keeps its
  own pin unless the card line in fix 8 needs a little more.

## Acceptance criteria
- [ ] No signal on Save → back online → the save lands by itself, once (checked by `saveId`); a
      refused save is never resent; the banner counts right and vanishes; works after a reload.
- [ ] Back steps one screen on every screen listed; leaves the app only from the main list; drafts
      kept.
- [ ] First paint shows logo + "Opening your diary…"; a second open shows the kept list at once,
      greyed, and no save can start until the fresh list lands; a cancelled link wipes it.
- [ ] Due-today site: no pre-pick; Save blocked with "Pick when to follow up" until a date is picked.
- [ ] ✓ Met / No answer: one tap, right dates (Sunday → Monday), count as work, show as Followed up
      in the daily message, queue like any save.
- [ ] Notes: box grows, counter from 450, 500 kept whole (server and both pages).
- [ ] History: 10 newest, More, who-did-it for others' rows, nothing for a site not his (test).
- [ ] + New order: counted on its own day in every count listed (summaries, tabs, daily message,
      scoreboard, % of target); card total right; site stage and value unchanged.
- [ ] Own duplicate: Open button, one question before a second site; team warning unchanged.
- [ ] New Site order and the area picker (6 most-used, search, All areas A–Z); Edit details too.
- [ ] Weekday dates; Sunday question on Pick date; Clear form; All My Parties order; lost reason
      on cards.
- [ ] Scoreboard: Rs. equals his Summary's This month; streak rules (Sunday skipped, today, 30+).
- [ ] Quotes given Rs. = last value inside the period (finished and running periods).
- [ ] `npm run check` and `npm run check:browser` green; new public functions in the allow-list
      with privacy tests; served page ≤ 100,000 bytes; save-queue cases in `interleave.test.js`;
      a seeded random browser check for auto-resend (as `daily-random.check.js` does).
- [ ] Live: re-tested as `DSS` by a tester agent before the test data is cleaned up.

## Out of scope
Note phrases (S15-6: no); area clean-up and a house-number hint (S15-12: leave); "45k" / "lac" in
the Rs. box, the two-phone clash message, renaming Hot Pipeline, area buttons on Today's Chase
(S15-14, S15-15: no); Share my day, WhatsApp ready message, payment reminders (S15-16: no);
+ New order from the admin's screen; correcting a repeat order in the app (the owner fixes the
sheet). The speed pass itself (spec 013, next).

## Open questions
_None._ Answers: [open questions](../product/open-questions.md) S15-1 … S15-17.
