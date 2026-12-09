// ---- What the v2 page leaves of the v18 "two people, one site" rules (spec 017 M3) ----
// A Log outcome is a fact ("what happened"), not a form over the site, so a save carries no `seen` / `touched` and nothing is
// rebased. The save queue itself is the shared one (client/shared/queue.js, sync.js); these are the names it calls.
var confirmed = {};
// saves whose changes a later, confirmed save carried (none here: no save carries another)
var superseded = {};
function snap() { return {}; }
function dropIfCarried(entry) { if (superseded[entry.id]) removeEntry(entry); }
function confirmAll() {}
function rebaseOpenForm() {}
