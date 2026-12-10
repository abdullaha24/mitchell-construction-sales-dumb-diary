var loads = 0;
// STATE MODEL of the list load (v2 only: behind `owesLoads`, state.js; the v18 and Admin pages load as they always did).
// A load is IDLE (loadBusy 0), IN FLIGHT (loadBusy = its start time, under 2 minutes) or STUCK (in flight for 2 minutes or more).
//  * refreshAll while one is in flight never starts another: it only sets loadAgain (a real new ask). A stuck one is replaced (the old reply is ignored).
//  * loadOwed is set by: a failed load, a stale reply, a loadAgain seen at a reply. It is cleared only by a reply that is not stale and had no
//    loadAgain. loadAgain is cleared at every reply or failure (it became loadOwed).
//  * The owed ask (sendNext, when nothing is being sent) starts a load only when none is in flight (loadOwed / loadAgain set, or the load is stuck).
//    So at most one load is ever in flight, and loads STOP once one succeeds with nothing applied since it started.
//  * STALE = something was applied (a save's reply, a card shown) after the load started: its reply is older than that. What was applied
//    since is applied again over it (appliedLog, in order), and the load stays owed. The first load (no data yet) is never stale.
//  * After a load the queue shows its LIVE cards again (waiting or no-signal saves: they will still be sent). A DEAD entry (refused or
//    "Not sure") shows what the sheet says (its own load data): its card is never put back.
//  * `before` (a retry of a Met / No answer / win): the site as he saw it when he made it, put back so the same outcome is a real change again.
//    When Google answers "changed" or "Not sure" it becomes the sheet's current card, so the retry sends the current stage.
// INVARIANTS: (1) at most one load in flight; (2) a load reply never leaves older data than a save already applied; (3) loads stop once
// one succeeds with nothing applied since; (4) nothing dead is shown again from the queue; (5) an order is on his page once.
var loads = 0;
var loadOwed = 0, loadBusy = 0, loadAgain = 0, applied = 0, appliedLog = [];
function loadFlying() { return loadBusy && Date.now() - loadBusy < 120000; }
function refreshAll(onFail) {
  if (owesLoads && fresh && loadFlying()) { loadAgain = 1; return; }
  var n = ++loads, since = applied, v2 = owesLoads && fresh;
  if (v2) { loadBusy = Date.now(); appliedLog = []; loadAgain = 0; } // (this load serves the asks made so far)
  function over() { if (v2) loadBusy = 0; }
  var run = gs((r) => {
    // (before his data came, any reply with it counts: one late, after Try again, too)
    if (dead || (n !== loads && (fresh || !r || !r.ok))) return;
    if (!r || !r.ok) { if (v2) { loadOwed = 1; loadAgain = 0; } over(); if (onFail) onFail(); return; }
    store(DEAD_KEY, null);
    var keepK = k, first = !fresh;
    data = r; data.k = keepK; setClock();
    fresh = true;
    confirmAll(data.sites);
    // a reply older than something applied meanwhile never undoes it: what was applied since it started is applied again over it (in
    // the order it came), then the saves still waiting show their cards (the newest word); the load stays owed
    var stale = owesLoads && !first && applied !== since;
    if (stale) appliedLog.forEach((l) => { if (hooks.reapply) hooks.reapply(l); });
    queue.forEach((e) => { if (!owesLoads || !(e.dead || e.refused)) showCard(e.card); });
    // (asked for again while it was on its way: one more follows, by sendNext when nothing is being sent)
    if (owesLoads) { loadOwed = stale || loadAgain ? 1 : 0; loadAgain = 0; }
    over();
    loadState();
    if (ADMIN) adminLoaded(); else if (repFresh(first) === 'stop') return;
    redraw();
    rebaseOpenForm();
    resend(first);
    sendNext();
  }, (e) => {
    if (n !== loads) return;
    // Spec 015: Google says this link no longer works: his phone forgets what it kept for it.
    if (!ADMIN && /doesn't work/.test(readable(e))) return repGone(readable(e));
    if (v2) { loadOwed = 1; loadAgain = 0; }
    over();
    if (onFail) onFail(e);
  });
  if (ADMIN) run.adminPageLoad(k); else run.repLoad(k);
}
// Opening (spec 015): "Opening your diary…" (or his kept list, greyed, "Updating…"), then his data.
function load() {
  loadState();
  var f = (e) => { if (!fresh) loadState(e ? readable(e) : 'Something went wrong. Try again.'); };
  refreshAll(f);
  // no answer at all: like a save, given up on (a late reply still counts)
  clearTimeout(load.t);
  load.t = setTimeout(f, GIVE_UP_MS, { message: 'no signal' });
}
function loadState(err) {
  var kept = !!data.sites, m = $('loadMsg');
  $('opening').hidden = kept || !!err;
  m.hidden = fresh || (!kept && !err);
  m.textContent = !err ? 'Updating…' : !/no signal/.test(err) ? err
    : kept ? 'No signal. Showing your list from ' + shortDay(data.today) + '.' : "Couldn't open your diary: no signal.";
  $('loadRetry').hidden = fresh || !err;
  unsentBanner();
  document.body.className = !kept ? 'nodata' : fresh ? '' : 'stale';
}
// Saves made on a kept list wait in the queue until Google's data has come (spec 015).
function sendNext() {
  if (sending || !fresh) return;
  var entry = null;
  for (var i = 0; i < queue.length; i++) if (queue[i].status === 'saving' && !(hooks.wait && hooks.wait(queue[i]))) { entry = queue[i]; break; }
  if (!entry) { if (owesLoads && (loadOwed || loadAgain || loadBusy) && !loadFlying() && !asking && !queue.some((q) => q.status === 'checking')) refreshAll(); return; }
  sending = true;
  entry.slow = false;
  var settled = false;
  function release() {
    if (settled) return false;
    settled = true;
    clearTimeout(slow); clearTimeout(giveUp);
    sending = false;
    return true;
  }
  var slow = setTimeout(() => { entry.slow = true; redraw(); }, SLOW_MS);
  var giveUp = setTimeout(() => {
    if (!release()) return;
    failSave(entry, 'Not saved: no signal.', 0);
    dropIfCarried(entry);
    saveQueue();
    redraw();
    sendNext();
  }, GIVE_UP_MS);
  var run = gs((r) => {
      var mine = release();
      if (r && r.ok) {
        // honoured even if it arrives after the give-up
        applySuccess(entry, r);
      } else if (mine) {
        // Google answered why: refused, never sent again by itself (spec 015).
        failSave(entry, (r && r.message) || 'Something went wrong.', 1);
        // Not sure it was saved (spec 017 fix rounds 4-5): Google began this save and then failed, and will never run
        // this save ID again. The site as the sheet has it replaces his copy. A new site that did land is simply
        // his list's real card now (the entry and its temporary card go: "Saved earlier"); one that never landed
        // stays as a dead entry. Anything else is opened on the site screen (retry), and he saves again if needed.
        if (r && r.unsure) {
          entry.dead = 1;
          if (r.site) {
            var seen = ADMIN ? adminMerge(r.site) : r.site;
            showCard(seen);
            confirmed[seen.id] = snap(seen);
            if (entry.fn === 'repAddSite') {
              removeEntry(entry);
              data.sites = data.sites.filter((x) => x.id !== entry.card.id);
              // (the page names what the save made: forms and saves that named the temporary customer / site name the real one; the real
              // customer and site arrive with the load that follows)
              if (hooks.landed) hooks.landed(entry, r);
              if (!ADMIN) repKeep();
              if (owesLoads) refreshAll();
              toast('Saved earlier — here it is.');
            } else if (!entry.card.x) { entry.card = clone(seen); if (entry.before) entry.before = clone(seen); }
          }
        }
        // Changed by someone else since the form was opened (spec 008): show it as it is now.
        if (r && r.changed && r.site) {
          var cur = ADMIN ? adminMerge(r.site) : r.site;
          showCard(cur);
          if (!entry.card.x) entry.card = clone(cur);
          if (entry.before) entry.before = clone(cur); // (a retry sends the stage the sheet has now)
          confirmed[cur.id] = snap(cur);
          // His changes stay; the rest now shows the site as it is (spec 008).
          if (entry.state && entry.state.seen) entry.state = rebased(entry.state, cur);
          // Edit details: the main contact as it is now (spec 011).
          if (entry.fn === 'repEditSite') {
            if (hooks.changedSite) hooks.changedSite(entry, cur);
            else Object.assign(entry.state, { contactName: cur.contactName, phone: showPhone(cur.phone), saw: snap(cur).contact, newPerson: null });
          }
        }
        // A customer changed by someone else since the form opened (v2): its page puts the customer as it is now under his typing
        if (r && r.changed && r.party && hooks.changedParty) hooks.changedParty(entry, r.party);
        dropIfCarried(entry);
        saveQueue();
        redraw();
      }
      if (mine) sendNext();
    }, (error) => {
      if (!release()) return;
      var message = readable(error);
      failSave(entry, message, refusedError(message));
      dropIfCarried(entry);
      saveQueue();
      redraw();
      sendNext();
    });
  // A save kept for more than 5 hours says so (`lateRetry`). Since spec 017 fix round 2 the server no longer needs
  // it: with Google's memory gone it finds the one-time ID in the sheet's save_id column, however old. Still sent
  // (with the time of the first send kept across re-saves, `first`); the "which landed" answer is certain for any age. (Not stored with it.)
  var input = lateInput(entry);
  if (entry.fn === 'repAddSite') run.repAddSite(k, input);
  // (spec 017 M3: orders and customers: `siteId` holds the order's or customer's ID where the call is about one)
  else if (/^rep(Add|Edit)Party$|^repAddOrder$/.test(entry.fn)) run[entry.fn](k, entry.siteId ? entry.siteId : input, entry.siteId ? input : undefined);
  else if (/^rep(Fix|Cancel)Order$/.test(entry.fn)) run[entry.fn](k, entry.siteId, input);
  else if (entry.fn === 'repUpdateSite') run.repUpdateSite(k, entry.siteId, input);
  else if (entry.fn === 'repSnoozeSite') run.repSnoozeSite(k, entry.siteId, input);
  else if (entry.fn === 'adminPageUpdateSite') run.adminPageUpdateSite(k, entry.siteId, input);
  else run.repEditSite(k, entry.siteId, input);
}
// What goes to Google: the save, marked late when its first send (kept across re-saves of the same ID) is old.
function lateInput(entry) {
  return Date.now() + clockGap - firstOf(entry) > LONG_MS ? Object.assign({}, entry.input, { lateRetry: true }) : entry.input;
}
// Tapping a card that didn't save reopens it exactly as he left it, with the reason. It stays
// in the queue (still "Not saved") until he saves it again; Back keeps it.
function retry(entry) {
  // A save Google began and then failed is dead under its ID (spec 017 fix rounds 4-5). A new site or Edit details form
  // opens with a NEW save ID; an Update / ✓ Met / order is not reopened at all (see below).
  var wasDead = !!entry.dead;
  entry.dead = 0;
  if (hooks.retry) return hooks.retry(entry, wasDead);
  if (wasDead && entry.state && (entry.fn === 'repAddSite' || entry.fn === 'repEditSite')) {
    entry.state.saveId = newSaveId();
    retrying = entry; // (so the queue's merge in saveQueue() below can't bring `dead` back)
    // (a new site that never landed: its temporary card is renamed to the new ID, so Back leaves list and banner agreeing)
    if (entry.fn === 'repAddSite') {
      var temp = entry.card.id;
      entry.card.id = 'new-' + entry.state.saveId;
      data.sites.forEach((x) => { if (x.id === temp) x.id = entry.card.id; });
      if (!ADMIN) repKeep();
      redraw();
    }
    saveQueue();
  }
  if (entry.fn === 'repSnoozeSite') {
    openSnooze(entry.siteId, entry);
    $('snoozeProblem').textContent = entry.message + ' Tap a day again.';
    $('snoozeProblem').hidden = false;
    return;
  }
  if (entry.fn === 'repAddSite') {
    showForm('', entry);
  } else if (entry.fn === 'repEditSite') {
    showSite(entry.siteId);
    showForm(entry.siteId, entry);
  } else if (wasDead) {
    // An Update / ✓ Met / order Google began and failed: the site as the sheet has it (its orders and stage), not his form.
    // The dead save goes; he saves again from here if he still needs to.
    removeEntry(entry);
    // His typing is kept: the Update draft (his note and what he picked, on the site as the sheet has it, with a new save
    // ID), or the order's note and Cash / Credit with the Rs. left blank (the one value that could be counted twice).
    var now = siteById(entry.siteId), st = entry.state;
    if (now && st && !entry.quick) {
      // (never over a draft he has typed since: that one is newer)
      var orderKey = DRAFT_KEY + '.order.' + entry.siteId;
      if (entry.input.order) { if (!fetchStored(orderKey)) store(orderKey, { value: '', terms: st.terms || '', note: st.note || '', saveId: newSaveId() }); }
      else if (!fetchStored(updKey(entry.siteId))) store(updKey(entry.siteId), rebased(st, now));
    }
    saveQueue();
    showSite(entry.siteId);
    problemHere('Not sure it was saved. Check the site, then save again if needed.');
    return;
  } else if (entry.input.order) {
    showSite(entry.siteId);
    repOrder(entry);
  } else {
    showSite(entry.siteId, entry);
  }
  problemHere(/(save again|to check)\.$/i.test(entry.message) ? entry.message : entry.message + ' Check and tap Save again.');
}
function problemHere(text) {
  var box = screen === 'site' ? $('u-problem') : screen === 'order' ? $('o-problem') : $('formNote');
  box.textContent = text; box.hidden = false; toast(text, true);
}
// Saves left over from last time (the app was closed while sending): kept as they were, and
// asked about and sent again once Google's data has come (resend). Spec 015: also for the
// version before, sorted refused / not sent once.
function loadQueue() {
  var stored = null;
  try { stored = JSON.parse(localStorage.getItem(QUEUE_KEY) || 'null'); } catch (e) { stored = null; }
  if (Array.isArray(stored)) stored.forEach(addStored);
}
function addStored(e) {
  var q = e && queue.find((x) => x.id === e.id);
  var wasLive = !!q && !q.dead; // (before the refusal below marks it dead: the card still has to come over)
  // (the same save, as another tab has it: its refusal and tries count here too, and its "not
  // sent" once this tab only knew it as on its way there)
  if (q && q.at === e.at && q !== retrying && e.status === 'failed' && (e.refused || q.status === 'checking')) {
    Object.assign(q, { status: 'failed', refused: e.refused, failed: 1, message: e.message, wait: e.wait, h: 0, dead: e.dead || q.dead });
  }
  if (q && q.at === e.at) q.tries = Math.max(q.tries || 0, e.tries || 0);
  // (the same save, as another tab has it now: what it waits for and the real IDs it was renamed to come over too)
  if (q && q.at === e.at && e.input) {
    ['partyId', 'siteId'].forEach((f) => { if (/^(p|new)-/.test((q.input || {})[f] || '') && /^[PS]\d/.test(e.input[f] || '')) q.input[f] = e.input[f]; });
    if (/^(p|new)-/.test(q.siteId || '') && /^[PS]\d/.test(e.siteId || '')) q.siteId = e.siteId;
    // (`wfDone`: the wait is over; once over it is never brought back by a copy that was written before)
    // (`wfDone`: the TIME the wait ended. The newer of an end and a wait wins, so a copy written before a second "Not sure" never ends
    // the new wait, and an old stored wait never comes back after its end)
    if (e.wfDone && !(q.waitFor && q.waitFor.at > e.wfDone)) { q.wfDone = Math.max(q.wfDone || 0, e.wfDone); if (q.waitFor && q.waitFor.at <= q.wfDone) delete q.waitFor; }
    if (e.waitFor && !q.waitFor && e.waitFor.at > (q.wfDone || 0)) q.waitFor = e.waitFor;
  }
  // (the other tab learnt this save is dead: it and its card, the site as the sheet has it, go here too)
  if (q && q.at === e.at && e.dead && e.card && q !== retrying && wasLive) {
    q.dead = 1;
    if (q.fn !== 'repAddSite') { q.card = e.card; showCard(e.card); }
  }
  if (q || !e || !e.card || !e.state) return;
  // (one on its way in another tab is left to it until it would have given up: see due)
  if (e.v && e.status === 'saving') e.h = 1;
  oldEntry(e, Date.now() + clockGap);
  if (e.status !== 'failed') e.status = 'checking';
  queue.push(e);
  if (e.fn !== 'repAddSite' || !siteById(e.card.id)) showCard(e.card);
}
// Only one open tab sends waiting saves by itself (spec 015): the one that claimed it last,
// until it hasn't said so for 2.5 minutes.
function sender() {
  var now = Date.now(), l = fetchStored(TAB_KEY);
  if (l && l.t !== TAB && now - l.at < 150000) return false;
  store(TAB_KEY, { t: TAB, at: now });
  return true;
}
// Waiting saves go again by themselves: first Google is asked which already landed (a save
// older than 5 hours is also looked for in its history; if that can't tell, he is asked to
// check it); the rest join the queue again, oldest first. Never one Google refused.
function resend(now) {
  if (fresh) syncQueue();
  var list = queue.filter((e) => due(e) && e !== retrying), at = Date.now() + clockGap, since = 0, mine, t;
  if (!fresh || asking || !list.length || (!now && Date.now() - lastAsk < 10000)) return;
  // (a tab claims the right to send only when it has something to send)
  mine = sender();
  // (asked from 10 minutes before the oldest: the server says from when it looked)
  list.forEach((e) => { if (at - firstOf(e) > LONG_MS && (!since || firstOf(e) - 6e5 < since)) since = firstOf(e) - 6e5; });
  function settle(r) {
    if (mine && asking !== tag) return;
    clearTimeout(t);
    asking = 0;
    // (a tab that could not even ask — no signal — lets go of the claim, so a tab that has signal can send)
    if (!r && mine && (fetchStored(TAB_KEY) || {}).t === TAB) store(TAB_KEY, null);
    list.forEach((e) => {
      // (he retried it meanwhile, or it went)
      if (queue.indexOf(e) < 0 || !due(e) || e === retrying) return;
      if (!r || !mine) {
        if (e.status === 'checking') failSave(e, mine ? 'Not saved: no signal.' : 'Not sent yet.', 0);
      } else if (r.landed.indexOf(e.id) >= 0) {
        removeEntry(e);
        if (e.fn === 'repAddSite') data.sites = data.sites.filter((s) => s.id !== e.card.id);
        r.got = 1;
      } else if ((r.unsure || []).indexOf(e.id) >= 0) {
        // (it began writing and then failed: send it. Google finds its entry, never runs it again, and answers with the
        // site as the sheet has it, which sendNext shows: his own optimistic card is never left standing in for it)
        e.status = 'saving';
      } else if (e.old || (at - firstOf(e) > LONG_MS && !(r.from <= firstOf(e) - 6e5))) {
        failSave(e, 'Not sure it was saved. Open it to check.', 1);
      } else e.status = 'saving';
    });
    saveQueue();
    if (r && r.got) refreshAll();
    redraw();
    sendNext();
  }
  if (!mine) return settle();
  var tag = asking = lastAsk = Date.now();
  t = setTimeout(settle, GIVE_UP_MS);
  gs((r) => { settle(r && r.ok ? r : null); }, () => { settle(); })
    [ADMIN ? 'adminPageSaveStatus' : 'repSaveStatus'](k, list.map((e) => e.id), since || undefined);
}
// The red banner (spec 015): only saves that failed at least once; tap to see them.
var banList = 0;
function unsentBanner() {
  var no = 0, yet = 0, b = $('unsent');
  // (saves made on the kept list count too once the opening has failed)
  queue.forEach((e) => { if (e.failed || !$('loadRetry').hidden) e.refused && e.status === 'failed' ? no++ : yet++; });
  b.textContent = no ? no + ' not saved' + (yet ? ' · ' + yet + ' not sent yet' : '') + '. Tap to see.'
    : yet + " not sent yet. They'll go when you have signal.";
  b.hidden = !no && !yet;
}
function renderSave() {
  var save = $('save');
  var c = screen === 'site' && upd.contact;
  var asking = confirmNoNumber && (c ? !c.phone.trim() : screen === 'form' && mode.kind === 'new' && !form.phone.trim());
  save.textContent = asking ? 'Save without a number?' : 'Save';
  save.className = 'big' + (asking ? ' warn' : '');
  save.disabled = false;
}
function clearProblem() {
  $('formNote').hidden = true;
  $('u-problem').hidden = true;
  $('toast').style.display = 'none';
}
