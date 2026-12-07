# 016: The DESIGN.md look

- **Status:** In progress (live as version 17, 2026-12-07; only the owner's phone look left)
- **Owner approval:** 2026-12-07, from the before / after screenshots ("push and put it live now")
- **Related:** [`DESIGN.md`](../../DESIGN.md) (repo root); replaces spec 011 §A's colours (the logo stays)

## Why
The owner wants the pages to follow the design reference `DESIGN.md`: a calm, editorial look
(near-black ink, one green accent, thin grey rules, small corners) instead of spec 011's teal.

## What the user sees and does
Nothing he does changes: same screens, buttons, words, order and taps. Only the look:

- **Colours.** Main buttons, selected tabs and selected pills are ink `#1e2124` (was teal `#00738e`).
  One accent, forest green `#2b5945`: the dot on tags and captions, Won, ✓ Met, the target bar.
  Greys: text `#1e2124`, secondary `#767676`, rules `#e0e0e0`, control borders `#aaa`, page `#f7f7f7`.
  Kept for meaning: red = late / lost, orange = not saved / no number, amber = going cold,
  WhatsApp green on Share on WhatsApp and the card's WhatsApp button.
- **Type.** Inter where the phone has it, else the phone's own font (no download). Big headings
  (name, site name, Update, New site, the summary's period) are light (400) and tight. The
  summary's period heading is grey (the DESIGN.md "atmospheric" heading, in `#767676` rather than
  `#aaa` so it stays readable outdoors).
- **Tags** become small capitals in a thin outlined pill with a coloured dot (`● RATE QUOTED`,
  `● NO NUMBER YET` orange, `● GOING COLD …` amber, `● LOST …` red, `● NOT SAVED…` orange).
- **Cards, tiles, tables:** white on the light-grey page, 1 px rule, 2 px corners. A going-cold card
  gets an amber left edge instead of a yellow card (late: red edge, as before; failed: orange edge).
- **Buttons, inputs, pills:** 4 px corners. A main button flashes dark green while pressed.
  Inputs get a 2 px ink outline when typed in.
- **Form fields are numbered** 01, 02, 03… on the right of each label (only fields on screen count).
- **Summary:** tiles' labels in small capitals, numbers large and light; table titles in small
  capitals; tappable names in ink, underlined (were teal). `● NOW · 7 DEC` keeps its place.
- **Logo strip:** the Mitchell logo as before; *● SALES DIARY* on the right; a thin grey rule
  replaces the orange line.
- Admin: same changes; region / team rows in light grey; "Today, Mon 7 Dec" etc. light headings.
- The error page and the Links window (sheet sidebar) use the same greys and ink.

## Rules
- `DESIGN.md` is followed except where the product rules win: the Mitchell logo stays; status
  colours stay (red / orange / amber); WhatsApp keeps its green; grey text never lighter than
  `#767676` (contrast); no web font download (weak signal); numbering is `01`, not `/0.1` (the
  served-style tightener leaves blocks with quoted strings untouched, so no `content: "…"`).

## Data
None. No server code, sheet or column changes.

## Build notes
- Only `<style>` blocks (`App.html`, `Admin.html`, `Page.html`, `Links.html`) and one `<span>` in
  the logo strip change. No script changes.
- `#sumView { overflow-anchor: none }`: with the new card heights, Chrome's scroll anchoring moved
  the summary list 25 px when the "not sent yet" line above it went away after a save. Turned off on
  that screen so the page stays exactly where the code puts it, as before (summary browser check).
- Size pins raised with the owner's OK (2026-12-07): salesman 100,000 → 100,300 (100,134 served),
  admin 116,600 → 117,800.
- Browser checks updated for the look only: a tappable summary name is ink + underline (was teal);
  the logo strip's rule is 1 px grey (was 2 px orange).

## Acceptance criteria
- [x] Every screen of the salesman and the admin restyled; words, buttons and order unchanged.
- [x] `npm run check` (503) and `npm run check:browser` (14 checks) pass.
- [x] Owner approves the screenshots (2026-12-07); pushed, `clasp push --force`, `update-deployment` @17.
- [x] Live: version 17 serves the new styles (checked without a link code); 22 files pulled back match git.
- [ ] The owner sees it on his phone (the agent's admin-link browser check was blocked by session permissions).

## Out of scope
New screens or features, a web font, the PDF guides (rebuild only if the owner asks).

## Open questions
None.
