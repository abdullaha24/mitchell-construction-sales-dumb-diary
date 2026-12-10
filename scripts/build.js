'use strict';
// The build (ADR-0017, spec 017 M1): readable client sources in `client/` + server code in `src/` →
// what Apps Script gets, in `dist/` (clasp's rootDir). Touches nothing of Google: run it with
// `npm run build`; `npm run check` and `npm run push` run it first.
//
// dist/ holds:
//   - every `src/*.js` and `src/appsscript.json`, copied byte for byte;
//   - `RepPage.html` (the salesman's page), `RepPage2.html` (his v2 page, spec 017 M3), `AdminPage.html` (the admin's page) and `AdminPage2.html` (the admin's v2 page,
//     spec 017 M4; both v2 pages are served only once the sheet is on v2): one complete
//     page each, its script and styles minified by esbuild as ONE unit (so every name the markup and
//     the script share survives together). The only template scriptlet left in either is
//     `<?= data ?>` (src/webapp.js fills it in);
//   - `ReviewCode.html`: the laptop Review's code (spec 017 M5), served as text by `adminPageReviewCode`, never inside a page;
//   - `Page.html` (the "This link doesn't work" / "Something went wrong" page: `<?= heading ?>`,
//     `<?= note ?>`), `Links.html` (the owner's Links window) and `HandOver.html` (the Hand over customers window).
//
// A page's script is its variant's own modules first (client/rep/ or client/admin/), then the shared
// ones (client/shared/): the order the two <script> elements ran in before the build existed.
// The script is wrapped in a function (so esbuild can shorten every top-level name); the few names
// the browser checks read or set on `window` are listed in client/globals.txt and re-attached.

const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { minifyMarkup } = require('./lib/markup');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const CLIENT = path.join(ROOT, 'client');
const DIST = path.join(ROOT, 'dist');

/** What a cheap phone's browser must understand (esbuild lowers anything newer). */
const TARGET = ['es2020', 'chrome80', 'safari13'];

/** App's own modules, in the order they run (after the variant's). */
const SHARED_JS = ['state', 'helpers', 'drafts', 'queue', 'sync', 'list-basics', 'snooze', 'areas', 'list', 'site',
  'update-rules', 'update', 'form', 'back', 'screens', 'summary'].map((n) => `shared/${n}.js`);

/**
 * The script modules of the salesman's v2 page (RepPage2, spec 017 M3) from client/shared/: the save queue and what it
 * stands on, the phone's Back, the summary. Not the v18 screens (list, site, update, form, screens), which the v2 page
 * has its own of.
 */
const SHARED_JS_2 = ['state', 'helpers', 'drafts', 'queue', 'sync', 'list-basics', 'back', 'summary'].map((n) => `shared/${n}.js`);

/**
 * `page`: the skeleton (default client/page.html); `css`: the styles after App's (default `<dir>/<dir>.css`); `shared`: the shared modules (default SHARED_JS); `version`: the
 * page's own build version, told to the page as `APP_VERSION` (spec 017 §8.2.7a): a server reply with another one
 * shows the "New version" bar. The v2 page's is the server's own (src/config.js).
 * @type {Object<string, { dir: string, js: string[], css?: string[], page?: string, shared?: string[], version?: () => string }>}
 */
const VARIANTS = {
  RepPage: {
    dir: 'rep',
    js: ['shared/version.js', ...['kept', 'scoreboard', 'met', 'history', 'order', 'own-number', 'area'].map((n) => `rep/${n}.js`)],
    version: () => '18',
  },
  RepPage2: {
    dir: 'rep2',
    page: 'rep2/page.html',
    shared: SHARED_JS_2,
    js: ['shared/version.js', 'shared/work-rule.js', 'rep/scoreboard.js', ...['confirm', 'kept', 'data', 'cards', 'sheet', 'outcome', 'forms', 'screens', 'start'].map((n) => `rep2/${n}.js`)],
    version: serverVersion,
  },
  AdminPage: {
    dir: 'admin',
    version: () => '18',
    js: ['shared/version.js', ...['core', 'summary', 'cards', 'drawing', 'today', 'daily', 'plan', 'team', 'late', 'month'].map((n) => `admin/${n}.js`)],
  },
  // Spec 017 M4: the Admin's v2 screen (served for the owner's link only once the sheet is on v2); the Daily message is the
  // v17 admin's own module, as it is.
  AdminPage2: {
    dir: 'admin2',
    js: ['admin2/core.js', 'admin2/summary.js', 'admin/daily.js', 'admin2/today.js', 'admin2/search.js', 'admin2/flags.js', 'admin2/team.js', 'admin2/party.js'],
    css: ['admin/admin.css', 'admin2/admin2.css'],
  },
};

/** The version the server goes with (APP_VERSION in src/config.js). */
function serverVersion() {
  const m = /^const APP_VERSION = '([^']+)';/m.exec(fs.readFileSync(path.join(SRC, 'config.js'), 'utf8'));
  if (!m) throw new Error('src/config.js has no APP_VERSION');
  return m[1];
}

const read = (/** @type {string} */ rel) => fs.readFileSync(path.join(CLIENT, rel), 'utf8');
const trimEnd = (/** @type {string} */ text) => text.replace(/\s+$/, '');

/** The unminified script every page shares (App's own modules): the page's rules the tests load as they are. */
function sharedScript() {
  return SHARED_JS.map((rel) => trimEnd(read(rel))).join('\n');
}

/** The unminified script of a page: its variant's modules, then the shared ones. */
function clientScript(/** @type {string} */ variant) {
  const v = VARIANTS[variant];
  const head = v.version ? `var APP_VERSION = ${JSON.stringify(v.version())};\n` : '';
  return head + [...v.js, ...(v.shared || SHARED_JS)].map((rel) => trimEnd(read(rel))).join('\n');
}

/** The unminified styles of a page: App's, then the variant's (`css`, else `<dir>/<dir>.css`). */
function clientStyles(/** @type {string} */ variant) {
  const v = VARIANTS[variant];
  return [trimEnd(read('styles.css'))].concat((v.css || [`${v.dir}/${v.dir}.css`]).map((rel) => trimEnd(read(rel)))).join('\n');
}

/** Names the browser checks use on `window` (client/globals.txt and the variant's own), one per line, `#` comments. */
function globalNames(/** @type {string} */ variant) {
  const files = ['globals.txt', `${VARIANTS[variant].dir}/globals.txt`];
  return files.flatMap((rel) => read(rel).split('\n')).map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
}

/**
 * Re-attaches the listed names to `window` as live get / set pairs (a `var` the page keeps changing
 * stays one thing). A name not declared at the script's top level is a build error.
 */
function globalsSource(/** @type {string} */ script, /** @type {string} */ variant) {
  const parts = globalNames(variant).map((name) => {
    const id = name.replace(/\$/g, '\\$');
    const declared = new RegExp(`^(?:function\\s+${id}(?![\\w$])|(?:var|let|const)\\s+(?:[^;\\n]*,\\s*)?${id}(?![\\w$]))`, 'm');
    if (!declared.test(script)) throw new Error(`client/globals.txt: "${name}" is not declared at the top level of the page script`);
    const fixed = new RegExp(`^const\\s+${id}(?![\\w$])`, 'm').test(script);
    return fixed ? `${name}:{get:()=>${name}}` : `${name}:{get:()=>${name},set:(v)=>{${name}=v}}`;
  });
  return `Object.defineProperties(window,{${parts.join(',')}});`;
}

/** @param {string} script @param {boolean} minify @param {boolean} wrap */
function minifyScript(script, minify, wrap) {
  if (!minify) return script;
  const out = esbuild.transformSync(script, {
    minify: true, target: TARGET, charset: 'utf8', legalComments: 'none', format: wrap ? 'iife' : undefined,
  });
  return trimEnd(out.code);
}

/**
 * The admin pages' script, minified with unused top-level code removed: `ADMIN` is fixed to `true` (the one place it is declared,
 * client/shared/state.js, is dropped from the script) so every `ADMIN ? admin : salesman` choice folds away, and what only the
 * salesman's half used then has no reference left. Only lexical references count (nothing here is called by a name in a string).
 * @param {string} script
 */
function shakeScript(script) {
  const decl = 'var ADMIN = !!data.admin;';
  if (!script.includes(decl)) throw new Error('client/shared/state.js: the ADMIN declaration changed; update shakeScript in scripts/build.js');
  const out = esbuild.buildSync({
    stdin: { contents: script.replace(decl, '') }, bundle: true, write: false, minify: true, treeShaking: true, format: 'iife',
    define: { ADMIN: 'true' }, target: TARGET, charset: 'utf8', legalComments: 'none',
  });
  return trimEnd(out.outputFiles[0].text);
}

/** @param {string} css @param {boolean} minify */
function minifyStyles(css, minify) {
  if (!minify) return css;
  return trimEnd(esbuild.transformSync(css, { loader: 'css', minify: true, target: TARGET, charset: 'utf8', legalComments: 'none' }).code);
}

/**
 * Puts a page together: the skeleton's three marks (`<!--@STYLE-->`, `<!--@SCRIPT-->`, `<!--@LOGO-->`,
 * and for a variant `<!--@MARKUP-->`), then markup tidying, then the minified styles and script.
 * @param {{ skeleton: string, markup?: string, css: string, js?: string, wrapJs?: boolean, shake?: boolean, minify: boolean }} o
 */
function assemble(o) {
  let html = o.skeleton;
  if (o.markup !== undefined) html = html.replace('<!--@MARKUP-->', () => o.markup || '');
  html = html.replace('<!--@LOGO-->', () => trimEnd(read('logo.html')));
  html = html.replace('<!--@STYLE-->', '<style>@@CSS@@</style>');
  html = html.replace('<!--@SCRIPT-->', o.js === undefined ? '' : '<script>@@JS@@</script>');
  if (o.minify) html = minifyMarkup(html);
  const css = minifyStyles(o.css, o.minify);
  html = html.replace('@@CSS@@', () => css);
  if (o.js !== undefined) {
    const js = o.shake && o.minify ? shakeScript(o.js) : minifyScript(o.js, o.minify, !!o.wrapJs);
    // A script and the page's template must never meet: nothing in it may end the element or open a scriptlet.
    if (/<\/script|<!--|<\?/i.test(js)) throw new Error('the page script holds "</script", "<!--" or "<?"');
    html = html.replace('@@JS@@', () => js);
  }
  return html;
}

/** @param {string} variant 'RepPage' | 'RepPage2' | 'AdminPage' | 'AdminPage2' @param {boolean} [minify] */
function buildPage(variant, minify = true) {
  const v = VARIANTS[variant];
  const script = clientScript(variant);
  return assemble({
    skeleton: read(v.page || 'page.html'),
    markup: read(`${v.dir}/markup.html`),
    css: clientStyles(variant),
    js: `${script}\n${globalsSource(script, variant)}`,
    wrapJs: true,
    shake: variant === 'AdminPage' || variant === 'AdminPage2', // the salesman's pages (RepPage, RepPage2) keep ADMIN as data says
    minify,
  });
}

/**
 * The admin's laptop Review (spec 017 M5): its code and styles as ONE function, in `ReviewCode.html`. It is not part of any page:
 * `adminPageReviewCode` hands it to the v2 admin page when the Admin opens Summary on a wide screen, so a phone never downloads
 * it. It works through the page's `window.AX` (built in client/admin2/core.js); its styles are put in by the code itself.
 * @param {boolean} [minify]
 */
function buildReview(minify = true) {
  const css = minifyStyles(trimEnd(read('review/review.css')), minify);
  const code = trimEnd(read('review/review.js')).replace("'@@CSS@@'", () => JSON.stringify(css));
  if (code.includes('@@CSS@@')) throw new Error('client/review/review.js: the styles mark is missing');
  const js = minifyScript(`(function(X){\n${code}\n})(window.AX);`, minify, false);
  if (/<\/script|<!--|<\?/i.test(js)) throw new Error('the Review script holds "</script", "<!--" or "<?"');
  // One <script> element: HtmlService parses the file as HTML and refuses bare code (a `<` in it is "Malformed HTML").
  // adminPageReviewCode takes the code back out of it.
  return `<script>${js}</script>`;
}

/** @param {boolean} [minify] */
function buildLinks(minify = true) {
  return assemble({ skeleton: read('links/links.html'), css: read('links/links.css'), js: trimEnd(read('links/links.js')), minify });
}

/** @param {boolean} [minify] */
function buildHandOver(minify = true) {
  return assemble({ skeleton: read('handover/handover.html'), css: read('handover/handover.css'), js: trimEnd(read('handover/handover.js')), minify });
}

/** @param {boolean} [minify] */
function buildError(minify = true) {
  return assemble({ skeleton: read('error/error.html'), css: read('error/error.css'), minify });
}

/**
 * Writes dist/ (replacing it). `minify: false` writes the same pages with readable styles and
 * scripts, for the checks that compare them with the minified ones.
 * @param {{ outDir?: string, minify?: boolean }} [options]
 * @returns {Object<string, number>} bytes of every file written
 */
function build(options = {}) {
  const outDir = options.outDir || DIST;
  const minify = options.minify !== false;
  const tmp = `${outDir}.tmp-${process.pid}`;
  /** @type {Object<string, number>} */
  const sizes = {};
  try {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    const put = (/** @type {string} */ name, /** @type {string | Buffer} */ content) => {
      fs.writeFileSync(path.join(tmp, name), content);
      sizes[name] = Buffer.byteLength(content);
    };
    for (const name of fs.readdirSync(SRC).sort()) {
      if (name.endsWith('.js') || name === 'appsscript.json') put(name, fs.readFileSync(path.join(SRC, name)));
    }
    for (const variant of Object.keys(VARIANTS)) put(`${variant}.html`, buildPage(variant, minify));
    put('ReviewCode.html', buildReview(minify));
    put('Page.html', buildError(minify));
    put('Links.html', buildLinks(minify));
    put('HandOver.html', buildHandOver(minify));
    // Swap it in: the old folder is moved aside (not deleted first), then the new one renamed into place. Another
    // process building the same folder at the same moment may win a step: only "not there" / "not empty" races
    // (ENOENT, ENOTEMPTY, EEXIST) are tolerated, and only if a built folder is there afterwards; anything else
    // puts the old folder back and fails, so a failed build never leaves a missing or half-new dist/.
    const old = `${outDir}.old-${process.pid}`;
    const race = (/** @type {any} */ e) => !!e && ['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(e.code);
    // (a leftover of this same process id, e.g. from an earlier failed build, is ours to remove first)
    fs.rmSync(old, { recursive: true, force: true });
    let moved = false;
    try { fs.renameSync(outDir, old); moved = true; } catch (e) { if (!race(e)) throw e; }
    try {
      fs.renameSync(tmp, outDir);
    } catch (e) {
      if (race(e) && fs.existsSync(path.join(outDir, 'Links.html'))) { /* the other process's identical output stands */ } else {
        if (moved) { try { fs.rmSync(outDir, { recursive: true, force: true }); fs.renameSync(old, outDir); } catch (e2) { /* nothing more to do */ } }
        throw e;
      }
    }
    fs.rmSync(old, { recursive: true, force: true });
  } finally {
    // A failed build (or a lost race) leaves no `dist.tmp-<pid>` behind (it is in .gitignore as well).
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return sizes;
}

module.exports = { globalNames, build, buildPage, buildReview, buildLinks, buildHandOver, buildError, clientScript, sharedScript, clientStyles, VARIANTS, SHARED_JS, CLIENT, DIST, ROOT };

if (require.main === module) {
  const sizes = build();
  for (const [name, bytes] of Object.entries(sizes)) if (name.endsWith('.html')) console.log(`dist/${name}: ${bytes} bytes`);
}
