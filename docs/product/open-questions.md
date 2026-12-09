# Open questions

Things the owner needs to decide or supply. Agents: **add questions here instead of guessing**,
and move answered ones to *Answered* with the answer and date. If an answer changes a spec, ADR or
the data model, update those too. Ask them one at a time with tappable options (recommended option
first); [`docs/plans/handoff.md`](../plans/handoff.md) lists what is waiting on the owner.

## Open

| # | Question | Note |
| --- | --- | --- |
| — | Nothing open. | |

## Answered

Owner interview, 2026-11-04:

| # | Question | Answer |
| --- | --- | --- |
| Q1 | Sites or dealers? | **Both: sites now, dealers later.** v1 is built around sites. A dealer can be saved as a party, but repeat orders come later. |
| Q2 | Payment recovery (ugrahi)? | **Later phase.** |
| Q3 | Product detail? | **Category level.** Owner will supply the categories. |
| Q4 | Areas? | **Owner's list per region, and a salesman can add a new area.** |
| Q5 | Going-cold threshold? | **7 days** (Sample / Trial and Rate Quoted only). |
| Q6 | Follow-up buttons? | **Tomorrow / 3 days / 1 week / Pick date.** |
| Q7 | Quote details? | **Rs. value + Cash/Credit tap.** No volume. |
| Q8 | Lost reasons? | **Price Too High, Credit Terms, Competitor Approved, Site Delayed, Other (with note).** |
| Q9 | Shared sites? | **No territories:** several salesmen can work the same area. But **each salesman sees only his own sites and activity** (ADR-0004). |
| Q9d | Two salesmen, same contact? | **Warn the salesman** ("Someone in the team already works with this contact"), with no name or details shown. He can still save. |
| Q10 | Language? | **Simple English** labels. Notes in any language. |
| Q11 | Owner view? | **Owner screen from day one**, with all four sections: pipeline by salesman/region, who worked today, overdue + going cold, won/lost + lost reasons. |
| Q12 | Targets? | Monthly targets already live in the **"Mitchell Sales Meta-Data"** sheet. |
| Q12a | Who gets the app? | **All 8:** RIA, AUR, WAK, SH, SJ, SM, UAK, IB. **MUB has left.** *(Updated in session 2: UAK left too, so 7. See A3b.)* |
| Q12b | Regions = cities? | **No, regions cover more than one city.** The app uses region (North / Center / South). |
| Q12c | What does a salesman see of his target? | **Target only**, no achieved figure. |
| Q13 | Where does app data live? | **New "Sales Diary" sheet.** App reads salesmen and targets from Meta-Data (ADR-0005). |
| Q14 | Day-one data? | **Start empty**; salesmen add sites as they go. |
| Q15 | Rollout? | **All at once** (now 7 salesmen, see A3b). |
| (ADR-0002) | Link security | **Approved:** long random codes, owner can cancel and reissue. |
| (ADR-0003) | Code tooling | **Approved:** clasp, plain JS with type checks, local tests. |

Owner, session 2 (2026-11-04):

| # | Question | Answer |
| --- | --- | --- |
| A1 | Product categories? | **11 categories**, from the owner's sales list. Shown in this order (largest sales first): Tile Adhesives · Waterproofing Job · Floor Hardeners · Bonding Agents & Sealants · Waterproofing Products · Tile Grouts · Structural Grouts · Restoration & Repair Products · Admixtures · Surface Protection · Mortars, Plasters & Putties. Stored in the `Lists` tab, so the owner can rename or reorder them. |
| A2 | Starting area list? | **None.** Salesmen add areas themselves as they go. |
| A3 | SJ / SM targets? | **MUB's targets split 50/50 between SJ and SM from Aug 2026.** MUB keeps Jul 2026 only. The agent made the edit in `Rep-Targets` with the owner's explicit OK. |
| A3b | UAK? | **UAK has left too.** All UAK target months (Jul 2026–Jun 2027) moved to IB; the agent made the edit with the owner's OK. The team is now **7 salesmen**: RIA, AUR, WAK (North), SH, SJ, SM (Center), IB (South). |
| A3c | RIA? (2026-12-04) | **RIA has left; Asif Raza (`AR`) replaces him in North.** RIA had 0 sites and 0 `Activity` rows, so nothing to hand over. The owner rebalanced North's targets himself (RIA's could not go straight to AR, who is new): RIA keeps his Jul–Nov 2026 rows, AR has rows from Dec 2026 (Dec = 0, shown as no target). He removed RIA from `Rep_Mapping`, added AR, cancelled RIA's link and made AR's. Team: **AR, AUR, WAK (North), SH, SJ, SM (Center), IB (South)**. |
| A4 | IB's target? | **IB takes UAK's targets** (see A3b). |
| A5 | Remove MUB from `Rep_Mapping`? | **Yes, MUB and UAK both removed.** The agent deleted the two rows with the owner's OK. |
| A6 | "UNASSIGNED" region in `Targets`? | **House / office sales** (not tied to a salesman). Shown on the **owner screen only**, never to salesmen. |
| A7 | Owner screen: target next to Won Rs.? | **Yes**, labelled "logged, not invoiced". Salesmen still see only their target. |
| A8 | How does the owner open his screen? | **A private owner link**, the same kind as the salesmen's (ADR-0006). Owner accepted the risk that a leaked owner link exposes everything until he cancels it. |
| A9 | Salesman leaves? | **Owner edits `rep` in the Sales Diary `Sites` tab.** No button. |
| A10 | Duplicate areas ("DHA" vs "D.H.A")? | **The app suggests close existing areas while a salesman types a new one** ("Did you mean DHA?"). Anything that slips through, the owner tidies in the sheet. |
| S1-1 | Which Google account owns the app and Sales Diary sheet? (spec 001) | **The owner's own account**, the one that owns Meta-Data. |
| S1-2 | Where is clasp logged in? (spec 001) | **In the agent's cloud session, when needed**, with `clasp logout` at the end of each session. *Superseded 2026-11-11: the login is restored automatically from the owner's private `tony-ngo` repo at each session start and kept; the agent pushes and deploys on `main` without asking each time (owner's standing OK).* |
| S1-3 | One menu item or two? (spec 001 review) | **One: "Check setup"**: creates missing tabs, then shows salesmen, this month's targets and anything to fix. |
| S1-4 | Meta-Data ID: pasted by owner, or in the code? (spec 001 review) | **In the code** (ADR-0007, supersedes that bullet of ADR-0005). |
| S1-5 | Compare region totals with salesmen's targets? (spec 001 review) | **No.** |
| S1-6 | Rows in Rep-Targets for people who have left? (spec 001 review) | **Ignored silently.** A typo still shows, because that salesman then has "no target". |

Owner, session 3 (2026-11-04):

| # | Question | Answer |
| --- | --- | --- |
| S3-1 | Two docs (spec 001's example pop-up, one data-model line) quoted real November 2026 targets. Swap them for made-up amounts, or leave them? | **Swap for made-up amounts.** Done the same day, including the amount used as the parsing example (now `12,345,000`). Older versions in git history still hold them; no history rewrite unless the owner asks. |
| P2-1 | Spec 002: after making a salesman's link, can the owner see it again later? | **Always viewable** in the Links window and the `Links` tab, so he can resend it. He accepted that anyone who sees that tab can copy a working link. (Agent had recommended showing it once.) |
| P2-2 | Spec 002: where does the owner make and cancel links? | **In the Sales Diary sheet on a computer for now** (Sales Diary → Links); on his phone owner screen from phase 7. |
| P3-1 | Spec 003: must a new site have a contact phone? | **Optional, but salesmen must not keep numbers to themselves.** Leads and numbers belong in the system, so they stay when a salesman leaves and the company can still reach the account. |
| P3-2 | Spec 003: pick a follow-up date when adding a site? | **Yes, Tomorrow pre-picked** (3 days / 1 week / Pick date also offered). |
| P3-3 | Spec 003: Save with no signal? | **Keep what he typed on the phone; he taps Save again.** No automatic sending later. |
| P3-4 | Spec 003: how to stop number hoarding while the phone is optional? | **All three:** a second tap to save without a number; no Sample / Trial, Rate Quoted or Won without a number (phase 4); the owner sees how many sites each salesman has with no number. |
| P4-1 | Spec 004: what is the Rs. value at Rate Quoted / Won? | **The total quote / order value** in Rs. (so Won Rs. can be added up against targets). Per-bag rates go in the note. |
| P4-2 | Spec 004: is the Rs. value required? | **Yes, at both Rate Quoted and Won (Order)**, with a Cash / Credit tap. |
| P4-3 | Spec 004: follow-up date after Won or Lost? | **Neither:** Won and Lost sites have no follow-up and leave Today's Chase. |
| P4-4 | Spec 004: can a salesman move a site backwards or reopen Won / Lost? | **Yes, any stage.** Every change is kept in the history. |
| P4b-1 | Phase 4 test: adding a site then reopening it to set the stage is two jobs. | **Capture the lead and its stage together** in + New Site. |
| P4b-2 | Saves take 4–5 seconds. Show as done at once and finish in the background? | **Yes, instant.** Failures shown on the card ("Not saved. Tap to try again."); nothing sent later when the app is closed. |
| P4b-3 | Keep the salesmen list (Rep_Mapping) in memory instead of opening Meta-Data every save? | **Yes, longer:** the list seldom changes; add a **refresh button in the sheet menu**. (Agent: 24 hours + Sales Diary → Refresh salesmen + Check setup.) |

Owner, session 4 (2026-11-04):

| # | Question | Answer |
| --- | --- | --- |
| P5-1 | Spec 006: Hot Pipeline order? | **Biggest Rs. first.** Rate Quoted sites by value, largest first; then sites with no value shown (Sample / Trial), soonest follow-up first. |
| P5-2 | Spec 006: a total Rs. ("Rs. 4,500,000 quoted") at the top of Hot Pipeline? | **No.** Salesmen see their target only (as Q12c). |

Owner, session 4 (phase 6):

| # | Question | Answer |
| --- | --- | --- |
| P6-1 | Spec 007: how does Snooze work? | **Tap Snooze, then pick Tomorrow / 3 days / 1 week** (two taps). No Pick date. |
| P6-2 | Spec 007: what resets "going cold" (7 days)? | **Only a real Update** (from the Update screen: stage, note, value, follow-up). **Snooze does not; Edit details does not.** |
| P6-3 | Spec 007: what does the WhatsApp button open? | **An empty chat** with the contact (no pre-filled text). |
| P6-4 | Spec 007: are Call / WhatsApp taps written in the history? | **No**, not logged. |
| P6-5 | Spec 007: a salesman could snooze the same site again and again. Any limit? | **No limit.** Every snooze is kept in `Activity`; the owner screen (phase 7) may show it. (Agent's recommendation.) |

Owner, session 4 (phase 7):

| # | Question | Answer |
| --- | --- | --- |
| P7-1 | Spec 008: in which month does a win count? | **The month it was marked Won** (quoted in October, won on 3 November: November). |
| P7-2 | Spec 008: what counts as "worked today"? | **Any save at all**: a new site, an Update, a Snooze, Edit details. (Agent had recommended only new sites and Updates.) |
| P7-3 | Spec 008: can the owner change sites from his screen, or only look? | **He can update sites too** (stage, follow-up etc.), and the history must show it was him. (Agent had recommended look-only.) This widens the risk accepted in A8: a leaked owner link could also change data until he cancels it; ADR-0010, **Accepted**. |
| P7-4 | Spec 008: how does the salesman see a note the owner wrote? | **"Admin: …"** in front of the note (the agent's recommendation, with the word Admin). |
| P7-5 | Spec 008: does the owner's Update reset going cold? | **No.** Only the salesman's own Update writes `worked_at`. |
| P7-6 | Spec 008: make / cancel links from the phone in phase 7 (P2-2)? | **No.** Links stay in Sales Diary → Links on a computer; in an emergency he unticks `active` in the Sheets app. |
| P7-7 | (Owner's instruction with the approval) | **Say "Admin" / "Administrator" everywhere a person sees it**, not "owner": the admin screen, the salesman's card ("Admin: …"), the `Activity` value for his changes (`admin`), the Links window, Check setup and menu texts. "Owner" stays only as a docs word. The `Links.role` value `owner` is kept (live data). |

Owner, session 5 (2026-11-05): weekly and monthly summaries ([spec 009](../specs/009-summaries.md))

| # | Question | Answer |
| --- | --- | --- |
| S9-1 | The phase 7 TEST rows? | **Keep them until the summaries are tested live**, then delete with his OK. |
| S9-2 | Order of work? | **Summaries, then the speed pass, then launch** (agent's recommendation). |
| S9-3 | How does a salesman use his summary at the Friday meeting? | **On screen, plus one tap to share it as a WhatsApp message** (agent added a Copy button as a fallback). |
| S9-4 | Which days is a week? | **Saturday to Friday**: the week ends on meeting day and includes everything logged up to the tap. |
| S9-5 | Which summary buttons? | **This week · Last week · This month · Last month** (a monthly review held on the 2nd needs Last month). |
| S9-6 | Rs. in a salesman's own summary (Q12c, P5-2 said target only)? | **Rs. won and quoted; the month view also shows won against his target with %, "logged, not invoiced".** Only inside his summary: his main page stays target-only. |
| S9-7 | What goes in a summary? | **All four:** headline numbers; named sites (won, quotes given, lost with reason); coming up (hot sites, follow-ups due); late and going cold. |
| S9-8 | The admin's summaries? | **All four:** team and region totals (month against targets, plus house / office); salesmen side by side; tap a salesman for his own summary; team lost reasons. |
| S9-9 | Show "logged something on X days"? | **On the admin's view only**, never on the salesman's own summary. |
| S9-10 | Where does the button go? | **A Summary button at the top of both pages**; the existing tabs stay as they are. |
| S9-11 | Save summaries in the sheet? | **No.** Nothing new saved; the history can always rebuild a summary, and the WhatsApp message is the written copy. |
| S9-12 | What counts as "sites worked"? | **Sites he added or saved an Update on**, each once; snoozes and Edit details don't count (as going cold, P6-2). |

Owner, session 5, after the adversarial review of spec 009 (2026-11-05):

| # | Question | Answer |
| --- | --- | --- |
| S9-13 | A revised price on a site already at Rate Quoted: another "quote given"? (The history saves the Rs. on every Update at that stage, changed or not.) | **Not counted.** A quote counts when a site moves to Rate Quoted. **From this version on, an Update row saves Rs. only when the price changed**, so re-quotes can be counted later. The admin's Today feed then shows Rs. on an Update only when it changed. |
| S9-14 | Wins and losses in a past week / month (a site won 29 Oct, lost 3 Nov)? | **As the period ended:** a finished week or month never changes after it's shared (won in October, lost in November). This week / This month stay exactly as the Team tab counts them (P7-1). |
| S9-15 | "Coming up" and "Late & going cold" (always today's state) in a shared Last week / Last month message? | **Left out of past messages.** On screen they show under every button, headed "Now, 5 Nov". |
| S9-16 | Spec 009: a Won or Lost site moved back to Rate Quoted: a new "quote given"? | **Yes, it counts as a new quote given** (owner, 2026-11-05). |

Owner, session 5: summary layout ([spec 010](../specs/010-summary-tables.md), 2026-11-05)

| # | Question | Answer |
| --- | --- | --- |
| S10-1 | The summary screens (he disliked the text-with-dots layout; a mockup after research)? | **Mockups A and B as shown:** six number tiles, a target bar, two-column tables (salesman); one team table with region subtotals and a Team row (admin). |
| S10-2 | WhatsApp message style? | **Numbers lined up in a monospace block**, names as a list; checked on his phone, fall back to bold labels if it doesn't line up. |
| S10-3 | Make room on the salesman's page (at its size limit)? | **Strip comments first**: removed when the page is sent to phones (first step of the speed pass). |
| S10-4 | Rs. in the team table and team WhatsApp table? | **Millions everywhere** (*2.45M*). The salesman's own tiles and tables keep full figures. |

Owner, session 6: review meeting, Plan tab, logo, contacts ([spec 011](../specs/011-review-meeting-and-contacts.md), 2026-11-11)

| # | Question | Answer |
| --- | --- | --- |
| S11-1 | How will he run the weekly sales review? | **Screen share on a call** (salesmen in different cities): the summaries get a wide layout for a laptop, and every number can be tapped to show its sites. |
| S11-2 | Step from salesman to salesman in the meeting? | **Yes: ‹ Prev / Next ›** in a salesman's summary (agent's recommendation). |
| S11-3 | Where does "what's planned today" go on the admin screen? | **A separate Plan tab** (Today keeps showing the saves). Agent had recommended putting it on Today. |
| S11-4 | What does the Plan tab hold? | **Today and Tomorrow, one line per salesman** (due · late · done), tap for his list with ✓ on the done ones (agent's recommendation). |
| S11-5 | Logo look? | **Mockup B: logo strip + Mitchell teal** buttons and tabs, thin orange line; warning colours unchanged (agent's recommendation). |
| S11-6 | Recording a new contact person at a site? | **"+ New contact person"** (in Update): the new person becomes the main contact; old ones kept under "Earlier contacts" (Call / WhatsApp / Make main), searchable and in the duplicate check (agent's recommendation). |
| S11-7 | Restore the two contacts overwritten in week 1 from the history? | **No, leave them.** |
| S11-8 | Ship in two drops or one? | **All in one go** (agent had recommended two drops). |

Owner, session 7: daily region message ([spec 012](../specs/012-daily-region-message.md), 2026-11-12)

| # | Question | Answer |
| --- | --- | --- |
| S12-1 | What should the daily region message (pasted into the region's WhatsApp group) mainly show? | **Yesterday only for now** (agent had recommended yesterday + today's plan). **Never the word "saves": say "activity".** |
| S12-2 | How much detail, given salesmen of the region will read each other's day (ADR-0004)? | **Site names and what happened; Rs. on wins only.** No quote Rs., notes or contacts (agent's recommendation; ADR-0012). |
| S12-3 | Which day? | **The last working day** (Sunday skipped: Monday shows Saturday), with **‹ › arrows** to step to other days (agent's recommendation). |
| S12-4 | How is each salesman's list built? | **Grouped by what happened** (`Won: …`, `New: …`), site names joined (agent had recommended one line per site). |
| S12-5 | Which groups? | **Won (Rs.) · Lost (reason) · Quoted · Sample given · New · Followed up.** Snoozes, typo fixes and contact changes left out; the count = different sites worked (agent's recommendation). |
| S12-6 | Where is it opened? | **A "Daily message" button on the Today tab** (agent's recommendation). |
| S12-7 | Around the salesmen's blocks? | **A region total line at the top; no closing line** (agent had recommended both). |
| S12-8 | Order of salesmen? | **Fixed (`Rep_Mapping`) order every day**, "no activity" in place (agent's recommendation). |
| S12-9 | (At build) A site added and updated the same day was named under New **and** Followed up. | **Once, under New**: Followed up lists only sites not named in Won, Lost, Quoted, Sample given or New (agent's recommendation). |
| S12-10 | (At build) The admin corrects a won Rs. the same day (a salesman typed 85 for 85,000): which amount goes in the message? | **The corrected amount.** His correction is never shown as anyone's activity; it only fixes the Won Rs. (agent's recommendation; matches the summaries). |

Owner, session 8: quotes from the diary ([spec 014](../specs/014-quotes-from-the-diary.md), 2026-11-16).
Amounts and limits for the checks are kept in the private quotations repo, not here.

| # | Question | Answer |
| --- | --- | --- |
| S14-1 | Who gives the final OK before a salesman's quote is issued? | **The agent checks every quote; clean ones issue by themselves; unusual ones wait for the Admin** (agent had recommended sending unusual ones back to the salesman). |
| S14-2 | Does the QuickBooks product list hold prices? | **Names only, no prices**: the salesman types every rate (agent had recommended list prices with a floor). |
| S14-3 | What counts as unusual? | **A rate well off our last quote for that product, and a big total** (agent's recommendation). Not: first-time products, each salesman's first quote. |
| S14-4 | Big total from what amount? | **Set by the owner** (kept in the quotations repo; agent's recommendation). |
| S14-5 | Where does the Admin see and approve held quotes? | **A "Quotes waiting" list on the Admin screen**, with the draft PDF, the reason, Approve / Send back (agent's recommendation). |
| S14-6 | How does the PDF reach the salesman? | **Download only, no public link** (agent had recommended Open PDF + a WhatsApp link). Download inside Google's frame must be proven on a phone first. |
| S14-7 | Who signs a salesman's quote? | **The salesman himself**: name, designation, mobile (agent's recommendation). |
| S14-8 | Extra choices on the form? | **"With GST" switch and a freight line** only (agent's recommendation). |
| S14-9 | Customer details? | **Pre-filled from the card, editable for this quote only**; the card doesn't change (agent's recommendation). |
| S14-10 | Units? | One short unit list (agent had recommended per-product units). *Changed by S14-18.* |
| S14-11 | Update the site when a quote is issued? | **Yes: move to Rate Quoted with the quote total** and a history line (agent's recommendation). |
| S14-12 | How fast? | **Under 10 minutes is fine**: use the Claude routine (agent's recommendation; ADR-0013). |
| S14-13 | Cash / Credit? | **A Cash / Credit pick on the form; Credit quotes always wait for the Admin** (agent had recommended always 100% advance). |
| S14-14 | What does a Credit quote print? | **"Payment: As per agreed credit terms."** (agent had recommended the Admin types it when approving). |
| S14-15 | Changing an issued quote? | **A Revise button**: -R1, -R2 under the same checks (agent's recommendation). |
| S14-16 | Rollout? | **Everyone at once** (agent had recommended one pilot salesman for a week). |
| S14-17 | Product list? | **The QuickBooks items actually sold since July 2025**, duplicates removed: **53 products**. Left out: lines with no item (discounts, adjustments, one-off jobs), empty bags; `MITCH SEAL (KG)` is the same product as `MITCHSEAL (KG)`, which stays. |
| S14-18 | (With the QuickBooks data) Units again? | **Pre-filled from how QuickBooks invoices each product; he can change it** (agent's recommendation). |
| S14-19 | Who gets Make quote? | **AUR, WAK, SH, SJ, SM, IB. RIA does not.** *(2026-12-04: RIA left; owner: **AR, his replacement, gets it too**, so all 7: AR, AUR, WAK, SH, SJ, SM, IB.)* |
| S14-20 | (With the QuickBooks data) Compare a rate with invoice prices? | **No: past quotes only**, as agreed (agent had recommended the usual invoice price). |
| S14-21 | Which product name prints? | **What the salesman picks**: the QuickBooks item name, exactly (owner: "the customer sees what the salesman picks"; agent's choice, as the item name always exists and keeps pack sizes). |

Owner interview after the DSS usability test, 2026-12-04 (spec 015; owner: "fix everything this
release, but interview me about each fix"):
| # | Question | Answer |
| --- | --- | --- |
| S15-1 | Saves made without signal never resend (P3-3: no automatic sending)? | **Resend by themselves** (signal back, app opened) **plus a red "N not sent yet" banner** (agent's recommendation; replaces P3-3; ADR-0014). |
| S15-2 | The phone's Back button closes the app? | **Back = one screen back**; only the main list leaves the app (agent's recommendation). |
| S15-3 | Blank white screen while opening on weak signal? | **Logo + "Opening your diary…" at once, then his last list from the phone, greyed "Updating…"**, plus the speed pass (agent's recommendation; ADR-0014). |
| S15-4 | A visit on a site due today keeps "Keep today" and stays on Today's Chase? | **No pre-pick when due today: he must pick the next date** (agent's recommendation). |
| S15-5 | One-tap logging? | **"✓ Met" (+3 days) and "No answer" (tomorrow) on Today's Chase cards; both count as work** (agent's recommendation). |
| S15-6 | Tap-in note phrases (Roman Urdu)? | **No** (agent had recommended an editable list). |
| S15-7 | Notes cut at 200 letters in a one-line box? | **Growing box, counter near the end, 500 letters** (agent's recommendation). |
| S15-8 | Site history? | **A History button, last 10 rows, fetched on tap** (agent's recommendation; ADR-0015). |
| S15-9 | History of a handed-over site? | **The site's full history, with who did it** (agent's recommendation; ADR-0015 narrows ADR-0004). |
| S15-10 | Repeat orders overwrite the first? | **"+ New order" on won sites, each counted on its own day** (agent's recommendation; ADR-0016). |
| S15-11 | A second site with his own number saves on the first tap? | **"Open <site>" button + one "Add a second site anyway?" question** (agent's recommendation). |
| S15-12 | Long New Site form, wall of area buttons? | **His 6 most-used areas + a search box, full list A–Z on tap; Stage and Follow-up moved up** (agent's recommendation). Area clean-up and a house-number hint: **leave it** (agent had recommended a clean-up list). |
| S15-13 | A revised quote shows two amounts (S9-13)? | **Still one quote, at the latest price** (agent's recommendation). |
| S15-14 | Small fixes? | **Yes:** weekday on dates + Sunday hint on Pick date; Clear form on New Site. **No:** "45k" / "lac" in the Rs. box; the two-phone clash message. |
| S15-15 | Lists? | **Yes:** All My Parties open first by last worked, Closed at the bottom; lost reason on Lost cards. **No:** renaming Hot Pipeline; area buttons on Today's Chase. |
| S15-16 | Bigger ideas? | **Only his scoreboard: won vs target bar + "Logged N days in a row" on his main page** (reverses Q12c / S9-6 and S9-9 for his own numbers). **No:** Share my day, WhatsApp ready message, payment reminders. |
| S15-17 | The salesman's page size cap (84,000 bytes, ~1.5 KB left)? | **Raise to 100,000, then the speed pass** (agent's recommendation). |
| S15-18 | (After the cold review) Showing the logo and kept list early means the page must come without data and fetch it after: fresh list ~1–2 s later than today, first open on a new phone slower. OK? | **Yes: light page first + kept list** (agent's recommendation; ADR-0014). |
| S15-19 | (After the cold review) A quick follow-up landing on Sunday? | **Move to Monday everywhere**: Tomorrow, 3 days, 1 week, Snooze, Met, No answer; Pick date asks "Sunday is the day off. Pick it anyway?" (agent's recommendation). |
| S15-20 | (After the cold review) Does "No answer" replace the card's last note? | **No: keep the real last note**, with "Tried <day> · no answer" under it (agent's recommendation). |
| S15-21 | (After the cold review) What counts in the streak; holidays? | **Real work only** (not snoozes); label "Worked N days in a row"; Sundays and days when nobody in the team worked are skipped, so holidays don't break it (agent's recommendation). |
| S15-22 | (After the build) A save that reaches Google after its follow-up day (no signal for a day or two): refuse it, or save it? | **Save it with today as the follow-up** (a Sunday: Monday), up to 14 days late; 15+ days late is still refused; Snooze unchanged (agent's recommendation). Live since version 16. |
| S16-1 | A new look for every page, following `DESIGN.md` (owner's request, 2026-12-07)? | **Yes, as in the before / after screenshots** (ink main colour, one green accent, numbered form fields, amber edge for going cold; logo and status colours kept). Size pins may go ~3 KB over ("it's OK"). Live as version 17. |

Owner interview after the month-one adversarial audit, 2026-12-09 ([spec 017](../specs/017-sales-diary-v2.md),
[audit report](../reports/2026-12-09-month-one-adversarial-audit.md)):

| # | Question | Answer |
| --- | --- | --- |
| S17-1 | Platform foundation (Apps Script iframe & 100 KB cap vs. standalone PWA / Firebase)? | **Stay 100% inside Google Apps Script + Google Sheets** — add a local build/minifier (`esbuild`) and rewrite backend bottlenecks (eliminate full-`Activity` scans on saves, batch cell writes, merge open round-trips) to squeeze maximum speed and UX out of Apps Script (agent had recommended Firebase PWA). |
| S17-2 | Repeat customers & orders (32 duplicate Won rows from 14 repeat phones)? | **Split the data model into two linked tabs: `Parties` (Contractors, Dealers, Consultants, Project Owners) on top, with multiple `Sites` and `Orders` nested underneath** (agent had recommended keeping one `Sites` sheet with auto-match). |
| S17-3 | Salesman logging speed & empty date-push gaming (162 empty updates, 23 zombie sites, 7.7% notes)? | **Pure offline Outcome-first 2-tap logging + anti-gaming (no AI):** big outcome chips + 1-tap context tags, honest Snooze-vs-Work rules (date-only pushes log as `snooze`, never "Sites worked"), and a 3+ push Zombie prompt (*"Still alive or mark Lost?"*) — zero external AI APIs or keys (agent had recommended adding optional Gemini Quick Dump). |
| S17-4 | Daily field planner & route mode (Area filter / "Plan Today" shortlist on Chase)? | **No route planning:** keep `Today's Chase` strictly **Overdue + Due Today** only (agent had recommended a "My Day" route planner). |
| S17-5 | Admin Command Center & Weekly/Monthly Reviews (0 Admin updates, no Search, no History)? | **Both Search/History/Edit + Red-Flag Radar AND Laptop-first Review Powerhouse:** global Search & Filters, full Site & Party History + Edit Details, Red-Flag hygiene alerts, and rich desktop Review Mode (`≥ 900px`: funnel, product mix, lost reasons, side-by-side scorecards, inline timeline drawer). Keep Reassign & Links in Google Sheets; skip Admin Nudges (agent had recommended adding Admin Nudges & mobile Reassign). |
| S17-6 | Commercial power-ups (Ugrahi / credit recovery, `< Rs. 5,000` sanity nag, Actual Invoiced vs. Logged, Quotes)? | **None of those:** no Ugrahi / credit recovery, no `< Rs. 5,000` Rs. sanity guardrail, no Actual Invoiced vs. Logged comparison; keep `Cash / Credit` tap on Quotes/Orders and keep Spec 014 (Quotes) separate / on hold (agent had recommended lightweight Ugrahi + sanity guardrail + Invoiced comparison). |
| S17-7 | Salesman layout & live migration of the 271 existing sites? | **4 tabs (`Today's Chase` · `Pipeline` · `Parties` · `Orders`) + Party Profile + in-place migration** on the same sheet and deployment URL, so order-heavy reps see all orders chronologically and all 7 links keep working with full history (agent had recommended 3 tabs without a dedicated Orders tab). |
| S17-8 | (M5 Product Mix) An order tagged with several product categories? | **Full order Rs. and count under each tagged category**, with the footnote "Orders with several products show under each" (agent's recommendation, 2026-12-09 session 13). |
| S17-9 | (Session 13 review) Migration: merging repeat customers typed with phone typos (e.g. one contractor under 3 numbers 1–2 digits apart)? | **Same salesman + same name (ignoring sb / shb / sahab, dots, apostrophes, case) + numbers that differ in at most 2 digits → one Party**; the other numbers become earlier contacts; everything else groups by exact number only; the dry-run lists every merge before it runs (agent's recommendation). |
| S17-10 | (Session 13 review) Who can fix or cancel a wrong order (e.g. Rs. 2,800,000 typed for 280,000)? | **The salesman can fix or cancel his own orders any time**; every fix / cancel goes into the history with who and when; the Admin can too (agent had recommended salesman 2 days, Admin any time). A fixed old order changes that month's totals. |
| S17-11 | (Session 13 review) Handing customers over (a salesman leaves / territory change) once there are Parties? | **Sheet menu → Hand over customers…**: pick From and To salesman (all his customers or chosen parties); the parties and all their sites move together; past orders stay credited to whoever won them (agent's recommendation). |
| S17-12 | (Session 13 review) What date does an order get (salesmen log in bursts, often the next morning)? | **Today by default, one tap for Yesterday, or pick a day up to 7 days back; never a future date.** The history shows the order day and when it was typed (agent's recommendation). |
| S17-13 | (Fix round 2) Does "No answer" reset the 3-push zombie count? | **Work, not progress (owner, 2026-12-09, the recommended option):** No answer still counts as a day worked (`worked_at`, sites worked on his scoreboard) but does NOT reset `push_count`: it adds 1, like a push. So 3 in a row with no real progress gets the "Still alive?" question. One switch: `NO_ANSWER_RESETS_PUSHES` (`src/outcome.js`, sent to the page as `rules.noAnswerResets`). |
