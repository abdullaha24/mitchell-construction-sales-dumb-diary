'use strict';
// The built app (ADR-0017): dist/ is what Apps Script gets and what the page tests open. `npm test`,
// `npm run check` and `npm run check:browser` run the build first; this makes a test file run on
// its own (`node --test tests/x.test.js`) build it too, when dist/ is missing or older than its
// sources.

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const DIST_DIR = path.join(ROOT, 'dist');

/** The newest modification time under the given folders (and the build script itself). */
function newest(dirs) {
  let latest = fs.statSync(path.join(ROOT, 'scripts', 'build.js')).mtimeMs;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else latest = Math.max(latest, fs.statSync(full).mtimeMs);
    }
  };
  dirs.forEach(walk);
  return latest;
}

/** @returns {string} the dist/ folder, built if it is missing or stale. */
function ensureBuilt() {
  const marker = path.join(DIST_DIR, 'RepPage.html');
  const stale = !fs.existsSync(marker) || fs.statSync(marker).mtimeMs < newest([path.join(ROOT, 'src'), path.join(ROOT, 'client')]);
  if (stale) {
    // Two test files starting together may both build: each into its own temp folder (build.js), the last rename wins.
    // A real build error (esbuild, a syntax error) is always thrown: stale pages are never used. Only a lost race is
    // tolerated, and only when the built pages are fresh afterwards (newer than every source).
    try {
      require(path.join(ROOT, 'scripts', 'build.js')).build();
    } catch (e) {
      const lostRace = e && ['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(e.code);
      const fresh = fs.existsSync(marker) && fs.statSync(marker).mtimeMs >= newest([path.join(ROOT, 'src'), path.join(ROOT, 'client')]);
      if (!(lostRace && fresh)) throw e;
    }
  }
  return DIST_DIR;
}

module.exports = { DIST_DIR, ensureBuilt };
