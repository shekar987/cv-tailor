// The job title is the highest-weighted term in most recruiter searches, and
// the gap list kept reporting it missing ("forward deployed engineer — not
// actually present in the tailored text"). The summary prompt now requires
// the exact title; this is the deterministic check the tailor route runs on
// the draft (one retry when it fails) and the harness asserts.
//
// The "core" title is what must appear: the posting's title with any
// bracketed or dash-separated qualifier removed ("Software Engineer
// (AI/Backend)" → "Software Engineer", "Forward Deployed Engineer - London"
// → "Forward Deployed Engineer"). Matching ignores case, punctuation and
// hyphen/space differences, and requires whole words.
// Import-free.

export function coreTitle(title: unknown): string {
  if (typeof title !== "string") return "";
  return title
    .replace(/\s*[(\[].*?[)\]]\s*/g, " ")
    .split(/\s+[-–—|:/]\s+|,\s+/)[0]
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

// The grade beside a job, which is no part of it (JH-140): "Sr.", "Mid-level", "Intermediate". "Mid-Market" is no grade.
const GRADE = "(?:senior|junior|graduate|lead|principal|staff|trainee|associate|intermediate|entry[ -]level|mid(?![ -]market\\b)(?:[ -]?(?:level|weight))?|[js]r\\.?)";
const JOINED = new RegExp(`^(?:${GRADE}(?: *[/&–-] *| +(?:to|or|and) +))+(?=${GRADE}[ /&–-])`, "i");
/** Of two grades in front, the last: "Junior / Mid Developer" is "Mid Developer". Before coreTitle, which stops at the " / ". */
export const oneGrade = (title: string): string => title.trim().replace(JOINED, "");
/** For a title in lower case. */
export const GRADES_FIRST = new RegExp(`^(?:${GRADE} +)+`);

// One title, however an advert writes it (JH-119): "Human Resources Co-ordinator (FTC)", "HR Coordinator
// II, UK" and "Part-time HR Coordinator" are one job. Compare the result only with a list of titles made
// the same way (lib/agent/feedEvidence does): then a word left out here cannot bring in another job.
const NTH = "(?:1st|2nd|3rd|first|second|third)";
const LINE = `${NTH}(?: ?(?:/|&|and|to) ?${NTH})? line`;
const SAME: readonly (readonly [RegExp, string])[] = [
  [/\bquality assurance\b/, "qa"], [/\bhuman resources?\b/, "hr"], [/\bpeople (?:&|and) culture\b/, "people"],
  [/\buser experience\b/, "ux"], [/\buser interface\b/, "ui"], [/\bcustomer services\b/, "customer service"],
  [/\bco ordinator\b/, "coordinator"], [/\badviser\b/, "advisor"], [/\brep\b/, "representative"],
  [/\b(?:it )?(?:help ?|service )desk\b/, "service desk"],
  // "1st/2nd line support" is IT support by the name the help desk uses.
  [new RegExp(`\\b(?:it )?${LINE} (?:(?:it|technical) )?support\\b`), "it support"], [new RegExp(`\\b${LINE} `), ""],
  // Level, place and hours, before the title and after it.
  [/\b(?:senior|junior) /g, ""],
  [new RegExp(`^(?:(?:${GRADE}|experienced|(?:part|full) time|temporary|interim|permanent|remote|uk|london|emea|20\\d\\d) )+`), ""],
  [/(?: (?:i{1,3}|iv|l?[1-4]|(?:part|full) time|ftc|remote|hybrid|uk|london|emea|europe|20\d\d))+$/, ""],
];
export function plainTitle(title: string): string {
  const both = oneGrade(title).replace(/\b(?:ux|ui)\s*(?:\/|&|and)\s*(?:ux|ui)\b/i, "UX");
  return SAME.reduce((plain, [found, one]) => plain.replace(found, one), coreTitle(both).toLowerCase().replace(/-/g, " ").replace(/\s+/g, " "));
}

function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[-–—/]/g, " ")
    .replace(/[^a-z0-9+#& ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function titleInText(text: unknown, title: string): boolean {
  const t = fold(typeof text === "string" ? text : "");
  const needle = fold(title);
  if (!t || !needle) return false;
  return ` ${t} `.includes(` ${needle} `);
}

// Whether the summary may open with the title as the candidate's identity
// ("Software Developer with two years' production experience…") rather than
// naming it as the job applied for ("…, applying for the Product Engineer
// role"). Only when that is plainly true: a generic software title, or one of
// the candidate's own job titles (developer and engineer read alike). A
// senior, lead or principal title never is — it would claim the seniority.
const CLAIMS_SENIORITY_RE = /^(?:senior|sr\.?|lead|principal|staff|head|chief|director)\b/i;
const HUMBLE_PREFIX_RE = /^(?:(?:junior|jr\.?|graduate|associate|entry[- ]level|mid[- ]level|intermediate|trainee)\s+)+/i;
const GENERIC_TITLE_RE = /^(?:software|application)\s+(?:developer|engineer)$/i;
function titleKey(s: string): string {
  return fold(s.replace(HUMBLE_PREFIX_RE, ""))
    .replace(/\bdeveloper\b/g, "engineer")
    .replace(/\bfull stack\b/g, "fullstack")
    .replace(/\bback end\b/g, "backend")
    .replace(/\bfront end\b/g, "frontend");
}
export function titleAsIdentity(title: unknown, heldTitles: string[]): boolean {
  const core = coreTitle(title);
  if (!core || CLAIMS_SENIORITY_RE.test(core)) return false;
  const bare = core.replace(HUMBLE_PREFIX_RE, "").trim();
  if (GENERIC_TITLE_RE.test(bare)) return true;
  const key = titleKey(core);
  return heldTitles.some((h) => titleKey(coreTitle(h)) === key);
}

// Eligibility to use a role name does not confer the advert's grade.
const identityGrade = /\b(?:junior|jr\.?|graduate|associate|entry[ -]level|mid[ -]level|intermediate|trainee)\b\.?/gi;
const softwareRole = /^(?:(?:software|applications?|web|full ?stack|front ?end|back ?end|mobile|cloud) (?:engineer|developer)|(?:software |computer )?programmer|developer)$/;
function heldSoftwareJob(title: string) {
  const role = fold(title).replace(/^(?:(?:senior|sr|lead|principal|staff) )+/, "");
  return softwareRole.test(role);
}

export function identityTitle(title: unknown, heldTitles: string[]): string | null {
  const core = coreTitle(title);
  if (!core || CLAIMS_SENIORITY_RE.test(core)) return null;
  const gradeKey = (s:string) => fold(s).replace(/^jr$/, "junior");
  const grades = new Set(heldTitles.flatMap(h => (coreTitle(h).match(identityGrade) ?? []).map(gradeKey)));
  const identity = core.replace(identityGrade, grade => grades.has(gradeKey(grade)) ? grade : "")
    .replace(/\s+/g," ").trim();
  const ungraded = (s:string) => coreTitle(s).replace(identityGrade,"").replace(/\s+/g," ").trim();
  const bare = ungraded(core);
  if (!bare || CLAIMS_SENIORITY_RE.test(bare)) return null;
  const held = heldTitles.map(ungraded);
  if (GENERIC_TITLE_RE.test(bare) && !held.some(heldSoftwareJob)) return null;
  return titleAsIdentity(bare, held) ? identity : null;
}

// A draft may still echo the full posting title even when the shorter title
// was requested. Match the complete opening only, never a past employer.
export function summaryIdentity(text:string, advert:string, identity:string|null) {
  if (!identity || advert === identity) return text;
  const escaped = advert.replace(/[.*+?^${}()|[\]\\]/g,"\\$&").replace(/\s+/g,"\\s+");
  return text.replace(new RegExp("^(\\s*(?:\\*\\*)?)"+escaped+"(?=\\s|[.,:*]|$)", "i"), "$1"+identity);
}

// "…, applying for the Product Engineer role." (5 Nov 2026, the owner's call):
// the summary never names the job being applied for — it ended 6 of 6 tailors
// that way. Removed server-side, last, so no later pass brings it back. Any
// title, not only this run's, since a fact-check fix can word it differently.
//
// Only the shape those six tailors wrote (6 Nov 2026, after four reviews of a
// wider rule each found a new way to cut true text): the clause ENDS the
// sentence after a comma — ", applying for the <title> role[ at <employer>]."
// — or it is the whole sentence. The title is a run of plain words, never a
// linking word ("… role after completing a 12-month placement …" is no title),
// ending in a role / position / programme / scheme / placement / internship /
// apprenticeship (a year after it allowed). After it, at most one place: "at"
// an organisation ("the BBC", "J.P. Morgan", "monday.com", "the Bank of
// England"), "with" one that says so ("with Acme Bank"; never "with Python"),
// or "in" a team, a city or one word ("in the payments team", "in fintech").
// Anything else — mid-sentence, before "with two years' …", before a comma — is
// left exactly as it is: a summary that names the job is a style miss, a
// damaged one is a lie.
const anyCase = (s: string) => s.replace(/\\.|[a-z]/g, (c) => (c.length === 2 ? c : `[${c}${c.toUpperCase()}]`));
const W = anyCase;
const LINKING = W(String.raw`(?:after|before|having|following|since|while|whilst|with|and|or|to|in|at|on|for|from|by|as|where|which|who|that|of|following|during|then)`);
// A word of a title: letters, digits, a dot inside ("Node.js"), never a linking word.
const TITLE_WORD = String.raw`(?!${LINKING}\b)[A-Za-z0-9(][\w&'’+#/()-]*(?:\.(?=\w)[\w&'’+#/()-]+)*`;
const ROLE_NOUNS = W(String.raw`(?:roles?|positions?|opportunit(?:y|ies)|jobs?|post|vacanc(?:y|ies)|programmes?|programs?|schemes?|placements?|internships?|apprenticeships?)`);
const TITLE = String.raw`(?:${TITLE_WORD}\s+){0,11}?${ROLE_NOUNS}(?:\s+(?:19|20)\d{2})?`;
const ROLE_OF = String.raw`${W("(?:role|position)")}\s+of\s+(?:${TITLE_WORD}\s+){0,10}?${TITLE_WORD}`;
// An organisation: initials ("J.P."), a capitalised name, or a domain ("monday.com").
const ORG_TOKEN = String.raw`(?:(?:[A-Z]\.){2,}|[A-Z0-9][\w&'’+-]*(?:\.(?=\w)[\w&'’+-]+)*|[a-z][a-z0-9-]*\.[a-z]{2,}(?:\.[a-z]{2,})?)`;
const ORG = String.raw`(?:the\s+)?${ORG_TOKEN}(?:\s+(?:(?:of|for|and|&)\s+)?${ORG_TOKEN}){0,5}`;
const ORG_SAYS_SO = String.raw`(?:Bank|Group|Ltd|plc|PLC|LLP|Inc|Trust|Council|Partners|Capital|Labs?|Systems|Technologies|Solutions|Consulting|Insurance|Health|Hospitals?|University|Agency|Authority|Foundation|Holdings|Services|NHS|Digital|Media|Studios?)`;
const PLACE = String.raw`(?:at\s+${ORG}|with\s+(?:the\s+${ORG}|(?:${ORG_TOKEN}\s+){0,4}${ORG_SAYS_SO}\b)|(?:in|on)\s+(?:the\s+)?(?:${ORG_TOKEN}(?:\s+${ORG_TOKEN}){0,3}|(?:[a-z-]+\s+){0,3}(?:team|squad|group|division|department|unit|function|practice|office)|[a-z-]+))`;
const CLAUSE = String.raw`(?:(?:and|now|currently)\s+)?${W("applying")}\s+(?:for|to)\s+(?:(?:the|this|a|an|your)\s+)?(?:${ROLE_OF}|${TITLE})(?:\s+${PLACE})?\s*[.!?]?\s*$`;
// ", applying for …." ending the sentence (after a comma, a semicolon, a dash, or a
// singular job noun: "Engineer applying for the X role."), or "Applying for …." as
// the whole sentence.
const JOB_NOUN = W(String.raw`(?:developer|engineer|graduate|analyst|scientist|consultant|specialist|designer|architect|programmer|technologist|researcher|student)`);
// After a singular job noun only with an article ("Software developer applying for the X
// role."): "for any software engineer applying for graduate roles" is about someone else.
// After a full stop too, when the clause is a sentence of its own ("… at Acme Ltd. Applying
// for the X role."), which the split keeps joined behind an abbreviation.
const APPLIED_FOR_END_RE = new RegExp(
  String.raw`(?:\s*[,;]\s*|\s+[—–-]\s+|(?<=[.!?])\s+(?=[A-Z])|(?<=\b${JOB_NOUN})\s+(?=(?:(?:and|now|currently)\s+)?applying\s+(?:for|to)\s+(?:the|this|a|an)\s))${CLAUSE}`
);
const APPLIED_FOR_WHOLE_RE = new RegExp(String.raw`^\s*${CLAUSE}`);
const WORDS_RE = /[A-Za-z0-9]+/g;
// A remainder that is only a job noun, with at most two words before it ("Software developer").
const JOB_NOUN_ONLY_RE = new RegExp(String.raw`^\s*(?:[A-Za-z-]+\s+){0,2}${JOB_NOUN}\s*$`);
// A sentence ends before a capital: "J.P. Morgan" and "Acme Inc. in London" stay one.
// A sentence ends before a capital, never after an abbreviation or an initial ("e.g. React",
// "Dr. Patel", "J. Sainsbury", "J.P. Morgan", "Acme Ltd. in London").
const SUMMARY_SPLIT = /(?<!\b(?:[A-Z]|[A-Z]\.[A-Z]|Ltd|Inc|Co|Corp|plc|St|Dr|Mr|Mrs|Ms|No|vs|etc|e\.g|i\.e)\.)(?<=[.!?])\s+(?=[A-Z0-9"“‘(])/;

export function stripAppliedFor(summary: string): { text: string; removed: string[] } {
  const removed: string[] = [];
  const lines = summary.split("\n").map((line) => {
    const kept: string[] = [];
    for (const sentence of line.split(SUMMARY_SPLIT)) {
      if (APPLIED_FOR_WHOLE_RE.test(sentence)) {
        removed.push(sentence.trim());
        continue;
      }
      const m = APPLIED_FOR_END_RE.exec(sentence);
      if (!m || m.index === undefined) {
        kept.push(sentence);
        continue;
      }
      const rest = sentence.slice(0, m.index).replace(/[\s,;:—–-]+$/, "");
      // What is left must be whole. The opener "Software developer applying for the X role."
      // goes with its clause; any other short remainder ("Uses R.") means the sentence's start
      // can't be told apart from its end, so the sentence stays exactly as written. A job noun
      // left after an initial ("… built test rigs in C. Software engineer") is that opener.
      const short = (s: string) => (s.match(WORDS_RE) ?? []).length < 3;
      const dropTail = (tail: string) => {
        removed.push(sentence.trim());
        const head = rest.slice(0, rest.length - tail.length).trimEnd();
        if (head) kept.push(/[.!?]$/.test(head) ? head : `${head}.`);
      };
      // A job-noun opener after any full stop, an initial's included ("in C. Software engineer").
      const plainTail = rest.split(/(?<=[.!?])\s+(?=[A-Z])/).pop() ?? rest;
      if (plainTail !== rest && short(plainTail) && JOB_NOUN_ONLY_RE.test(plainTail)) {
        dropTail(plainTail);
        continue;
      }
      // Otherwise the last real sentence, initials and abbreviations kept whole ("J. Sainsbury", "e.g. React").
      const tail = rest.split(SUMMARY_SPLIT).pop() ?? rest;
      if (short(tail)) {
        if (JOB_NOUN_ONLY_RE.test(tail)) dropTail(tail);
        else kept.push(sentence);
        continue;
      }
      removed.push(sentence.trim());
      // "… at Example Lab Ltd." keeps its own full stop.
      kept.push(/[.!?]$/.test(rest) ? rest : `${rest}.`);
    }
    return kept.join(" ");
  });
  return { text: lines.filter((l, i) => l.trim() || summary.split("\n")[i].trim() === "").join("\n").trim(), removed };
}

// The roles a saved tagline names ("Full Stack Engineer | AI Engineer" is
// two): the segments split on a pipe, slash or dot separator that carry a
// role noun. Customize warns on two or more — one positioning per CV (the
// positioning variants exist for the rest); the tailored header is built
// from the variant's headline, never the tagline (lib/headline).
export const ROLE_NOUN_RE =
  /\b(?:engineer|developer|programmer|scientist|analyst|architect|designer|manager|consultant|specialist|administrator|researcher|lead|intern|technician|tester|devops|sre|founder|director|officer|coordinator|strategist|writer|marketer)\b/i;
export function taglineRoles(tagline: unknown): string[] {
  if (typeof tagline !== "string") return [];
  return tagline
    .split(/\s*(?:\||\/|·|•|—|–|;)\s*/)
    .map((s) => s.trim())
    .filter((s) => s && ROLE_NOUN_RE.test(s) && s.split(/\s+/).length <= 6);
}

export function roleFamily(title: string) {
  const families = [
    ["frontend", /front[- ]?end|react|web developer/i],
    ["backend", /back[- ]?end|server.side/i],
    ["full stack", /full[- ]?stack/i],
    ["data", /data|analytics|machine learning|\bAI\b/i],
    ["platform", /devops|cloud|platform|infrastructure|reliability/i],
    ["testing", /test|quality assurance|\bQA\b/i],
    ["mobile", /mobile|android|iOS/i],
    ["software", /software|developer|programmer/i],
  ] as const;
  return families.find(([, pattern]) => pattern.test(title))?.[0] ?? "other";
}
