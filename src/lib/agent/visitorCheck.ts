// One job a visitor found somewhere else, checked against their CV and three answers (JH-150).
// Pure: no model, nothing stored. The role and skills are matched by the same code as the Jobs
// page (feedEvidence), and the advert is read by the same gates and triage.
//
// Three answers, and a wrong "fits" is the worst mistake:
//   stop  the advert rules them out by something they told us. It says so in the advert's own words.
//   fits  nothing is open, and the role and three skills match.
//   open  anything else. No match found is never written as an ability they lack.
import { MIN_FULL_JD_CHARS, YEARS_SOFT_SHORTFALL, classificationsInText, compareGates, detectGates, openLanguage } from "../knockouts.ts";
import { runRules } from "../jd/rules.ts";
import { parseMasterExperience } from "../bulletIds.ts";
import { classifySeniority, seniorityFit, MID_MIN_YEARS, SENIOR_MIN_YEARS } from "../seniority.ts";
import { rolesToSave } from "../targetRole.ts";
import { buildTriageProfile, languagesIn, mainToolsIn, triageJd, triageLine, type TriageHit } from "../triage/jdTriage.ts";
import type { Visitor } from "../visitor.ts";
import { theirYears, YEARS, yearsLimit } from "../yearsLimit.ts";
import { visaStretch } from "../visaSalary.ts";
import { feedEvidence } from "./feedEvidence.ts";
import { ukOnly } from "./feedMatch.ts";
import type { Posting } from "./feed.ts";
import { readable, visitorEligibility } from "./visitorJobs.ts";

/** `title` and `location` when a job board gave them; pasted text has neither. */
export type Advert = { company?: string; title?: string; location?: string; text: string };
export type VisitorCheck = {
  location?: string;
  answer: "stop" | "fits" | "open";
  title: string;
  line: string;
  /** What to check before applying, in the advert's own words. */
  checks: string[];
  /** The job title we read, or "". */
  job: string;
};

export const NO_MATCH = "We could not match it to your CV. Compare the requirements yourself before you apply.";
const MAX_CHECKS = 3;
// An import is cut near 15,000 characters, and the terms are often in the last lines.
const MAYBE_CUT = 12_000;

// ── What was pasted ──────────────────────────────────────────────────────────

/** Less than this is no advert. */
export const MIN_ADVERT_CHARS = 200;

/** The link in what was pasted: a link alone, or the line an app shares with one link in it. */
export function linkIn(given: string): string | null {
  const link = linkAsWritten(given);
  if (!link) return null;
  // "(https://…)" and "https://…." end where the sentence does.
  let end = link.length;
  while (end > 0 && ".,;:!?)]}'\"”’>".includes(link[end - 1])) end--;
  return link.slice(0, end) || null;
}
function linkAsWritten(given: string): string | null {
  const text = given.trim();
  if (!/\s/.test(text)) return text.length <= 2048 && /^(?:[a-z][a-z0-9+.-]*:|[^\s/]+\.[^\s/]+(?:\/|$))/i.test(text) ? text : null;
  if (text.length > 1000) return null;
  const links = text.match(/https?:\/\/[^\s<>"]+/gi) ?? [];
  return links.length === 1 && text.length - links[0].length < MIN_ADVERT_CHARS ? links[0] : null;
}

const JOB_WORD = /\b(?:engineer(?:ing)?|developer|programmer|architect|analyst|scientist|researcher|manager|nurse|midwife|doctor|carer|assistant|executive|accountant|bookkeeper|auditor|officer|administrator|designer|consultant|specialist|associate|coordinator|director|technician|teacher|tutor|lecturer|advis[eo]r|apprentice|intern|graduate|trainee|lead|head|owner|editor|writer|buyer|planner|recruiter|paralegal|solicitor|secretary|receptionist|operator|supervisor|driver|chef|cleaner|worker|practitioner|therapist|pharmacist|representative|agent|partner|controller|tester)s?\b/i;
// The lines a job site puts around the title.
const SITE_LINE = /\b(?:jobs|careers|vacancies|logo|sign in|log in|search|similar|back to|reports? to|posted|skip to|about|apply|save|share)\b/i;
const PRAISE = /^(?:(?:talented|experienced|motivated|passionate|driven|skilled|enthusiastic|new|full[- ]time|part[- ]time),?\s+(?:and\s+)?)+/i;
const employerOff = (title: string) => title.replace(/\s+(?:at|@)\s.*$/i, "").trim();

/** The job title in pasted text: a labelled line, the first line that reads as one, one that is the
 *  very job they want, or "We are looking for a …". Never a line further down: that can be another job. */
export function titleIn(text: string, wanted: (title: string) => boolean = () => false): string {
  const top = text.slice(0, 3000).split("\n").map((line) => line.trim()).filter(Boolean);
  const labelled = top.slice(0, 15).map((line) => /^(?:job title|title|role|position|vacancy)\s?[:–-]\s?(.{3,100})$/i.exec(line)?.[1]).find(Boolean);
  const short = top.slice(0, 8).filter((one) => one.length >= 3 && one.length <= 100 && !SITE_LINE.test(one) && !/[.!?:]$/.test(one));
  const line = labelled ?? short.find((one) => JOB_WORD.test(one)) ?? short.find((one) => wanted(employerOff(one)));
  if (line) return employerOff(line);
  const said = /\b(?:looking for|hiring|seeking|recruiting)\s(?:an?|our(?: next| first)?)\s([^.,;:\n()]{3,70}?)(?=\s(?:to|who|with|in|at|for|that|on|based|join)\b|[.,;:\n(])/i.exec(top.join("\n"))?.[1] ?? "";
  return JOB_WORD.test(said) ? said.replace(PRAISE, "").trim() : "";
}

const FAR = /\b(?:United States|USA|US only|New York|San Francisco|California|Texas|Boston|Seattle|Chicago|Germany|Berlin|Munich|France|Paris|Spain|Madrid|Barcelona|Portugal|Lisbon|Netherlands|Amsterdam|Dublin|Poland|Warsaw|Sweden|Stockholm|Switzerland|Zurich|India|Bangalore|Bengaluru|Hyderabad|Mumbai|Pune|Canada|Toronto|Vancouver|Australia|Sydney|Melbourne|Singapore|Dubai|Hong Kong)\b|(?<!Northern )\bIreland\b/;
const UK_SIGN = /\b(?:UK|United Kingdom|Great Britain|British|GBP|NHS|England|Scotland|Wales|Northern Ireland|London|Manchester|Birmingham|Leeds|Glasgow|Edinburgh|Bristol|Cardiff|Belfast|Liverpool|Sheffield|Nottingham|Newcastle)\b|\bU\.K\.|£/;
const inUk = (location: string) => ukOnly([{ location, url: "" } as Posting]).length > 0;
const placeQuestion = (place: string) => `The advert gives the place as “${bare(place)}”. Is the job in the UK?`;

function placeCheck(advert: Advert, text: string): string | null {
  const given = advert.location?.trim();
  if (given) return inUk(given) ? null : placeQuestion(given);
  const top = text.slice(0, 2000).split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 8).filter((line) => line.length <= 100);
  const label = /^(?:job |work |office )?location[ \t]?[:–-]?[ \t]?\n?(\S.{1,99})$/im.exec(text)?.[1];
  const far = [label ?? "", ...top].find((line) => FAR.test(line));
  if (far && ![label ?? "", ...top].some((line) => line && inUk(line))) return placeQuestion(far);
  return UK_SIGN.test(text) ? null : "The advert does not say where the job is. Is it in the UK?";
}

// ── The advert's own words ───────────────────────────────────────────────────

const KEY = /sponsor|visa|right to work|citizen|settled|clear(?:ance|ed)|\d\+? years/i;
const bare = (words: string) => words.replace(/^[\s\-*•▪●◦–—]+/, "").replace(/[\s.;,:]+$/, "");
/** The sentence, or the part of a long one that matters. The gates cut a long one at its start. */
function quote(sentence: string, text = ""): string {
  let words = sentence.replace(/\s+/g, " ").trim();
  if (words.endsWith("…")) {
    const whole = text.replace(/[’‘]/g, "'").replace(/\s+/g, " "), at = whole.indexOf(words.slice(0, -1).trim());
    if (at >= 0) words = whole.slice(at, at + 600).split(/(?<=[.!?])\s(?=[A-Z])/)[0];
  }
  if (words.length <= 200) return bare(words);
  const at = Math.max(0, (KEY.exec(words)?.index ?? 0) - 90);
  const part = words.slice(at, at + 190).replace(at ? /^\S*\s/ : /^/, "").replace(/\s\S*$/, "");
  return (at ? "…" : "") + bare(part) + "…";
}
const says = (words: string) => `The advert says “${words}”`;

// ── What the gates leave alone ───────────────────────────────────────────────

const HOPED = /\b(?:nice to have|ideal|ideally|bonus|desirable|preferred|a plus|plus points|advantage\w*|beneficial|useful|additional|familiar\w*|interest|or equivalent|willing\w*|not (?:required|essential|expect)|would (?:be|help))\b/i;
const WANTED = /^(?:(?:key |minimum |essential |core |the )?(?:requirements?|qualifications?|criteria|skills|experience)\b|essentials?\b|must[- ]haves?\b|person specification|what (?:you(?:['’]ll| will)? (?:need|bring)|we(?:['’]re| are) looking for)|about you\b|who you are|you(?:['’]ll| will)? (?:have|need|bring)\b|your (?:skills|experience|background|profile))/i;
const OTHER_PART = /^(?:about\b|the (?:role|team|job|company)\b|what (?:you(?:['’]ll| will)? (?:do|get|be doing)|we (?:offer|do))\b|benefits|perks|(?:key |main )?(?:responsibilities|duties|tasks)\b|your (?:role|day)\b|how to apply|why\b|salary|our\b|company|equal|diversity)/i;
const MUST = /\b(?:must|essential|required|need)\b/i;

type Line = { text: string; bullet: boolean; part: "wanted" | "hoped" | "other" };
/** Every sentence of the advert, with the part it stands in. A hope that says "must" is none. */
function linesIn(advert: string): Line[] {
  const out: Line[] = [];
  let part: Line["part"] = "other";
  for (const line of advert.split("\n").map((one) => one.trim()).filter(Boolean)) {
    const bullet = /^[-*•▪●–]/.test(line);
    if (!bullet && line.length <= 90 && !/[.;,]$/.test(line)) {
      if (HOPED.test(line) && !MUST.test(line)) part = "hoped";
      else if (WANTED.test(line)) part = "wanted";
      else if (OTHER_PART.test(line) || part === "hoped") part = "other";
    }
    for (const text of line.split(/(?<=[.!?;])\s/)) out.push({ text, bullet, part: part === "hoped" && MUST.test(text) ? "wanted" : part });
  }
  return out;
}
const isHope = (line: Line) => line.part === "hoped" || HOPED.test(line.text);

// Tools, fields and badges an employer can ask for by name. The languages come from the triage's own list.
const TOOL = /\b(?:Kubernetes|Terraform|Kafka|Airflow|Spark|Snowflake|Databricks|BigQuery|dbt|Azure|GCP|AWS|MongoDB|Elasticsearch|Figma|Adobe|Photoshop|InDesign|Illustrator|WordPress|Shopify|Mailchimp|Klaviyo|Tableau|Power BI|Looker|Alteryx|SAS|SPSS|Stata|VBA|Salesforce|HubSpot|Marketo|Google Ads|Meta Ads|SEO|SAP|Oracle|NetSuite|Workday|Dynamics|QuickBooks|Xero|Sage|LLMs?|[Mm]achine [Ll]earning|[Cc]omputer [Vv]ision|CAD|AutoCAD|Revit|SolidWorks|SystmOne|EMIS|ServiceNow|Docker|CSCS|SMSTS|NEBOSH|IOSH|CISSP|CISM|CCNA|CCNP|PRINCE2|ITIL)\b/g;
const ASKS = /\b(?:experience\w*|proficien\w+|expert\w*|knowledge|master\w*|strong|solid|skill\w*|fluent|hands-on|background|must|required|essential)\b|^(?:[-*•▪●–]\s*)?You(?:['’](?:re|ve)|\s(?:have|are|know|build|write|use))\b/i;
const OURS = /^(?:[-*•▪●–]\s*)?(?:we|our)\b/i;
const named = (text: string) => [...languagesIn(text), ...(text.match(TOOL) ?? [])].map((name) => name.toLowerCase().replace(/^llms$/, "llm").replace(/\.?js$/, ""));
/** The first thing the advert asks for that names tools, not one of which is in the CV. */
function notFound(lines: Line[], cv: string): string | undefined {
  const own = new Set(named(cv));
  if (["typescript", "react", "node", "next", "vue", "angular"].some((name) => own.has(name))) own.add("javascript");
  if (["photoshop", "indesign", "illustrator"].some((name) => own.has(name))) own.add("adobe");
  return lines.find((line) => {
    if (isHope(line) || line.text.length > 600 || OURS.test(line.text) || !(line.part === "wanted" || ASKS.test(line.text))) return false;
    const asks = named(line.text);
    return asks.length > 0 && !asks.some((name) => own.has(name));
  })?.text;
}

// "5 years" is a stop only when they are years of work, asked of the reader. A checkable address
// history, a licence, a visa and a degree have years too, and so does the company.
const OF_WORK = /^['’]?s?\s(?:of\s)?((?:[\w/+#&.,-]+\s){0,6}?)(?:experience|expertise|track record|background|PQE|post-?qualif\w*)\b/i;
const AT_WORK = /^['’]?s?\s(?:as an?|since (?:you )?qualif\w+|working|building|leading|managing|teaching|selling|developing|designing|writing|running|nursing|in (?!the\b|a row|advance|education|length|duration|total|school|full))\b/i;
const WORK_BEFORE = /\b(?:experience|expertise|track record|background)\b[^.;]{0,40}$/i;
const NOT_WORK = /\b(?:histor\w+|address\w*|resid\w+|liv(?:e|ed|ing)|licen[cs]e|visa|degree|stud\w+|records?)\b/i;
const OTHER_WAY_BEFORE = /\bor\b[^.;]{0,20}$/i;
const OTHER_WAY_AFTER = /^[^.;]{0,80}\bor (?:an? )?(?:relevant |equivalent |similar )?(?:degree|qualification|apprenticeship|equivalent|training)\b/i;
/** Whether `phrase` ("5+ years") in this sentence is about work, and whether there is no way round it. */
function workYears(sentence: string, phrase: string): { work: boolean; firm: boolean } {
  const at = sentence.toLowerCase().indexOf(phrase.toLowerCase());
  if (at < 0) return { work: false, firm: false };
  const before = sentence.slice(Math.max(0, at - 80), at), after = sentence.slice(at + phrase.length, at + phrase.length + 120);
  const of = OF_WORK.exec(after);
  // "At least 6 years of SQL", "four years or more": a least number is most likely work, and not sure enough for a stop.
  const least = /\+|plus|or more/i.test(phrase) || /^\sor (?:more|longer)\b/i.test(after) || /\b(?:at least|minimum(?: of)?)\s?$/i.test(before) || (/\bover\s?$/i.test(before) && /^\s(?:of|with)\s/i.test(after));
  if (least && !of && !AT_WORK.test(after) && !NOT_WORK.test(after.slice(0, 50)) && !NOT_WORK.test(before)) return { work: true, firm: false };
  const work = of ? !NOT_WORK.test(of[1]) : (AT_WORK.test(after) || WORK_BEFORE.test(before)) && !NOT_WORK.test(before);
  return { work, firm: work && !HOPED.test(sentence) && !OTHER_WAY_BEFORE.test(before) && !OTHER_WAY_AFTER.test(after) };
}
const MONTHS_ASKED = /\b(?:at least|minimum(?: of)?|over) (\d{1,2}) months\b(?!['’]? (?:notice|left))/i;
type Asked = { need: number; words: string; firm: boolean };
/** Years of work a line asks for in so many words, wherever it stands. A bullet that opens with them is firm. */
function yearsInLines(lines: Line[]): Asked[] {
  return lines.filter((line) => line.text.length <= 600 && !theirYears(line.text)).flatMap((line) => [...line.text.matchAll(YEARS)].flatMap((m) => {
    const before = line.text.slice(0, m.index), after = line.text.slice(m.index + m[0].length);
    if (yearsLimit(before, after, !!m[2]) === "most" || /\b(?:within|last|past|next|first|after|every)\s?$/i.test(before)) return [];
    const { work, firm } = workYears(line.text, m[0]);
    return work ? [{ need: yearsIn(m[0]), words: quote(line.text), firm: firm && line.bullet && !isHope(line) && /^[-*•▪●–\s]*(?:(?:a )?minimum(?: of)?|at least|over)?\s?$/i.test(before) }] : [];
  }));
}

const START_DAY = /\bstart(?:ing|s)?(?: date| on| from)?\b[^.;]{0,12}\b\d{1,2}(?:st|nd|rd|th)? (?:January|February|March|April|May|June|July|August|September|October|November|December)\b/i;
/** Conditions no gate reads: what to look for in one sentence, the words on a CV that settle it, and what to ask. */
const CONDITIONS: { find: RegExp; also?: RegExp; not?: RegExp; cv?: RegExp; ask: string }[] = [
  { find: /\bdriving licen[cs]e\b|\bdriver['’]?s licen[cs]e\b|\b(?:own|use of|access to)(?: an?| your own)? (?:car|vehicle)\b/i, cv: /\bdriving licen[cs]e\b/i, ask: "Can you meet that?" },
  { find: /\b(?:\d{1,2}|two|three|five|ten)[- ]?(?:\+ ?)?years?\b/i, also: /\b(?:checkable|address(?:es)?|resid(?:ed|ing|ents?)|residen[ct]y?|lived|living in|licen[cs]e|visa|leave to remain|commit)\b/i, ask: "Can you meet that?" },
  { find: /\b(?:UK|British|Irish) (?:nationals?|citizens?(?:hip)?|passports?)\b/, ask: "Can you meet that?" },
  { find: /\bsign language\b|\bBSL\b/i, cv: /\bsign language\b|\bBSL\b/i, ask: "Can you meet that?" },
  { find: /\blive within\b|\bwithin (?:\d{1,2}|an) (?:minutes?|miles?|hours?)['’]? (?:of|from|drive|walk)\b/i, ask: "Can you meet that?" },
  { find: /\b(?:penultimate|final)[- ]year\b|\bcurrently (?:enrolled|studying|at university)\b|\bnot (?:already )?(?:have|hold) an? (?:degree|qualification)\b|\b(?:students?|undergraduates?) only\b/i, ask: "Can you meet that?" },
  { find: /\bunpaid (?:role|position|post|internship|placement|work|volunt\w+|opportunity)\b|\bis (?:an )?unpaid\b|\bunpaid,|\bvolunt(?:ary|eer) (?:role|position|post|opportunity)\b|(?<!not )(?:\bcommission[- ]only|\b100% commission)\b|\bself[- ]employed\b/i, ask: "Check that the pay suits you." },
  { find: /\bpart[- ]?time\b(?! (?:stud\w+|degree|MBA|course|staff|colleague))|\bzero[- ]hours?\b|\b(?:[89]|1\d|2\d) hours (?:a|per|each) week\b/i, not: /\bfull[- ]?time\b|\b(?:open to|consider\w*|flexible|up to)\b/i, ask: "Check that the hours suit you." },
  { find: /\b0?\.\d{1,2} ?(?:FTE|WTE)\b|\b(?:two|three|four|[1-4]) days (?:a|per|each) week\b/i, not: /\b(?:office|site|home|hybrid|remote\w*|onsite|commut\w+)\b/i, ask: "Check that the hours suit you." },
  { find: /\bone term\b|\bterm only\b|\b(?:temporary|seasonal|temp) (?:role|position|post|contract|job|assignment|work)\b/i, ask: "The job may end on a set date." },
  { find: /\b\d{1,2}[- ]week\b[^.;]{0,20}\b(?:internship|placement)\b|\bthis is an? [^.;]{0,30}\b(?:internship|apprenticeship|placement)\b/i, ask: "Check that this kind of job suits you." },
  { find: START_DAY, ask: "Can you start then?" },
  { find: /£\d{2,4} ?(?:a|per|\/) ?day\b|\bsupply (?:work|teach\w+|cover)\b/i, ask: "This may be contract work." },
];
const CLOSED = /\bno longer (?:accepting|taking|open|available)\b|\bapplications? (?:are |is |have |has )?(?:now )?closed\b|\b(?:job|role|vacancy|position) (?:has (?:now )?(?:been )?|is (?:now )?)(?:filled|closed|expired)\b/i;

// NMC registration is by field of nursing, and one field does not open another.
const NURSING: [RegExp, RegExp][] = [
  [/\bRMN\b|\bRNMH\b|\bmental health\b/i, /\bRMN\b|\bRNMH\b|\bmental health nurs/i],
  [/\bRSCN\b|\bRN ?\(?Child\b|\b(?:child(?:ren)?['’]?s|paediatric|child) nurs|\bpaediatrics?\b/i, /\bRSCN\b|\bRN ?\(?Child\b|\b(?:child(?:ren)?['’]?s?|paediatric) nurs/i],
  [/\bRNLD\b|\blearning disabilit(?:y|ies) nurs/i, /\bRNLD\b|\blearning disabilit(?:y|ies) nurs/i],
  [/\bhealth visitor\b|\bSCPHN\b/i, /\bhealth visitor\b|\bSCPHN\b/i],
];
/** The nursing field the advert is for, in its words, when the CV does not name it. */
function otherNursing(job: string, lines: Line[], cv: string): string | undefined {
  if (!/\bnurs(?:e|ing)\b/i.test(job)) return undefined;
  const open = NURSING.filter(([, held]) => !held.test(cv)).map(([find]) => find);
  const says = lines.find((line) => /\bregist(?:ered|ration)\b|\bR(?:MN|NMH|SCN|NLD)\b/i.test(line.text) && !isHope(line) && open.some((find) => find.test(line.text)))?.text ?? (open.some((find) => find.test(job)) ? job : undefined);
  return says && !/\badult\b|\bRGN\b|\bany (?:field|branch)\b/i.test(says) ? says : undefined;
}

// A plain "must" that nothing above has answered. What every advert says of every job is left out.
const PLAIN_MUST = /\b(?:must (?!haves\b)[a-z]+|only\b[^.;]{3,80}\b(?:considered|apply|accepted)|(?:is|are) (?:an? )?(?:absolute(?:ly)? )?(?:must|essential|required|mandatory|needed|necessary)|you(?:['’]ll| will)? need (?:to|an?))\b|\(essential\)|\b(?:essential|required|mandatory|needed)[.!]?$/i;
const EVERY_JOB = /\b(?:communicat\w+|organi[sz]\w+|team\w*|detail|time management|flexib\w+|passion\w*|enthusias\w+|motivat\w+|attitude|pressure|pace[d]?|deadlines?|english|right to work|dbs|references?|willing\w*|reliab\w+|punctual\w*|friendly|proactive|problem[- ]solving|interpersonal|confiden\w+|self[- ]?starter|curious|kind|caring|honest|cv|cover(?:ing)? letter|appl(?:y|ications?))\b/i;
const SMALL_WORDS = new Set("must need have hold know speak essential required mandatory needed necessary absolute absolutely with that this your from least also into both able good strong great excellent proven solid experience knowledge skills skill understanding work working years year would should will been being about when where which their they them role position candidate candidates applicant applicants person someone similar relevant level current using used well very".split(" "));
function plainMust(lines: Line[], cv: string, answered: string[]): string | undefined {
  const own = cv.toLowerCase();
  return lines.find((line) => {
    if (line.text.length > 300 || isHope(line) || OURS.test(line.text) || !PLAIN_MUST.test(line.text) || EVERY_JOB.test(line.text) || /^[-*•▪●–\s]*no\b/i.test(line.text)) return false;
    const plain = bare(line.text).replace(/[’‘]/g, "'").replace(/\s+/g, " ");
    if (answered.some((one) => one.slice(0, 60) === plain.slice(0, 60))) return false;
    const words = (plain.match(/\b(?:[A-Z]{2,}|[A-Za-z][a-z'-]{3,})\b/g) ?? []).map((word) => word.toLowerCase()).filter((word) => !SMALL_WORDS.has(word));
    // Their CV says most of it in the same words.
    return words.length > 0 && words.filter((word) => own.includes(word.slice(0, 6))).length <= words.length / 2;
  })?.text;
}

// What stands around the name of a tool and asks for nothing more.
const AROUND_TOOL = /^(?:an?|the|and|or|in|of|with|using|for|is|are|be|to|you|your|have|has|must|should|need|required?|essential|strong|solid|good|deep|proven|hands-on|working|practical|experience|experienced|knowledge|skills?|skilled|expert|expertise|proficien\w+|fluen\w+|understanding|tools?|reporting|bi|such|as|like|e|g|similar|plus)$/i;

const RANK = { "2:2": 1, "2:1": 2, first: 3 } as const;
const HOLDS = { masters: /\bM\.?(?:Sc|A|Eng|Phil|Res|BA|Ed)\b|\bMaster['’]?s?\b|\bPh\.?D\b|\b[Dd]octora/, phd: /\bPh\.?D\b|\bDPhil\b|\b[Dd]octora/ };

// ── The check ────────────────────────────────────────────────────────────────

const GRADE = /\b(?:senior|sr|lead|staff(?! nurse)|principal|head|director|vice president)\b/i;

const count = (n: number) => `${n} ${n === 1 ? "year" : "years"}`;
const DEGREE = /\b(?:B\.?Sc|B\.?A|B\.?Eng|LL\.?B|M\.?Sc|M\.?A|M\.?Eng|MBA|Ph\.?D|Bachelor'?s?|Master'?s?|degree|university)\b/i;
const YEARS_IN = /(\d{1,2})/;
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15 };
const yearsIn = (phrase: string) => Number(YEARS_IN.exec(phrase)?.[1] ?? NUMBERS[/^[a-z]+/i.exec(phrase)?.[0].toLowerCase() ?? ""] ?? NaN);

// "We do not accept sponsorship requests from sports clubs."
const NOT_A_VISA = /\bsponsorship (?:requests?|enquir\w+|proposals?|deals?)\b[^.;]{0,40}\b(?:clubs?|charit\w+|events?|teams?|schools?)\b/i;
// "We sponsor permanent staff but cannot sponsor contractors" is a yes and a no: they have to ask.
const YES_AND_NO = /\b(?:offer|provide|sponsor)\b[^.;]{0,40}\b(?:sponsor\w*|visas?)\b[^.;]{0,40}\bbut\b/i;
const VISA_NO = /^(?=.*\b(?:visas?|sponsor\w*|passports?)\b(?! card)).*\b(?:no|not|only|unable|cannot|without|never)\b|^(?=.*\b(?:visas?|sponsor\w*)\b).*n['’]t\b/i;
const NO_CLEARANCE = /\b(?:no|not|without)\b[^.;]{0,40}\bclearance\b|\bclearance\b[^.;]{0,30}\bnot (?:required|needed|necessary)\b/i;
const PLAIN_NO = /sponsor|\bvisas?\b|independent|permanent|citizen|national|settled|indefinite|\bILR\b|unrestricted|restrictions?|future/i;

export function visitorCheck(visitor: Visitor, advert: Advert): VisitorCheck {
  const cv = readable(visitor.cv), text = readable(advert.text).trim();
  const overlap = feedEvidence(cv, rolesToSave(visitor.roles), true);
  const job = (advert.title?.trim() || titleIn(text, overlap.hasRole)).slice(0, 120);
  // Schools write "Teacher of Maths" for a Maths Teacher.
  const role = job.replace(/^teacher of ([\w ]{3,40})$/i, "$1 Teacher");
  const lines = linesIn(text);
  const jobText = job && !text.startsWith(job) ? job + "\n" + text : text;
  const eligibility = visitorEligibility(visitor);
  const { status } = visitor, years = eligibility.yearsExperience ?? 0;
  // "6 or more" can be twelve, so only they can say whether it is enough for "8 years".
  const most = visitor.years === "6+" ? Infinity : years;

  const gates = compareGates(detectGates(jobText), eligibility, undefined, cv);
  const triage = triageJd(jobText, buildTriageProfile(eligibility, cv), advert.company);
  const { red_flags: flags } = runRules(jobText, { staleDays: 30, salaryFloor: 0 });
  const flag = (code: string) => flags.find((one) => one.code === code)?.phrase;
  const hit = (...rules: TriageHit["rule"][]) => triage.hits.find((one) => rules.includes(one.rule));
  const wordsOf = (one: TriageHit) => quote(one.sentence.length <= 200 || one.rule === "rtw_programme" ? one.sentence : one.phrase);

  // ── Something they told us rules them out ──
  const stop = (line: string): VisitorCheck => ({ answer: "stop", title: "This advert rules you out", line, checks: [], job });
  if (status !== "full") {
    // "You must have the right to work in the UK" alone does not say that they never sponsor.
    const gate = gates.find((one) => one.verdict === "hard" && one.gate.value.kind === "sponsorship" && PLAIN_NO.test(quote(one.gate.requirement, jobText)) && !NOT_A_VISA.test(one.gate.requirement) && !YES_AND_NO.test(one.gate.requirement));
    const rule = triage.hits.find((one) => one.level === "skip" && ["sponsorship", "rtw_programme", "rtw_permanent"].includes(one.rule));
    const words = gate ? quote(gate.gate.requirement, jobText) : rule ? wordsOf(rule) : status === "needs_sponsorship" ? flag("NO_SPONSORSHIP_EVER") : undefined;
    if (words) return stop(`${status === "needs_sponsorship" ? "You need a visa sponsor" : "Your visa has an end date"}, and the advert says “${words}”.`);
  }
  // Every number of years of work the advert asks for, with its words. Only a plain need is a stop.
  const told = years ? `you told us ${count(years)}` : "you told us you have no full year in this job yet";
  const asked: Asked[] = [
    ...gates.flatMap(({ gate, verdict }) => gate.value.kind === "years" && gate.strictness === "must" && (verdict === "hard" || verdict === "soft")
      ? [{ need: gate.value.years, words: quote(gate.requirement, jobText), firm: !HOPED.test(gate.requirement) && [...gate.requirement.matchAll(YEARS)].some(([phrase]) => workYears(gate.requirement, phrase).firm) }] : []),
    ...triage.hits.filter((one) => one.rule === "years" || (one.rule === "years_review" && yearsIn(one.phrase) > years)).flatMap((one) => {
      const { work, firm } = workYears(one.sentence, one.phrase);
      return work ? [{ need: yearsIn(one.phrase), words: wordsOf(one), firm: firm && one.rule === "years" }] : [];
    }),
    ...yearsInLines(lines),
  ].filter(({ need, words }) => need > years && need <= 20 && !theirYears(words)).sort((a, b) => b.need - a.need);
  const short = asked.find(({ need, firm }) => firm && need - most > YEARS_SOFT_SHORTFALL);
  if (short) return stop(`${told[0].toUpperCase()}${told.slice(1)}, and the advert says “${short.words}”.`);

  // ── What only they can answer, the most important first ──
  const checks: string[] = [];
  const project = triage.hits.find(h => h.rule === "tech_required" && h.level === "review");
  if (project?.note) checks.push(project.note);
  const question = openLanguage(gates);
  if (question) checks.push(question);
  const unknown = (kind: string) => gates.find((one) => one.verdict === "unknown" && one.gate.strictness === "must" && one.gate.value.kind === kind)?.gate;
  // One sentence is asked about once, whoever read it.
  const ask = (words: string | undefined, question: string) => { if (words && !checks.some((one) => one.includes(words))) checks.push(`${says(words)}. ${question}`); };
  const meet = (words: string | undefined) => ask(words, "Can you meet that?");
  const clearance = unknown("clearance") ?? gates.find((one) => one.gate.value.kind === "clearance" && one.gate.strictness === "must")?.gate;
  const cleared = hit("clearance");
  meet(clearance ? quote(clearance.requirement, jobText) : cleared ? wordsOf(cleared) : lines.some((one) => NO_CLEARANCE.test(one.text)) ? undefined : flag("SECURITY_CLEARANCE"));
  const residence = hit("residence");
  meet(residence ? wordsOf(residence) : flag("UK_RESIDENCE_5Y"));
  if (status === "full") {
    // They said "permanent right to work", which settled status gives and a British passport is more than.
    const citizen = gates.find(({ gate }) => gate.value.kind === "sponsorship" && gate.value.citizenship && !/settled|indefinite|\bILR\b|permanent/i.test(gate.requirement))?.gate;
    const national = hit("rtw_permanent");
    meet(citizen ? quote(citizen.requirement, jobText) : national ? wordsOf(national) : undefined);
  } else {
    const work = gates.filter((one) => (one.verdict === "soft" || one.verdict === "hard") && one.gate.value.kind === "sponsorship" && !NOT_A_VISA.test(one.gate.requirement)).map((one) => quote(one.gate.requirement, jobText))
      .find((words) => /\bvisas?\b|\bsponsor|to work|work (?:permit|permission)/i.test(words));
    const whole = hit("rtw_duration");
    if (work && status === "needs_sponsorship") checks.push(/sponsor/i.test(work) ? `${says(work)}. Ask if that covers you before you apply.` : `${says(work)}, but not if they sponsor visas. Ask them before you apply.`);
    else if (work && /sponsor/i.test(work)) checks.push(`You can start without a sponsor, but the advert says “${work}”. You may need one when your visa ends.`);
    // Said in a way no rule reads: "Please only apply if you do not need a visa."
    const read = gates.filter(({ gate }) => gate.value.kind === "sponsorship").map(({ gate }) => gate);
    const other = read.some(({ value }) => value.kind === "sponsorship" && value.sponsorship === "available") ? undefined
      : lines.find((one) => one.text.length <= 600 && VISA_NO.test(one.text) && !NOT_A_VISA.test(one.text) && !read.some(({ requirement }) => requirement.slice(0, 40) === bare(one.text).replace(/[’‘]/g, "'").slice(0, 40)));
    ask(other && quote(other.text), "Ask if that covers you before you apply.");
    // "We sponsor permanent staff but not contractors": only the employer can say which one they are.
    const both = status === "needs_sponsorship" ? lines.find((one) => one.text.length <= 600 && YES_AND_NO.test(one.text)) : undefined;
    ask(both && quote(both.text), "Ask if that covers you before you apply.");
    if (whole) checks.push(`${says(wordsOf(whole))}. Does your visa last that long?`);
  }
  if (asked[0]) checks.push(most === Infinity ? `${says(asked[0].words)}. Do you have that many years?` : `${says(asked[0].words)}, and ${told}.`);
  // "At least 18 months in a marketing team" is more than a year.
  const months = asked.length ? undefined : lines.find((one) => !isHope(one) && Number(MONTHS_ASKED.exec(one.text)?.[1] ?? 0) > years * 12);
  if (months && most !== Infinity) checks.push(`${says(quote(months.text))}, and ${told}.`);
  const limit = gates.find((one) => one.verdict === "unknown" && one.gate.value.kind === "years");
  if (limit) checks.push(limit.reason);
  const licence = gates.find(({ gate, verdict }) => verdict === "unknown" && gate.strictness === "must" && gate.value.kind === "licence" && !gate.value.needs)?.gate;
  meet(licence && quote(licence.requirement, jobText));
  const nursing = otherNursing(job, lines, cv);
  if (nursing) ask(quote(nursing), "Are you registered in that field?");
  for (const { find, also, not, cv: settled, ask: question } of CONDITIONS) {
    if (settled?.test(cv)) continue;
    const line = lines.find((one) => find.test(one.text) && (!also || also.test(one.text)) && !not?.test(one.text) && !isHope(one) && !OURS.test(one.text));
    ask(line && quote(line.text), question);
  }
  // "Recent graduate" alone shuts nobody out. A year does.
  const graduation = gates.find(({ gate, verdict }) => verdict === "unknown" && gate.strictness === "must" && gate.value.kind === "graduation" && (gate.value.years.length > 0 || gate.value.withinMonths !== null))?.gate;
  meet(graduation && quote(graduation.requirement, jobText));
  const classes = classificationsInText(cv);
  const degree = gates.find(({ gate, verdict }) => {
    if (verdict !== "unknown" || gate.strictness !== "must" || gate.value.kind !== "degree" || gate.value.orEquivalent) return false;
    const { level, classification } = gate.value;
    const holds = level === "masters" || level === "phd" ? HOLDS[level].test(cv) : DEGREE.test(cv);
    return !holds || (!!classification && !classes.some((one) => one in RANK && RANK[one as keyof typeof RANK] >= RANK[classification]));
  })?.gate;
  meet(degree && quote(degree.requirement, jobText));

  // The company's own years ("our founders have 15 years") say nothing about the job.
  const ownYears = lines.filter((line) => line.text.length <= 600 && theirYears(line.text)).map((line) => line.text);
  const level = seniorityFit(classifySeniority(ownYears.reduce((whole, line) => whole.replace(line, ""), jobText), job), years, eligibility);
  const usual = level.level === "senior" ? SENIOR_MIN_YEARS : MID_MIN_YEARS;
  // Pay by itself is a weak sign. It is said with the pay, and only when they are far off.
  const pay = level.signals.every((one) => one.kind === "salary") ? level.signals[0]?.text : undefined;
  if (level.fits === false && !asked.length && pay) { if (usual - years >= 2) checks.push(`The advert gives the pay as “${pay}”. Jobs with that pay often ask for ${usual} years or more, and ${told}.`); }
  else if (level.fits === false && !asked.length) checks.push(`This looks like a ${level.level === "senior" ? "senior" : "mid-level"} job. Those usually ask for ${level.level === "senior" ? SENIOR_MIN_YEARS : MID_MIN_YEARS} years or more, and ${told}.`);
  // Years alone do not make someone a Principal. A job of that grade on the CV does.
  const grade = GRADE.exec(job)?.[0], senior = flag("SENIORITY_MID_SENIOR");
  if (level.fits !== false && (grade || senior) && !parseMasterExperience(cv).some((role) => GRADE.test(role.header)))
    checks.push(`${grade ? `The title says “${grade}”` : says(senior!)}. Check that the level suits you.`);
  // A job that pays less than a visa usually needs, for someone who needs a sponsor now.
  const lowPay = visaStretch(text, job, "", status);
  if (lowPay) checks.push(lowPay);
  const place = placeCheck(advert, text);
  if (place) checks.push(place);
  const contract = hit("contract"), fixed = hit("fixed_term");
  const terms = contract ? wordsOf(contract) : flag("CONTRACT_OR_DAY_RATE");
  if (terms) checks.push(`${says(terms)}. This may be contract work.`);
  else if (fixed || flag("FIXED_TERM")) checks.push(`${says(fixed ? wordsOf(fixed) : flag("FIXED_TERM")!)}. The job may end on a set date.`);
  const start = flag("FIXED_START_DATE");
  if (start) checks.push(`${says(start)}. Can you start then?`);
  const closed = lines.find((one) => CLOSED.test(one.text));
  if (closed) checks.unshift(`${says(quote(closed.text))}. Check that the job is still open.`);
  const stale = closed ? undefined : flag("STALE_POSTING");
  if (stale) checks.push(`${says(stale)}. Check that the job is still open.`);
  if (!advert.title && text.length < MIN_FULL_JD_CHARS) checks.unshift("This looks like only part of an advert. Paste all of it: the terms are often in the last lines.");
  if (advert.title && text.length >= MAYBE_CUT) checks.push("This advert is long, and we may not have read the end of it. Read the last part yourself.");

  // ── The same role and skills as on the Jobs page ──
  const skills = job && !overlap.missing(job) ? overlap(role, text) : 0;
  // A language the work experience does not show is no match. It is not said to be missing.
  const core = named(flag("UNDEFENDABLE_CORE_SKILL") ?? ""), own = named(cv);
  const matched = skills >= 3 && !hit("tech_required", "languages") && core.every((name) => own.includes(name));
  const match = `The role and ${skills} skills match your CV`;
  const details = advert.location ? {location:advert.location} : {};
  const tool = hit("tool_required");
  // The tool itself is not asked about again. What else such a line asks for still is.
  const whole = new Map<string, string>();
  const withoutTools = lines.map(line => {
    const { named: names, rest } = mainToolsIn(line.text, cv, advert.company);
    if (!names) return line;
    whole.set(rest, line.text);
    return { ...line, text: rest };
  });
  const onlyTools = (text: string) => !(text.match(/[A-Za-z][\w+#'’-]*/g) ?? []).some(word => !AROUND_TOOL.test(word));
  const unseen = skills >= 3 ? notFound(withoutTools, cv) : undefined;
  ask(unseen && quote(whole.get(unseen) ?? unseen), "We did not find that in your CV. Is it true for you?");
  const must = skills >= 3 ? plainMust(lines.filter((line, at) => withoutTools[at] === line || !onlyTools(withoutTools[at].text)), cv, gates.filter(({ gate, verdict }) => verdict === "pass" || gate.value.kind === "degree").map(({ gate }) => bare(gate.requirement))) : undefined;
  meet(must && quote(must));

  if (matched && !checks.length) {
    const offered = status !== "needs_sponsorship" || gates.some(({ gate }) => gate.value.kind === "sponsorship" && gate.value.sponsorship === "available");
    return { ...details, answer: "fits", title: "This job looks right for your CV", line: match + ", and we found nothing that rules you out. Read the whole advert before you apply.", job,
      checks: [...(tool ? [triageLine(tool)] : []), ...(offered ? [] : [/sponsor|\bvisas?\b/i.test(jobText) ? "Ask if they can sponsor your visa before you apply." : "The advert does not say if they sponsor visas. Ask them before you apply."])] };
  }
  if (tool) checks.push(triageLine(tool));
  return { ...details, answer: "open", title: checks.length ? "Check this first" : "We found nothing that rules you out", line: matched ? match + "." : NO_MATCH, checks: checks.slice(0, MAX_CHECKS), job };
}
