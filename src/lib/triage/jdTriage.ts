// JD triage (1 Nov 2026, Chunk 8): one word per posting — Apply / Review /
// Skip — read off the job description's own text before anything is spent.
// Born of two postings on 1 Nov: Moneybox's Forward Deployed Engineer was
// submitted although its Essential list opened with "5+ years of software
// engineering", and Fuzzy Labs hid its clearance requirement in the screening
// questions ("lived in UK 5+ years?", "willing to do SC?").
//
// Skip when the posting:
//   - asks for 3+ years of experience as a REQUIREMENT (an Essential /
//     Requirements / "You have" section, a requirement cue such as "at least"
//     or "you'll have", or "N years of experience" in a posting with no
//     headings) — a company fact ("founded 10 years ago") never counts, and a
//     Desirable list makes it a Review;
//   - needs security clearance (SC, DV, "eligible for security clearance");
//   - needs five years' UK residence (the clearance rule in other words);
//   - is a contractor role (day rate, IR35, "contract role", "initial 6-month
//     contract", freelance) — a "permanent contract" or "smart contracts" is
//     not;
//   - will not sponsor "now or in the future" / "at any time" — "unable to
//     sponsor at this time" is not a Skip.
// Review when it asks for about 2 years (2+, 2–3, "two years"), the right to
// work "for the duration" of the job, or names C#, .NET, Java, Kotlin or C++
// as a core language (the title or the requirements, not a Desirable line and
// not one option of "Python or Java"), or is a fixed-term employee contract
// (fixed term, FTC, maternity cover, a plain "12-month contract" with no
// contractor wording beside it) — the reason reads "Fixed-term contract
// (N months)" (owner's call, 1 Nov).
//
// Owner's rules of 2 Nov, each shown with the exact sentence it was read from:
// for a time-limited visa, "right to work now and in the future", "unrestricted
// / permanent right to work", "indefinite leave to remain" and "British
// citizenship required" are a Skip; a right to work "for the full duration" of a
// scheme is a Review. A language or framework (a closed list) that a requirement
// list names, or "N+ years of X", and the master CV's work experience does not
// show is a Skip, the same on a Desirable list a Review; "Currently learning: X"
// is not experience. One option of several the CV has is enough ("Python or Go").
//
// Deterministic (node:test runs it; imports only ../bulletIds.ts). Each reason
// is the phrase the rule matched, at most 120 characters; each hit keeps its
// sentence. The profile (buildTriageProfile) decides what applies: a full right
// to work drops the sponsorship and right-to-work rules, stated years that meet
// a minimum drop that Skip, an unanswered right to work makes those rules a
// Review (never guessed), and with no CV experience the language rule stays off.
// JH-151: with the person's own answers (`own`, always set by buildTriageProfile)
// clearance, UK residence, contract type, sponsorship and years are judged for them
// by lib/ownRules: dropped when their answer meets the rule, a Skip when it does not,
// a Review with a question when they have not said. Without `own` those rules stay strict.
import { companyNamesMatch } from "../companyMatch.ts";
import { BULLET, sectionsOf, tidyGlyph } from "../cvLines.ts";
import { parseMasterExperience } from "../bulletIds.ts";
import { judgeClearance, judgeContract, judgeFixedTerm, judgeResidence, judgeSponsorship, judgeYears, residenceIn, type Judged } from "../ownRules.ts";
import type { Eligibility, EmploymentType } from "../knockouts.ts";
import { employersYears, flippedMinimum, yearsLimit } from "../yearsLimit.ts";

export type TriageVerdict = "apply" | "review" | "skip";
export type TriageRule =
  | "years"
  | "clearance"
  | "residence"
  | "contract"
  | "sponsorship"
  | "years_review"
  | "rtw_duration"
  | "rtw_programme"
  | "languages"
  | "fixed_term"
  | "rtw_permanent"
  | "tech_required"
  | "tool_required"
  | "tech_desirable"
  // lib/companyRules (Chunk 21): what the company said before, and what the user did.
  | "company_cooldown"
  | "company_closed"
  | "same_role"
  | "same_role_before";
// note: the same in one plain sentence for this person. ask: only they know the answer.
export type TriageHit = { level: "skip" | "review"; rule: TriageRule; phrase: string; sentence: string; note?: string; ask?: true };
export type JdTriage = { verdict: TriageVerdict; reasons: string[]; hits: TriageHit[] };
export type TriageProfile = {
  // lib/knockouts Eligibility.rightToWork.status: "full" drops the sponsorship rule.
  rightToWork?: string | null;
  // lib/knockouts Eligibility.yearsExperience: meeting a stated minimum drops that years "Skip".
  yearsExperience?: number | null;
  // lib/knockouts Eligibility.rightToWork.permissionEnds ("2028-01"), typed by
  // the user: a programme that runs past it, asking for the right to work for
  // its whole length, is a Skip for a time-limited visa.
  permissionEnds?: string | null;
  // masterExperienceText(): what the CV's work experience shows. With none the
  // language and framework rule stays off rather than failing every posting.
  experience?: string;
  projects?: string;
  mainTools?: string[];
  // What they said on My CV about clearance and contract types, answered or not.
  own?: { clearance: Eligibility["clearance"]; contracts: EmploymentType[] };
};

export const MAX_PHRASE_CHARS = 120;
const MAX_SENTENCE_CHARS = 400;
const MAX_REASONS = 6;
const MAX_HITS = 16;

export const TRIAGE_LABELS: Record<TriageVerdict, string> = { apply: "Apply", review: "Review", skip: "Skip" };
export const TRIAGE_RULE_LABELS: Record<TriageRule, string> = {
  years: "Years of experience",
  clearance: "Security clearance",
  residence: "UK residence",
  contract: "Contract role",
  sponsorship: "No sponsorship",
  years_review: "Years of experience",
  rtw_duration: "Right to work for the duration",
  rtw_programme: "Right to work for the whole programme",
  languages: "Core language",
  fixed_term: "Fixed-term contract",
  rtw_permanent: "Right to work",
  tech_required: "Required language or framework",
  tool_required: "Main tool",
  tech_desirable: "Desirable language or framework",
  company_cooldown: "Reapply wait",
  company_closed: "No new applications",
  same_role: "Same role blocked",
  same_role_before: "Applied for this role before",
};

type Section = "req" | "nice" | "other" | null;

// ── Sections ────────────────────────────────────────────────────────────────

const NICE_HEADING = /\b(?:nice[\s-]to[\s-]haves?|desirable|desired|bonus(?:\s+points)?|preferred|pluses|a\s+plus|extra\s+credit|ideally|would\s+be\s+(?:great|nice|good)|advantageous|beneficial|not\s+required|optional)\b/i;
const REQ_HEADING = /\b(?:requirements?|required|essential|essentials|qualifications?|what\s+you(?:['’]ll|\s+will)?\s+(?:need|bring|have)|you\s+(?:have|bring|are|need|will\s+have)|you['’]ll\s+(?:have|need|bring)|about\s+you|who\s+you\s+are|looking\s+for|must[\s-]haves?|skills|experience|ideal\s+candidate|to\s+succeed|what\s+we\s+need|your\s+(?:background|profile|experience|skills)|criteria|competenc(?:y|ies)|apply\s+if)\b/i;
const OTHER_HEADING = /\b(?:about|the\s+role|role|responsibilit\w*|what\s+you['’]ll\s+(?:do|be\s+doing)|what\s+you\s+will\s+(?:do|be\s+doing)|day[\s-]to[\s-]day|benefits?|perks|what\s+we\s+offer|why\s+(?:join|us)|life\s+at|our\s+(?:values|culture|team|mission|story)|how\s+to\s+apply|interview|process|the\s+team|salary|compensation|package|location|diversity|equal|inclusion|brief|overview|summary|company|who\s+we\s+are|mission)\b/i;

function classifyHeading(text: string): Section | "unknown" {
  if (NICE_HEADING.test(text)) return "nice";
  if (REQ_HEADING.test(text)) return "req";
  if (OTHER_HEADING.test(text)) return "other";
  return "unknown";
}

const BULLET_RE = /^\s*(?:[-•*·▪◦–—]|\d{1,2}[.)])\s+/;

// A heading: a short line of words with no figure and no closing punctuation
// (a bullet never is one). "Python" alone passes the shape test but names no
// section, so it changes nothing (see classifyHeading's "unknown").
function asHeading(raw: string): string | null {
  if (BULLET_RE.test(raw)) return null;
  const t = raw.trim();
  if (!t || t.length > 70 || /\d/.test(t) || /[.!?;,]$/.test(t)) return null;
  if (t.split(/\s+/).length > 9) return null;
  return t.replace(/:$/, "");
}

// "Essential: 5+ years …" — a label that sets the context of its own line.
const LABEL_RE = /^([A-Za-z][A-Za-z '’&/-]{1,40}):\s+\S/;

// ── Sentence cues ───────────────────────────────────────────────────────────

const REQ_CUE = /\b(?:essential|required|requirements?|must(?:\s+have)?|you(?:['’]ll|\s+will)?\s+(?:have|need|bring)|we(?:['’]re|\s+are)\s+looking\s+for|have\s+(?:[\w-]+\s+){0,2}?experience|minimum(?:\s+of)?|at\s+least|proven|demonstrable)\b/i;
const NICE_CUE = /\b(?:desirable|nice[\s-]to[\s-]have|bonus|preferred|ideally|a\s+plus|an?\s+advantage|advantageous|beneficial|not\s+(?:a\s+)?(?:required|requirement|essential))\b/i;

// ── Years ───────────────────────────────────────────────────────────────────

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const NUM = `(?:\\d{1,2}|${Object.keys(NUMBER_WORDS).join("|")})`;
// "5+ years", "5 plus years", "3-5 years", "two to three years", "between 3
// and 5 years", "5+ years'". The first number is the minimum.
const YEARS_RE = new RegExp(
  `(?<![\\w.£$€%])(${NUM})(?:\\s*(?:\\+|plus))?(?:\\s*(?:-|–|—|to|and)\\s*${NUM})?(?:\\s*\\+)?\\s*(?:full\\s+|calendar\\s+)?years?\\b`,
  "gi"
);
// A span of time, not a requirement: "within 2 years", "in the last 3 years",
// "for over 10 years", "18 years old", "5 years ago".
const YEARS_BEFORE_SKIP = /(?:within|in\s+the\s+(?:last|past|next|first)|over\s+the\s+(?:last|past|next)|(?:last|past|next|first)|every|up\s+to|less\s+than|under|after|for(?:\s+(?:over|more\s+than|nearly|almost))?|aged?|since|(?<!experience\s)\b(?:duration|length)\s*[:–-]?|\b(?:lasts?|lasting))\s*$/i;
// … and the length of a contract ("a 2 year fixed-term contract", "1 year FTC").
const YEARS_AFTER_SKIP = /^\s*(?:old\b|of\s+age\b|ago\b|later\b|from\s+now\b|['’]?\s*(?:fixed|FTC\b|contract|maternity|secondment|placement|scheme|programme|program\b|graduate|rotation))/i;
// What follows a requirement: "of experience", "' experience", "in software",
// "as a developer", "of software engineering".
const YEARS_AFTER_REQ = /^\s*(?:['’]\s*)?(?:(?:of\s+)?(?:[\w-]+\s+){0,4}?(?:experience|engineering|development|programming|coding)\b|exp\b|in\s+(?:a|an|the|software|industry|engineering|commercial|professional|production|web|backend|frontend|data)\b|working\b|as\s+an?\b|building\b|developing\b|commercial\b|professional\b|hands-on\b|industry\b|relevant\b|post-?qualification\b)/i;

function numberOf(token: string): number {
  const t = token.toLowerCase();
  return /^\d+$/.test(t) ? Number(t) : (NUMBER_WORDS[t] ?? NaN);
}

// ── The other rules ─────────────────────────────────────────────────────────

const CLEARANCE_I = /security[\s-]+(?:clear(?:ance|ed)|vetting)|developed\s+vetting|eligible\s+for\s+security\b/i;
// Upper case only: "SC" and "DV" are abbreviations; "dv" in running text is not.
// "willing to do SC?" (Fuzzy Labs' screening question) is the last form.
const CLEARANCE_CS = /\bSC\s+clear(?:ance|ed)\b|\bDV\b(?:\s+clear(?:ance|ed))?|eligible\s+for\s+SC\b|\bSC\b(?=\s*(?:\)|checks?|vetting|level))|\b(?:do|undergo|obtain|hold|have|complete|pass|achieve|gain)\s+(?:an?\s+)?SC\b/;
const CLEARANCE_NOT = /\b(?:no|not|n['’]t|without)\b[^.?!]{0,40}\b(?:clearance|vetting)\b|\bclearance\b[^.?!]{0,30}\bnot\s+(?:required|needed|necessary)\b/i;

// Contractor wording only: a plain "12-month contract" is a fixed-term
// employee contract (FIXED_TERM below), a Review.
const CONTRACT = /\bday[\s-]rates?\b|\b(?:inside|outside)\s+IR35\b|\bIR35\b|\b(?:initial|rolling)\s+(?:\d{1,2}|three|six|nine|twelve)(?:\s*(?:-|to)\s*\d{1,2})?[\s-]+months?['’]?\s+contract\b|\b(?:\d{1,2}|three|six|nine|twelve)(?:\s*(?:-|to)\s*\d{1,2})?[\s-]+months?['’]?\s+(?:initial\s+|rolling\s+)(?:contract|engagement)\b|\b(?:\d{1,2}|three|six|nine|twelve)[\s-]+months?['’]?\s+engagement\b|\bcontract\s+(?:role|position|basis|opportunity|assignment|engagement|job)\b|\b(?:initial|rolling|freelance|interim)\s+contract\b|\bon\s+a\s+contract\b|\b(?:contract|employment|job)\s+type\s*[:\-–]\s*contract(?:or)?\b|\bcontractor\s+(?:role|position|basis)\b|\((?:contract|contractor)\)/i;

// A fixed-term employee contract. "Fixed term" needs an employment word, a
// length or "on a / this is a" beside it — a Fixed Term ISA or bond in a
// savings company's posting is a product. "FTC" in capitals only.
const FIXED_TERM_I = new RegExp(
  [
    String.raw`\bfixed[\s-]+term\s+(?:contract|role|position|basis|appointment|post|engagement|employment|opportunity|secondment|vacancy|hire)\b`,
    String.raw`\b(?:on\s+a|this\s+is\s+a|as\s+a)\s+(?:${NUM}[\s-]+months?\s+)?fixed[\s-]+term\b`,
    String.raw`\b${NUM}[\s-]*(?:months?|mths?|years?|yrs?)['’]?\s+fixed[\s-]+term\b`,
    String.raw`\((?:fixed[\s-]+term|maternity\s+cover)[^)]*\)`,
    String.raw`\b(?:contract|employment|job)\s+type\s*[:\-–]\s*fixed[\s-]+term\b`,
    String.raw`\bmaternity\s+(?:leave\s+)?cover\b`,
    String.raw`\b${NUM}[\s-]*months?['’]?\s+contract\b`,
  ].join("|"),
  "i"
);
const FIXED_TERM_CS = /\bFTCs?\b/;
// The length, read beside the match: months, else years as months.
const TERM_MONTHS = new RegExp(String.raw`(?<![\w.])(${NUM})[\s-]*(?:months?|mths?)\b`, "i");
const TERM_YEARS = new RegExp(String.raw`(?<![\w.])(${NUM})[\s-]*(?:years?|yrs?)['’]?\s+(?:fixed|FTC|contract|maternity)`, "i");

function fixedTermReason(sentence: string): string | null {
  const m = sentence.match(FIXED_TERM_I) ?? sentence.match(FIXED_TERM_CS);
  if (!m) return null;
  const at = m.index ?? 0;
  const near = sentence.slice(Math.max(0, at - 40), at + m[0].length + 40);
  const months = near.match(TERM_MONTHS);
  const years = months ? null : near.match(TERM_YEARS);
  const n = months ? numberOf(months[1]) : years ? numberOf(years[1]) * 12 : NaN;
  return Number.isFinite(n) && n > 0 ? `Fixed-term contract (${n} ${n === 1 ? "month" : "months"})` : "Fixed-term contract";
}

const NO_SPONSOR =/\b(?:unable|not\s+able|cannot|can\s*not|can['’]t|do\s+not|don['’]t|does\s+not|doesn['’]t|will\s+not|won['’]t|not\s+in\s+a\s+position|are\s+not|aren['’]t|is\s+not|isn['’]t|no)\b[^.?!]{0,60}?\bsponsor\w*/i;
const SPONSOR_FUTURE = /\bnow\s+(?:or|and)\s+(?:at\s+any\s+(?:point|time)\s+)?in\s+(?:the\s+)?future\b|\bnow\s+or\s+at\s+any\s+(?:point|time)\b|\bat\s+any\s+(?:point|time)\b|\bcurrently\s+or\s+in\s+the\s+future\b/i;

type Ctx = { section: Section; sentence: string; isTitle: boolean };

const WORK_RIGHT = String.raw`(?:right|rights|authori[sz]ed|eligible|entitled|permission|permitted)\s+to\s+(?:live\s+and\s+)?work`;
const RTW_DURATION = new RegExp(
  [
    String.raw`\b${WORK_RIGHT}\b[^.?!]{0,100}?\bfor\s+the\s+(?:full\s+|entire\s+|whole\s+)?(?:duration|length)\b`,
    String.raw`\bfor\s+the\s+(?:full\s+|entire\s+|whole\s+)?(?:duration|length)\b[^.?!]{0,100}?\b${WORK_RIGHT}\b`,
  ].join("|"),
  "i"
);

// Right to work a time-limited visa cannot give. Each is read off one sentence
// and shown with it. "Will you now or in the future require sponsorship?" asks
// about sponsorship, not a right, and is not here.
const NOW_AND_FUTURE = String.raw`\bnow\s+and\s+(?:in\s+)?(?:the\s+)?future\b`;
const RTW_NOW_FUTURE = new RegExp(
  [
    String.raw`\b${WORK_RIGHT}\b[^.?!]*?${NOW_AND_FUTURE}`,
    String.raw`\bwork\s+authori[sz]ation\b[^.?!]*?${NOW_AND_FUTURE}`,
    String.raw`${NOW_AND_FUTURE}[^.?!]*?\b(?:${WORK_RIGHT}|work\s+authori[sz]ation)\b`,
  ].join("|"),
  "i"
);
const RTW_UNRESTRICTED = /\b(?:unrestricted|permanent|indefinite|unlimited)(?:\s+(?:UK|British))?\s+(?:rights?\s+to\s+(?:live\s+and\s+)?work|work\s+(?:rights|authori[sz]ation|permission))\b|\bright\s+to\s+work\b[^.?!]{0,40}?\bwithout\s+(?:any\s+)?restrictions?\b/i;
const RTW_ILR = /\bindefinite\s+leave\s+to\s+remain\b|\bILR\b/;
const RTW_CITIZEN = /\b(?:British|UK)\s+(?:citizen(?:s|ship)?|national(?:s|ity)?)\b/i;
// ILR and citizenship count only as a requirement, not as one way to meet it
// ("ILR or a valid visa") or as a list of examples.
const RTW_DEMAND = /\b(?:must|requires?|required|needs?|needed|only|essential|have\s+to)\b/i;
const RTW_ALTERNATIVE = /\bor\b[^.?!]*\b(?:visa|permit)\b|\b(?:visa|permit)\b[^.?!]*\bor\b|\be\.g\b|\bsuch\s+as\b|\bfor\s+example\b|\bincluding\b/i;
const RTW_NOT = /\b(?:not|no\s+need)\b[^.?!]{0,40}\b(?:required|needed|necessary|need|require|have)\b|n['’]t\s+(?:need|require|have)\b/i;

// Languages and frameworks only: a closed list, so a posting's free text never
// becomes a requirement by accident. C and R are left out (a stray capital), and
// the words that are also ordinary words match only in their product form
// ("Spring Boot", never "Spring 2027"; "Go", never "Go to market").
type Tech = { name: string; re: RegExp; impliedBy?: string[] };
// A known CV with no main tools has an empty list. An older profile has no
// list at all, so it cannot support a claim about missing tools.
const MAIN_TOOLS: Tech[] = [
  { name: "Tableau", re: /\bTableau\b/ },
  { name: "Looker", re: /\bLooker\b/ },
  { name: "Power BI", re: /\bPower\s*BI\b/i },
  { name: "Salesforce", re: /\bSalesforce\b/i },
  { name: "SAP", re: /\bSAP\b/ },
  { name: "NetSuite", re: /\bNetSuite\b/i },
  { name: "HubSpot", re: /\bHubSpot\b/i },
  { name: "ServiceNow", re: /\bServiceNow\b/i },
  { name: "Workday", re: /\bWorkday\b/ },
  { name: "Snowflake", re: /\bSnowflake\b/ },
  { name: "Databricks", re: /\bDatabricks\b/i },
  { name: "dbt", re: /\bdbt\b/i },
  { name: "Kubernetes", re: /\b(?:Kubernetes|k8s)\b/i },
  { name: "Figma", re: /\bFigma\b/i },
];

// On a CV the tool may stand in capitals, in small letters or with a hyphen.
const onCv = (tool: Tech, cv: string) => tool.re.test(cv) || new RegExp(String.raw`\b${tool.name.replace(/\s+/g, String.raw`[\s-]*`)}\b`, "i").test(cv);
/** Whether a line names a main tool, and the line without those names and the choices this CV or employer settles. */
export function mainToolsIn(line: string, cv: string, employer?: string) {
  const named = MAIN_TOOLS.filter(tool => tool.re.test(line));
  const word = String.raw`(?<![\w.+#-])[\w.+#-]{1,40}`;
  const rest = named.reduce((text, tool) => {
    // One held tool settles its own choice ("Redshift, BigQuery or Snowflake"), never the rest of the line.
    const settled = onCv(tool, cv) || isEmployer(employer, tool.name), name = `(?:${tool.re.source})`, flags = tool.re.flags.replace("g", "") + "g";
    const choice = settled ? text.replace(new RegExp(String.raw`(?:${word}\s*(?:,\s*(?:or\s+)?|/\s*|\bor\s+)){0,6}${name}(?:\s*(?:,?\s*\bor\b|/)\s*${word}){0,4}`, flags), (found) => /\bor\b|\//i.test(found) ? " " : found) : text;
    return choice.replace(new RegExp(name, flags), " ");
  }, line);
  return { named: named.length > 0, rest };
}
// "SAP SE" is SAP and "dbt Labs" is dbt.
function isEmployer(employer: string | undefined, tool: string) {
  return !!employer && (companyNamesMatch(employer, tool) || employer.trim().toLowerCase().split(/[\s,.]+/).join(" ").startsWith(tool.toLowerCase() + " "));
}

const TOOL_ASK = /\b(?:experience|expertise|expert|proficient|proficiency|fluency|hands[- ]on|strong|skilled|knowledge)\b/i;
const TOOL_EXAMPLE = /\b(?:such as|such at|e\.g\.|like\b|etc\b|other CRM\b|optional\b|willingness to learn\b|not needed\b|no\b|not necessary\b|similar\b|comparable\b|equivalent\b|at least (?:one|two|three|\d)\b|one of\b|any of\b|prefer\w*|advantage\w*|a plus\b|valuable\b|desirable\b|bonus\b|learning opportunit\w*|familiar\w*|helpful\b|handy\b|would be (?:great|good|nice|ideal|an?)\b|(?:don['’]t|do not|not) (?:need|have to|require)\b)/i;

function toolNote(phrase: string) {
  if (phrase.includes(",")) return "It asks for one of " + phrase + ". Your CV shows none of them.";
  if (phrase.includes(" or ")) return "It asks for " + phrase + ". Your CV shows neither.";
  return "It asks for " + phrase + ". Your CV does not show it.";
}

function mainTool(line: string, held: string[], employer?: string): TriageHit | undefined {
  if (NICE_CUE.test(line) || TOOL_EXAMPLE.test(line)) return;
  if (!TOOL_ASK.test(line) && (line.split(/\s+/,7).length > 6 ||
      /\b(?:applications?|apply|deadline|closing|learn|we|our|visit|join|via)\b/i.test(line))) return;
  const tools = MAIN_TOOLS.flatMap(({name,re}) => {
    const m = re.exec(line);
    if (!m || isEmployer(employer,name)) return [];
    const end = m.index + m[0].length;
    // "CRM systems including Salesforce", "we use Looker": an example, or what they have. Nobody asks for it.
    if (/\b(?:including|for example|for instance|we use|we have|we run|our)\b[^.;)]{0,60}$/i.test(line.slice(0,m.index))) return [];
    if (/\b(?:an?|any)\s+(?:[\w-]+\s+){0,2}[\w-]+\s*\([^)]*$/i.test(line.slice(0,m.index))) return []; // "a CRM (Salesforce, HubSpot)"
    if (/\b(?:at|join|joining)\s+$/i.test(line.slice(0,m.index)) || /^['’]/.test(line.slice(end))) return [];
    return [{name, start:m.index, end}];
  }).sort((a,b)=>a.start-b.start);
  // Only adjacent alternatives are interchangeable. A comma list without
  // a final "or" still requires each item.
  for (let i=0; i<tools.length; i++) {
    let last = i;
    for (let j=i+1; j<tools.length; j++) {
      const between = line.slice(tools[j-1].end,tools[j].start).trim();
      if (/^,?\s*or$/i.test(between) || between === "/") last = j;
      else if (between !== ",") break;
    }
    const group = tools.slice(i,last+1).map(t=>t.name);
    i = last;
    if (group.some(name=>held.includes(name))) continue;
    // "Docker or Kubernetes", "SQL or Snowflake": the other choice is not on this list,
    // so nobody can say the tool itself is asked for.
    const outside = line.slice(0,tools[i-group.length+1].start) + " ; " + line.slice(tools[i].end);
    if (/\bor\b/i.test(outside) || (group.length > 1 && /[\w.)]\s*,\s*$/.test(line.slice(0,tools[i-group.length+1].start))) || /[\w)]\s*\/\s*$/.test(line.slice(0,tools[i-group.length+1].start)) || /^\s*\/\s*\w/.test(line.slice(tools[i].end))) continue;
    const phrase = group.length === 1 ? group[0] : group.slice(0,-1).join(", ") + " or " + group.at(-1);
    return {rule:"tool_required", level:"review", sentence:line, phrase, note:toolNote(phrase)};
  }
}

const TECHS: Tech[] = [
  { name: "Python", re: /\bPython\b/i, impliedBy: ["Django", "Flask", "FastAPI"] },
  { name: "TypeScript", re: /\bTypeScript\b/i },
  { name: "JavaScript", re: /\bJavaScript\b|\bJS\b/, impliedBy: ["TypeScript", "React", "Next.js", "Node.js", "Vue", "Angular", "Svelte", "Express", "NestJS"] },
  { name: "Go", re: /\bGolang\b|\bGo\b(?![-\s]+(?:[Tt]o|[Aa]bove|[Bb]eyond|[Ll]ive|[Ff]urther|[Dd]eep|[Bb]ack|[Aa]head|[Tt]he|[Oo]n|[Oo]ut|[Tt]hrough|[Ff]or|[Ff]rom|[Ww]ith|[Ff]orward|[Aa]nd\s+(?:[Ss]ee|[Gg]et)))/ },
  { name: "Java", re: /\bJava\b(?![\s-]?[Ss]cript)/i, impliedBy: ["Spring"] },
  { name: "Kotlin", re: /\bKotlin\b/i },
  { name: "Scala", re: /\bScala\b/ },
  { name: "C#", re: /(?<![\w#])C#(?![\w#])/, impliedBy: [".NET"] },
  { name: ".NET", re: /\.NET\b|\bdotnet\b/, impliedBy: ["C#"] },
  { name: "C++", re: /(?<![\w+])C\+\+(?![\w+])/ },
  { name: "Rust", re: /\bRust\b/ },
  { name: "Ruby", re: /\bRuby\b/, impliedBy: ["Rails"] },
  { name: "Rails", re: /\bRails\b/ },
  { name: "PHP", re: /\bPHP\b/, impliedBy: ["Laravel", "Symfony"] },
  { name: "Swift", re: /\bSwift\b/ },
  { name: "Objective-C", re: /\bObjective-C\b/i },
  { name: "Elixir", re: /\bElixir\b/ },
  { name: "Erlang", re: /\bErlang\b/ },
  { name: "Haskell", re: /\bHaskell\b/ },
  { name: "Clojure", re: /\bClojure\b/ },
  { name: "Perl", re: /\bPerl\b/ },
  { name: "Dart", re: /\bDart\b/, impliedBy: ["Flutter"] },
  { name: "Lua", re: /\bLua\b/ },
  { name: "Solidity", re: /\bSolidity\b/ },
  { name: "MATLAB", re: /\bMATLAB\b/i },
  { name: "React", re: /\bReact(?:\.js|JS)?\b(?!\s+Native)/, impliedBy: ["Next.js"] },
  { name: "React Native", re: /\bReact\s+Native\b/ },
  { name: "Next.js", re: /\bNext\.?js\b/i },
  { name: "Angular", re: /\bAngular(?:JS)?\b/ },
  { name: "Vue", re: /\bVue(?:\.?js)?\b/i },
  { name: "Svelte", re: /\bSvelte(?:Kit)?\b/i },
  { name: "Node.js", re: /\bNode(?:\.?js)?\b/, impliedBy: ["Express", "NestJS"] },
  { name: "Express", re: /\bExpress\.?js\b/i },
  { name: "NestJS", re: /\bNest\.?js\b/i },
  { name: "Django", re: /\bDjango\b/i },
  { name: "Flask", re: /\bFlask\b/ },
  { name: "FastAPI", re: /\bFastAPI\b/i },
  { name: "Spring", re: /\bSpring\s+(?:Boot|Framework|MVC|Cloud|Security)\b/i },
  { name: "Laravel", re: /\bLaravel\b/i },
  { name: "Symfony", re: /\bSymfony\b/i },
  { name: "Flutter", re: /\bFlutter\b/ },
  { name: "PyTorch", re: /\bPyTorch\b/i },
  { name: "TensorFlow", re: /\bTensorFlow\b/i },
];
const TECH_BY_NAME = new Map(TECHS.map((t) => [t.name, t]));

/** Whether a short term names one of the closed list's languages or frameworks (lib/gapCheck). */
export function namesLanguage(term: string): boolean {
  return typeof term === "string" && TECHS.some((t) => t.re.test(term));
}

/** The closed list's languages and frameworks a term names, as written ("Spring Boot", "Python"). */
export function languagesIn(term: string): string[] {
  if (typeof term !== "string") return [];
  return TECHS.map((t) => term.match(t.re)?.[0]).filter((m): m is string => !!m);
}

function inExperience(t: Tech, experience: string): boolean {
  return t.re.test(experience) || (t.impliedBy ?? []).some((name) => TECH_BY_NAME.get(name)?.re.test(experience));
}

// "1+ year of Go", "at least 2 years with Rust".
const YEAR_COUNT = new RegExp(String.raw`\b${NUM}\s*\+?\s*(?:-\s*\d+\s*)?years?\b`, "i");
// With no headings at all, these words mark a requirement list.
const TECH_ASK = /\b(?:experience|proficien\w+|expertise|knowledge|strong|solid)\b/i;
// A list of options or examples: one the candidate has is enough, and none of
// them is not a knockout when the posting says "or similar".
const TECH_EXAMPLES = /\betc\b|\bsimilar\b|\bequiv(?:alent)?\b|\bcomparable\b|\banother\b|\bor\s+other\b|\bany\b|\bone\s+of\b|\bat\s+least\s+one\b|\bsome\b|\bor\s+(?:[\w-]+\s+){0,4}(?:like|such\s+as)\b/i;
// These introduce the examples: "Python, and tools such as Git" still asks for Python.
const TECH_INTRODUCED = /\bsuch\s+as\b|\be\.g\b|\bfor\s+(?:example|instance)\b|\blike\b|\bincluding\b/i;
// A trailing comma: the list carries on past the line, so it is not read whole.
const TECH_EITHER = /\bor\b|\w[#+]*\s*\/\s*[\w.]|,\s*$/i;
const NOT_TECH_SLASH = /\b(?:CI\s*\/\s*CD|UI\s*\/\s*UX|TCP\s*\/\s*IP)\b/gi; // CI/CD, UI/UX, TCP/IP

function startingOut(text: string) {
  const lines = text.trim().replace(/[’‘]/g,"'").split(/[.!?]\s+|\n/);
  const titles = lines.map(line=>line.trim()).filter(Boolean).slice(0,2)
    .filter(line => !/^(?:you (?:will )?)?report(?:s|ing)? to\b/i.test(line))
    .map(line => line.replace(/\(no experience (?:needed|required)\)/i,"").trim());
  if (titles.some(line => /\b(?:senior|lead|principal|staff)\b/i.test(line))) return false;
  const negative = /\b(?:no|not|never|isn't|aren't|don't|mentor(?:ing)?|supporting|graduates? of|graduate degree|junior\s+(?:to|through|[-–])\s*senior)\b/i;
  const grade = /\b(?:junior|graduates?|entry[ -]level|early[ -]career)\b/i;
  if (titles.some(line => !negative.test(line) && (/^(?:(?:job title|role)\s*:\s*)?(?:junior|graduate|entry[ -]level|early[ -]career)\s+(?!visa\b|scheme eligibility\b)\w/i.test(line) || /\(graduate\)$/i.test(line)))) return true;
  return lines.some(line => {
    if (negative.test(line)) return false;
    if (/\b(?:side|personal) projects? (?:also |are |will be )?(?:count|accepted|welcome|considered|qualify)\b/i.test(line)) return true;
    return grade.test(line) && /\b(?:we welcome|open to|applications? from|ideal for (?:recent )?graduates?|this is an? (?:entry[ -]level|junior|graduate|early[ -]career) (?:role|job|position)|may apply|can apply|(?:graduates?|candidates?|applicants?) (?:are )?welcome|encouraged to apply|welcome to apply|looking for (?:an? )?(?:junior|graduate|entry|early))\b/i.test(line);
  });
}

function techHits(ctx: Ctx, experience: string, projects: string, junior: boolean, add: (h: TriageHit) => void) {
  const s = ctx.sentence;
  const named = TECHS.filter((t) => t.re.test(s));
  if (!named.length) return;
  const nice = ctx.section === "nice" || NICE_CUE.test(s);
  const req = !nice && (ctx.section === "req" || REQ_CUE.test(s) || YEAR_COUNT.test(s) || (ctx.section === null && TECH_ASK.test(s)));
  if (!req && !nice) return;
  const from = s.search(TECH_INTRODUCED);
  const first = from < 0 ? named : named.filter((t) => s.search(t.re) < from);
  techGroup(first, false);
  techGroup(named.filter((t) => !first.includes(t)), true);

  function techGroup(group: Tech[], introduced: boolean) {
    let absent = group.filter((t) => !inExperience(t, experience));
    if (!absent.length) return;
    // "PyTorch, LLM systems or evals": the one technology named has a way round it.
    const examples = introduced || TECH_EXAMPLES.test(s) || (named.length === 1 && /\bor\b/i.test(s));
    // One of the options is theirs.
    if ((examples || TECH_EITHER.test(s.replace(NOT_TECH_SLASH, ""))) && absent.length < group.length) return;
    const fromProjects = absent.filter(t => projects && inExperience(t, projects));
    if (fromProjects.length && (examples || TECH_EITHER.test(s.replace(NOT_TECH_SLASH,"")))) {
      if (junior || nice || examples) return;
      absent = [fromProjects[0]];
    }
    const soft = nice || examples;
    const note = nice ? "desirable, not in your experience" : examples ? "one option, not in your experience" : "not in your experience";
    for (const t of absent) {
      if (fromProjects.includes(t)) {
        if (!junior && !soft) add({level:"review",rule:"tech_required",phrase:t.name,sentence:s,
          note:`It asks for ${t.name}. Your CV shows it in a project, not in paid work.`});
        continue;
      }
      add({ level: soft ? "review" : "skip", rule: soft ? "tech_desirable" : "tech_required", phrase: `${t.name} (${note})`, sentence: s });
    }
  }
}

/** Whether a CV shows a language: by name, or by a framework written in it. */
export function showsLanguage(name: string, cvText: string): boolean {
  const known = TECHS.find((t) => t.re.test(name)) ?? TECH_BY_NAME.get(LOOSE_NAMES[name.toLowerCase()] ?? "");
  return !!known && inExperience(known, cvText);
}
const LOOSE_NAMES: Record<string, string> = { csharp: "C#", "c#": "C#", cpp: "C++", ".net": ".NET", dotnet: ".NET", go: "Go", golang: "Go", rust: "Rust", php: "PHP" };

export function optionList(between: string) {
  between = between.replace(NOT_TECH_SLASH, " ");
  return /\bor\b|\w[#+]*\s*\/\s*[\w.]/i.test(between) && !/\band\b(?!\s*\/)|&/i.test(between);
}

/** In "Java, Go or similar" one of the named is enough. "Held" when the CV shows one, "open" when it shows none, null when the line gives no choice. */
export function languageChoice(line: string, name: string, cvText: string): "held" | "open" | null {
  const clause = line.split(/[.;](?:\s|$)|[()]/).find((part) => part.includes(name)) ?? line;
  const named = TECHS.flatMap((t) => { const m = t.re.exec(clause); return m ? [{ t, from: m.index, to: m.index + m[0].length }] : []; });
  const between = clause.slice(Math.min(...named.map((n) => n.from)), Math.max(...named.map((n) => n.to)));
  if (optionList(between) && named.some((n) => inExperience(n.t, cvText))) return "held";
  return /\bor\b|\bsimilar\b|\bequivalent\b|\bsuch\s+as\b|\be\.g\b|\bcomparable\b/i.test(line) ? "open" : null;
}

// "Machine learning" is a skill, not something still being learnt.
const LEARNING_LINE = /(?<!\b(?:machine|deep|reinforcement|supervised|transfer|federated|online|e)[\s-])\blearning\b|\bstudying\b|\bself[-\s]?teaching\b/i;

/** The CV without what it says is still being learnt: a "Currently learning" line, or the list under that heading. */
export function withoutLearning(cvText: string): string {
  let under = false;
  return cvText.split(/\r?\n/).filter((line) => {
    if (!line.trim()) under = false;
    const learning = LEARNING_LINE.test(line);
    if (learning && /\b(?:learning|studying):?\W*$/i.test(line)) under = true;
    return !learning && !under;
  }).join("\n");
}

/** What the master CV's work experience shows: role headers and bullets, without "Currently learning: X". Undefined when no role can be read. */
export function masterExperienceText(cvText: unknown): string | undefined {
  if (typeof cvText !== "string" || !cvText.trim()) return undefined;
  const roles = parseMasterExperience(cvText);
  const lines = roles.flatMap((r) => [r.header, ...r.bullets.map((b) => b.text)]).filter((l) => !LEARNING_LINE.test(l));
  return lines.length ? lines.join("\n") : undefined;
}

const CORE_LANGS: { name: string; re: RegExp }[] = [
  { name: "C#", re: /(?<![\w#])C#(?![\w#])/ },
  { name: ".NET", re: /\.NET\b|\bdotnet\b/i },
  { name: "Java", re: /\bJava\b(?![\s-]?[Ss]cript)/i },
  { name: "Kotlin", re: /\bKotlin\b/i },
  { name: "C++", re: /(?<![\w+])C\+\+(?![\w+])/ },
];
// "Python or Java", "strongly-typed languages (Go, Java, C, Scala etc.)": a
// language named beside other mainstream ones is an option or an example,
// not THE language of the job.
const OTHER_LANG_OPTION = /\b(?:Python|TypeScript|JavaScript|Go|Golang|Rust|Ruby|PHP|Scala|Swift|Elixir|Node(?:\.js)?)\b/;

// ── Helpers ─────────────────────────────────────────────────────────────────

function clip(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

function sentencesOf(line: string): string[] {
  return line
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The strict hit as it stands for this person: gone, a question, or a stop in words that are true for them. */
function forThem(hit: TriageHit, judged: Judged | undefined): TriageHit | null {
  if (judged === undefined) return hit;
  return judged && { ...hit, level: judged.level === "skip" ? "skip" : "review", note: judged.reason, ...(judged.ask ? { ask: judged.ask } : {}) };
}

function yearsHits(ctx: Ctx, profile: TriageProfile | undefined, add: (h: TriageHit) => void) {
  const s = ctx.sentence;
  if (!/year/i.test(s)) return;
  // The residence rule owns "lived in the UK for 5 years".
  if (residenceIn(s).length || employersYears(s)) return;
  for (const m of s.matchAll(YEARS_RE)) {
    const at = m.index ?? 0;
    const before = s.slice(Math.max(0, at - 30), at);
    const after = s.slice(at + m[0].length);
    // "No more than 3 years" is the most they take, so it holds nobody back.
    const limit = yearsLimit(s.slice(0, at), after, m[0].includes("+"));
    if (limit === "most" || (!flippedMinimum(limit, before) && YEARS_BEFORE_SKIP.test(before)) || YEARS_AFTER_SKIP.test(after)) continue;
    const min = numberOf(m[1]);
    if (!Number.isFinite(min) || min < 2 || min > 19) continue;
    // A softener counts in the years phrase's own clause only: "3+ years'
    // experience in Product Management, ideally delivering …" is still a
    // minimum; "Ideally 3+ years" and "3+ years preferred" are not.
    const clause = `${s.slice(0, at)} ${m[0]} ${after.split(/[,;(]|\s[—–]\s/)[0]}`;
    const nice = ctx.section === "nice" || NICE_CUE.test(clause);
    const cue = REQ_CUE.test(s);
    const req = !nice && (ctx.section === "req" || cue || (ctx.section === null && YEARS_AFTER_REQ.test(after)));
    const phrase = m[0];
    if (min >= 3) {
      if (req) {
        const years = profile?.yearsExperience;
        if (typeof years === "number" && Number.isFinite(years) && years >= min) continue;
        add(forThem({ level: "skip", rule: "years", phrase, sentence: s }, profile?.own ? judgeYears(phrase, min, years) : undefined)!);
      } else if (nice) {
        add({ level: "review", rule: "years_review", phrase, sentence: s });
      }
    } else if (req || nice || (ctx.section !== "other" && (ctx.section === null || YEARS_AFTER_REQ.test(after)))) {
      add({ level: "review", rule: "years_review", phrase, sentence: s });
    }
  }
}

// ── When a programme ends ───────────────────────────────────────────────────
// The start ("Start date: September 2027", "starting in September 2027", "a
// September 2027 intake") plus the length ("the two-year programme", "an
// 18-month scheme", "the programme lasts two years"), both stated. A start
// with no month is not read: a guessed month could turn a Review into a Skip.
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = String.raw`(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.?`;
const PROGRAMME_START = new RegExp(
  String.raw`\b(?:start(?:s|ing)?(?:\s+date)?|commenc\w*|joining(?:\s+us)?|intake)\s*[:\-–]?\s*(?:(?:in|from|on|is)\s+)?(?:(?:early|mid|late)\s+)?${MONTH}\s+((?:19|20)\d{2})\b|\b${MONTH}\s+((?:19|20)\d{2})\s+(?:start|intake|cohort)\b`,
  "gi"
);
const COUNT_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, twelve: 12, eighteen: 18, "twenty-four": 24, "twenty four": 24 };
// Each length names its own noun ("our 10-week internship", "the two-year graduate
// programme"), so the rule reads only the length of the thing its right-to-work
// sentence names: an internship's sponsorship line never takes a programme's length.
const PROGRAMME_LENGTH =
  /\b(\d{1,2}|one|two|three|four|five|six|ten|twelve|eighteen|twenty[-\s]four)[-\s](year|month|week)s?(?:[-\s]long)?\s+((?:(?:graduate|rotational|training|early[-\s]careers?|development|apprenticeship|placement|internship|technology|engineering|summer|industrial|software|paid)\s+)*)(programme|program|scheme|apprenticeship|internship|placement|residency)\b|\b(programme|program|scheme|internship|placement|apprenticeship|residency)\s+(?:lasts|runs\s+for|is|of|spans)\s+(\d{1,2}|one|two|three|four|five|six|ten|twelve|eighteen|twenty[-\s]four)\s+(year|month|week)s?\b/gi;
// programme / program / scheme are one thing; the others are their own.
function nounFamily(noun: string): string {
  const n = noun.toLowerCase();
  return /^(?:programme|program|scheme)$/.test(n) ? "programme" : n;
}
// The noun a right-to-work sentence is about: "the full duration of the internship".
// Greedy, so the head noun wins: "the placement programme" is the programme.
// Group 1: the words before the head noun ("placement" in "the placement programme").
const DURATION_NOUN = /\b(?:duration|length|entirety|whole|end)\s+of\s+(?:the|your|this|our)?\s*((?:[\w-]+\s+){0,2})(programme|program|scheme|placement|apprenticeship|internship|residency)\b/i;
const PROGRAMME_NOUN_RE = /^(?:programme|program|scheme|placement|apprenticeship|internship|residency)$/i;
// The right-to-work sentence must be about the programme itself, not "your employment".
const PROGRAMME_WORD = /\b(?:programme|program|scheme|placement|apprenticeship|internship|residency|rotation)\b/i;
const SPONSOR_NONE = /\bwithout\s+(?:requiring\s+|needing\s+|the\s+need\s+for\s+)?(?:visa\s+|work\s+)?sponsorship\b|\b(?:unable|not\s+able|cannot|can['’]t|do\s+not|don['’]t|will\s+not|won['’]t)\s+(?:to\s+)?(?:offer\s+|provide\s+)?sponsor/i;

// month: the earliest last month the posting allows; latest: the latest one.
export type ProgrammeEnd = { month: string; latest: string; start: string; months: number };

function count(word: string): number {
  return /^\d+$/.test(word) ? parseInt(word, 10) : COUNT_WORDS[word.toLowerCase().replace(/\s+/g, " ")] ?? 0;
}

/**
 * The last month of a programme, from the posting's own start date and length,
 * or null. With more than one of either, the earliest start and the shortest
 * length: the earliest end the posting allows, so a misread can only ever
 * make the rule less likely to Skip.
 */
export function programmeEnd(text: string, noun?: string | readonly string[]): ProgrammeEnd | null {
  const starts = [...(text || "").matchAll(PROGRAMME_START)]
    .map((s) => ({ m0: MONTHS.indexOf((s[1] ?? s[3]).toLowerCase().slice(0, 3)), year: parseInt(s[2] ?? s[4], 10) }))
    .filter((s) => s.m0 >= 0)
    .map((s) => s.year * 12 + s.m0);
  // One noun, or several ("the placement programme" is the placement and the programme).
  const families = noun === undefined ? null : new Set((typeof noun === "string" ? [noun] : noun).map(nounFamily));
  // A length counts for the noun it names, or for a noun its modifiers name:
  // "a 24-month apprenticeship programme" is the apprenticeship's length too.
  const forFamily = (l: RegExpMatchArray) =>
    !families || families.has(nounFamily(l[4] ?? l[5])) || (l[3] ?? "").toLowerCase().split(/\s+/).some((w) => w !== "" && families.has(nounFamily(w)));
  // In months, two ways: `lo` the months it certainly fills (the Skip reads that, so
  // a misread only ever makes a Skip less likely) and `hi` the most it can reach (the
  // Review drops only when that is covered). Weeks: lo rounded down, hi rounded up
  // plus a month for a start day the posting doesn't state.
  const lengths = [...(text || "").matchAll(PROGRAMME_LENGTH)]
    .filter(forFamily)
    .map((l) => {
      const n = count(l[1] ?? l[6]);
      const unit = (l[2] ?? l[7]).toLowerCase();
      if (unit.startsWith("year")) return { lo: n * 12, hi: n * 12 };
      if (unit.startsWith("week")) return { lo: Math.max(1, Math.floor((n * 7) / 30.44)), hi: Math.ceil((n * 7) / 30.44) + 1 };
      return { lo: n, hi: n };
    })
    .filter((n) => n.lo > 0 && n.hi <= 73);
  if (starts.length === 0 || lengths.length === 0) return null;
  const start = Math.min(...starts);
  const months = Math.min(...lengths.map((l) => l.lo));
  const ym = (v: number) => `${Math.floor(v / 12)}-${String((v % 12) + 1).padStart(2, "0")}`;
  // The latest end the posting allows: only that being covered drops the Review.
  const latest = ym(Math.max(...starts) + Math.max(...lengths.map((l) => l.hi)) - 1);
  return { month: ym(start + months - 1), latest, start: ym(start), months };
}

function monthName(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

function firstMatch(s: string, ...res: RegExp[]): string | null {
  for (const re of res) {
    const m = s.match(re);
    if (m) return m[0];
  }
  return null;
}

/** The posting's triage: Apply / Review / Skip and the phrases that decided it (see the header). */
export function triageJd(text: string, profile?: TriageProfile, employer?: string): JdTriage {
  const hits: TriageHit[] = [];
  const seen = new Set<string>();
  const add = (h: TriageHit) => {
    const key = `${h.rule}|${h.phrase.toLowerCase().replace(/\s+/g, " ")}`;
    // A long Desirable list must not crowd out a Skip further down the posting.
    if (seen.has(key) || hits.filter((x) => x.level === h.level && x.rule !== "tool_required").length >= MAX_HITS) return;
    seen.add(key);
    hits.push({ ...h, phrase: clip(h.phrase, MAX_PHRASE_CHARS), sentence: clip(h.sentence, MAX_SENTENCE_CHARS) });
  };

  const status = profile?.rightToWork ?? null;
  const experience = profile?.experience;
  const projects = profile?.projects ?? "";
  const junior = !!projects && startingOut(text);
  const own = profile?.own;
  const addFor = (hit: TriageHit, judge: () => Judged) => {
    const mine = forThem(hit, own ? judge() : undefined);
    if (mine) add(mine);
  };
  // Read once, the first time a right-to-work sentence asks for the whole programme.
  const programmes = new Map<string, ProgrammeEnd | null>();
  let section: Section = null;
  let titleSeen = false;
  let toolFound = false;
  for (const raw of (text || "").split(/\r?\n/)) {
    if (!raw.trim()) continue;
    // The first line is the job title, unless it is a section heading (a
    // pasted posting can open on "Requirements").
    const heading = asHeading(raw);
    const kind = heading === null ? "unknown" : classifyHeading(heading);
    const isTitle = !titleSeen && kind !== "req" && kind !== "nice";
    titleSeen = true;

    // Check before short lines such as "Experience with SAP" can be
    // mistaken for headings, and before sentence splitting breaks "e.g.".
    if (!toolFound && section === "req" && kind !== "nice" && profile?.mainTools) {
      const tool = mainTool(raw.replace(BULLET_RE, "").trim(), profile.mainTools, employer);
      if (tool) { add(tool); toolFound = true; }
    }
    if (heading !== null && !isTitle) {
      if (kind !== "unknown") section = kind;
      else if (/:\s*$/.test(raw)) section = "other";
      // A heading is not itself a requirement; it only sets the context.
      if (kind !== "unknown" || /:\s*$/.test(raw)) continue;
    }

    let lineSection = section;
    const label = raw.trim().replace(BULLET_RE, "").match(LABEL_RE);
    if (label) {
      const labelKind = classifyHeading(label[1]);
      if (labelKind === "req" || labelKind === "nice") lineSection = labelKind;
    }

    const body = raw.replace(BULLET_RE, "").trim();
    for (const sentence of sentencesOf(body)) {
      const ctx: Ctx = { section: lineSection, sentence, isTitle };

      yearsHits(ctx, profile, add);

      const residence = /year/i.test(sentence) ? residenceIn(sentence)[0] : undefined;
      if (residence) addFor({ level: "skip", rule: "residence", phrase: residence.phrase, sentence }, () => judgeResidence(own!.clearance, residence.years));

      const clearance = firstMatch(sentence, CLEARANCE_I, CLEARANCE_CS);
      if (clearance && !CLEARANCE_NOT.test(sentence)) addFor({ level: "skip", rule: "clearance", phrase: clearance, sentence }, () => judgeClearance(sentence, own!.clearance));

      // Every contract wording names one of these. Most sentences name none.
      const terms = /contract|day[\s-]rate|IR35|engagement|fixed|FTC|maternity/i.test(sentence);
      const work = terms ? sentence.match(CONTRACT) : null;
      // A privacy notice: "your application for employment or an independent contractor role".
      const contract = work && !/\bemployment\s+or\s+(?:an?\s+)?(?:independent\s+)?$/i.test(sentence.slice(0, work.index)) ? work : null;
      if (contract) addFor({ level: "skip", rule: "contract", phrase: contract[0], sentence }, () => judgeContract(contract[0], own!.contracts));
      else if (terms) {
        // Contractor wording in the same sentence makes it a contract Skip, never both.
        const fixedTerm = fixedTermReason(sentence);
        if (fixedTerm) addFor({ level: "review", rule: "fixed_term", phrase: fixedTerm, sentence }, () => judgeFixedTerm(own!.contracts));
      }

      const noSponsor = /sponsor/i.test(sentence) ? sentence.match(NO_SPONSOR) : null;
      const future = noSponsor && sentence.match(SPONSOR_FUTURE);
      if (noSponsor && future && profile?.rightToWork !== "full") {
        const start = noSponsor.index ?? 0;
        const end = Math.max(start + noSponsor[0].length, (future.index ?? 0) + future[0].length);
        addFor({ level: "skip", rule: "sponsorship", phrase: sentence.slice(start, end), sentence }, () => judgeSponsorship(sentence, status));
      }

      const rtw = /duration|length/i.test(sentence) ? sentence.match(RTW_DURATION) : null;
      if (rtw && status !== "full") {
        // The whole programme (5 Nov 2026, Graphcore): when it ends is the start
        // date plus its length, both from the posting; when the permission ends
        // is the user's own answer. Either unknown stays a Review, never a guess.
        // Only a sentence about the programme itself: "for the duration of your employment" stays a Review.
        const aboutProgramme = PROGRAMME_WORD.test(sentence);
        const duration = sentence.match(DURATION_NOUN);
        const head = duration?.[2] ?? sentence.match(PROGRAMME_WORD)?.[0] ?? "programme";
        // A programme noun before the head names the same thing ("the placement programme").
        const nouns = [head, ...(duration?.[1] ?? "").split(/\s+/).filter((w) => PROGRAMME_NOUN_RE.test(w))];
        const family = [...new Set(nouns.map(nounFamily))].sort().join("+");
        if (aboutProgramme && !programmes.has(family)) programmes.set(family, programmeEnd(text, nouns));
        const ends = aboutProgramme ? (programmes.get(family) ?? null) : null;
        const permission = profile?.permissionEnds ?? null;
        const noSponsor = SPONSOR_NONE.test(sentence);
        if (aboutProgramme && status === "needs_sponsorship" && noSponsor) {
          add({ level: "skip", rule: "rtw_programme", phrase: rtw[0], sentence });
        } else if (status === "time_limited" && ends && permission && ends.month > permission) {
          add({ level: "skip", rule: "rtw_programme", phrase: `The programme runs until ${monthName(ends.month)}; your permission ends ${monthName(permission)}`, sentence });
        } else if (!(status === "time_limited" && ends && permission && ends.latest <= permission)) {
          add({ level: "review", rule: "rtw_duration", phrase: rtw[0], sentence });
        }
      }

      // A time-limited visa cannot give these. Full right to work meets them
      // (citizenship is still its own question); unanswered is never guessed.
      const aboutStatus = /future|restrict|permanent|indefinite|unlimited|citizen|national|\bILR\b/i.test(sentence);
      const permanent = aboutStatus ? sentence.match(RTW_NOW_FUTURE) ?? sentence.match(RTW_UNRESTRICTED) : null;
      const named = aboutStatus && RTW_DEMAND.test(sentence) && !RTW_ALTERNATIVE.test(sentence) && !RTW_NOT.test(sentence);
      const citizen = named ? sentence.match(RTW_CITIZEN) : null;
      const leave = permanent ?? (named ? sentence.match(RTW_ILR) : null);
      const short = status === "time_limited" || status === "needs_sponsorship";
      if (leave && status !== "full" && !RTW_NOT.test(sentence)) add({ level: short ? "skip" : "review", rule: "rtw_permanent", phrase: leave[0], sentence });
      if (citizen) add({ level: short ? "skip" : "review", rule: "rtw_permanent", phrase: citizen[0], sentence });

      // With the CV's experience known, the language rule below it is whatever
      // a title names and the CV lacks; the requirement lists are techHits'.
      if (experience && !isTitle) techHits(ctx, experience, projects, junior, add);
      const core = isTitle || (experience === undefined && lineSection !== "nice" && !NICE_CUE.test(sentence) && (lineSection === "req" || REQ_CUE.test(sentence)));
      if (core && !OTHER_LANG_OPTION.test(sentence)) {
        for (const lang of CORE_LANGS) {
          if (lang.re.test(sentence) && !(experience !== undefined && lang.re.test(experience))) add({ level: "review", rule: "languages", phrase: lang.name, sentence });
        }
      }
    }
  }

  // One fixed-term reason per posting, the one that says how long.
  const terms = hits.filter((h) => h.rule === "fixed_term");
  if (terms.length > 1) {
    const keep = terms.find((h) => h.phrase.includes("(")) ?? terms[0];
    for (const h of terms) if (h !== keep) hits.splice(hits.indexOf(h), 1);
  }

  const skip = hits.filter((h) => h.level === "skip");
  // A missing main tool is named beside the verdict. It never decides it.
  const others = hits.filter((h) => h.rule !== "tool_required");
  const verdict: TriageVerdict = skip.length ? "skip" : others.length ? "review" : "apply";
  const deciding = skip.length ? skip : others;
  const reasons: string[] = [];
  for (const h of deciding) {
    if (!reasons.some((r) => r.toLowerCase() === h.phrase.toLowerCase())) reasons.push(h.phrase);
    if (reasons.length >= MAX_REASONS) break;
  }
  return { verdict, reasons, hits: [...skip, ...hits.filter((h) => h.level !== "skip")].slice(0, MAX_HITS) };
}

/** "Skip: 5+ years; security clearance" — the badge's text. */
export function triageText(t: JdTriage): string {
  return t.reasons.length ? `${TRIAGE_LABELS[t.verdict]}: ${t.reasons.join("; ")}` : TRIAGE_LABELS[t.verdict];
}

const VERDICTS: readonly TriageVerdict[] = ["apply", "review", "skip"];
const RULES = new Set<string>(Object.keys(TRIAGE_RULE_LABELS));

/** A stored triage re-bounded on read (a user can write their own row), or null. */
export function normalizeTriage(value: unknown): JdTriage | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.verdict !== "string" || !(VERDICTS as readonly string[]).includes(v.verdict)) return null;
  const reasons = Array.isArray(v.reasons)
    ? v.reasons.filter((r): r is string => typeof r === "string" && r.trim() !== "").slice(0, MAX_REASONS).map((r) => clip(r, MAX_PHRASE_CHARS))
    : [];
  const hits = Array.isArray(v.hits)
    ? v.hits
        .filter(
          (h): h is TriageHit =>
            !!h &&
            typeof h === "object" &&
            ((h as TriageHit).level === "skip" || (h as TriageHit).level === "review") &&
            RULES.has((h as TriageHit).rule) &&
            typeof (h as TriageHit).phrase === "string" &&
            typeof (h as TriageHit).sentence === "string"
        )
        .slice(0, MAX_HITS)
        .map((h) => ({ level: h.level, rule: h.rule, phrase: clip(h.phrase, MAX_PHRASE_CHARS), sentence: clip(h.sentence, MAX_SENTENCE_CHARS) }))
    : [];
  return { verdict: v.verdict as TriageVerdict, reasons, hits };
}

/** The profile from a lib/knockouts Eligibility (read structurally, so this module imports nothing). */
export function eligibilityTriageProfile(eligibility: unknown): TriageProfile | undefined {
  if (!eligibility || typeof eligibility !== "object") return undefined;
  const e = eligibility as { rightToWork?: { status?: unknown; permissionEnds?: unknown }; yearsExperience?: unknown };
  return triageProfileOf({ rightToWork: e.rightToWork?.status, yearsExperience: e.yearsExperience, permissionEnds: e.rightToWork?.permissionEnds });
}

function projectText(cvText: unknown) {
  if (typeof cvText !== "string" || !/project/i.test(cvText)) return "";
  const lines = cvText.split(/\r?\n/).map(tidyGlyph);
  const sections = sectionsOf(lines);
  const selected = lines.flatMap((line,i) => sections[i] === "projects" && line.trim() ? [line.trim()] : []);
  let online = false;
  return withoutLearning(selected.map((line,i) => {
    if (/^online learning:?$/i.test(line)) online = true;
    if (online) return "";
    const content = line.replace(BULLET,"");
    if (/^(?:(?:technical|core|key) )?(?:skills|courses?|coursework|technologies|tech stack|tools|languages(?:\s*(?:&|and)\s*frameworks)?|modules)\s*:/i.test(content)) return "";
    if (BULLET.test(line) || LEARNING_LINE.test(line)) return line;
    // A heading belongs to the bullets below it. A separate stack list is not evidence.
    return BULLET.test(selected[i+1] ?? "") && !/^https?:/i.test(line) ? line : "";
  }).join("\n")).trim();
}

/** The whole profile: the Eligibility answers plus what the master CV's experience shows. One builder for /app and the server. */
export function buildTriageProfile(eligibility: unknown, cvText: unknown): TriageProfile {
  const experience = masterExperienceText(cvText);
  const projects = projectText(cvText);
  const known = typeof cvText === "string" && cvText.trim();
  const evidence = known ? withoutLearning(cvText) : "";
  const mainTools = known ? MAIN_TOOLS.filter(t=>onCv(t,evidence)).map(t=>t.name) : undefined;
  return { ...eligibilityTriageProfile(eligibility), ...(mainTools ? {mainTools} : {}), ...(projects ? {projects} : {}), ...(experience ? { experience } : {}), own: ownAnswers(eligibility) };
}

function ownAnswers(eligibility: unknown): NonNullable<TriageProfile["own"]> {
  const e = (eligibility && typeof eligibility === "object" ? eligibility : {}) as { clearance?: { held?: unknown; eligible?: unknown } | null; employmentTypes?: unknown };
  const held = (["none", "bpss", "ctc", "sc", "dv"] as const).find((h) => h === e.clearance?.held) ?? "unknown";
  const eligible = typeof e.clearance?.eligible === "boolean" ? e.clearance.eligible : null;
  const types: readonly EmploymentType[] = ["permanent", "contract", "fixed_term", "internship", "part_time"];
  return { clearance: { held, eligible }, contracts: Array.isArray(e.employmentTypes) ? types.filter((t) => (e.employmentTypes as unknown[]).includes(t)) : [] };
}

/** One hit as a sentence: "Security clearance: SC clearance required." */
export function triageLine(hit: TriageHit): string {
  if (hit.rule === "tool_required") return toolNote(hit.phrase);
  if (hit.note) return hit.note;
  const name = hit.phrase.split(" (")[0];
  if (hit.rule === "languages") return `The title asks for ${name}, which your CV does not show.`;
  if (hit.rule === "tech_required") return `It asks for ${name}, which your work experience does not show.`;
  if (hit.rule === "years" || hit.rule === "years_review") return `It asks for ${hit.phrase}.`;
  const label = TRIAGE_RULE_LABELS[hit.rule];
  return `${hit.phrase.toLowerCase().startsWith(label.toLowerCase()) ? hit.phrase : `${label}: ${hit.phrase}`}.`;
}

/**
 * What makes a job a stretch, in one plain sentence. Null when nothing does: a tool the
 * advert only hopes for, or a number of years the user already has, is not against them.
 * Tailor and the Jobs page both use this, so one advert never gets two stamps.
 */
export function stretchReason(triage: JdTriage | null | undefined, years?: number | null): string | null {
  for (const hit of triage?.hits ?? []) {
    if (hit.level !== "review" || hit.rule === "tech_desirable" || hit.rule === "tool_required") continue;
    if (hit.rule === "years_review") {
      const wanted = numberOf([...hit.phrase.matchAll(YEARS_RE)][0]?.[1] ?? "");
      if (typeof years === "number" && Number.isFinite(wanted) && years >= wanted) continue;
    }
    return triageLine(hit);
  }
  return null;
}

/** Several questions as one text, each said once. */
export function togetherOnce(lines: (string | null | undefined | false)[]): string {
  return lines.reduce<string>((all, line) => !line || all.includes(line) ? all : all ? `${all} ${line}` : line, "");
}

/** The answers read from { rightToWork, yearsExperience }, bounded. */
export function triageProfileOf(value: unknown): TriageProfile | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  const rtw = typeof v.rightToWork === "string" && v.rightToWork !== "unknown" ? v.rightToWork.slice(0, 40) : null;
  const years = typeof v.yearsExperience === "number" && Number.isFinite(v.yearsExperience) ? Math.max(0, Math.min(60, Math.round(v.yearsExperience))) : null;
  const permissionEnds = typeof v.permissionEnds === "string" && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(v.permissionEnds) ? v.permissionEnds : null;
  const names = Array.isArray(v.mainTools) ? v.mainTools.slice(0,MAIN_TOOLS.length) : undefined;
  const mainTools = names?.every(name=>MAIN_TOOLS.some(t=>t.name===name)) ? names : undefined;
  return rtw || years !== null || mainTools ? { ...(mainTools ? {mainTools} : {}), rightToWork: rtw, yearsExperience: years, ...(permissionEnds ? { permissionEnds } : {}) } : undefined;
}
