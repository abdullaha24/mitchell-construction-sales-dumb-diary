# Specs

One spec per feature, written **before** the code. The spec is the contract between the owner
and the agent building it.

## Process
1. Copy [`_template.md`](_template.md) to `NNN-short-name.md` (next free number).
2. Fill it in with status `Draft`. Put unknowns in *Open questions*, not guesses.
3. The owner reviews and sets status `Approved`. **No feature code before this.**
4. Build it. Tick off acceptance criteria. Set status `Done` when merged.

Status values: `Draft` → `Approved` → `In progress` → `Done` (or `Dropped`).

## Index

| # | Spec | Status |
| --- | --- | --- |
| [001](001-foundations.md) | Foundations: tooling, Sales Diary sheet, reading Meta-Data | Done |
| [002](002-private-links.md) | Private links: owner makes, sends and cancels links; a link says who you are | Done |
| [003](003-my-sites.md) | My sites + add a site (numbers stay in the system, duplicate warning, areas) | Done |
| [004](004-update-site.md) | Update a site: stage, Rs. value + Cash / Credit, lost reason, follow-up, note; edit details | Done |
| [005](005-faster-saves.md) | Instant saves, faster server, stage when adding a site (phase 4b) | Done |
| [006](006-focus-tabs.md) | Focus tabs: Today's Chase, Hot Pipeline, All My Parties with search; his monthly target | Done |
| [007](007-card-helpers-areas.md) | Site card helpers: Call / WhatsApp, last-spoken line, going cold, snooze; area filter | Done |
| [008](008-owner-screen.md) | Owner (admin) screen: team against target, who worked today, late and going cold, won / lost this month; admin updates | Done |
| [009](009-summaries.md) | Weekly and monthly summaries: one tap, share on WhatsApp; salesman and admin | In progress (live, v12) |
| [010](010-summary-tables.md) | Summary tables (neat layout) and a smaller page download | In progress (live, v13) |
| [011](011-review-meeting-and-contacts.md) | Mitchell look, tappable summaries for the review meeting, Plan tab, new contact person | In progress (live, v14) |
| [012](012-daily-region-message.md) | Daily region message: yesterday's activity per region, for the WhatsApp group | In progress (live, v15) |
| [014](014-quotes-from-the-diary.md) | Quotes from the diary: a salesman asks for a PDF quotation from a site card | Approved (on hold, owner 2026-12-04) |
| [015](015-easier-diary.md) | An easier diary: fixes from the DSS test (resend, Back, opening, Met / No answer, history, repeat orders, scoreboard…) | In progress (live, v16) |
| [016](016-design-md-look.md) | The DESIGN.md look: ink, one green accent, hairlines, small corners (look only) | In progress (live, v17) |
| [017](017-sales-diary-v2.md) | Sales Diary v2: build/speed overhaul, Parties → Sites & Orders, outcome-first logging & anti-gaming, Admin Search/History/Red Flags & Laptop Review Powerhouse (supersedes reserved spec 013) | **Approved** (ready to build, M1–M5) |
