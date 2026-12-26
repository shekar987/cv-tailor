import { matchSensitiveQuestion } from "../../../src/lib/agent/guardrails.ts";
import { answerFor, type AnswerFacts } from "../../../src/lib/answerBank.ts";

export const normal = (s: string) => s.replace(/[*✱]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

export function roleChoice(label: string) {
  return /\b(programmes?|programs?|roles?|positions?|vacancies|vacancy|streams?|tracks?)\b/i.test(label);
}
/** A declaration or a choice of role: never answered from a saved answer or a profile. */
export function manual(label: string) {
  if (roleChoice(label) && !heard(label) &&
      !/^(why|explain|describe|tell us|how|what (?:appeals|attracts|interests|motivates|makes|would))\b/i.test(label.trim())) return true;
  return /\b(consent|agree|agreeing|accept|opt[ -]?in|declare|declaration|certif\w*|attest|confirm|acknowledge|authorise|authorize|privacy|gdpr|terms|subscribe|permission|truthful|accurate|understand|read and|policy)\b/i.test(
    label,
  );
}

/** Optional extras an applicant should never be signed up to by us. */
const EXTRAS = /\b(marketing|newsletter|mailing list|subscribe|sms|text messages?|whatsapp|talent (?:pool|community|network)|(?:future|other|similar) (?:roles?|jobs?|opportunit\w+|vacanc\w+|positions?))\b/i;
/** Privacy notices and "my answers are true". Anything else that says "confirm" is a fact to ask about. */
const NOTICE = /\b(privacy|gdpr|data protection|data consent|(?:my|your|personal|candidate|applicant) (?:personal )?(?:data|information)|terms (?:and|&) conditions|terms of (?:use|service)|(?:true|accurate|correct|truthful)\b.*\b(?:complete|accurate|correct|knowledge|belief)|information .*\b(?:true|accurate|correct))\b/i;

/** A required notice that one press of Send may accept, once its wording has been shown. */
export function notice(label: string) {
  return NOTICE.test(label) && !EXTRAS.test(label) && !matchSensitiveQuestion(label) && !diversity(label) &&
    !/\b(ai|artificial intelligence|chatgpt|relocat\w*|office|years?|experience|convict\w*|criminal)\b/i.test(label);
}
/** The one option that accepts a notice, or -1 when it is not clear. */
export function acceptOption(options: string[]) {
  const yes = options.flatMap((option, i) =>
    /^(?:yes|i (?:agree|accept|acknowledge|consent|confirm|have read|understand)|agreed?|accept(?:ed)?|acknowledged?|confirm(?:ed)?)\b/i.test(option.trim()) &&
    !EXTRAS.test(option) ? [i] : []);
  return yes.length === 1 ? yes[0] : -1;
}

const PREFER_NOT = /\b(prefer not|rather not|decline to|(?:do not|don.?t) (?:wish|want) to)\b/i;
const unique = (options: string[], test: (option: string) => boolean) => {
  const hits = options.flatMap((option, i) => test(option) ? [i] : []);
  return hits.length === 1 ? hits[0] : -1;
};
/** Exact wording first, then a single option that can only mean the same thing. */
export function choice(options: string[], value: string) {
  const want = normal(value);
  const exact = options.findIndex((x) => normal(x) === want);
  if (exact >= 0 || !want) return exact;
  if (want === "yes" || want === "no") return unique(options, x => new RegExp("^" + want + "\\b(?![, ]*(?:but|if|unless|except))").test(normal(x)));
  if (PREFER_NOT.test(want)) return unique(options, x => PREFER_NOT.test(x));
  if (want === "united kingdom") return unique(options, x => /^(?:united kingdom|uk|great britain)\b/.test(normal(x)));
  return -1;
}
export function diversity(label: string) {
  return (
    matchSensitiveQuestion(label)?.key === "diversity" ||
    /\b(gender|race|ethnic\w*|sex|veteran|pronouns|religion|lgbt\w*|racial|transgender|neurodiver\w*|sexual\w*|age (?:group|range|band))\b/i.test(label)
  );
}
export function sensitive(label: string) {
  return (
    !!matchSensitiveQuestion(label) ||
    diversity(label) ||
    /\b(notice|compensation|pay|visa|immigration|work authori[zs]ation)\b/i.test(label)
  );
}
export function heard(label: string) {
  return /\b(?:how|where) did you (?:first |originally )?(?:hear|find out|learn)\b/i.test(label);
}
/** True when an answer only holds for this one employer, so it is never reused for another. */
export function oneEmployer(label: string) {
  return !heard(label) && (roleChoice(label) || manual(label) ||
    /\b(us|our|we|here|this (?:company|team|job|opportunity|business)|the company|before|previously applied)\b/i.test(label) ||
    /\b(convict\w*|criminal|offen[cs]e\w*|dbs)\b/i.test(label));
}
function answerKey(label: string) {
  return heard(label) ? "@heard" : diversity(label) ? "@diversity" : normal(label);
}
/** How to remember an answer for later jobs, or null when it belongs to this job only. */
export function remember(label: string, value: string): { key: string; value: string } | null {
  if (diversity(label)) return PREFER_NOT.test(value) ? { key: "@diversity", value: "Prefer not to say" } : null;
  if (oneEmployer(label) && !/\b(sponsor\w*|visa|right to work)\b/i.test(label)) return null;
  return { key: answerKey(label), value };
}

const UK = /\b(uk|u\.k\.?|united kingdom|britain|england|london)\b/i;
/** Every country Chrome knows by name, except ours, plus the usual short forms. */
const ELSEWHERE = (() => {
  const region = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
  const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
  const names = letters.flatMap(x => letters.map(y => region.of(x + y))).filter((n): n is string => !!n && n !== "United Kingdom");
  const short = ["usa", "u.s.", "america", "eu", "eea", "europe", "european union", "uae", "holland", "czech republic", "ivory coast", "burma"];
  const escape = (n: string) => n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("(?<![a-z])(?:" + [...names, ...short].map(escape).join("|") + ")(?![a-z])");
})();
/** Another country is named, so a UK answer would be wrong. "Tell us" is not the US. */
function elsewhere(label: string) {
  if (ELSEWHERE.test(label.replace(/\bUS\b/g, "usa").toLowerCase())) return true;
  const places = [...label.matchAll(/(?:\b(?:in|within|or|and|for)\s+(?:the\s+)?|[/,&]\s*)([A-Z][a-z]\w*)/g)].map(m => m[1]);
  return places.some(place => !/^(?:United|Kingdom|Great|Britain|England|London|Scotland|Wales|Visa|Skilled|Worker|Graduate|Yes|No|Please|If)$/.test(place));
}

export type Given = { value: string; check?: boolean };
/** The user's own answer to a question, or null when only they can say. `check` marks answers to show before sending. */
export function answer(label: string, saved: Record<string, string>, facts?: AnswerFacts, ukJob = false): Given | null {
  if (manual(label)) return null;
  const match = answerFor(label, facts);
  // The bank matches loosely ("please provide details"). Be sure the form asks about this at all.
  const topic = { start_date: /\b(start|notice|availab\w*|join)\b/i, full_time: /\bfull[\s-]?time\b|\bhours\b/i }[match.key as string] ??
    (/^(?:right|spons|visa)/.test(match.key ?? "") ? /\b(visa|spons\w*|permit|right to work|authori[sz]\w*|eligib\w*|entitled|permitted|allowed|legal\w*|immigration|residency)\b/i : null);
  if (topic && !topic.test(label)) match.answer = match.key = null;
  const visa = ["right_to_work", "sponsorship", "sponsorship_future", "visa_details"].includes(match.key ?? "");
  const key = Object.hasOwn(saved, normal(label)) ? normal(label) : answerKey(label);
  const own = (!oneEmployer(label) || visa) && Object.hasOwn(saved, key) && saved[key]
    ? { value: saved[key], ...(sensitive(label) && !diversity(label) ? { check: true } : {}) } : null;
  if (diversity(label) || !facts || match.blocked || /\b(not|without|outside|except|no longer)\b/i.test(label)) return own;
  if (visa) {
    if (elsewhere(label) || (!UK.test(label) && !ukJob)) return null;
    const limited = facts.rightToWork.status === "time_limited";
    // "Do you need sponsorship?" has no safe answer for a time-limited visa: it
    // could mean today or later. The applicant answers that wording once. A visa
    // with an end date is also not a permanent right to work.
    const unclear = match.key === "sponsorship" || (match.key === "right_to_work" &&
      /\b(permanent\w*|indefinite\w*|unrestricted|unlimited|restrictions?|citizen\w*|settled|ongoing|time limit\w*|expir\w*)\b/i.test(label));
    // Otherwise today's visa details win over an answer saved before they changed.
    return limited && unclear ? own : match.answer ? { value: match.answer, check: true } : own;
  }
  if (/\b(salary|compensation|pay|rate)\b/i.test(label)) {
    // The saved figure is yearly pay in pounds. Any other unit is a different question.
    if (/\b(hour\w*|day|daily|week\w*|month\w*|usd|eur|euros?|dollars?)\b|[$€]/i.test(label)) return own;
    const wanted = /\b(expect\w*|desired|target|looking for)\b/i.test(label) && !/\b(current|previous|last)\b/i.test(label);
    return wanted && facts.salaryExpectation?.trim() ? { value: facts.salaryExpectation.trim(), check: true } : own;
  }
  return own ?? (match.answer ? { value: match.answer, ...(sensitive(label) ? { check: true } : {}) } : null);
}
