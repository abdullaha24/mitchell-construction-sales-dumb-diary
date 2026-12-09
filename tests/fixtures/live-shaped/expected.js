'use strict';
// Writes v17-expected.json: what the PRE-M2 code shows on the live-shaped fixture (see parity.js).
//   node tests/fixtures/live-shaped/expected.js <folder with the pre-M2 src/*.js>
const fs = require('node:fs');
const path = require('node:path');
const { loadWorld, readSheets, DIR } = require('./world');
const { extract } = require('./parity');

const srcDir = process.argv[2];
if (!srcDir) throw new Error('Usage: node expected.js <folder with the pre-M2 src/*.js>');
const w = loadWorld(path.resolve(srcDir), readSheets());
const out = extract(w);
fs.writeFileSync(path.join(DIR, 'v17-expected.json'), JSON.stringify(out, null, 1));
console.log(`summaries ${Object.keys(out.summaries).length}, teams ${Object.keys(out.teams).length}, days ${Object.keys(out.daily).length}`);
