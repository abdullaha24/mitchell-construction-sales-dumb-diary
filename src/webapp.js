// @ts-check
// The web app (specs 002, 003, 008, 015). A visitor's link code decides the page:
//   the owner's link → the admin screen (AdminPage, spec 008: people see him as "Admin", owner
//   P7-7); any other code shaped like ours → the salesman's app (RepPage); anything else → "This
//   link doesn't work"; Google failing → "Something went wrong", so nobody thinks a good link was
//   cancelled. The pages are built whole by `npm run build` (ADR-0017); nothing is stripped here.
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
    const diary = openSalesDiary_();
    const visitor = whoIsVisiting_(code, diary);
    // Spec 017 M3/M4: the v2 pages (salesman's and the owner's) only once the sheet is on v2 (the migration's last step).
    return renderLight_(String(code), visitor.kind === 'owner', schemaV2_(diary));
  } catch (error) {
    // Deliberately not logged: keep it simple and keep codes out of logs.
    return renderPage_(PAGE_TEXT.error);
  }
}

/**
 * The light page (spec 015, ADR-0014): the page with no data but the visitor's own code (his page
 * needs it to ask for its data and to save) and, for a salesman's page, a one-way scramble of it
 * (`kh`: what his phone keeps his list, drafts and waiting saves under, so the code itself is never
 * stored). The admin's link gets AdminPage (spec 008); every other code RepPage, which carries the
 * salesman-only parts the admin's page never has. Both are built whole, comments and indentation
 * gone, by `npm run build` (ADR-0017): `data` is the only scriptlet in them.
 * @param {string} code the visitor's own link code
 * @param {boolean} admin
 * @param {boolean} [v2] the sheet is on v2 (spec 017): a salesman gets RepPage2 (M3); the admin gets AdminPage2 (M4),
 *   with this code's version and the web app's address (`v`, `u`: the "New version — tap to reload" bar's link)
 * @returns {GoogleAppsScript.HTML.HtmlOutput}
 */
function renderLight_(code, admin, v2 = false) {
  const template = HtmlService.createTemplateFromFile(admin ? (v2 ? 'AdminPage2' : 'AdminPage') : (v2 ? 'RepPage2' : 'RepPage'));
  template.data = JSON.stringify(admin ? (v2 ? { k: code, admin: true, v: APP_VERSION, u: WEB_APP_URL } : { k: code, admin: true })
    : { k: code, kh: codeHash_(code) });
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
