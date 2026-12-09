'use strict';
// A fake Google world around the "live-shaped" fixture (spec 017 M2): the Sales Diary tabs as
// plain JSON (sheets.json: made-up names, phones and Rs.), Meta-Data from the shared fixture with
// the 7 current salesmen + the test salesman DSS, and the src/ code loaded from ANY folder (so the
// pre-M2 code and the current code can be run on the same data).

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {
  makeSpreadsheet, makeSpreadsheetApp, makeUtilities, makeLockService, makeCacheService,
  makePropertiesService, makeSession,
} = require('../../helpers/fakes');
const { META_TIME_ZONE, metaDataTabs } = require('../meta-data');

const META_DATA_ID = '11rcjx1eZA9BqwSTIoK66hrs7M8rYisL12GirSzLyrkc';
const SALES_DIARY_ID = '1tuyVPDB33x1Vw8JQYashM4PRQSjGjQq8MBs7l4cJn5Y';
const DIR = __dirname;

/** The team in the fixture: 7 salesmen and the test salesman. */
const TEAM = [['AR', 'North'], ['AUR', 'North'], ['WAK', 'North'], ['SH', 'Center'], ['SJ', 'Center'],
  ['SM', 'Center'], ['IB', 'South'], ['DSS', 'Center']];

/** Dates travel through JSON as { $d: ms }. */
function encode(value, space) {
  return JSON.stringify(value, function replacer(key, v) {
    const raw = this[key];
    return Object.prototype.toString.call(raw) === '[object Date]' ? { $d: raw.getTime() } : v;
  }, space);
}
function decode(text) {
  return JSON.parse(text, (key, v) => (v && typeof v === 'object' && '$d' in v ? new Date(v.$d) : v));
}

function metaTabs() {
  const tabs = metaDataTabs();
  tabs.Rep_Mapping = [['Rep', 'Region'], ...TEAM];
  return tabs;
}

/** Loads every .js file of `srcDir` into one context, as Apps Script does. */
function loadFrom(srcDir, globals) {
  const sandbox = { ...globals };
  const context = vm.createContext(sandbox);
  for (const name of fs.readdirSync(srcDir).filter((n) => n.endsWith('.js')).sort()) {
    vm.runInContext(fs.readFileSync(path.join(srcDir, name), 'utf8'), context, { filename: path.join(srcDir, name) });
  }
  return sandbox;
}

/**
 * @param {string} srcDir folder with the src/*.js files to run
 * @param {Object<string, any[][]>} sheets the Sales Diary tabs (rows as plain values)
 * @param {{ extraGlobals?: object }} [options]
 */
function loadWorld(srcDir, sheets, options = {}) {
  const diary = makeSpreadsheet(sheets, { name: 'Sales Diary' });
  const meta = makeSpreadsheet(metaTabs(), { readOnly: true, timeZone: META_TIME_ZONE, name: 'Meta-Data' });
  const app = makeSpreadsheetApp({ byId: { [SALES_DIARY_ID]: diary, [META_DATA_ID]: meta }, active: diary });
  const props = makePropertiesService();
  const cache = makeCacheService();
  const lock = makeLockService();
  const session = makeSession({ activeEmail: 'owner@example.com', effectiveEmail: 'owner@example.com' });
  const s = loadFrom(srcDir, {
    SpreadsheetApp: app, Utilities: makeUtilities(), LockService: lock, CacheService: cache,
    PropertiesService: props, Session: session, ...(options.extraGlobals || {}),
  });
  return { s, diary, meta, props, cache, app, ui: app._ui };
}

/** The committed fixture, as fresh arrays each call. */
function readSheets() {
  return decode(fs.readFileSync(path.join(DIR, 'sheets.json'), 'utf8'));
}

module.exports = { META_DATA_ID, SALES_DIARY_ID, TEAM, DIR, encode, decode, metaTabs, loadFrom, loadWorld, readSheets };
