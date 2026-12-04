// @ts-check
// The web app (specs 002, 003, 008, 015). A visitor's link code decides the page:
//   the owner's link → the admin screen (App.html with Admin.html inside, spec 008: people see him
//   as "Admin", owner P7-7); any other code shaped like ours → the salesman's app (App.html with
//   Rep.html inside); anything else → "This link doesn't work"; Google failing → "Something went
//   wrong", so nobody thinks a good link was cancelled.
// Spec 015 (ADR-0014): the page comes LIGHT, with no data (logo, "Opening your diary…"), so it shows
// at once; it then fetches its data (repLoad / adminPageLoad). A salesman's link that no longer
// works is refused by repLoad, which is what tells his phone to wipe the list it kept for that code;
// every such code gets the same light page, so nothing hints whether a link existed.
// A code is only ever written into its own holder's page (his page needs it to save), never
// into anyone else's page, a log or an error.
// Deployed as "execute as owner", access ANYONE_ANONYMOUS, always at the same address.

/** @typedef {{ heading: string, note: string }} PageText */

/** @type {Object<string, PageText>} */
const PAGE_TEXT = {
  none: { heading: "This link doesn't work.", note: 'Ask the admin for a new one.' },
  error: { heading: 'Something went wrong.', note: 'Try again in a minute.' },
};

/**
 * Serves the page for whoever the link says the visitor is.
 * @param {GoogleAppsScript.Events.DoGet} [e]
 * @returns {GoogleAppsScript.HTML.HtmlOutput}
 */
function doGet(e) {
  const code = e && e.parameter ? e.parameter[LINK_PARAM] : undefined;
  try {
    if (!isWellFormedCode_(code)) return renderPage_(PAGE_TEXT.none); // no sheet opened for junk
    // The link check only (ADR-0014): nothing else is read until the page asks for its data.
    const visitor = whoIsVisiting_(code, openSalesDiary_());
    return renderLight_(String(code), visitor.kind === 'owner');
  } catch (error) {
    // Deliberately not logged: keep it simple and keep codes out of logs.
    return renderPage_(PAGE_TEXT.error);
  }
}

/**
 * The light page (spec 015, ADR-0014): App.html with no data but the visitor's own code (his page
 * needs it to ask for its data and to save) and, for a salesman's page, a one-way scramble of it
 * (`kh`: what his phone keeps his list, drafts and waiting saves under, so the code itself is never
 * stored). The admin's link gets Admin.html inside (spec 008); every other code Rep.html, the
 * salesman-only parts the admin's page never carries.
 * @param {string} code the visitor's own link code
 * @param {boolean} admin
 * @returns {GoogleAppsScript.HTML.HtmlOutput}
 */
function renderLight_(code, admin) {
  const template = servedTemplate_('App');
  template.data = JSON.stringify(admin ? { k: code, admin: true } : { k: code, kh: codeHash_(code) });
  template.parts = servedHtml_(HtmlService.createHtmlOutputFromFile(admin ? 'Admin' : 'Rep').getContent());
  return template.evaluate()
    .setTitle(admin ? 'Sales Diary · Admin' : 'Sales Diary')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * A one-way scramble of a link code (spec 015): the first 16 bytes of its SHA-256, as 32 hex digits.
 * @param {string} code
 */
function codeHash_(code) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, code).slice(0, 16)
    .map((b) => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
}

/**
 * Builds the page from Page.html. Google's template escapes every value it prints.
 * @param {PageText} text
 * @returns {GoogleAppsScript.HTML.HtmlOutput}
 */
function renderPage_(text) {
  const template = HtmlService.createTemplateFromFile('Page');
  template.heading = text.heading;
  template.note = text.note;
  return template.evaluate()
    .setTitle('Sales Diary')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * A page's template as phones get it (spec 010): servedHtml_ of the file, before Google fills in
 * its scriptlets, so the page data is never touched.
 * @param {string} file
 * @returns {GoogleAppsScript.HTML.HtmlTemplate}
 */
function servedTemplate_(file) {
  return HtmlService.createTemplate(servedHtml_(HtmlService.createTemplateFromFile(file).getRawContent()));
}

/**
 * A page without its comments and indentation (spec 010, owner S10-3): what the phone downloads
 * gets smaller, and it does exactly the same thing. No build step: git keeps the commented source
 * (ADR-0003). Removed: HTML comments; inside `<script>` / `<style>`, lines that are only a `//`
 * comment (script) or a `/* … *\/` comment; spaces at the start of lines; empty lines. Never
 * touched: the text of a code line (quotes, regex literals, `//` inside a string), `<pre>` /
 * `<textarea>` content, a comment holding a template scriptlet, and the page data (filled in after
 * this). A script block with a template literal (a backtick) or a line ending in a backslash (a
 * string that goes on to the next line) is left exactly as it is. Spec 015 (fix round 2): inside
 * `<style>`, also the spaces around `{`, `}`, `;` and `,` and after a declaration's `:` (see servedCss_).
 * @param {string} html
 */
function servedHtml_(html) {
  const special = /<(script|style|pre|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
  /** @type {string[]} */
  const out = [];
  let at = 0;
  for (const m of html.matchAll(special)) {
    const index = /** @type {number} */ (m.index);
    out.push(servedMarkup_(html.slice(at, index), at === 0));
    const tag = m[1].toLowerCase();
    out.push(tag === 'script' ? servedCode_(m[0], true) : tag === 'style' ? servedCss_(servedCode_(m[0], false)) : m[0]);
    at = index + m[0].length;
  }
  out.push(servedMarkup_(html.slice(at), at === 0));
  return out.join('');
}

/**
 * A style block with its comments gone (servedCode_), made tighter the same way for the browser: no
 * spaces or line breaks around `{`, `}`, `;` and `,`, none after a `:` that follows a name (`color: red`
 * → `color:red`; a selector's ` :not` keeps its space), and no `;` before `}`. Left as it is if it holds
 * a template scriptlet or a quoted string with one of those marks in it (a string's text is never touched).
 * @param {string} element
 */
function servedCss_(element) {
  if (/<\?|"[^"]*[{};,:][^"]*"|'[^']*[{};,:][^']*'/.test(element)) return element;
  return element.replace(/\s*([{};,])\s*/g, '$1').replace(/([\w-]):\s+/g, '$1:').replace(/;}/g, '}')
    .replace(/^(<style[^>]*>)\s*/, '$1').replace(/\s*(<\/style)/, '$1');
}

/**
 * Markup between scripts and styles: HTML comments (unless one holds a scriptlet) and indentation
 * removed. A comment is only ever removed outside a tag: a tag is skipped whole, quoted attribute
 * values included, so `data-x="<!-- -->"` stays. Its first line goes on from the element before
 * it, so it is left as it is. A line break at either end is kept, so elements on either side stay
 * apart as they were (a line break shows as a space between inline elements).
 * @param {string} text
 * @param {boolean} atStart the very start of the page
 */
function servedMarkup_(text, atStart) {
  const pieces = /<!--[\s\S]*?-->|<[A-Za-z!/?][^>"']*(?:(?:"[^"]*"|'[^']*')[^>"']*)*>/g;
  const bare = text.replace(pieces, (piece) => (piece.startsWith('<!--') && !piece.includes('<?') ? '' : piece));
  const lines = bare.split('\n').map((line, i) => (i === 0 && !atStart ? line : line.trimStart()));
  const body = lines.filter((line) => line !== '').join('\n');
  if (lines.length < 2) return body;
  return (lines[0] === '' && !atStart && body ? '\n' : '') + body + (lines[lines.length - 1] === '' ? '\n' : '');
}

/**
 * Whether a block comment is still open after this line, if one was open before it. A plain scan
 * for the comment markers: a marker inside a string or a regex can only make it answer "open"
 * when it isn't, which only makes servedCode_ remove less.
 * @param {boolean} open
 * @param {string} line
 */
function commentOpenAfter_(open, line) {
  for (let at = 0; ;) {
    const next = line.indexOf(open ? '*/' : '/*', at);
    if (next < 0) return open;
    open = !open;
    at = next + 2;
  }
}

/**
 * One `<script>` or `<style>` element (its tags included): comment-only lines and indentation
 * removed (servedHtml_). Conservative: a line is removed only when no comment is open where it
 * starts, and only when it is wholly a comment: a `//` line (script), one whole `/* … *\/`, or a
 * comment over several lines whose first line opens it and whose last line ends it with nothing
 * after. Once a kept line leaves a comment open, nothing more is removed from that element. An
 * element with a backtick anywhere (a template literal) or a line ending in a backslash (a string
 * going on to the next line) is left exactly as it is.
 * @param {string} element
 * @param {boolean} script
 */
function servedCode_(element, script) {
  const lines = element.split('\n');
  if (lines.some((line) => line.includes('`') || /\\\s*$/.test(line))) return element;
  /** One whole comment: opens at the start, closes at the end, nothing else closes in between. */
  const whole = (/** @type {string} */ bare) => bare.startsWith('/*') && bare.length >= 4 && bare.indexOf('*/', 2) === bare.length - 2;
  /** @type {string[]} */
  const kept = [];
  let open = false; // a comment opened on a kept line and not closed yet
  let careful = false; // after that: remove nothing more
  for (let i = 0; i < lines.length; i++) {
    const bare = i === 0 ? lines[i] : lines[i].trimStart();
    if (i > 0 && !careful && !open && !bare.includes('<?')) {
      if ((script && bare.startsWith('//')) || whole(bare)) continue;
      if (bare.startsWith('/*') && bare.indexOf('*/', 2) < 0) {
        let end = i + 1;
        while (end < lines.length && !lines[end].includes('*/')) end++;
        const last = end < lines.length ? lines[end].trim() : '';
        if (last && last.indexOf('*/') === last.length - 2 && !lines.slice(i, end + 1).some((line) => line.includes('<?'))) {
          i = end;
          continue;
        }
      }
    }
    if (bare !== '') kept.push(bare);
    open = commentOpenAfter_(open, bare);
    if (open && i > 0) careful = true;
  }
  return kept.join('\n');
}
