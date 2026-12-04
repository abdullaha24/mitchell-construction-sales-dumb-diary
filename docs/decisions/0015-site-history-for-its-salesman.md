# 0015: A salesman sees the full history of the sites that are his now

- **Status:** Accepted (owner, 2026-12-04, with spec 015)
- **Date:** 2026-12-04
- **Deciders:** owner (S15-8, S15-9)

## Context
ADR-0004: a salesman sees only his own sites and his own activity. Spec 015 adds a History button
on a site (its last `Activity` rows). When the owner hands a site from a salesman who left to
another one (A9), the old salesman's quotes and notes are exactly what the new one needs.

## Decision
`repSiteHistory` returns a site's `Activity` rows **only when the site is his now** (`Sites.rep`),
and then returns **all** of that site's rows, including rows by the Admin and by earlier
salesmen, each marked with who made it ("by Admin", "by AUR"). Nothing is returned for a site that
is not his. This narrows ADR-0004's "only his own activity" to "only his own sites' activity"; the
rest of ADR-0004 stands.

## Options considered
- **Full history of his sites (chosen)**: a handed-over customer can be picked up cold.
- **Only his own rows**: strict ADR-0004, but the handed-over site arrives with no past.
- **Full history without names**: same data, hides who; less useful for asking a colleague.

How it's read: `Activity` bottom-up in blocks (never whole, as `activitySince_`), stopping at 11 rows
of the site or 5 minutes before the site's `created_at`.

## Consequences
- Tests: a site that isn't his returns nothing; a handed-over site returns the old rows.
- The only data a salesman newly sees is past work on sites the owner chose to give him.
