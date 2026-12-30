import { matchSensitiveQuestion } from "../../../src/lib/agent/guardrails.ts";
import { answerFor, normaliseQuestion, type AnswerFacts } from "../../../src/lib/answerBank.ts";

export const normal = (s: string) => s.replace(/[*✱]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

export function roleChoice(label: string) {
  return /\b(programmes?|programs?|roles?|positions?|vacancies|vacancy|streams?|tracks?)\b/i.test(label);
}
/** A declaration or a choice of role: never answered from a saved answer or a profile. */
export function manual(label: string) {
  if (roleChoice(label) && !heard(label) && !VISA.test(label) &&
      !/^(why|explain|describe|tell us|how|what (?:appeals|attracts|interests|motivates|makes|would))\b/i.test(label.trim())) return true;
  return /\b(consent|agree|agreeing|accept|opt[ -]?in|declare|declaration|certif\w*|attest|confirm|acknowledge|authorise|authorize|privacy|gdpr|terms|subscribe|permission|truthful|accurate|understand|read and|policy)\b/i.test(
    label,
  );
}

/** Optional extras an applicant should never be signed up to by us. */
const EXTRAS = /\b(marketing|promotion\w*|partners?|careers list|suitable|newsletter|mailing list|subscribe|sms|text messages?|whatsapp|talent (?:pool|community|network)|(?:future|other|similar) (?:roles?|jobs?|opportunit\w+|vacanc\w+|positions?))\b/i;
/** Privacy notices and "my answers are true". Anything else that says "confirm" is a fact to ask about. */
const NOTICE = /\b(privacy|gdpr|data protection|data consent|(?:my|your|personal|candidate|applicant) (?:personal )?(?:data|information)|terms (?:and|&) conditions|terms of (?:use|service)|(?:true|accurate|correct|truthful)\b.*\b(?:complete|accurate|correct|knowledge|belief)|information .*\b(?:true|accurate|correct))\b/i;

/** A required notice that one press of Send may accept, once its wording has been shown. */
export function notice(label: string) {
  return NOTICE.test(label) && !EXTRAS.test(label) && !matchSensitiveQuestion(label) && !diversity(label) &&
    !/\b(ai|artificial intelligence|chatgpt|relocat\w*|office|years?|experience|convict\w*|criminal|resident|citizen|(?:background|credit|reference) checks?|screening|over 18|age|employments?)\b/i.test(label);
}
/** The one option that accepts a notice, or -1 when it is not clear. */
export function acceptOption(options: string[]) {
  const yes = options.flatMap((option, i) =>
    /^(?:yes|i (?:agree|accept|acknowledge|consent|confirm|have read|understand)|agreed?|accept(?:ed)?|acknowledged?|confirm(?:ed)?)\b/i.test(option.trim()) &&
    !EXTRAS.test(option) ? [i] : []);
  return yes.length === 1 ? yes[0] : -1;
}

export const VISA = /\b(visa|spons\w*|permit|right to work|authori[sz]\w*|eligible|entitled|permitted|allowed|legally|immigration|residency)\b/i;
/** Brackets can carry the catch: "(without sponsorship)". Only examples and "(Yes/No)" are dropped. */
const whole = (s: string) => normaliseQuestion(s.replace(/\((?:(?:e\.?g\.?|for example|such as)\b[^()]*|yes\s*(?:\/|or)\s*no|y\s*\/\s*n|required|optional)\)/gi, " ").replace(/[()]/g, " "));
const words = (s: string) => whole(s).split(" ");
const PREFER_NOT = /\b(prefer not|rather not|decline to|(?:do not|don.?t) (?:wish|want) to)\b/i;
const unique = (options: string[], test: (option: string) => boolean) => {
  const hits = options.flatMap((option, i) => test(option) ? [i] : []);
  return hits.length === 1 ? hits[0] : -1;
};
/** Exact wording first, then a single option that can only mean the same thing. */
export function choice(options: string[], value: string, label = "") {
  const want = normal(value);
  const exact = options.findIndex((x) => normal(x) === want);
  if (exact >= 0 || !want) return exact;
  // "Yes, I am a British citizen" is not "Yes" for someone on a visa. The option
  // may only repeat the question.
  if ((want === "yes" || want === "no") && VISA.test(label)) {
    const said = new Set([...words(label), ..."yes no i do am will have not the a to require need".split(" ")]);
    return unique(options, x => words(x)[0] === want && words(x).every(w => said.has(w) && !/^(now|future|currently)$/.test(w)));
  }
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
    /\b(us|our|we|here|this (?:company|team|job|opportunity|business)|the (?:company|firm|office|team)|before|previously applied|office|onsite|on-site|hybrid|commut\w*|relocat\w*|related to)\b/i.test(label) ||
    /\b(refer(?:s|red|ral|rals|ring)?|employees?|staff|colleagues?|know any\w*|relatives?|related|customers?|clients?|suppliers?|advert(?:ised|isement)?|listed|acceptable|applied|recruiters?|task|test|20\d\d|interview\w*|assessments?|previously|(?:the|your|this|its) (?:group|organi[sz]ation|business|bank|school|trust|charity|practice|agency|start-?up))\b/i.test(label) ||
    /\b(convict\w*|criminal|offen[cs]e\w*|dbs)\b/i.test(label));
}
function answerKey(label: string) {
  return heard(label) ? "@heard" : diversity(label) ? "@diversity" : normal(label);
}
const ABOUT_VISA = /\b(sponsor\w*|visa|right to work|eligib\w* to work)\b/i;
/** A short fact that is the same whoever asks. */
const FACT = /\b(?:notice|start date|earliest|start|availab\w*|salary|compensation|pay|(?:day|daily|hourly) rate|linked ?in|git ?hub|git ?lab|portfolio|web ?site|link|url|username|school|university|college|degree|classification|grade|gpa|major|education|a-?levels?|field of study|graduat\w*|qualifications?|job title|employer|current company|(?:first|last|full|legal|middle|preferred|known) name|surname|post ?code|zip|address|city|country|where (?:do you live|are you (?:based|located|living))|phone|languages?|years|how many|driving licen[cs]e)\b/i;
/** The user's own words. They often name the employer. */
const OWN_WORDS = /\b(?:why|motivat\w*|describe|explain|elaborate|tell (?:us|me)|example of|proud(?:est)?|in your own words|reasons?|statement|bring|good fit|appl(?:y|ying) (?:for|to)|made you|makes you|drew you|draws you|anything)\b/i;
/** A choice about the person, whoever asks. Only for lists: typed, the same words can ask for a story. */
const PERSON = /\b(?:driv(?:e|ing)|licen[cs]e|experience|proficien\w*|familiar\w*|level|skills?|programming|18|full[- ]?time|part[- ]?time|on[- ]call|shifts?|weekends?|certif\w*)\b/i;
/** Where someone found a job, when it can be true of many jobs: made of these words and nothing else, so
 *  "LinkedIn" is kept, and "a LinkedIn message from Sam" or "your careers page" is not. */
const SOURCE = new Set(("linkedin linked in indeed glassdoor google job jobs board boards site sites alert alerts search engine totaljobs total reed cv library otta welcome to the jungle wellfound " +
  "hackajob github twitter x instagram facebook tiktok youtube social media internet online university careers service advert adverts ad ads post other via on a an from through and uk co com").split(" "));
export const sharedSource = (value: string) => {
  const said = value.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  return said.length > 0 && said.every(word => SOURCE.has(word)) && !/\bcareers? site/i.test(value);
};
/** Longer than a fact. */
const LONG_ANSWER = 120;
/** One answer is true at every employer: a plain fact about the person. Anything else, or anything we do not know, stays with its job. */
export function shareable(label: string, list: boolean) {
  if (heard(label) || diversity(label) || ABOUT_VISA.test(label)) return true;
  return !oneEmployer(label) && (list ? FACT.test(label) || PERSON.test(label) : FACT.test(label) && !OWN_WORDS.test(label));
}
/** How to remember an answer for later jobs, or null when it belongs to this job only. `list`: picked from choices, not typed. */
export function remember(label: string, value: string, long = false, ukJob = true, list = false): { key: string; value: string; list?: true } | null {
  if (VISA.test(label) && !UK.test(label) && !ukJob) return null;
  if (long || !shareable(label, list)) return null;
  if (!list && value.length > LONG_ANSWER && !ABOUT_VISA.test(label)) return null;
  if (heard(label) && !sharedSource(value)) return null;
  if (diversity(label)) return PREFER_NOT.test(value) ? { key: "@diversity", value: "Prefer not to say" } : null;
  return { key: answerKey(label), value, ...(list ? { list } : {}) };
}
/** Whether an answer already saved may be used for another employer. Older versions kept more than they should,
 *  and did not say which were choices, so of those only short ones to a plain question are used again. */
export function stillShared({ key, value, list }: { key: string; value: string; list?: boolean }) {
  if (key === "@heard") return sharedSource(value);
  if (key.startsWith("@") || ABOUT_VISA.test(key)) return true;
  return shareable(key, true) && (!!list || (!OWN_WORDS.test(key) && value.trim().split(/\s+/).length < 9));
}

export const UK = /\b(uk|u\.k\.?|united kingdom|britain|england|london)\b/i;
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
export function elsewhere(label: string) {
  if (ELSEWHERE.test(label.replace(/\bUS\b/g, "usa").toLowerCase())) return true;
  const places = [...label.matchAll(/(?:\b(?:in|within|or|and|for)\s+(?:the\s+)?|[/,&]\s*)([A-Z][a-z]\w*)/g)].map(m => m[1]);
  return places.some(place => !/^(?:United|Kingdom|Great|Britain|England|London|Scotland|Wales|Visa|Skilled|Worker|Graduate|Yes|No|Please|If)$/.test(place));
}

/** Visa questions we may answer: the plain forms, word for word. Anything extra ("ever
 *  refused", "no restrictions", "for the next two years") changes the meaning, so we ask. */
const PLACE = "in the of within uk united kingdom great britain england london country where this role job position is based located for";
const PLAIN = {
  right_to_work: [/^(?:do you (?:currently )?(?:have|hold)|have you got|i have|are you|can you|right to work)\b/,
    "do you currently have hold got i are can a legal legally valid right to work eligible entitled authorized permitted allowed " + PLACE],
  sponsorship: [/^(?:do|will|would) you\b.*\b(?:require|need)\b.*\bsponsor/,
    "do will would you now or either and at any point time future currently require requires need a an from us our by employer visa visas status immigration employment based work working permit sponsor sponsorship to start continue " + PLACE],
} as const;
function plain(label: string, kind: keyof typeof PLAIN) {
  const [shape, known] = PLAIN[kind];
  const text = whole(label);
  const allowed = new Set(known.split(" "));
  return shape.test(text) && text.split(" ").every(word => allowed.has(word));
}
const VISA_DETAILS = /^(?:please )?(?:(?:provide|give|describe|explain|state|outline)(?: us with)? (?:the )?(?:details of )?your (?:current )?(?:visa|immigration|right to work)(?: (?:status|type|details|situation|requirements|and sponsorship requirements))?|what is your (?:current )?(?:visa|immigration|right to work)(?: status| type)?|what (?:type of )?visa do you (?:currently )?(?:have|hold)|(?:visa|immigration|right to work) status)(?: in the (?:uk|united kingdom))?$/;
const FULL_TIME = /^(?:(?:are you (?:able|available|free|happy|willing) to|can you|will you be able to) work|are you available(?: for)?(?: work)?) (?:on a )?full ?time(?: basis| hours| work)?$/;
const YES_NO = /^\s*(?:is|are|do|does|did|can|could|will|would|have|has)\b/i;

export type Given = { value: string; check?: boolean };
/** The user's own answer to a question, or null when only they can say. `check` marks answers to show before sending.
 *  `options`: the form offers a list, so "Prefer not to say" can be picked. */
export function answer(label: string, saved: Record<string, string>, facts?: AnswerFacts, ukJob = false, options = true): Given | null {
  if (manual(label)) return null;
  const show = (value?: string | null): Given | null => value?.trim() ? { value: value.trim(), check: true } : null;
  if (diversity(label)) {
    const plainQuestion = options && !/\b(adjustments?|accommodations?|support|describe|experience|explain)\b/i.test(label);
    return plainQuestion && saved["@diversity"] === "Prefer not to say" ? { value: "Prefer not to say" } : null;
  }
  const visa = VISA.test(label);
  const shared = answerKey(label);
  const key = Object.hasOwn(saved, normal(label)) ? normal(label) : shared;
  const own = (!oneEmployer(label) || visa) && Object.hasOwn(saved, key) ? show(saved[key]) : null;
  if (!facts) return own;
  const { status } = facts.rightToWork;
  if (visa) {
    if (elsewhere(label)) return null;
    if (!UK.test(label) && !ukJob) return null; // It may be another country's question.
    const text = whole(label);
    const bank = (question: string) => show(answerFor(question, facts).answer);
    // Today's visa details win over an answer saved before they changed.
    if (VISA_DETAILS.test(text)) return bank("What is your current immigration status?") ?? own;
    if (plain(label, "right_to_work")) return bank("Do you have the right to work in the UK?") ?? own;
    if (plain(label, "sponsorship")) {
      if (/\bfuture\b|\bany (?:point|time)\b/.test(text)) return bank("Will you now or in the future require sponsorship?") ?? own;
      // "Do you need sponsorship?" could mean today or later. On a time-limited
      // visa those differ, so the applicant answers that wording once.
      return status === "time_limited" ? own : bank("Do you require visa sponsorship?") ?? own;
    }
    return own;
  }
  if (/\b(salary|compensation|pay|rate)\b/i.test(label)) {
    // The saved figure is yearly pay in pounds. Any other unit is a different question.
    const wanted = /\b(expect\w*|desired|target|looking for)\b/i.test(label) && !YES_NO.test(label) &&
      !/\b(current|previous|last|hour\w*|day|daily|week\w*|month\w*|usd|eur|euros?|dollars?)\b|[$€]/i.test(label);
    return (wanted ? show(facts.salaryExpectation) : null) ?? own;
  }
  const match = answerFor(label, facts);
  if (match.key === "start_date" && !YES_NO.test(label) && /\b(start|notice|availab\w*|join)\b/i.test(label)) return show(match.answer) ?? own;
  if (FULL_TIME.test(whole(label))) return show(answerFor("Can you work full time?", facts).answer) ?? own;
  if (match.key === "office_days" || match.key === "salary_expectation") return show(match.answer) ?? own;
  return own;
}
