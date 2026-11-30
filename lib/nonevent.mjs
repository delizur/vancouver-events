// Ticketing sites also sell things that aren't events: club memberships,
// fees, donations, passes, merchandise. This spots them by their title so
// they never reach the calendar.
//
// Returns a short reason ("membership", "fee", ...) or null for a real event.

const RULES = [
  ['membership', /\bmemberships?\b|\bmembership info\b/i],
  ['fee', /\bfees?\b/i],
  ['donation', /\bdonat(?:e|ion|ions)\b/i],
  ['pass', new RegExp(
    '\\b(?:season|day|weekly|monthly|annual|term|semester|fall|winter|spring|summer|full[- ]year|multi-?day|punch|parking)\\s+pass(?:es)?\\b'
    + '|\\bseason (?:tickets|packages?|subscriptions?)\\b|\\bpunch ?cards?\\b',
    'i',
  )],
  ['subscription', /\bsubscriptions?\b/i],
  ['merchandise', /\bmerch(?:andise)?\b/i],
  ['rental', /\blocker rentals?\b|\brentals?\s*$/i],
  ['package', /\bcare packages?\b|\breview packages?\b/i],
  ['gift card', /\bgift ?cards?\b|\bgift certificates?\b/i],
  // "AUS Purple Card 2026/27": a student discount card.
  ['membership', /\b(?:purple|member|discount|loyalty|perks?|student) card\b/i],
  ['program', /\bsubsidy program\b/i],
  ['trial', /\bfree[- ]trial\b/i],
  ['registration', /\bregistration\s*$/i],
  // "Happy Holidays! (We're Closed.)" on a venue's calendar.
  ['closure', /\bwe(?:'|’)?re closed\b|^\(?closed\)?$|\bclosed for (?:the )?holidays?\b/i],
  // Organisers' test listings: "testing-showpass2", "Screening TEST".
  // ("[TEST]" marks this project's own invented sample events; those stay.)
  ['test listing', /^testing[-_ ]|(?<!\[)\bTEST\b(?![a-z\]])/],
];

export function nonEventReason(title) {
  const t = String(title || '');
  for (const [reason, re] of RULES) if (re.test(t)) return reason;
  return null;
}
