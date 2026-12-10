// @ts-check
// The salesman's v2 page (spec 017 M3, §4): what repLoad brings once the sheet is on v2, and the public functions that
// are new in M3 (customers, orders). Each one first checks a working salesman link (requireRep_ inside forSalesman_),
// and every reply holds only HIS customers, sites and orders (ADR-0004); a customer's orders are shown to him while
// the customer is his (credit stays with whoever won: only his own orders can be fixed or cancelled).

/** At most this many orders are sent on open (newest first); `more` says there were more. */
const ORDERS_SENT = 600;

const OLD_DIARY_MESSAGE = 'The diary is being updated. Reload the page and try again.';

/**
 * His page's data on a v2 sheet: his customers (with their order totals), sites, orders, the pick-lists with the
 * one-tap context tags, his scoreboard and target, and Google's clock.
 * @param {HisSelf} salesman
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} diary
 */
function loadV2_(salesman, diary) {
  const lists = readTab_(diary, DIARY_TABS.lists);
  const sitesTab = readTab_(diary, DIARY_TABS.sites);
  const partiesTab = readTab_(diary, DIARY_TABS.parties);
  const ordersTab = readTab_(diary, DIARY_TABS.orders);
  const now = new Date();
  // Orders are read ONCE: the scoreboard counts from the same read (the month's total is the header's too).
  const allFacts = readOrderFacts_(diary, ordersTab, partiesTab);
  /** @type {ReturnType<typeof scoreboardFor_> | undefined} */
  let scoreboard;
  try {
    scoreboard = scoreboardFor_(diary, salesman, now, sitesTab, allFacts);
  } catch (e) { /* left out */ }
  const mine = partiesTab.rows.filter((r) => text_(r.party_id) && tidyCode_(r.rep) === salesman.rep);
  const ids = new Set(mine.map((r) => text_(r.party_id)));
  const his = allFacts.filter((o) => o.rep === salesman.rep || ids.has(o.party));
  const facts = his.filter((o) => o.status === 'ok');
  // Orders whose Won site was moved back since (`reopened`) still count in a month that had already ended when it happened
  // (S9-14): the page counts them there only (`rc` = when), never in the customer's own totals.
  const reopened = his.filter((o) => o.status === 'reopened' && o.cancelledAt !== null);
  facts.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : b.createdAt - a.createdAt || b.row - a.row));
  /** @type {Object<string, { n: number, rs: number, last: string }>} */
  const totals = {};
  for (const o of facts) {
    if (!ids.has(o.party)) continue;
    const t = totals[o.party] || (totals[o.party] = { n: 0, rs: 0, last: '' });
    t.n++;
    t.rs += o.value;
    if (o.day > t.last) t.last = o.day;
  }
  return {
    ok: true,
    v2: 1,
    rep: salesman.rep,
    region: salesman.region,
    today: dayKey_(now),
    now: now.getTime(),
    target: salesman.target,
    parties: mine.map((r) => ({ ...partyCoreOf_(r), ...(totals[text_(r.party_id)] || { n: 0, rs: 0, last: '' }) })),
    sites: sitesOf_(sitesTab, salesman.rep),
    orders: facts.slice(0, ORDERS_SENT).map((o) => cardForRep_(o, salesman.rep)),
    reopened: reopened.map((o) => ({ ...cardForRep_(o, salesman.rep), rc: o.cancelledAt })),
    ...(facts.length > ORDERS_SENT ? { more: true } : {}),
    ...choicesFor_(lists, salesman.region),
    outcomeTags: outcomeTagsOf_(lists),
    rules: { ...pageRules_(), orderDaysBack: ORDER_DAYS_BACK, zombiePushes: ZOMBIE_PUSHES, noAnswerResets: NO_ANSWER_RESETS_PUSHES },
    ...(scoreboard ? { scoreboard } : {}),
  };
}

/**
 * A save's reply as the page gets it: a save sent again with changes after its first one landed is never run again
 * (the page is told).
 * @param {SaveOutcome} outcome
 */
function replyOf_(outcome) {
  return outcome.repeat && outcome.changed && outcome.result && outcome.result.ok ? { ...outcome.result, notice: ALREADY_SAVED_MESSAGE } : outcome.result;
}

/**
 * Edits one of his customers (Edit party).
 * @param {any} k his link code
 * @param {any} partyId
 * @param {any} input { name, buyerType, contactName, phone, area, newPerson, saveId }
 */
function repEditParty(k, partyId, input) {
  return forSalesman_(() => {
    const { salesman, diary } = requireRep_(k);
    if (!schemaV2_(diary)) return fail_(OLD_DIARY_MESSAGE);
    return replyOf_(saveEditParty_(diary, salesman, partyId, input, new Date(), saveIdOf_(input)));
  });
}

/**
 * Adds an order for one of his customers (or a new one), on one of its open sites (it wins) or directly (S17-12: the
 * order day is today, yesterday or up to 7 days back).
 * @param {any} k his link code
 * @param {any} input { partyId | party, siteId?, value, terms, products?, note?, orderDay?, saveId }
 */
function repAddOrder(k, input) {
  return forSalesman_(() => {
    const { salesman, diary } = requireRep_(k);
    if (!schemaV2_(diary)) return fail_(OLD_DIARY_MESSAGE);
    return replyOf_(saveAddOrder_(diary, salesman, input, new Date(), saveIdOf_(input)));
  });
}

/**
 * Fixes one of his own orders, any time (S17-10): Rs., Cash / Credit, products, note, order day.
 * @param {any} k his link code
 * @param {any} orderId
 * @param {any} input { value?, terms?, products?, note?, orderDay?, saveId }
 */
function repFixOrder(k, orderId, input) {
  return forSalesman_(() => {
    const { salesman, diary } = requireRep_(k);
    if (!schemaV2_(diary)) return fail_(OLD_DIARY_MESSAGE);
    return replyOf_(saveFixOrder_(diary, salesman, orderId, input, new Date(), saveIdOf_(input)));
  });
}

/**
 * Cancels one of his own orders, any time (S17-10): it counts nowhere from then on.
 * @param {any} k his link code
 * @param {any} orderId
 * @param {any} input { saveId }
 */
function repCancelOrder(k, orderId, input) {
  return forSalesman_(() => {
    const { salesman, diary } = requireRep_(k);
    if (!schemaV2_(diary)) return fail_(OLD_DIARY_MESSAGE);
    return replyOf_(saveCancelOrder_(diary, salesman, orderId, input, new Date(), saveIdOf_(input)));
  });
}

/**
 * An order as a salesman's page gets it. The save ID (`sid`, which lets his page tell a temporary order from the real one) goes only
 * with his own orders: another salesman's save IDs are not his to know.
 * @param {OrderFact} o
 * @param {string} rep
 */
function cardForRep_(o, rep) {
  const mine = o.rep === rep;
  const card = orderCard_(o);
  if (!mine) delete card.sid;
  return { ...card, mine };
}
