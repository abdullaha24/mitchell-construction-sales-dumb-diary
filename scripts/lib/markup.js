'use strict';
// Markup tidying for scripts/build.js (ADR-0017). This is what src/webapp.js's `servedMarkup_` did at
// request time before the build step existed (spec 010): HTML comments and indentation are removed,
// so the phone downloads less and the page does exactly the same thing. Scripts and styles are
// minified by esbuild; here they (and <pre> / <textarea>) are left exactly as they are.
// Never touched: a tag's quoted attribute values (`data-x="<!-- -->"` stays), <pre> / <textarea>
// content, a comment holding a template scriptlet (`<?`).

/**
 * Markup between scripts and styles: HTML comments (unless one holds a scriptlet) and indentation
 * removed. A comment is only ever removed outside a tag: a tag is skipped whole, quoted attribute
 * values included. Its first line goes on from the element before it, so it is left as it is. A
 * line break at either end is kept, so elements on either side stay apart as they were (a line
 * break shows as a space between inline elements).
 * @param {string} text
 * @param {boolean} atStart the very start of the page
 */
function markupPart(text, atStart) {
  const pieces = /<!--[\s\S]*?-->|<[A-Za-z!/?][^>"']*(?:(?:"[^"]*"|'[^']*')[^>"']*)*>/g;
  const bare = text.replace(pieces, (piece) => (piece.startsWith('<!--') && !piece.includes('<?') ? '' : piece));
  const lines = bare.split('\n').map((line, i) => (i === 0 && !atStart ? line : line.trimStart()));
  const body = lines.filter((line) => line !== '').join('\n');
  if (lines.length < 2) return body;
  return (lines[0] === '' && !atStart && body ? '\n' : '') + body + (lines[lines.length - 1] === '' ? '\n' : '');
}

/**
 * A page's markup without its comments and indentation. `<script>`, `<style>`, `<pre>` and
 * `<textarea>` elements are copied as they are.
 * @param {string} html
 */
function minifyMarkup(html) {
  const special = /<(script|style|pre|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
  /** @type {string[]} */
  const out = [];
  let at = 0;
  for (const m of html.matchAll(special)) {
    const index = /** @type {number} */ (m.index);
    out.push(markupPart(html.slice(at, index), at === 0));
    out.push(m[0]);
    at = index + m[0].length;
  }
  out.push(markupPart(html.slice(at), at === 0));
  return out.join('');
}

module.exports = { minifyMarkup, markupPart };
