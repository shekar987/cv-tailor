// Is a number of years in an advert the least it asks for, or the most it takes?
// "No more than 2 years" and "up to 2 years" are for people early in their career:
// reading them as "2+ years" told the right people that they fell short (JH-133).
// Import-free. Both sides are cut short before a pattern runs, so the work stays small.

const CEILING_BEFORE =
  /(?:\b(?:between\s+(?:0|zero)\s+and|up\s+to\s+\d{1,2}\s+months?\s+or|(?:no|not)\s+more\s+than|(?:no|not)\s+(?:longer|over|above)\s+than|not\s+exceeding|up\s+to|at\s+(?:the\s+)?most|(?:a\s+)?max(?:imum|\.)?(?:\s+of)?)|[<≤])\s*$/i;
// "Fewer than 2 years" is a most, unless the sentence turns those people away or says "no fewer than".
const UNDER_BEFORE = /\b(?:less\s+than|fewer\s+than|under|below)\s*$/i;
const OVER_BEFORE = /\b(?:more\s+than|over|above)\s*$/i;
const FLOOR_BEFORE = /\b(?:at\s+least|min(?:imum|\.)?(?:\s+of)?|(?:no|not)\s+(?:less|fewer|under)(?:\s+than)?)\s*$/i;
const CEILING_AFTER = /^[^.;:,()\n]{0,60}?\b(?:max(?:imum)?|at\s+(?:the\s+)?most|or\s+under)\s*(?:[.;:,)!?]|$)|^\s*or\s+(?:less|fewer|below)\b/i;
const TURNED_AWAY_AFTER = /^[^.;\n]{0,80}?\b(?:(?:not|cannot|unable\s+to)\s+(?:be\s+)?(?:consider(?:ed)?|accept(?:ed)?|eligible|suitable|progress(?:ed)?)|won['’]t\s+be\s+(?:considered|accepted))/i;
const TURNED_AWAY_BEFORE = /\b(?:do\s+not|don['’]t|please\s+don['’]t|cannot|can['’]t|unable\s+to|not)\s+(?:apply|consider|accept)\b[^.;\n]{0,60}$/i;
const PAIR_BEFORE = /\bmin(?:imum|\.)?\s+(?:of\s+)?(\d{1,2})\s*(?:years?|yrs?)?\s*(?:,|and|to|-|–)?\s*(?:and\s+)?(?:an?\s+)?max(?:imum|\.)?(?:\s+of)?\s*$/i;

const tail = (text: string) => text.slice(-90).replace(/\s+/g, " ");
const head = (text: string) => text.slice(0, 120).replace(/\s+/g, " ");

/** "most": the number is a maximum. "least": the words say it is a minimum. null: the words do not say. */
export function yearsLimit(before: string, after: string, plus = false): "most" | "least" | null {
  const b = tail(before);
  const a = head(after);
  if (FLOOR_BEFORE.test(b)) return "least";
  if (CEILING_BEFORE.test(b)) return "most";
  const turnedAway = TURNED_AWAY_AFTER.test(a) || TURNED_AWAY_BEFORE.test(b);
  if (UNDER_BEFORE.test(b)) return turnedAway ? "least" : "most";
  if (OVER_BEFORE.test(b)) return turnedAway ? "most" : "least";
  if (plus) return "least";
  return CEILING_AFTER.test(a) ? "most" : null;
}

/** "No fewer than 3", "fewer than 3 will not be considered": a minimum, though the words look like a span to pass over. */
export const flippedMinimum = (limit: "most" | "least" | null, before: string) => limit === "least" && UNDER_BEFORE.test(tail(before));

/** The minimum in "minimum 2, maximum 5 years", read from the words before the 5. */
export function pairedMinimum(before: string): number | null {
  const m = PAIR_BEFORE.exec(tail(before));
  return m ? Number(m[1]) : null;
}

/** A number of years, in figures or words. */
export const YEARS = /(?<![\w.,£$€%-])(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen)(?:\s?(\+|plus|or more))?(?:\s?(?:-|–|to)\s?\d{1,2}\+?)?\s?(?:years?|yrs?)\b\+?/gi;

const THEIRS = /\b(?:our|we|we['’](?:ve|re)|us|founders?|founded|established|combined|alongside|learn(?:ing)? from|who (?:has|have))\b/i;
const SEEKS = /\b(?:you|your|looking for|need|require\w*|seek\w*|want|ask|expect|candidates?|applicants?|someone|must)\b/i;
// "With 70,000 partners and 25+ years of experience, Oakline is ...", "With over 20 years of experience in the online
// grocery industry, we strive ...": the employer's own years. Any word about the applicant, or about what is needed,
// keeps it a rule.
const EMPLOYERS_YEARS = /^\W*(?:[Ww]ith|[Oo]ver|[Aa]fter|[Ff]or)\b[^.]{0,160}\byears\b[^.]{0,120},\s*(?:[A-Z][\w&'-]*(?:\s[A-Z][\w&'-]*){0,3}(?:,\s*(?:part|a|an|the)\b|\s(?:is|are|has|have|was|helps?|builds?)\b)|we\b)/;
const ABOUT_THEM = /\b(?:you|your|candidates?|applicants?|must|requir\w+|essential|need\w*|minimum|at least|looking|expect\w*|seek\w*|want\w*|hir(?:e|ing)|plus|bonus|desirable|preferred|advantage\w*|ideal\w*|role|person)\b|,\s*(?:[A-Z][\w&'-]*\s){0,3}(?:Engineers?|Developers?)\s(?:is|are)\b/i;
// A firm counts in tens of years. "Over 5 years of experience with Java, Kotlin is a plus" is asking.
const TEN_OR_MORE = /\b(?:[1-9]\d|ten|twelve|fifteen|twenty|thirty|forty|fifty)\s?(?:\+|plus)?\s?years\b/i;
export const employersYears = (text: string) => EMPLOYERS_YEARS.test(text) && TEN_OR_MORE.test(text) && !ABOUT_THEM.test(text);

/** "Our founders have 15 years of experience", "with 40 years behind us": the years are the company's. */
export function theirYears(text: string): boolean {
  if (employersYears(text)) return true;
  const at = text.search(YEARS), before = text.slice(0, Math.max(0, at));
  return at >= 0 && !SEEKS.test(before) && (THEIRS.test(before.slice(-80)) || /\b(?:behind|between) us\b|\bunder our belt\b/i.test(text.slice(at, at + 80)));
}
