// JD rules engine (TL-3, 27 Nov 2026). Deterministic — no network calls.
//
// Reuses the section splitter and years detector from lib/triage/jdTriage to
// avoid duplicating detection logic. The red-flag codes here map 1-to-1 with
// jdTriage's TriageHits so the caller (parse.ts) can merge both without
// running two copies of the same regex.
//
// New detectors added here (not in jdTriage):
//   salary         — £X, £Xk–Yk pa, GBP, per annum, per day, hourly
//   stale_posting  — "posted X days/weeks/months ago", explicit dates
//   fixed_start    — "September start", "start date: September", "start: Sep 2027"
//   core_skill     — Java / C# / C++ / .NET / Go / Rust / Kotlin / PHP as THE language
//   skills         — bullet extraction from req/nice sections
//   seniority      — "junior", "graduate", "senior engineer", etc.
//   contract       — permanent / fixed_term / contract / internship
//   remote         — remote / hybrid / on-site
//   meta           — title, company, location from the first few lines
//
// Import-free save for the schema types (no runtime import, type-only).
// Runs under node:test with --experimental-strip-types.

import { extractSalary as statedPay } from "../applicationSnapshot.ts";
import { residenceIn } from "../ownRules.ts";
import { flippedMinimum, pairedMinimum, theirYears, yearsLimit } from "../yearsLimit.ts";

export type RedFlagCode = "CONTRACT_OR_DAY_RATE" | "FIXED_TERM" | "SECURITY_CLEARANCE" | "UK_RESIDENCE_5Y" | "NO_SPONSORSHIP_EVER" | "YEARS_3_PLUS"
  | "SENIORITY_MID_SENIOR" | "UNDEFENDABLE_CORE_SKILL" | "SALARY_BELOW_FLOOR" | "STALE_POSTING" | "FIXED_START_DATE";
export type RedFlag = { code: RedFlagCode; phrase: string };
type JdSalary = { min: number | null; max: number | null; currency: string; period: "annual" | "daily" | "hourly" | "unknown"; source_phrase: string };
type YearsRequired = { min: number | null; max: number | null; source_phrase: string };

// ── Shared constants ──────────────────────────────────────────────────────────

const MAX_PHRASE = 180;

// ── Section classification (mirrors jdTriage) ─────────────────────────────────

const NICE_H = /\b(?:nice[\s-]to[\s-]haves?|desirable|desired|bonus(?:\s+points)?|preferred|pluses|a\s+plus|extra\s+credit|ideally|would\s+be\s+(?:great|nice|good)|advantageous|beneficial|not\s+required|optional)\b/i;
const REQ_H = /\b(?:requirements?|required|essential|essentials|qualifications?|what\s+you(?:['']ll|\s+will)?\s+(?:need|bring|have)|you\s+(?:have|bring|are|need|will\s+have)|you['']ll\s+(?:have|need|bring)|about\s+you|who\s+you\s+are|looking\s+for|must[\s-]haves?|skills|experience|ideal\s+candidate|to\s+succeed|what\s+we\s+need|your\s+(?:background|profile|experience|skills)|criteria|competenc(?:y|ies)|apply\s+if)\b/i;

type Section = "req" | "nice" | "other";

function classifyHeading(text: string): Section | null {
  if (NICE_H.test(text)) return "nice";
  if (REQ_H.test(text)) return "req";
  return null;
}

const BULLET_RE = /^\s*(?:[-•*·▪◦–—]|\d{1,2}[.)])\s+/;

function asHeading(raw: string): string | null {
  if (BULLET_RE.test(raw)) return null;
  const t = raw.trim();
  if (!t || t.length > 70 || /\d/.test(t) || /[.!?;,]$/.test(t)) return null;
  if (t.split(/\s+/).length > 9) return null;
  return t.replace(/:$/, "");
}

export type SplitLine = { text: string; section: Section; raw: string };

// Split the JD into lines annotated with their section.
export function splitSections(jd: string): SplitLine[] {
  const lines = jd.split(/\r?\n/);
  const out: SplitLine[] = [];
  let section: Section = "other";

  for (const raw of lines) {
    const h = asHeading(raw);
    if (h) {
      const cls = classifyHeading(h);
      if (cls) section = cls;
    }
    // Inline label: "Essential: 5+ years…" flips context for that line only.
    const labelMatch = raw.match(/^([A-Za-z][A-Za-z ''&/-]{1,40}):\s+\S/);
    let lineSection = section;
    if (labelMatch) {
      const cls = classifyHeading(labelMatch[1]);
      if (cls) lineSection = cls;
    }
    out.push({ text: raw.trim(), section: lineSection, raw });
  }

  return out;
}

// ── Salary ────────────────────────────────────────────────────────────────────

// Only a figure the advert calls pay. This used to take the first number near the
// word "salary", so "FTSE 200" or "24 days" read as pay and hid good jobs.
export function extractSalary(jd: string): JdSalary | null {
  const phrase = statedPay(jd);
  if (!phrase) return null;
  const figures = [...phrase.matchAll(/(\d[\d,_]*(?:\.\d+)?)\s*(k\b)?/gi)];
  const thousands = figures.some((f) => f[2]);
  const [min, max] = figures.map((f) => {
    const value = Number(f[1].replace(/[,_]/g, ""));
    return thousands && value < 1000 ? value * 1000 : value;
  });
  if (!min) return null;
  const period: JdSalary["period"] = /\bday\b/i.test(phrase) ? "daily" : /\b(?:hour|hr|hourly)\b/i.test(phrase) ? "hourly"
    : /\b(?:week|wk|month|mo|monthly)\b/i.test(phrase) || min < 10_000 ? "unknown" : "annual";
  const currency = /£|GBP/i.test(phrase) ? "GBP" : /\$|USD/i.test(phrase) ? "USD" : /€|EUR/i.test(phrase) ? "EUR" : "GBP";
  return { min, max: max ?? null, currency, period, source_phrase: phrase.slice(0, MAX_PHRASE) };
}

// ── Years ─────────────────────────────────────────────────────────────────────
// (mirrors jdTriage's extraction; kept here so rules.ts is self-contained)

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12,
};
const NUM_PAT = `(?:\\d{1,2}|${Object.keys(NUMBER_WORDS).join("|")})`;
const YEARS_RE = new RegExp(
  `(?<![\\w.£$€%])(${NUM_PAT})(?:\\s*(?:\\+|plus))?(?:\\s*(?:-|–|—|to|and)\\s*(${NUM_PAT}))?(?:\\s*\\+)?\\s*(?:full\\s+|calendar\\s+)?years?\\b`,
  "gi"
);
const YEARS_BEFORE_SKIP = /(?:within|in\s+the\s+(?:last|past|next|first)|over\s+the\s+(?:last|past|next)|every|up\s+to|less\s+than|under|after|for(?:\s+(?:over|more\s+than|nearly|almost))?|aged?|since|(?<!experience\s)\b(?:duration|length)\s*[:–-]?|\b(?:lasts?|lasting))\s*$/i;
const YEARS_AFTER_SKIP = /^\s*(?:old\b|of\s+age\b|ago\b|later\b|from\s+now\b|in\s+a\s+row\b|running\b|in\s+succession\b|['']?\s*(?:fixed|FTC\b|contract|maternity|secondment|placement|scheme|programme|program\b|graduate|rotation))/i;
const YEARS_AFTER_REQ = /^\s*(?:['']\s*)?(?:(?:of\s+)?(?:[\w-]+\s+){0,4}?(?:experience|engineering|development|programming|coding)\b|exp\b|in\s+(?:a|an|the|software|industry|engineering|commercial|professional|production|web|backend|frontend|data)\b|working\b|as\s+an?\b|building\b|commercial\b|professional\b|hands-on\b|relevant\b)/i;

// "The programme gives you up to 3 years of experience" is an offer, not a limit.
const GIVES_YEARS = /\b(?:we|gives?|offers?|gain|receive|provides?|get)\b[^.;\n]{0,60}$/i;

function numOf(tok: string): number {
  const t = tok.toLowerCase();
  return /^\d+$/.test(t) ? Number(t) : (NUMBER_WORDS[t] ?? NaN);
}

export function extractYears(jd: string): YearsRequired | null {
  // One space or line break at a time: a long run of them made the pattern slow.
  jd = jd.replace(/\s{2,}/g, (gap) => (gap.includes("\n") ? "\n" : " "));
  // "Our founders have 15 years of experience": those years are the company's.
  jd = jd.split("\n").map((line) => /year/i.test(line) ? line.split(/(?<=[.!?])\s(?=[A-Z])/).filter((sentence) => !theirYears(sentence)).join(" ") : line).join("\n");
  const homes = residenceIn(jd);
  YEARS_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  let bestMin: number | null = null;
  let bestPhrase = "";
  let most: YearsRequired | null = null;

  while ((m = YEARS_RE.exec(jd)) !== null) {
    const pre = jd.slice(0, m.index);
    const post = jd.slice(m.index + m[0].length);
    if (YEARS_AFTER_SKIP.test(post)) continue;
    // "Lived in the UK for at least 5 years" is where they lived, not what they did (UK_RESIDENCE_5Y).
    const at = m.index;
    if (homes.some((home) => at >= home.at && at < home.at + home.phrase.length)) continue;
    // "No more than 2 years" and "0-2 years" state the most they take, never a minimum.
    const limit = yearsLimit(pre, post, m[0].includes("+"));
    const top = m[2] ? numOf(m[2]) : numOf(m[1]);
    const ceiling = limit === "most" || (numOf(m[1]) === 0 && top > 0);
    if (!ceiling && !flippedMinimum(limit, pre) && YEARS_BEFORE_SKIP.test(pre)) continue;
    if (!YEARS_AFTER_REQ.test(post) && !/\bexperience\b/i.test(m[0])) {
      // Check if there's a req cue nearby
      const nearby = jd.slice(Math.max(0, m.index - 80), m.index + m[0].length + 80);
      if (!/\b(?:essential|required|must|at\s+least|minimum|you(?:['']ll|\s+will)?\s+have|proven)\b/i.test(nearby)) continue;
    }

    if (ceiling) {
      if (GIVES_YEARS.test(pre.slice(-90))) continue;
      if (top >= 1 && top <= 20) most ??= { min: pairedMinimum(pre), max: top, source_phrase: m[0].trim().slice(0, MAX_PHRASE) };
      continue;
    }
    const v1 = numOf(m[1]);
    if (isNaN(v1) || v1 < 1 || v1 > 20) continue;
    if (bestMin === null) {
      bestMin = v1;
      bestPhrase = m[0].trim();
    }
  }

  if (bestMin === null) return most;
  return { min: bestMin, max: null, source_phrase: bestPhrase.slice(0, MAX_PHRASE) };
}

// ── Stale posting ─────────────────────────────────────────────────────────────

// Matches "Posted 65 days ago", "Posted 3 months ago", "Updated 10 weeks ago",
// and ISO / UK dates like "Posted: 15 March 2025", "Date posted: 2025-03-15".
const POSTED_DAYS_RE = /(?:posted|updated|listed|created|published)\s*(?:on|:)?\s*(\d{1,3})\s*(days?|weeks?|months?)\s+ago/i;
const POSTED_DATE_RE = /(?:posted|updated|listed|created|published)\s*(?:on|:)?\s*(\d{1,2}\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i;

const MONTH_NAMES: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
  january: 0, february: 1, march: 2, april: 3, june: 5,
  july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
};

function parseDaysAgo(value: string, unit: string): number {
  const n = parseInt(value, 10);
  if (isNaN(n)) return 0;
  if (/months?/i.test(unit)) return n * 30;
  if (/weeks?/i.test(unit)) return n * 7;
  return n;
}

function parsePostedDate(raw: string): Date | null {
  // ISO
  const iso = raw.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return new Date(raw.trim());
  // "15 March 2025"
  const uk = raw.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (uk) {
    const mon = MONTH_NAMES[uk[2].toLowerCase().slice(0, 3)];
    if (mon !== undefined) return new Date(parseInt(uk[3]), mon, parseInt(uk[1]));
  }
  // "15/03/2025" or "15-03-2025"
  const dmy = raw.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmy) return new Date(parseInt(dmy[3]), parseInt(dmy[2]) - 1, parseInt(dmy[1]));
  return null;
}

export const STALE_DAYS = 60; // configurable via caller

export function extractPostedDate(jd: string): { phrase: string; daysOld: number } | null {
  // "X days/weeks/months ago"
  const relMatch = jd.match(POSTED_DAYS_RE);
  if (relMatch) {
    const daysOld = parseDaysAgo(relMatch[1], relMatch[2]);
    return { phrase: relMatch[0].slice(0, MAX_PHRASE), daysOld };
  }
  // Explicit date
  const dateMatch = jd.match(POSTED_DATE_RE);
  if (dateMatch) {
    const date = parsePostedDate(dateMatch[1]);
    if (date) {
      const daysOld = Math.floor((Date.now() - date.getTime()) / 86_400_000);
      return { phrase: dateMatch[0].slice(0, MAX_PHRASE), daysOld };
    }
  }
  return null;
}

// ── Fixed start date ──────────────────────────────────────────────────────────

const MONTH_NAME = "(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)";
// "September 2027 start", "start date: September 2027", "start: Sep 2027",
// "starting September", "September intake", "placement starts September"
const FIXED_START_RE = new RegExp(
  `\\b(?:start(?:ing|s|\\s+date)?\\s{0,4}[:\\-–]?\\s{0,4}${MONTH_NAME}\\b(?:\\s+\\d{4})?|${MONTH_NAME}(?:\\s+\\d{4})?\\s+(?:start|intake|commencement|cohort)|placement\\s+(?:starts?|begins?)\\s+${MONTH_NAME}\\b|September\\s+start\\b|graduate\\s+intake\\s+${MONTH_NAME}\\b)`,
  "gi"
);

export function extractFixedStart(jd: string): string | null {
  for (const m of jd.matchAll(FIXED_START_RE)) {
    // "The start may move" and "we start march" are not months.
    if (/\b(?:may|mar|march)$/.test(m[0]) || /\b(?:may|march) (?:start|cohort)/.test(m[0])) continue;
    return m[0].slice(0, MAX_PHRASE);
  }
  return null;
}

// ── Core language detection ───────────────────────────────────────────────────

// Detect when a language from UNDEFENDABLE_CORE_LANGS is listed as the
// primary/sole language in a requirements section — not just mentioned.
// Signals like "primarily Java", "Java is the main language", "our stack is Java",
// "N years of Java experience" in a requirements line.
const CORE_LANG_RE = new RegExp(
  `\\b(?:primarily|mainly|core\\s+language|main\\s+stack|stack\\s+is|strong\\s+(?:working\\s+)?(?:knowledge|background|experience|skills)(?:\\s+(?:in|of|with))?|demonstrably\\s+strong|proficiency\\s+in|proficient\\s+in|expertise\\s+in|expert\\s+in|fluency\\s+in|fluent\\s+in|our\\s+(?:stack|codebase)\\s+is|written\\s+in|built\\s+in|\\d+\\s*(?:[–-]\\s*\\d+\\s*)?\\+?\\s*years?\\s+(?:of\\s+)?(?:(?:commercial|professional)\\s+)?(?:experience\\s+(?:with|in|using|writing)\\s+)?)\\s*(?<![A-Za-z0-9_])(java|c#|c\\+\\+|cpp|\\.net|go|golang|rust|kotlin|php)(?![A-Za-z0-9_])`,
  "gi"
);

export type CoreLanguage = { lang: string; phrase: string; line: string };

/** Every language a requirement line leans on, with the line it stands in. */
export function extractCoreLanguages(lines: SplitLine[]): CoreLanguage[] {
  const found: CoreLanguage[] = [];
  for (const line of lines) {
    if (line.section !== "req") continue;
    CORE_LANG_RE.lastIndex = 0;
    for (let m = CORE_LANG_RE.exec(line.text); m; m = CORE_LANG_RE.exec(line.text)) {
      // "Expertise in go-to-market" and "written in, go live" are not the language.
      if (/^go$/i.test(m[1]) && /^[\s-]*(?:to|live|ahead|above|beyond|further|out|through|forward)\b/i.test(line.text.slice(m.index + m[0].length))) continue;
      found.push({ lang: m[1], phrase: m[0].slice(0, MAX_PHRASE), line: line.text });
    }
  }
  return found;
}

// ── Tool extraction ───────────────────────────────────────────────────────────

// Known tools and frameworks — a broad but closed list.
export const TOOLS_LIST = [
  "Python", "JavaScript", "TypeScript", "Java", "C#", "C++", "Go", "Rust",
  "Kotlin", "PHP", "Swift", "Ruby", "Scala", "Haskell",
  "React", "Vue", "Angular", "Next.js", "Svelte", "Nuxt",
  "Node.js", "Express", "Django", "Flask", "FastAPI", "Spring", "Rails",
  "PostgreSQL", "MySQL", "SQLite", "MongoDB", "Redis", "Elasticsearch", "Cassandra",
  "AWS", "GCP", "Azure", "Terraform", "Kubernetes", "Docker", "Ansible",
  "Git", "GitHub", "GitLab", "Jenkins", "GitHub Actions", "CircleCI",
  "Kafka", "RabbitMQ", "Spark", "Airflow",
  "TensorFlow", "PyTorch", "scikit-learn", "Pandas", "NumPy",
  "Jest", "Pytest", "Playwright", "Selenium", "Cypress",
  "GraphQL", "REST", "gRPC", "OpenAPI",
  "Linux", "Bash", "PowerShell",
  "Jira", "Confluence", "Figma", "Notion",
];

const TOOLS_RE = new RegExp(
  `\\b(${TOOLS_LIST.map((t) => t.replace(/[.+*?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`,
  "gi"
);

export function extractTools(jd: string): string[] {
  const seen = new Set<string>();
  TOOLS_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOOLS_RE.exec(jd)) !== null) {
    seen.add(m[1].replace(/\b\w/g, (c) => c.toUpperCase()));
  }
  return [...seen].slice(0, 30);
}

function hasContractorCue(jd: string): string | null {
  const re = /\bday[\s-]rates?\b|\b(?:inside|outside)\s+IR35\b|\bIR35\b|\bcontract(?:or)?\s+(?:role|position|basis)\b|\bfreelance\b|\bself[\s-]employed\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(jd)) !== null) {
    const pre = jd.slice(Math.max(0, m.index - 50), m.index);
    if (/\bnot\s+(?:a\s+|an\s+)?[^.!?\n]*$/i.test(pre)) continue;
    // A privacy notice: "your application for employment or an independent contractor role".
    if (/\bemployment\s+or\s+(?:an?\s+)?(?:independent\s+)?$/i.test(pre)) continue;
    return m[0];
  }
  return null;
}

// ── Contract type ─────────────────────────────────────────────────────────────

export function extractContractType(jd: string): "permanent" | "fixed_term" | "contract" | "internship" | "unknown" {
  if (/\b(?:internship|intern\b|placement\s+(?:student|year)|industrial\s+placement|apprenticeship)\b/i.test(jd)) {
    return "internship";
  }
  if (hasContractorCue(jd)) {
    return "contract";
  }
  if (/\bfixed[\s-]+term\b|\bFTC\b|\bmaternity\s+(?:leave\s+)?cover\b|\b\d+[\s-]+months?['']?\s+contract\b/i.test(jd)) {
    return "fixed_term";
  }
  if (/\bpermanent\b|\bfull[\s-]+time\b|\bperm\b/i.test(jd)) {
    return "permanent";
  }
  return "unknown";
}

// ── Meta (title, company, location) ──────────────────────────────────────────

export function extractMeta(jd: string): { title: string; company: string } {
  const lines = jd.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  // Title: usually the first meaningful line
  const title = (lines[0] ?? "").slice(0, 200);

  // Company: "at <Company>" or "Company: <name>" or second short line
  let company = "";
  const companyMatch = jd.match(/\bat\s+([A-Z][A-Za-z0-9&.,'\s-]{2,50})(?:\s+(?:we|is|are|Ltd|Limited|plc|Inc|Group)\b)/);
  if (companyMatch) company = companyMatch[1].trim();
  else {
    const companyLabel = jd.match(/(?:^|\n)\s*(?:company|employer|organisation|organization)\s*[:\-–]\s*([^\n]{2,80})/i);
    if (companyLabel) company = companyLabel[1].trim();
  }

  return {
    title: title.slice(0, 200),
    company: company.slice(0, 200),
  };
}

// ── Red flag assembly ─────────────────────────────────────────────────────────

function makeFlag(code: RedFlagCode, phrase: string): RedFlag {
  return { code, phrase: phrase.slice(0, MAX_PHRASE) };
}

export interface RulesOutput {
  meta: { title: string; company: string };
  years_required: YearsRequired | null;
  red_flags: RedFlag[];
}

// ── Sponsorship — "no current or future" phrases ─────────────────────────────

// "no current or future visa support", "unable to offer visa sponsorship... now or in the future",
// "will not provide sponsorship at any time", etc.
const NO_SPONSOR_EVER =
  /(?:no\s+current\s+or\s+future\s+visa\s+support|will\s+not\s+(?:support|provide|offer)\s+(?:visa\s+)?sponsorship\s+(?:now\s+or\s+in\s+the\s+future|at\s+any\s+time)|must\s+not\s+require\s+(?:(?:visa\s+)?sponsorship|right\s+to\s+work\s+(?:support|sponsorship))\s+(?:now\s+or\s+in\s+the\s+future|at\s+any\s+time)|unable\s+to\s+(?:offer|provide|support)\s+(?:\w+\s+){0,4}sponsorship[^.]{0,60}(?:now\s+or\s+in\s+the\s+future|at\s+any\s+(?:time|point))|unable\s+to\s+sponsor\s+(?:work\s+)?(?:visa\s+)?(?:holders?[^.]{0,30})?(?:now\s+or\s+in\s+the\s+future|at\s+any\s+time)|no\s+sponsorship\s+(?:now\s+or\s+)?in\s+the\s+future|cannot\s+offer\s+(?:any\s+)?sponsorship(?:[^.]{0,30}future)?)/i;

const FIXED_TERM_DETECT =
  /\bfixed[\s-]+term\b|\bFTC\b|\bmaternity\s+(?:leave\s+)?cover\b/i;

export const CLEARANCE_DETECT =
  /security[\s-]+(?:clear(?:ance|ed)|vetting)|\bSC\s+clear(?:ance|ed)\b|\bDV\b(?:\s+clear(?:ance|ed))?|eligible\s+for\s+SC\b/i;

// ── Main rules function ───────────────────────────────────────────────────────

export function runRules(jd: string, opts: { salaryFloor?: number; staleDays?: number } = {}): RulesOutput {
  // Nobody's pay is too low until they say what they want: £28,000 is a nurse's or a trainee's job.
  const salaryFloor = opts.salaryFloor ?? 0;
  const staleDays = opts.staleDays ?? STALE_DAYS;

  const lines = splitSections(jd);
  const meta = extractMeta(jd);
  const salary = extractSalary(jd);
  const years = extractYears(jd);
  const contract_type = extractContractType(jd);
  const coreLang = extractCoreLanguages(lines)[0];
  const posted = extractPostedDate(jd);
  const fixedStart = extractFixedStart(jd);

  const flags: RedFlag[] = [];

  // CONTRACT_OR_DAY_RATE — hard
  const contractorMatch = hasContractorCue(jd);
  if (contractorMatch) {
    flags.push(makeFlag("CONTRACT_OR_DAY_RATE", contractorMatch));
  }

  // FIXED_TERM — warn
  else if (contract_type === "fixed_term" && FIXED_TERM_DETECT.test(jd)) {
    const m = jd.match(FIXED_TERM_DETECT);
    flags.push(makeFlag("FIXED_TERM", m?.[0] ?? "fixed-term contract"));
  }

  // SECURITY_CLEARANCE — hard
  if (CLEARANCE_DETECT.test(jd)) {
    const m = jd.match(CLEARANCE_DETECT);
    flags.push(makeFlag("SECURITY_CLEARANCE", m?.[0] ?? "security clearance"));
  }

  // UK_RESIDENCE_5Y — hard
  const residence = residenceIn(jd)[0];
  if (residence) flags.push(makeFlag("UK_RESIDENCE_5Y", residence.phrase));

  // NO_SPONSORSHIP_EVER — hard
  if (NO_SPONSOR_EVER.test(jd)) {
    const m = jd.match(NO_SPONSOR_EVER);
    flags.push(makeFlag("NO_SPONSORSHIP_EVER", m?.[0] ?? "no current or future visa support"));
  }

  // YEARS_3_PLUS — hard
  if (years !== null && years.min !== null && years.min >= 3) {
    flags.push(makeFlag("YEARS_3_PLUS", years.source_phrase));
  }

  // SENIORITY_MID_SENIOR — warn (only when the role itself is explicitly mid-level or senior)
  const titleMidSenior = meta.title.match(/\b(?:senior|mid[\s-]?level|principal|staff\s+(?:[\w,&/-]+\s+){0,4}(?:engineer|developer|scientist|designer|manager|architect|researcher))\b/i);
  const bodyMidSenior = jd.match(
    /\b(?:this\s+is\s+a\s+(?:senior|mid[\s-]?level)(?:[\s-](?:level|engineering))?\s+(?:position|role)|we(?:['’]re|\s+are)\s+(?:hiring|looking\s+for)\s+a\s+(?:senior|mid[\s-]?level|staff|principal)\b|this\s+role\s+is\s+(?:senior|mid[\s-]?level))\b/i
  );
  if (titleMidSenior || bodyMidSenior) {
    flags.push(makeFlag("SENIORITY_MID_SENIOR", (titleMidSenior?.[0] ?? bodyMidSenior?.[0]) ?? "mid/senior"));
  }

  // UNDEFENDABLE_CORE_SKILL — hard
  if (coreLang) {
    flags.push(makeFlag("UNDEFENDABLE_CORE_SKILL", coreLang.phrase));
  }

  // SALARY_BELOW_FLOOR — warn
  // The top of the range decides: "£30,000 to £40,000" can still pay £35,000.
  if (salary?.period === "annual" && salary.currency === "GBP" && (salary.max ?? salary.min ?? Infinity) < salaryFloor)
    flags.push(makeFlag("SALARY_BELOW_FLOOR", salary.source_phrase));

  // STALE_POSTING — warn
  if (posted !== null && posted.daysOld > staleDays) {
    flags.push(makeFlag("STALE_POSTING", posted.phrase));
  }

  // FIXED_START_DATE — warn
  if (fixedStart) {
    flags.push(makeFlag("FIXED_START_DATE", fixedStart));
  }

  return { meta, years_required: years, red_flags: flags };
}
