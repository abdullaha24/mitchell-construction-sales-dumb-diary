# Decisions (ADRs)

One short file per significant decision, so humans and agents know **what was decided and why**
and don't re-argue it every session.

## Rules
- Name files `NNNN-short-title.md` with the next free number. Copy [`_template.md`](_template.md).
- Status is one of: `Proposed` → `Accepted` / `Rejected`, and later `Superseded by NNNN`.
- Only the owner moves an ADR to `Accepted`. Agents write `Proposed`.
- Never edit the decision of an `Accepted` ADR. Write a new one that supersedes it.

## Index

| # | Title | Status |
| --- | --- | --- |
| [0001](0001-google-sheets-and-apps-script.md) | Google Sheets backend + Apps Script web app | Accepted |
| [0002](0002-per-salesman-private-links.md) | Identify salesmen by private unguessable links, no logins | Accepted |
| [0003](0003-code-tooling-and-local-testing.md) | Code tooling: clasp, plain JS, local tests | Accepted |
| [0004](0004-private-lists-no-territories.md) | Private lists per salesman, no territories, duplicate warning | Accepted |
| [0005](0005-app-data-sheet-and-meta-data-sheet.md) | App data in "Sales Diary"; salesmen and targets read from "Mitchell Sales Meta-Data" | Accepted (ID bullet superseded by 0007) |
| [0006](0006-owner-private-link.md) | Owner opens his screen with a private owner link | Accepted |
| [0007](0007-meta-data-id-in-code.md) | The Meta-Data sheet's ID is kept in the code | Accepted |
| [0008](0008-sales-diary-id-and-web-address-in-code.md) | The Sales Diary sheet's ID and the web app address are kept in the code | Accepted |
| [0009](0009-worked-at-and-note-at.md) | Two new `Sites` columns: `worked_at` (going cold) and `note_at` (last-spoken line) | Accepted |
| [0010](0010-owner-link-can-update-sites.md) | The owner's (admin) link can also update sites; his changes are recorded as `admin` | Accepted |
| [0011](0011-earlier-contacts-in-a-sites-column.md) | Earlier contacts live in one `Sites` column | Accepted |
| [0012](0012-daily-message-shared-with-the-region.md) | The daily region message shows a salesman's site names and wins to his region | Accepted |
| [0013](0013-quotes-made-outside-apps-script.md) | Quotes are made by a Claude routine outside Apps Script | Accepted |
| [0014](0014-saves-resend-and-last-list-on-phone.md) | Saves resend themselves; the page opens light and shows his kept list | Accepted |
| [0015](0015-site-history-for-its-salesman.md) | A salesman sees the full history of the sites that are his now | Accepted |
| [0016](0016-repeat-orders.md) | Repeat orders are `order` rows in `Activity`, totalled on the site | Accepted |
| [0017](0017-esbuild-build-step.md) | A local esbuild build step for the pages: `client/` → `dist/` (supersedes 0003's "no build step" for client code) | Proposed |
| [0018](0018-parties-and-orders-two-level-model.md) | `Parties` above `Sites`, `Orders` as the one place a win is counted, in-place migration (supersedes 0016's repeat-order columns) | Proposed |
