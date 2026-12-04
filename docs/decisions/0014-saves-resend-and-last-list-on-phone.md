# 0014: Saves resend themselves; his last list is kept on his phone

- **Status:** Proposed
- **Date:** 2026-12-04
- **Deciders:** owner (S15-1, S15-3, after the DSS test) / agent (how)

## Context
Spec 003 (owner P3-3) chose "no automatic sending": a save made without signal turns orange and he
taps Save again. The DSS test showed the cost: the card says "Not saved" even after signal returns
and after a reload, salesmen won't notice, and visits never reach the owner's numbers. Separately,
on a weak signal the app shows a blank white screen for about 10 seconds before his list appears.

## Decision
1. A save that failed for **lack of signal** is sent again by the page itself (signal back, app
   opened, every 60 s while waiting), one at a time, oldest first. Before each resend the page asks
   `repSaveStatus` whether it already landed, so the existing one-time `saveId` keeps it from being
   saved twice. A save the **server refused** is never resent automatically. A red banner on every
   tab counts what is waiting. This replaces P3-3.
2. The page keeps **his last loaded list** in the phone's storage (as drafts are kept today), under
   his link code, and shows it greyed at once on the next open while the fresh list loads; no save
   starts until the fresh list has landed. If the server says the link doesn't work, the kept list
   and drafts on that phone are wiped.

## Options considered
- **Resend by itself + banner (chosen)**: nothing for him to remember. Con: the save queue (where
  bugs hide) gets a new path; needs interleave tests and a seeded random browser check.
- **Banner with "Send all"**: simpler, but still relies on him noticing.
- **Keep P3-3**: no work; visits keep getting lost.
- For opening: a **separate free start page** (e.g. GitHub Pages) would open instantly and offline,
  but changes how links open and adds a second place to host code. Not now.

## Consequences
- His own sites (names, contacts, numbers) sit in his phone's browser storage between visits.
  Same exposure as today's drafts; anyone holding his unlocked phone and his link sees them anyway.
- A list shown from storage can be a day old: it is marked "Updating…" and read-only until fresh.
