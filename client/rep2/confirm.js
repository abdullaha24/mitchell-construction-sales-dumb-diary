// ---- What the v2 page leaves of the v18 "two people, one site" rules (spec 017 M3) ----
// A Log outcome is a fact ("what happened"), not a form over the site, so a save carries no `seen` / `touched` and nothing is
// rebased. The save queue itself is the shared one (client/shared/queue.js, sync.js); these are the names it calls.
var confirmed = {};
// saves whose changes a later, confirmed save carried (none here: no save carries another)
var superseded = {};
// (the part sendNext uses after a "changed" refusal: the main contact as it is now)
function snap(x) { return { contact: { name: (x && x.contactName) || '', phone: (x && x.phone) || '' } }; }
function dropIfCarried(entry) { if (superseded[entry.id]) removeEntry(entry); }
function confirmAll() {}
// A waiting Update of the v18 page (adopted here) that Google answers "changed": the v2 page has no Update form to bring up to
// date (sendNext calls this): nothing to do; Edit forms rebase themselves (data.js changedParty / changedSite); an old v18 Update's retry
// opens the site instead (screens.js retryEntry).
function rebased(u) { return u; }
function rebaseOpenForm() {}
