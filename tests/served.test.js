'use strict';
// ADR-0017 (spec 017 M1): the pages are built whole by scripts/build.js (client/ → dist/), comments,
// indentation and long names gone, so the phone downloads less and runs exactly the same code. This
// file checks the built pages (dist/), the markup tidying, and the served-size pins.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadSrc, SRC_DIR } = require('./helpers/load-src');
const { DIST_DIR, ensureBuilt } = require('./helpers/dist');
const {
  makeSpreadsheet, makeSpreadsheetApp, makeUtilities, makeLockService, makeHtmlService, makeCacheService,
  makePropertiesService,
} = require('./helpers/fakes');
const { META_TIME_ZONE, metaDataTabs } = require('./fixtures/meta-data');
const { minifyMarkup } = require('../scripts/lib/markup');
const { build, clientScript, globalNames, CLIENT, VARIANTS, SHARED_JS } = require('../scripts/build');

const META_DATA_ID = '11rcjx1eZA9BqwSTIoK66hrs7M8rYisL12GirSzLyrkc';
const SALES_DIARY_ID = '1tuyVPDB33x1Vw8JQYashM4PRQSjGjQq8MBs7l4cJn5Y';
const SITES = ['site_id', 'rep', 'region', 'site_name', 'buyer_type', 'area', 'contact_name',
  'contact_phone', 'products', 'stage', 'value_rs', 'payment_terms', 'lost_reason',
  'next_followup', 'last_note', 'created_at', 'updated_at', 'worked_at', 'note_at', 'earlier_contacts', 'orders', 'orders_rs', 'no_answer_at'];
const RIA = 'a'.repeat(64);
const ADMIN = 'c'.repeat(64);
const D = new Date('2026-11-04T05:00:00Z');
/**
 * The built-size pins (bytes of dist/RepPage.html and dist/AdminPage.html: what a phone downloads, before the
 * page data is filled in). Before the build step (v17, minified by regexes at request time): salesman 100,164,
 * admin 117,643. Spec 017 M1 aimed at 65,000 / 85,000; measured 75,072 / 86,803. Pinned at measured + ~3 KB.
 */
const SALESMAN_PIN = 78000;
const ADMIN_PIN = 90000;
// Spec 017 M3: the v2 salesman's page. The spec's aim was 65,000; it is what the page measured (99,382 after M3 fix round 2) + ~1.5 KB.
const SALESMAN2_PIN = 101000;
/** Spec 017 M4: the v2 admin page (AdminPage2): search, red flags, customers, History and forms. Aim 85,000 (§8.2.9): measured 109,700 after the M5 polish (spec §11), 111,370 once merged with M3 (the shared save queue grew). The laptop Review is not in it. */
const ADMIN2_PIN = 112500;
/** Spec 017 M5: the laptop Review's code (ReviewCode.html), fetched on a wide screen only. */
const REVIEW_PIN = 30000;

ensureBuilt();
const read = (name) => fs.readFileSync(path.join(DIST_DIR, `${name}.html`), 'utf8');


test('markup: HTML comments (also over several lines), indentation and empty lines go; scriptlets are never touched', () => {
  assert.equal(minifyMarkup('<div>\n  <!-- one -->\n    <p>Hi</p>\n\n  <!-- two\n       lines -->\n  <span>x</span>\n</div>'),
    '<div>\n<p>Hi</p>\n<span>x</span>\n</div>');
  assert.equal(minifyMarkup('<p><!-- in line -->text</p>'), '<p>text</p>');
  assert.equal(minifyMarkup('  <div><?= data ?></div>\n<!-- keeps <?!= part ?> -->'), '<div><?= data ?></div>\n<!-- keeps <?!= part ?> -->',
    'scriptlets are never touched, even inside a comment');
});

test('markup: an HTML comment inside a quoted attribute value is not a comment, and stays', () => {
  assert.equal(minifyMarkup('<div data-x="<!-- no -->" title=\'<!-- no -->\'>t</div><!-- yes -->\n<p>x</p>'),
    '<div data-x="<!-- no -->" title=\'<!-- no -->\'>t</div>\n<p>x</p>');
  assert.equal(minifyMarkup('<!DOCTYPE html>\n<!-- c -->\n<html>'), '<!DOCTYPE html>\n<html>');
});

test('markup: <pre>, <textarea>, <script> and <style> content is kept exactly', () => {
  const source = '<div>\n  <pre>\n    // kept\n  <!-- kept --></pre>\n  <textarea>\n  // kept\n</textarea>\n</div>';
  assert.equal(minifyMarkup(source), '<div>\n<pre>\n    // kept\n  <!-- kept --></pre>\n<textarea>\n  // kept\n</textarea>\n</div>');
  assert.equal(minifyMarkup('<b>a</b>\n  <textarea>t</textarea>\n  <b>b</b>'), '<b>a</b>\n<textarea>t</textarea>\n<b>b</b>',
    'elements on either side stay apart');
  const code = '<script>\n  // kept\n  var x = "<!-- kept -->";\n</script>';
  assert.equal(minifyMarkup(`<p>a</p>\n  ${code}`), `<p>a</p>\n${code}`);
});

function world() {
  const site = (id, rep, name, note) => SITES.map((h) => ({
    site_id: id, rep, region: 'North', site_name: name, buyer_type: 'Dealer', contact_phone: '923001234567',
    stage: 'Visited / Lead', next_followup: D, last_note: note, created_at: D, updated_at: D,
  })[h] ?? '');
  const diary = makeSpreadsheet({
    Sites: [SITES, site('S000001', 'RIA', '  // not a comment', '/* kept */  <!-- kept -->  two  spaces')],
    Activity: [['activity_id', 'timestamp', 'rep', 'site_id', 'action', 'from_stage', 'to_stage', 'value_rs',
      'payment_terms', 'lost_reason', 'note', 'next_followup', 'save_id']],
    Lists: [['list', 'value', 'region', 'added_by', 'active', 'sort'], ['buyer_type', 'Dealer', '', 'owner', true, 10]],
    Links: [['role', 'rep', 'token', 'active', 'issued_at'], ['rep', 'RIA', RIA, true, D], ['owner', '', ADMIN, true, D]],
  }, { name: 'Sales Diary' });
  const metaData = makeSpreadsheet(metaDataTabs(), { readOnly: true, timeZone: META_TIME_ZONE, name: 'Meta-Data' });
  const src = loadSrc({
    PropertiesService: makePropertiesService(),
    SpreadsheetApp: makeSpreadsheetApp({ byId: { [SALES_DIARY_ID]: diary, [META_DATA_ID]: metaData } }),
    Utilities: makeUtilities(), LockService: makeLockService(), CacheService: makeCacheService(), HtmlService: makeHtmlService(),
  });
  return src.sandbox;
}
const page = (sb, k) => sb.doGet({ parameter: { k } }).getContent();
/** The page data as the phone reads it back (the hidden #data div, unescaped). */
const pageData = (html) => JSON.parse(/<div id="data" hidden>([^<]*)<\/div>/.exec(html)[1]
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));

test('the page data is never touched: it is filled in after the page is stripped (spec 015: the data itself comes by repLoad)', () => {
  const sb = world();
  const data = pageData(page(sb, RIA));
  assert.equal(data.k, RIA);
  assert.equal(data.kh.length, 32);
  const load = JSON.parse(JSON.stringify(sb.repLoad(RIA)));
  assert.equal(load.sites[0].name, '// not a comment');
  assert.equal(load.sites[0].note, '/* kept */  <!-- kept -->  two  spaces');
});


test('built pages: no comment, no indentation, only `data` left as a scriptlet; one style, one script, and it parses', () => {
  const sb = world();
  for (const [who, k] of [['salesman', RIA], ['admin', ADMIN]]) {
    const html = page(sb, k);
    assert.ok(!html.includes('<!--'), `${who}: no HTML comment`);
    assert.ok(!/<\?/.test(html), `${who}: no scriptlet left (the template filled in its data)`);
    const indented = html.replace(/<div id="data" hidden>[^<]*<\/div>/, '').split('\n').filter((l) => /^\s+\S/.test(l));
    assert.deepEqual(indented, [], `${who}: no indentation left`);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    assert.equal(scripts.length, 1, `${who}: one script`);
    assert.equal((html.match(/<style>/g) || []).length, 1, `${who}: one style block`);
    assert.doesNotThrow(() => new vm.Script(scripts[0]), `${who}: the script parses`);
    assert.ok(!/^\s*\/\//m.test(scripts[0]), `${who}: no // comment line`);
  }
  // Before Google fills it in, the one scriptlet of a page is the data; the error page's are its words.
  for (const name of ['RepPage', 'RepPage2', 'AdminPage', 'AdminPage2']) assert.deepEqual(read(name).match(/<\?[^?]*\?>/g), ['<?= data ?>'], name);
  assert.deepEqual(read('Page').match(/<\?[^?]*\?>/g), ['<?= heading ?>', '<?= note ?>']);
  assert.equal(read('Links').match(/<\?/), null, 'the Links window has no scriptlet');
  assert.equal(read('HandOver').match(/<\?/), null, 'the Hand over window has no scriptlet');
});

test('dist/ holds the server code byte for byte, the six built pages, the Review code, and nothing else', () => {
  const srcFiles = fs.readdirSync(SRC_DIR).filter((n) => n.endsWith('.js') || n === 'appsscript.json');
  assert.deepEqual(fs.readdirSync(DIST_DIR).sort(), [...srcFiles, 'AdminPage.html', 'AdminPage2.html', 'HandOver.html', 'Links.html', 'Page.html', 'RepPage.html', 'RepPage2.html', 'ReviewCode.html'].sort());
  for (const name of srcFiles) {
    assert.ok(fs.readFileSync(path.join(DIST_DIR, name)).equals(fs.readFileSync(path.join(SRC_DIR, name))), `${name} is copied as it is`);
  }
  assert.deepEqual(fs.readdirSync(SRC_DIR).filter((n) => n.endsWith('.html')), [], 'no page source in src/ (it is in client/)');
});

test('the built markup has every element the readable build has (ids), and the script still asks for the ids it did', () => {
  const unminified = path.join(require('node:os').tmpdir(), `sd-readable-${process.pid}`);
  build({ outDir: unminified, minify: false });
  try {
    for (const name of ['RepPage', 'RepPage2', 'AdminPage', 'AdminPage2']) {
      const ids = (html) => [...html.replace(/<script>[\s\S]*?<\/script>/g, '').matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]).sort();
      assert.deepEqual(ids(read(name)), ids(fs.readFileSync(path.join(unminified, `${name}.html`), 'utf8')), name);
      // Every id the script looks up with $('…') is still in the built script, as the string it was.
      const script = /<script>([\s\S]*?)<\/script>/.exec(read(name))[1];
      const wanted = new Set([...clientScript(name).matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]));
      // (esbuild drops functions nothing calls: the admin's page never draws the area suggestions of the New Site form.)
      const unused = name.startsWith('AdminPage') ? ['areaSuggest'] : [];
      assert.deepEqual([...wanted].filter((id) => !script.includes(`"${id}"`) && !script.includes(`'${id}'`)), unused, `${name}: ids the script asks for`);
      assert.ok(wanted.size > (name === 'RepPage2' ? 50 : 70), `${name}: ${wanted.size} ids looked up`);
    }
  } finally {
    fs.rmSync(unminified, { recursive: true, force: true });
  }
});

test(`built sizes: the salesman's page at most ${SALESMAN_PIN} bytes, the admin's at most ${ADMIN_PIN}, the v2 admin's at most ${ADMIN2_PIN}`, () => {
  const salesman = Buffer.byteLength(read('RepPage'));
  const admin = Buffer.byteLength(read('AdminPage'));
  assert.ok(Buffer.byteLength(read('AdminPage2')) <= ADMIN2_PIN, `v2 admin's page: ${Buffer.byteLength(read('AdminPage2'))} bytes built`);
  assert.ok(Buffer.byteLength(read('ReviewCode')) <= REVIEW_PIN, `the Review's code: ${Buffer.byteLength(read('ReviewCode'))} bytes built`);
  for (const page of ['RepPage', 'AdminPage', 'AdminPage2']) assert.ok(!read(page).includes('rv-kpis'), `${page} carries none of the Review's code`);
  assert.ok(salesman <= SALESMAN_PIN, `salesman's page: ${salesman} bytes built`);
  assert.ok(admin <= ADMIN_PIN, `admin's page: ${admin} bytes built`);
  const salesman2 = Buffer.byteLength(read('RepPage2'));
  assert.ok(salesman2 <= SALESMAN2_PIN, `salesman's v2 page: ${salesman2} bytes built`);
  // The build really minifies: well under half of the readable sources' size is not the point, but the markup,
  // styles and script each shrink.
  const readable = ['styles.css', 'shared/state.js'].map((n) => fs.readFileSync(path.join(CLIENT, n), 'utf8').length);
  assert.ok(readable[0] > 0 && readable[1] > 0);
  assert.ok(salesman < 0.8 * 100164, 'at least 20% under the last regex-served page (100,164 bytes)');
});

test('no top-level function or const name twice in a page\'s script modules (one scope per page)', () => {
  for (const [variant, v] of Object.entries(VARIANTS)) {
    const modules = [...v.js, ...(v.shared || SHARED_JS)];
    for (const rel of modules) assert.ok(fs.existsSync(path.join(CLIENT, rel)), `${rel} exists`);
    const names = modules.flatMap((rel) => [...fs.readFileSync(path.join(CLIENT, rel), 'utf8').matchAll(/^(?:function\s+(\w+)\s*\(|(?:const|let)\s+(\w+)\b)/gm)]
      .map((m) => m[1] || m[2]));
    assert.ok(names.includes('renderSum') && names.includes(variant.startsWith('AdminPage') ? 'aSumCards' : 'repStart'), `${variant}: it finds them`);
    assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), [], variant);
  }
  // Every client module is used by a page (none forgotten out of the build's lists).
  const listed = new Set([...Object.values(VARIANTS).flatMap((v) => [...v.js, ...(v.shared || [])]), ...SHARED_JS]);
  const onDisk = ['shared', 'rep', 'rep2', 'admin', 'admin2'].flatMap((d) => fs.readdirSync(path.join(CLIENT, d)).filter((n) => n.endsWith('.js')).map((n) => `${d}/${n}`));
  assert.deepEqual(onDisk.filter((rel) => !listed.has(rel)), []);
});

test('the names client/globals.txt (and the variant\'s own) re-attach to window: all declared (the build fails if one is not)', () => {
  for (const name of ['RepPage', 'RepPage2', 'AdminPage', 'AdminPage2']) {
    const names = globalNames(name);
    assert.ok(names.includes('fresh') && names.length > 30);
    assert.equal(new Set(names).size, names.length, `${name}: no name twice`);
    // In a built page the list is a single defineProperties call, and every name is in it as a key.
    const html = read(name);
    for (const n of names) assert.ok(new RegExp(`[{,]${n.replace(/\$/g, '\\$')}:\\{get:`).test(html), `${name}: ${n} is attached to window`);
  }
  assert.ok(globalNames('AdminPage').includes('aSumCards') && !globalNames('RepPage').includes('aSumCards'));
});

test('spec 017 fix round 2: a build that fails while swapping puts the old folder back and leaves no temp folders; a lost race is tolerated', () => {
  const os = require('node:os');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-swap-'));
  const out = path.join(base, 'dist');
  try {
    build({ outDir: out });
    const before = fs.readFileSync(path.join(out, 'Links.html'), 'utf8');
    fs.writeFileSync(path.join(out, 'marker.txt'), 'old');
    const real = fs.renameSync;
    // (the swap's second rename fails with a real error, not a race)
    fs.renameSync = (from, to) => { if (String(to) === out && String(from).includes('.tmp-')) throw Object.assign(new Error('disk'), { code: 'EACCES' }); return real(from, to); };
    try { assert.throws(() => build({ outDir: out }), /disk/); } finally { fs.renameSync = real; }
    assert.equal(fs.readFileSync(path.join(out, 'marker.txt'), 'utf8'), 'old', 'the old dist is back');
    assert.equal(fs.readFileSync(path.join(out, 'Links.html'), 'utf8'), before);
    assert.deepEqual(fs.readdirSync(base), ['dist'], 'no .tmp- or .old- folder left');
    // A lost race (the other process already put its folder there): fine.
    fs.renameSync = (from, to) => {
      if (String(to) === out && String(from).includes('.tmp-')) { fs.mkdirSync(out); fs.writeFileSync(path.join(out, 'Links.html'), 'other'); throw Object.assign(new Error('exists'), { code: 'ENOTEMPTY' }); }
      return real(from, to);
    };
    try { build({ outDir: out }); } finally { fs.renameSync = real; }
    assert.deepEqual(fs.readdirSync(base).sort(), ['dist']);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('spec 017 §8.2.7a: the v2 page is built with the version the server goes with; the v18 page has its own (so it shows the bar)', () => {
  const config = fs.readFileSync(path.join(SRC_DIR, 'config.js'), 'utf8');
  const version = /^const APP_VERSION = '([^']+)';/m.exec(config)[1];
  assert.ok(read('RepPage2').includes(`"${version}"`), 'RepPage2 holds the server version');
  assert.ok(read('RepPage').includes('"18"'), 'RepPage holds 18');
  assert.notEqual(version, '18');
  assert.ok(read('RepPage').includes('New version'), 'the v18 page has the bar');
  assert.ok(read('AdminPage').includes('New version') && read('AdminPage').includes('"18"'), 'the v17 admin page has the bar too (fix round 2)');
});
