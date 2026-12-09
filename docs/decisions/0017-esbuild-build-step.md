# 0017: A local build step (esbuild) for the pages: `client/` → `dist/`

- **Status:** Proposed (spec 017, approved by the owner 2026-12-09; agent writes `Proposed`)
- **Date:** 2026-12-09
- **Deciders:** owner (spec 017 approved) / agent (how)

## Context
ADR-0003 chose "no build step": what is in git is exactly what runs in Apps Script. For the server
code that still holds. For the pages it has stopped paying: the salesman's page was 100,164 bytes and
the admin's 117,643 bytes (v17), a few bytes under their size pins, and every new feature meant
shaving something else. `src/App.html` alone was a 2,289-line file holding markup, styles and a
1,900-line script. To keep the phone's download small, `src/webapp.js` stripped comments and
indentation from the pages **on every request** with a few hundred lines of regex code (`servedHtml_`
and helpers), which could only take out whitespace and whole comment lines, and cost CPU on every
open (a salesman waits for this on a weak connection).

## Decision
Keep the server code (`src/*.js`, `src/appsscript.json`) exactly as it is (plain JavaScript, ADR-0003)
and move the pages to readable sources under `client/`, built by **esbuild** (a pinned
devDependency) into `dist/`, which becomes clasp's `rootDir`:
- `client/page.html` is the shared skeleton (markup of the salesman's and the admin's page, the logo
  from `client/logo.html`); `client/rep/` and `client/admin/` hold each page's own markup, styles and
  script modules; `client/shared/` holds the script modules both pages share; `client/styles.css` the
  shared styles; `client/links/` the Links window; `client/error/` the "doesn't work" page.
- `npm run build` (`scripts/build.js`) writes `dist/`: every `src/*.js` and `appsscript.json` copied
  byte for byte, and **one complete page per variant** (`RepPage.html`, `AdminPage.html`), its script
  and styles minified as one unit (so every name the markup and the script share is shortened or
  kept together), plus `Page.html` and `Links.html`. The only scriptlet left in a page is the data
  (`<?= data ?>`; the error page keeps `heading` and `note`).
- The script is wrapped in a function so esbuild can shorten top-level names. The few names the
  browser checks read or set on `window` (`window.fresh`, `queue`, ...) are listed in
  `client/globals.txt` (and the variant's own `globals.txt`) and re-attached by name.
- `src/webapp.js` no longer strips anything: `doGet` fills the data into the built page.
- `dist/` is not in git. `npm run check`, `npm run check:browser` and `npm run push`
  (`build` then `clasp push --force`) build first; tests read the **built** pages.
- This supersedes ADR-0003's "no build step" **for the client code only**.

## Options considered
- **esbuild, local, pinned (chosen)**: one small dependency, no config, minifies JS and CSS properly
  (real name shortening, dead-code removal), runs in about 100 ms, runs only on the developer's
  machine; Apps Script still gets plain files.
- **Keep the regex stripper**: no new tool, but it can only remove whitespace and whole-line comments,
  costs CPU on every request, and is its own source of bugs (spec 015 fix rounds 2 and 3).
- **A bundler with modules (Rollup, Vite)**: more config and plugins for the same output.
- **Minify by hand / split pages**: shrinks nothing durable.

## Consequences
- The pages are about 25% smaller (salesman 100,164 → about 75,000 bytes, admin 117,643 → about
  87,000 bytes) and `doGet` does no string work. Spec 017 aimed at 65,000 / 85,000 bytes; see the
  handoff for what was measured.
- Pages are edited in `client/`, never in `dist/` or in the Apps Script editor. Anything pushed must go
  through `npm run push`; a `clasp push` of a stale `dist/` pushes old pages (so use the script).
  Pulling back from Apps Script and comparing now compares `dist/`.
- A page function's name is not its name on the phone. Only the names in `client/globals.txt` are
  reachable from outside; a browser check that needs another one adds it there (the build fails if
  the name is not declared). Function names in `google.script.run.<name>` are properties and are never
  shortened.
- The test loaders for page rules (`tests/interleave.test.js`, `tests/cards.test.js`) read the
  readable `client/` sources; the browser checks and `tests/served.test.js` read the built pages.
- Names declared twice across a page's modules are still caught by `tests/served.test.js`.
