// ---- List: three tabs (spec 006) ----
function isOpenSite(s) { return !has(rules().closedStages, s.stage); }
function inChase(s, today) { return isOpenSite(s) && (!s.followUp || s.followUp <= today); }
function isHot(s) { return has(rules().hotStages || [], s.stage); }
// The Rs. value his card shows (Rate Quoted / Won), or 0.
function shownValue(s) { return s.value && has(rules().valueStages, s.stage) ? Number(s.value) : 0; }
function dayNumber(key) { var p = key.split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]) / 86400000; }
// Follow-up date oldest first (none first), then newest site first (data.sites is newest first).
function byFollowUp(a, b) {
  if (a.s.followUp !== b.s.followUp) return a.s.followUp < b.s.followUp ? -1 : 1;
  return a.i - b.i;
}
function isFailed(s) { var e = entryFor(s.id); return !!(e && e.status === 'failed'); }

// ---- Site card helpers (spec 007) ----
// Days since the last real Update (adding the site or an Update save; never Snooze or Edit
// details, owner P6-2), or -1 if unknown.
function daysSinceWorked(s, today) { return s.worked ? dayNumber(today) - dayNumber(s.worked) : -1; }
// Going cold (owner Q5): Sample / Trial or Rate Quoted, no real Update for 7 days or more.
function coldDays(s, today) {
  var days = daysSinceWorked(s, today);
  return isHot(s) && days >= (rules().coldDays || 7) ? days : 0;
}
function coldTag(days) { return el('span', 'Going cold · no update for ' + days + ' days', 'tag cold'); }
// "22 Oct", or "22 Oct 2025" for another year.
function dayLabel(key, today) { return shortDay(key) + (key.slice(0, 4) !== today.slice(0, 4) ? ' ' + key.slice(0, 4) : ''); }
// The last-spoken line: his last note and the day he wrote it.
function saidLine(s, today) { return s.noteDay ? dayLabel(s.noteDay, today) + ': ' + s.note : s.note; }
// WhatsApp for a mobile: a Pakistani 03… number, or one from abroad. A landline has none.
function hasWhatsApp(phone) { return /^923\d{9}$/.test(phone) || !/^92/.test(phone); }
// Links are only ever built from a number in the stored form (digits, 92… for Pakistan).
function isStoredPhone(phone) { return typeof phone === 'string' && phone !== '' && tidyPhone(phone) === phone; }
// A link or button inside a card does only its own job: it never opens the site screen.
function ownTap(node, onTap) {
  node.addEventListener('click', (e) => { e.stopPropagation(); if (onTap) onTap(e); });
  return node;
}
function linkButton(text, href, cls, target) {
  var a = el('a', text, cls);
  a.href = href;
  a.target = target;
  if (target === '_blank') a.rel = 'noopener';
  return ownTap(a);
}
// Call / WhatsApp (not logged, P6-4), and Snooze when asked. Null when there is nothing to show.
function buttonRow(s, withSnooze) {
  var row = el('div', undefined, 'btnrow');
  if (isStoredPhone(s.phone)) {
    // Google shows the app in a frame: the dialer is opened from the top page, WhatsApp in a new one.
    row.put(linkButton('Call', 'tel:+' + s.phone, 'call', '_top'));
    if (hasWhatsApp(s.phone)) row.put(linkButton('WhatsApp', 'https://wa.me/' + s.phone, 'wa', '_blank'));
  }
  if (withSnooze) row.put(snoozeButton(s));
  return row.childNodes.length ? row : null;
}
function snoozeButton(s) { return ownTap(el('button', 'Snooze', 'snooze'), () => { openSnooze(s.id); }); }
// Snooze shows on a due site (in Today's Chase) that is saved and has no save of its own on the way.
function canSnooze(s, today) { return inChase(s, today) && !entryFor(s.id) && !/^new-/.test(s.id); }
