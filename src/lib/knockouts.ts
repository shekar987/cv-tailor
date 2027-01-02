// Knockout questions — the eligibility conditions an application form screens
// on before anyone reads the CV: right to work / sponsorship, security
// clearance, years of experience stated as a requirement, location and
// on-site terms, degree or degree class, a graduation window ("graduated
// within the last year", "2025 or 2026 graduates"), licences that must
// already be held, and contract vs permanent terms. Failing one is usually an automatic
// rejection ("your CV was not reviewed"), so this runs BEFORE a tailor credit
// is spent, from the free JD analysis.
//
// Deterministic, and it imports only small files with no imports of their own (node:test): the
// detector is the source of truth. A model may propose extra gates from the
// same JD analysis call, but a proposal is kept only when its wording is found
// verbatim in the JD, and its value is always re-parsed here. The comparison
// with the user's eligibility profile never guesses: an unset profile field
// answers "unknown", never "pass" or "fail".

import { LANGUAGES_HEADING, isLanguageLine, languageQuestion, namesALanguage, requiredLanguages, spokenLanguages } from "./spokenLanguage.ts";
import { heldQualifications, namesAQualification, qualificationQuestion, requiredQualifications } from "./professionalQualification.ts";
import { employersYears, pairedMinimum, yearsLimit } from "./yearsLimit.ts";

export type GateCategory =
  | "sponsorship"
  | "clearance"
  | "years"
  | "location"
  | "degree"
  | "graduation"
  | "licence"
  | "language"
  | "employment_type";

export const GATE_CATEGORIES: readonly GateCategory[] = [
  "sponsorship",
  "clearance",
  "years",
  "location",
  "degree",
  "graduation",
  "licence",
  "language",
  "employment_type",
];

export type Strictness = "must" | "preferred";

export type ClearanceLevel = "bpss" | "ctc" | "sc" | "dv" | "nppv" | "us_secret" | "us_ts";
export type DegreeLevel = "bachelors" | "masters" | "phd";
export type DegreeClass = "first" | "2:1" | "2:2";
export type EmploymentType = "permanent" | "contract" | "fixed_term" | "internship" | "part_time";

export type GateValue =
  | { kind: "sponsorship"; sponsorship: "unavailable" | "available" | "unstated"; citizenship: boolean; country: string | null; future?: boolean; check?: string }
  | { kind: "clearance"; level: ClearanceLevel; mustHold: boolean }
  // check: "export" (their export rules turn some citizens away) or a visa they do not take ("Student"). Only the user knows.
  // max: the advert states the most it takes ("no more than 2 years"); years is then the least, 0 when unstated.
  | { kind: "years"; years: number; subject: string | null; max?: number }
  | {
      kind: "location";
      mode: "onsite" | "hybrid" | "remote" | "unstated";
      daysInOffice: number | null;
      place: string | null;
      relocation: "required" | "assisted" | "none";
    }
  | { kind: "degree"; level: DegreeLevel | "unstated"; classification: DegreeClass | null; orEquivalent: boolean }
  // withinMonths: "graduated within the last year" → 12. years: "2025 or 2026
  // graduates" → [2025, 2026]. finalYearOk: final-year students are named.
  // recent: "recent graduate" with no stated window.
  | { kind: "graduation"; withinMonths: number | null; years: number[]; finalYearOk: boolean; recent: boolean }
  // needs: professional qualifications, grouped like the languages below. Without it, name is one licence.
  | { kind: "licence"; name: string; needs?: string[][] }
  // Each group is one need, met by any language in it: [["German"], ["French", "Dutch"]].
  | { kind: "language"; needs: string[][] }
  | { kind: "employment_type"; type: EmploymentType; months: number | null; ir35: "inside" | "outside" | null }
  | { kind: "unparsed" };

export type Gate = {
  category: GateCategory;
  // The JD sentence or bullet the gate was read from, trimmed. Never invented.
  requirement: string;
  strictness: Strictness;
  source: "detector" | "model";
  value: GateValue;
};

export type Eligibility = {
  version: 1;
  // "full" = permanent (settled status, ILR, citizenship). "time_limited" = a
  // visa that allows work now without sponsorship but will need it later
  // (Student, Graduate, some Skilled Worker routes); permissionEnds is the
  // month it runs to ("2027-01"), typed by the user, never inferred.
  rightToWork: { status: "full" | "time_limited" | "needs_sponsorship" | "unknown"; countries: string[]; permissionEnds: string | null };
  clearance: { held: "none" | "bpss" | "ctc" | "sc" | "dv" | "unknown"; eligible: boolean | null };
  yearsExperience: number | null;
  location: { base: string[]; onsiteOk: boolean | null; hybridOk: boolean | null; relocateOk: boolean | null };
  degree: { level: "none" | "bachelors" | "masters" | "phd" | "unknown"; classification: "first" | "2:1" | "2:2" | "other" | "unknown" };
  // Month the last degree was completed and month the degree in progress
  // completes ("2023-07", "2027-01"), typed by the user — never inferred.
  graduation: { completed: string | null; expected: string | null };
  licences: string[];
  employmentTypes: EmploymentType[];
  // Availability, typed by the user and never read off the CV: when they can
  // start ("now", or "from" a month, "2027-02") and whether they can work
  // full time. With rightToWork these are the one source of every
  // right-to-work and availability sentence the app writes
  // (lib/rightToWorkText rightToWorkStatement).
  availability: { status: "now" | "from" | "unknown"; from: string | null };
  salaryExpectation?: string;
  officeDays?: string;
  ownedAtWork?: string;
  canWorkFullTime: "yes" | "no" | "unknown";
  // The user looks for junior and early-career roles only (5 Nov 2026): the
  // pre-check holds any posting that reads as mid-level or senior
  // (lib/seniority seniorityFit). A preference, not one of the questions.
  earlyCareerOnly: boolean;
  updatedAt: string | null;
};

export type Verdict = "pass" | "soft" | "hard" | "unknown";

export type GateVerdict = {
  gate: Gate;
  verdict: Verdict;
  // One sentence addressed to "you".
  reason: string;
  // Soft only: honest wording that addresses the gap head-on.
  wording?: string;
};

export type GateRead = "apply" | "long_shot" | "skip";

export type GatesSummary = {
  read: GateRead;
  hard: number;
  soft: number;
  unknown: number;
  // requirement: the JD sentence the gate was read from, so a tracker row can
  // say "Knockout: <quote>" months later.
  items: { category: GateCategory; verdict: Verdict; requirement?: string }[];
};

// The one-line copy for a stored read (tracker sheet and CV panel):
// "Knockout: <quote>" when a condition failed hard, "Long shot" for soft
// ones, "Clear" when nothing failed, "Not checked" when no read was stored.
export type GateLine = { label: "Knockout" | "Low chance" | "Clear" | "Not checked"; detail: string };
export function gateLine(g: GatesSummary | null | undefined): GateLine {
  if (!g) return { label: "Not checked", detail: "No eligibility read was stored with this application." };
  const items = Array.isArray(g.items) ? g.items : [];
  const quote = (v: Verdict) => {
    const it = items.find((x) => x.verdict === v);
    if (!it) return "";
    return it.requirement?.trim() || CATEGORY_LABEL[it.category] || "";
  };
  const hard = items.filter((x) => x.verdict === "hard").length || g.hard;
  const soft = items.filter((x) => x.verdict === "soft").length || g.soft;
  const unknown = items.filter((x) => x.verdict === "unknown").length || g.unknown;
  if (hard > 0 || g.read === "skip") {
    const q = quote("hard");
    return { label: "Knockout", detail: q ? `Knockout: ${q}` : "Knockout: a condition the form screens on was failed." };
  }
  // Only a question about a language, a qualification or a visa is open: that is not a condition they half meet.
  const language = items.find((x) => (x.category === "language" || ((x.category === "licence" || x.category === "sponsorship") && g.read !== "apply")) && x.verdict === "unknown");
  if (soft === 0 && language) return { label: "Not checked", detail: `Check this yourself: ${language.requirement?.trim() || CATEGORY_LABEL[language.category]}` };
  if (soft > 0 || g.read === "long_shot") {
    const q = quote("soft");
    return { label: "Low chance", detail: q ? `Low chance: ${q}` : "Low chance: you only partly meet one condition." };
  }
  return { label: "Clear", detail: unknown > 0 ? `Clear — nothing failed; ${unknown} condition${unknown === 1 ? "" : "s"} to check yourself.` : "Clear — no knockout condition failed." };
}

export const MAX_GATES = 20;
export const MAX_GATE_SNIPPET = 200;
export const MIN_FULL_JD_CHARS = 1_500;
// A years shortfall up to this is arguable on the form ("3+ years" with 2);
// beyond it the honest answer is "no".
export const YEARS_SOFT_SHORTFALL = 2;

// ── Eligibility profile ──────────────────────────────────────────────────────

export const EMPTY_ELIGIBILITY: Eligibility = {
  version: 1,
  rightToWork: { status: "unknown", countries: [], permissionEnds: null },
  clearance: { held: "unknown", eligible: null },
  yearsExperience: null,
  location: { base: [], onsiteOk: null, hybridOk: null, relocateOk: null },
  degree: { level: "unknown", classification: "unknown" },
  graduation: { completed: null, expected: null },
  licences: [],
  employmentTypes: [],
  availability: { status: "unknown", from: null },
  salaryExpectation: "",
  officeDays: "",
  ownedAtWork: "",
  canWorkFullTime: "unknown",
  earlyCareerOnly: false,
  updatedAt: null,
};

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
function strList(v: unknown, max: number, maxLen: number): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    if (typeof x !== "string") continue;
    const t = x.trim().slice(0, maxLen);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= max) break;
  }
  return out;
}
function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}
function boolOrNull(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null;
}

const EMPLOYMENT_TYPES: readonly EmploymentType[] = ["permanent", "contract", "fixed_term", "internship", "part_time"];

export function normalizeEligibility(v: unknown): Eligibility {
  const e = obj(v);
  const rtw = obj(e.rightToWork);
  const cl = obj(e.clearance);
  const loc = obj(e.location);
  const deg = obj(e.degree);
  const grad = obj(e.graduation);
  const av = obj(e.availability);
  const ym = (x: unknown) => (typeof x === "string" && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(x) ? x : null);
  const years =
    typeof e.yearsExperience === "number" && Number.isFinite(e.yearsExperience)
      ? Math.max(0, Math.min(60, Math.round(e.yearsExperience)))
      : null;
  const employmentTypes = strList(e.employmentTypes, 5, 20).filter((t): t is EmploymentType =>
    (EMPLOYMENT_TYPES as readonly string[]).includes(t)
  );
  return {
    version: 1,
    rightToWork: {
      status: oneOf(rtw.status, ["full", "time_limited", "needs_sponsorship", "unknown"] as const, "unknown"),
      countries: strList(rtw.countries, 10, 40),
      permissionEnds:
        typeof rtw.permissionEnds === "string" && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(rtw.permissionEnds) ? rtw.permissionEnds : null,
    },
    clearance: {
      held: oneOf(cl.held, ["none", "bpss", "ctc", "sc", "dv", "unknown"] as const, "unknown"),
      eligible: boolOrNull(cl.eligible),
    },
    yearsExperience: years,
    location: {
      base: strList(loc.base, 5, 60),
      onsiteOk: boolOrNull(loc.onsiteOk),
      hybridOk: boolOrNull(loc.hybridOk),
      relocateOk: boolOrNull(loc.relocateOk),
    },
    degree: {
      level: oneOf(deg.level, ["none", "bachelors", "masters", "phd", "unknown"] as const, "unknown"),
      classification: oneOf(deg.classification, ["first", "2:1", "2:2", "other", "unknown"] as const, "unknown"),
    },
    graduation: { completed: ym(grad.completed), expected: ym(grad.expected) },
    licences: strList(e.licences, 15, 80),
    employmentTypes,
    availability: { status: oneOf(av.status, ["now", "from", "unknown"] as const, "unknown"), from: ym(av.from) },
    salaryExpectation: typeof e.salaryExpectation === "string" ? e.salaryExpectation.trim().slice(0, 200) : "",
    ownedAtWork: typeof e.ownedAtWork === "string" ? e.ownedAtWork.trim().slice(0, 1000) : "",
    officeDays: typeof e.officeDays === "string" ? e.officeDays.trim().slice(0, 200) : "",
    canWorkFullTime: oneOf(e.canWorkFullTime, ["yes", "no", "unknown"] as const, "unknown"),
    earlyCareerOnly: e.earlyCareerOnly === true,
    updatedAt: typeof e.updatedAt === "string" ? e.updatedAt : null,
  };
}

// Has the user answered anything at all? An untouched profile yields only
// "unknown" verdicts and a nudge to fill it in.
export function isEligibilitySet(e: Eligibility): boolean {
  return (
    e.rightToWork.status !== "unknown" ||
    e.clearance.held !== "unknown" ||
    e.yearsExperience !== null ||
    e.location.base.length > 0 ||
    e.location.onsiteOk !== null ||
    e.location.relocateOk !== null ||
    e.degree.level !== "unknown" ||
    e.graduation.completed !== null ||
    e.graduation.expected !== null ||
    e.licences.length > 0 ||
    e.employmentTypes.length > 0 ||
    e.availability.status !== "unknown" ||
    !!e.salaryExpectation?.trim() ||
    !!e.officeDays?.trim() ||
    !!e.ownedAtWork?.trim() ||
    e.canWorkFullTime !== "unknown"
  );
}

// ── Text helpers ─────────────────────────────────────────────────────────────

// Lowercase, ASCII-fold the punctuation the detectors care about, collapse
// whitespace. Used for verbatim tracing of model gates and for snippet keys.
export function normalizeForMatch(text: string): string {
  return text
    // Accents fold first, so a JD's "Zürich" and a typed base of "Zurich"
    // meet in the middle (both sides of placeMatches/baseNamedIn come here).
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\*\*/g, "")
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—−]/g, "-")
    .replace(/[^a-z0-9%+#:/.,'"()&-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const COUNTRY_ALIASES: Record<string, string> = {
  uk: "uk", "united kingdom": "uk", "great britain": "uk", britain: "uk", england: "uk", scotland: "uk", wales: "uk", "northern ireland": "uk",
  us: "us", usa: "us", "u.s.": "us", "u.s.a.": "us", "united states": "us", "united states of america": "us", america: "us",
  eu: "eu", europe: "eu", "european union": "eu", eea: "eu",
  ireland: "ireland", "republic of ireland": "ireland",
};
const COUNTRY_WORDS = Object.keys(COUNTRY_ALIASES).concat([
  "canada", "australia", "new zealand", "germany", "netherlands", "france", "spain", "italy", "india", "singapore",
  "switzerland", "sweden", "denmark", "norway", "finland", "poland", "portugal", "belgium", "austria", "japan", "uae",
]);

export function normalizeCountry(s: string): string {
  const t = s.toLowerCase().replace(/^the\s+/, "").replace(/[.]/g, "").trim();
  return COUNTRY_ALIASES[t] ?? COUNTRY_ALIASES[`${t}.`] ?? t;
}
function isCountry(s: string): boolean {
  const t = s.toLowerCase().replace(/^the\s+/, "").replace(/[.]/g, "").trim();
  return COUNTRY_WORDS.map((w) => w.replace(/[.]/g, "")).includes(t) || Object.values(COUNTRY_ALIASES).includes(t);
}

function snippet(unit: string): string {
  const t = unit.replace(/\s+/g, " ").trim();
  return t.length > MAX_GATE_SNIPPET ? t.slice(0, MAX_GATE_SNIPPET - 1).trimEnd() + "…" : t;
}

// Split the JD into sentence-sized units, remembering the requirement context
// of the heading each unit sits under.
// `heading`: a short line that reads as a heading. "Fluent in German" has that shape too, so the
// language check still sees it. So does the licence check ("Registered Nurse"); no other check does.
// `languageList`: under a "Languages" heading. `offer`: under "Benefits".
type Unit = { text: string; sectionMust: boolean; sectionPreferred: boolean; heading?: boolean; languageList?: boolean; offer?: boolean };

const HEADING_MUST =
  /^(?:(?:key |minimum |essential |core |basic |mandatory |required )?(?:requirements?|qualifications?|criteria)|essentials?|must[- ]haves?|what (?:you(?:'ll| will)? need|we(?:'re| are) looking for|you(?:'ll| will)? bring)|about you|who you are|you (?:will )?have|skills (?:and|&) experience|(?:required )?(?:skills|experience)(?: (?:and|&) (?:skills|experience|qualifications))?|eligibility|security|clearance|right to work|location|your (?:present |current )?(?:skill ?set|skills|qualifications|profile|expertise))\b/i;
const HEADING_PREFERRED =
  /^(?:nice[- ]to[- ]haves?|desirable|preferred(?: qualifications| skills)?|bonus(?: points)?|it(?:'s| would be) (?:a plus|great|nice) if|good to have|advantageous)\b/i;
// The same said later in the heading: "Preferred & Nice-to-Haves", "While it's not required, it's an
// added plus if you also have:", "What will make you stand out". Never the pay kind of bonus.
const HEADING_PREFERRED_ANYWHERE =
  /\b(?:nice[- ]to[- ]haves?|bonus$|preferred$|good to have|great to have|desirable|desired|preferred|we prefer|even better|extra credit|added (?:bonus|plus)|bonus (?:points|skills|qualifications|experience|if)|not required|useful|helpful experience|super impressed|excited if you (?:also )?have|set you apart|stand out|ideally|ideal (?:qualifications|candidate also|skills)|may also have|(?:great|good|nice|bonus|plus) if)\b|\b(?:a|be a) (?:plus|bonus)\b/i;
const HEADING_OTHER =
  /^(?:about (?:us|the (?:company|team|role|job|position))|the role|the team|the company|benefits|what we offer|perks|salary|package|responsibilities|what you(?:'ll| will) (?:do|be doing)|day[- ]to[- ]day|your (?:role|responsibilities)|how to apply|application process|diversity|equal opportunit)/i;

const HEADING_OFFER = /^(?:(?:our |your |the |employee |staff )?(?:benefits|perks|rewards?)|what(?:'s in it for you| we offer| we can offer| you(?:'ll| will)? get)|salary|package|why join|we offer)\b/i;

// "Minimum 3 years experience" alone on its line has the shape of a heading and is a need. Only a
// line that says the need itself: "Minimum requirements", "Right to work" and "3+ reasons to join
// us" stay headings.
const NEEDED = "(?:required|essential|mandatory|needed|necessary|a must)";
const NEED_LINES: RegExp[] = [
  /\b\d{1,2} ?(?:\+|plus)? ?(?:(?:-|to) ?\d{1,2} ?\+? ?)?(?:years?|yrs?)\b(?=.*\b(?:experience|expertise|background|exp)\b)|\b(?:experience|expertise|background)\b.* \d{1,2} ?\+? ?(?:years|yrs)\b/i,
  new RegExp(`\\b(?:must|need to) (?:already )?(?:have|hold|be|live)\\b.{4}|\\b(?:right to work|sponsorship|clearance|degree|licen[cs]e)\\b.* (?:is |are )?${NEEDED}$`, "i"),
  /\b(?:no|not|cannot|can't|unable to|won't)\b.*\bsponsor|\bsponsorship (?:is )?(?:not |un)?(?:available|offered|provided|possible)$|\b(?:british|uk) (?:citizens?|nationals?) only$/i,
  /\b(?:active|current|valid|live) (?:SC|DV|CTC|security) clear/i,
  /^(?:an? )?(?:minimum |relevant |good |undergraduate |university )*(?:bachelor|master|bsc\b|msc\b|phd\b|degree\b)['a-z]*(?: degree)? (?:in|or above|or higher|or equivalent)\b/i,
  /\b(?:\d|two|three|four|five) days? (?:(?:a|per|each) week )?(?:in|on|from) (?:the |our )?(?:[a-z]+ )?(?:office|site)\b/i,
  /\bgraduat(?:ed|ing) (?:in|by|between) .*20\d\d\b/i,
  /\bfull (?:and )?(?:clean |valid |uk )*driving licen[cs]e\b/i,
  /\b\d{1,2}[- ]months? (?:ftc|fixed[- ]term|contract)\b|\b(?:inside|outside) ir35\b/i,
];
const statesNeed = (line: string) => !/[:?]$/.test(line) && !/^(?:over|more than|what|why|how|who|where|when)\b|\b(?:our|we|us|reasons?|apprentic\w+|programmes?)\b/i.test(line) && NEED_LINES.some((re) => re.test(line));

function isHeading(line: string): boolean {
  const t = line.trim();
  if (!t || t.length > 70) return false;
  if (/[.!?]$/.test(t)) return false;
  // A colon-terminated short line, an ALL CAPS line, or a Title Case line
  // with no verb-like ending are headings. A bullet is a requirement or a
  // duty, never a heading, unless it ends in a colon: see toUnits.
  return /:$/.test(t) || (t === t.toUpperCase() && /[A-Z]/.test(t)) || /^[A-Z][\w'&/ -]{2,60}$/.test(t);
}

const BULLET_RE = /^\s*(?:[-•▪●◦–—]|\*(?!\*))\s*(?=\S)/;

function toUnits(jd: string): Unit[] {
  const units: Unit[] = [];
  let sectionMust = false;
  let sectionPreferred = false;
  let languageList = false;
  let offer = false;
  // Bullets under a "nice to have" heading are hopes. The first line after them that is not a
  // bullet is not: "We cannot sponsor visas" under the list must keep its full weight.
  let hopedBullets = false;
  const lines = jd.split(/\r?\n/).filter((l) => l.trim());
  for (const [i, rawLine] of lines.entries()) {
    // Curly apostrophes ("What You’ll Need") read as straight ones, so the
    // requirement headings and "you'll need" phrasing are recognised.
    const line = rawLine.replace(/^[\s\-*•▪●◦–—]+/, "").replace(/[’‘]/g, "'").trim();
    if (!line) continue;
    // "- Minimum 3 years experience" has the shape of a heading, but the bullet says it is an item.
    const bullet = BULLET_RE.test(rawLine);
    if (LANGUAGES_HEADING.test(line)) languageList = true;
    else if (languageList && !isLanguageLine(line)) languageList = false;
    const plain = !bullet && line.length <= 90 ? line.replace(/^[^A-Za-z]+/, "") : "";
    const hoped = !!plain && BULLET_RE.test(lines[i + 1] ?? "") && HEADING_PREFERRED_ANYWHERE.test(plain) &&
      !/!$|[a-z]\. |.{30}\.$/.test(plain) && !namesALanguage(plain);
    if (sectionPreferred && bullet) hopedBullets = true;
    else if (hopedBullets && !bullet) sectionPreferred = hopedBullets = false;
    if (bullet ? /:$/.test(line) && isHeading(line) : hoped || (isHeading(line) && !statesNeed(line))) {
      const h = line.replace(/:$/, "").trim();
      if (hoped || HEADING_PREFERRED.test(h)) { sectionMust = false; sectionPreferred = true; }
      else if (HEADING_MUST.test(h)) { sectionMust = true; sectionPreferred = false; }
      else if (HEADING_OTHER.test(h)) { sectionMust = false; sectionPreferred = false; }
      offer = HEADING_OFFER.test(h);
      // Anything else: keep the previous context (sub-headings, company names).
      // "We cannot sponsor visas for this role" without a full stop has the shape of a heading too.
      units.push({ text: line, sectionMust, sectionPreferred, heading: true, languageList, offer });
      continue;
    }
    for (const sentence of line.split(/(?<=[.!?;])(?<!\b(?:[Ee]\.[Gg]|[Ii]\.[Ee])\.)\s+(?=[A-Z(•"'])/)) {
      const text = sentence.trim();
      if (text.length >= 8 || languageList) units.push({ text, sectionMust, sectionPreferred, languageList, offer });
    }
  }
  return units;
}

const MUST_RE =
  /\b(?:must|required|require|requirement|essential|mandatory|minimum|at least|non[- ]negotiable|you(?:'ll| will)? (?:have|need|hold|bring|be)|we need|need to|needs to|only (?:candidates|applicants)|will not be considered|cannot be considered)\b/i;
const PREFERRED_RE =
  /\b(?:nice[- ]to[- ]have|preferred|preferably|ideally|ideal(?:ly)?|desirable|bonus|a plus|advantageous|beneficial|would be (?:great|good|useful)|not (?:essential|required))\b/i;

function contextOf(u: Unit): { must: boolean; preferred: boolean } {
  const preferred = PREFERRED_RE.test(u.text) || (u.sectionPreferred && !MUST_RE.test(u.text));
  const must = !preferred && (MUST_RE.test(u.text) || u.sectionMust);
  return { must, preferred };
}

// ── Category detectors ───────────────────────────────────────────────────────

// Sponsorship / right to work
//
// Adverts are full of other sponsors (executives, events, exam fees), and "sponsorship is not available" has the
// same words as "sponsorship is available". So one sentence is read in three steps: take out the sponsors that have
// nothing to do with a visa, look for a no, then look for a yes. Measured on 2,518 real adverts (JH-138, 28 Dec 2026).
const RTW_REQ_RE =
  /\b(?:must|need to|needs to|required to|should|will need to)\s+(?:already\s+)?(?:have|hold|possess)\b[^.;\n]{0,30}?\b(?:right to work|work authori[sz]ation|eligib\w+ to work)\b|\b(?:right to work|eligib\w+ to work|authori[sz]ed to work|work authori[sz]ation|legally (?:able|entitled) to work)\b[^.;\n]{0,50}?\b(?:required|essential|is a must|is mandatory|without (?:the need for )?(?:visa )?sponsorship|is necessary)\b/i;
// Permanent status: citizenship, ILR / settled status, or a "permanent /
// indefinite right to work" — a time-limited visa never satisfies these.
const CITIZEN_RE =
  /\b(?:british|uk|u\.?s\.?|american|irish|eu|australian|canadian)\s+citizen(?:s|ship)?\b|\bindefinite leave to remain\b|\bILR\b|\bsettled status\b|\bgreen card\b|\bpermanent residen(?:t|cy)\b|\bcitizenship\s+(?:is\s+)?required\b|\b(?:permanent|indefinite|unrestricted)\s+(?:right to (?:live and )?work|work authori[sz]ation)\b|\bsole\s+(?:british|uk)\s+nationals?\b/i;
// The same words where nothing is asked: "protect British citizens", "citizenship is not required", "Not a UK
// citizen?", "green card sponsorship", and export rules that turn on where a passport is from.
const CITIZEN_NOT_ASKED_RE =
  /\?\W*$|\b(?:protect|serv|help|support|assist|advis|benefit|represent)\w*\b[^.;]{0,30}\bcitizens\b|\bcitizens\b[^.;]{0,30}\bwelcome\b|\bno\s+(?:requirement|need)\s+(?:to|for)\b[^.;,]{0,30}\b(?:citizen\w*|status|remain|ILR|residen\w+)\b|\bnon-(?:british|uk|us|eu)\s+citizen|\bnot\s+(?:an?\s+)?(?:british|uk|us|eu|irish)\s+citizen|\b(?:citizen\w*|status|remain|ILR|residen\w+)\b[^.;,]{0,30}\bnot\s+(?:be\s+)?(?:required|needed|necessary|essential)\b|(?:\bnot|n't)\s+(?:need|require|have\s+to)\b[^.;]{0,30}\b(?:citizen\w*|status|remain|ILR|residen\w+|permanent)\b|\bdepends?\s+on\b[^.;]{0,60}\b(?:citizenship|residen\w+)\b|\bresiden\w+\s+in\s+another\s+country\b|\b(?:settled\s+status|green\s+card)\s+(?:and\s+visa\s+)?(?:applications?|cases|sponsor\w*|support)\b/i;
// "British citizens abroad use our service": the plural counts only where people are chosen.
const CITIZENS_CHOSEN_RE = /\b(?:must|only|open|restricted|limited|need|requir\w+|applicants?|candidates?|appl(?:y|ications?))\b/i;
// Export rules: "eligibility depends on your most recent citizenship". They stop some passports only, so the user checks.
const PASSPORT_RE = /\beligib\w+\b[^.;]{0,60}\bdepends?\s+on\b[^.;]{0,60}\bcitizenship\b|\bcitizenship\b[^.;]{0,80}\brestricted\s+countries\b/i;
// "A British citizen or anyone with a valid visa": the right to work, not a passport.
const OR_VISA_RE =
  /\bor(?:\s+(?!(?:not?|cannot|unable)\b)[\w-]+){0,5}\s+(?:visas?|permits?)\b(?!\s+sponsor)|\band\s+(?:people|those|anyone|candidates|applicants)\s+(?:with|on|who)\b[^.;]{0,30}\bvisas?\b/i;
const RTW_COUNTRY_RE =
  /\b(?:right|rights|eligib\w+|entitle\w+|authori[sz]\w+|able|permitted|allowed)\s+to\s+(?:live\s+and\s+)?work\s+in\s+(?:the\s+)?([a-z][a-z .]{1,30}?)(?=\s+(?:now|without|and|is|are|with|at|from|on|for|who)\b|[,.;:)!?]|$)/i;

// The right to work, or no sponsorship, "now and in the future": a time-limited
// visa meets the first half only. "At this time" says nothing about later.
const FUTURE_RTW_RE = /\b(?:right|authori[sz]ed|eligible|entitled)\s+to\s+(?:live\s+and\s+)?work\b[^.;\n]{0,200}?\bnow\s+and\s+(?:in\s+)?(?:the\s+)?future\b/i;
const FUTURE_NO_SPONSOR_RE = /\b(?:now\s+(?:or|and)\s+in\s+(?:the\s+)?future|at\s+any\s+(?:point|time))\b/i;

// Words that make a sentence with "sponsor" a sentence about a visa.
const VISA_RE =
  /\bvisas?\b|\bwork\s+permits?\b|\bgreen\s+cards?\b|\bimmigration\b|\bskilled[- ]workers?\b|\b(?:right|eligible|able|authori[sz]ed)\s+to\s+(?:live\s+and\s+)?work\b|\bwork\s+authori[sz]ation\b|\bcertificates?\s+of\s+sponsorship\b|\b(?:licen[cs]ed|registered|approved)\s+(?:\w+\s+)?sponsor\b|\bsponsor(?:ship)?\s+licen[cs]e\b/i;
// What a visa sponsor sponsors.
const PEOPLE_AND_VISAS =
  "visas?|work|employment|skilled|tier|h-?1b|certificates?|immigration|applications?|candidates?|applicants?|individuals?|people|persons?|anyone|it|you|those|them|employees?|workers?|staff|talent|hires?|graduates?|students?|overseas|international|foreign|migrants?|non|uk|us|eu|right|best|successful|exceptional|strong|suitable|eligible|qualified|roles?|positions?|jobs?|posts?|vacanc\\w+|internships?|placements?|training\\s+contracts?|relocat\\w+|ones|one(?=\\W*$)|some (?:roles?|positions?|jobs?|posts?|visas?|candidates|applicants|people)|no";
// What an employer pays for that is not a visa.
const STUDY =
  "qualifications?|exams?|stud(?:y|ies|ying)|courses?|training|degrees?|tuition|certificat(?:es?|ions?)(?! of sponsorship)|accreditations?|memberships?|events?|conferences?|charit(?:y|ies)|clearance|vetting|ACC?A|CIMA|CFA|AAT|CIPD|MBA|MSc|PhD|master'?s";
const STUDY_RE = new RegExp(String.raw`\b(?:${STUDY})\b`, "i");
const OTHER_SPONSORS: RegExp[] = [
  // "executive sponsor", "exec-level sponsorship", "strong sponsorship from the business", "exam sponsorship"
  new RegExp(String.raw`\b(?:exec(?:utive)?|suite|senior|leadership|business|commercial|technical|corporate|project|programme|program|client|customer|account|internal|active|strong|level|party|brand|sports?|media|marketing|newsletter|podcast|listicle|creator|community|clinical|trial|change|equity|academic|gym|${STUDY})[- ](?:(?!visa|work|employ|(?:can|cannot|could|will|would|do|does|may|might|to|not|also|and|or) )[\w-]+ )?sponsor(?:s|ship|ships)?\b`, "gi"),
  // "sponsored events", "company-sponsored pension", "sponsor-backed"; not "be sponsored" or "a sponsored visa"
  /(?<!\b(?:be|been|being|get) (?:\w+ )?)\bsponsored\b(?! (?:visas?|candidates?|workers?|employment|employees?|roles?)\b)|\bsponsor-\w+/gi,
  // "borrowers, sponsors and lenders"; not "the company sponsors visas"
  new RegExp(String.raw`\bsponsors\b(?! (?:the |your )?(?:${PEOPLE_AND_VISAS})\b)`, "gi"),
  // "the sponsor", "act as sponsor"; not "we are not (registered as) a sponsor"
  /(?<!\b(?:not|registered as|licen[cs]ed as|approved as) )\b(?:a|the|our|your|their|its|each|every|as|new)\s+sponsor\b(?! licen)/gi,
  // "sponsor change", "sponsor or lead programmes", "sponsor your ACA"; not "sponsor clearance or visas"
  new RegExp(String.raw`(?<!\b(?:licen[cs]ed|registered|approved|visa)\s)\bsponsor(?:ing)? (?![^.;]{0,60}\bvisas?\b)(?:(?:this|these|the|a|an|any|your|our|their|new|existing|and|or) )*(?!(?:${PEOPLE_AND_VISAS}|this|these|that|the|a|an|any|your|our|their|new|existing|and|or|nor|either|further|support|offer|provide|take|transfer|licen[cs]\w+|we|they|is|are|will|can|may|please|for|of|at|in|on|as|so|now|if|unless|until|but|however|because|since|due|under|via|where|when|to|from|with|outside)\b)\w[\w-]*`, "gi"),
  // "sponsorship deals", "sponsorship for professional exams", "sponsor candidates for DV clearance"
  /\bsponsorships? (?:deals?|agreements?|strateg\w+|opportunit\w+|packages?|portfolios?|budgets?|activat\w+|revenues?|leads?|managers?|executives?|partners?)\b/gi,
  new RegExp(String.raw`\bsponsor(?:ships?|ing)? (?:(?:is |are )?(?:available|offered|provided) |candidates |you )?(?:for|of|through|towards|to) (?:(?!this |our |these |the |visa)[\w-]+ ){0,4}?(?:${STUDY}|initiatives?|deployments?)\b`, "gi"),
];
// A list of what an employer does not look at says nothing about a visa.
const EQUAL_RE = /\b(?:regardless of|irrespective of|without regard (?:to|for)|no matter|whatever your|discriminat\w+)\b(?:(?!\b(?:we|but|however|please)\b)[^.;]){0,400}/gi;

// "We cannot consider candidates on a Student visa": only the user knows which visa they have.
const VISA_TURNED_AWAY_RE = /\b(?:not|cannot|can't|unable to|won't)\b[^.;\n]{0,40}?\b(?:on|with|hold(?:ing)?) an? ((?:student|graduate|dependant|tier 4|psw)(?:(?:,| or| and|\/) ?(?:an? )?(?:student|graduate|dependant|skilled worker))*) (?:route )?visas?\b|\b((?:student|graduate|dependant)(?: or (?:student|graduate|dependant))?) visas?(?: holders?)?\b[^.;\n]{0,20}?\b(?:not|cannot|can't)\b[^.;\n]{0,15}?\b(?:consider|accept|eligible|progress|apply)/i;
// "No visa support is offered", "we cannot support visa applications": a no without the word sponsor.
const NO_VISA_HELP_RE = /\b(?:no|not|cannot|can't|unable to|won't|don't|doesn't)\b(?: \w+){0,4}? visas? (?:support|assistance|applications?|transfers?)\b/i;
// Up to n characters of the same part of a sentence. "We can't do remote, but we sponsor visas" has two parts, and so
// has "Not a contract role and visa sponsorship is available". "You will support staff with visas" is not the employer.
const part = (n: number, stop = "") =>
  String.raw`(?:(?!,\s*(?:(?:and|so|as)\s+)?(?:we|you|they|it|this|our|the\s+(?:company|team|firm))\b|\b(?:but|however|although|whereas)\b|\b(?:and|as|so|because|since)\s+(?:we|they|our|the\s+(?:company|team|firm))\b${stop && "|" + stop})[^.;!?]){0,${n}}?`;
const NEW_STATEMENT = String.raw`(?:,|\band)\s+(?:[\w-]+\s+){0,3}sponsorships?\s+(?:is|are|can|will)\b`;
const NOT = String.raw`(?:(?<!\bor\s)\b(?:not|cannot|unable|never|nor|neither)\b|n't\b)(?!\s+(?:need\s+to\s+)?(?:only|just|hesitate|worry|care|mind)\b)`;
const VISA_NO_RE = new RegExp(
  [
    // "cannot offer visa sponsorship", "not a role we can sponsor", "not eligible for sponsorship"
    String.raw`${NOT}${part(90, NEW_STATEMENT)}\bsponsor`,
    // "no visa sponsorship", "without the need for sponsorship"
    String.raw`\b(?:no|without)(?:\s+(?:visa|work|employer|employment|immigration|relocation|skilled|worker|support|any|the|a|need|needing|requir\w+|for|of|to|or|and|option|possibility|licen[cs]e|plans?|scope|current|future|now|in|us|you|our|having|further|additional)){0,10}\s+sponsor(?:ship|ing|ed\s+visas?)?\b(?!\s+(?:restrictions?|limits?|issues?))`,
    // "sponsorship is not available", "sponsorship cannot be provided", "we sponsor visas, but not for this role"
    String.raw`\bsponsorships?\b${part(60)}(?:\bunavailable\b|\bnot\s*(?:$|[.,;()\u2013\u2014-]|\b(?:as|and|but|because)\b)|${NOT}${part(20)}\b(?:available|offer\w*|provid\w+|possible|consider\w*|support\w*|given|granted|an\s+option|something|eligible|accept\w*)\b)`,
    String.raw`\bsponsor[^.;]{0,80}?\bnot\s+(?:\w+\s+)?(?:for|on|in)\s+this\s+(?:role|position|job|post|vacancy)\b|\bsponsor\s+no\b`,
    // "Sponsorship was offered in previous years, it is no longer available"
    String.raw`\bsponsorships?\b[^.;!?]{0,80}?\bno\s+longer\b|\bno\s+longer\b[^.;!?]{0,40}?\bsponsor`,
    // "Visa sponsorship: no", "Sponsorship available: not at this time", "Visa sponsorship - N/A"
    String.raw`\bsponsorships?(?:\s+(?:available|offered|provided|possible))?\s*(?::|\s[-\u2013\u2014]|\()\s*(?:no\b(?!\s+(?:restrictions?|limits?))|none\b|not\b(?!\s+(?:required|needed))|n\/a|unavailable|unfortunately)`,
  ].join("|"),
  "i"
);
// "Candidates who need sponsorship will not be considered", "If you need sponsorship, we cannot take you forward".
const NEEDS_IT_NO_RE = new RegExp(
  String.raw`(?:(?<!\b(?:not|n't)\s)\b(?:need(?:s|ing)?|requir(?:e|es|ing))\b${part(40)}\b(?:sponsorship|be\s+sponsored|sponsored\s+visas?)\b|\bsponsorship\s+(?:is|will\s+be)\s+(?:needed|required)\b)[^.;!?]{0,80}?(?:${NOT}${part(25)}\b(?:consider\w*|accept\w*|progress\w*|proceed\w*|process\w*|tak(?:e|en|ing)|move|help|assist|support|offer\w*|provide\w*|employ|hire|apply|eligible|suitable|possible|able|right|shortlisted|successful|invited|sponsor)\b|\b(?:reject|declin|unsuccessful)\w*)`,
  "i"
);

const EMPLOYER = String.raw`\b(?:we|company|employer|client|firm|business|team|trust|university|school|council|charity|organi[sz]ation|role|position|job|post|vacancy|package|benefits)\b`;
const WILLING = String.raw`\b(?:able|happy|willing|open|pleased|glad|keen|proud|ready|prepared)\s+to\s+(?:\w+\s+)?`;
const VISA_YES_RE = new RegExp(
  [
    // "visa sponsorship is available", "visa sponsorship & relocation available"
    String.raw`\bsponsorships?\b${part(40)}\b(?:available|offered|provided|possible|considered)\b`,
    // "Visa sponsorship: yes", "visa sponsorship where applicable", "eligible for visa sponsorship"
    String.raw`\bsponsorships?\s*(?::|\s[-\u2013\u2014]|\()\s*yes\b`,
    String.raw`\bvisa\s+sponsorship\s+(?:where|if|when|as)\s+(?:applicable|needed|required|necessary|appropriate)\b`,
    String.raw`\b(?:(?:eligible|open|suitable|qualif(?:y|ies))\s+(?:for|to)|meets?\s+the\s+(?:\w+\s+){1,3}(?:for|of))\s+(?:\w+\s+){0,4}sponsorship\b`,
    // "we offer sponsorship", "we're proud to support visa sponsorship", "offers visa sponsorship"
    String.raw`(?:(?:${EMPLOYER}${part(60, String.raw`\byou\b`)}|${WILLING})\b(?:offer|provide|support|consider|include|arrange|cover|comes?\s+with)s?|\b(?:offers|provides|includes))\b(?:\s+(?:any|full|employer|employment)|${part(60)}\b(?:visa|worker|permit|immigration|certificates?\s+of))?\s+sponsorship\b(?!\s+(?:advice|guidance|support|services?|applications?|process\w*|cases?|quer\w+|compliance|admin\w*|documentation))`,
    String.raw`\byou(?:'ll|\s+will)?\s+(?:get|receive)\b${part(60)}\bvisa\s+sponsorship\b`,
    // "we can sponsor visas", "we will sponsor the right person", "We sponsor."
    String.raw`(?:${EMPLOYER}(?:'(?:ll|re))?(?:\s+(?:will|can|do|does|may|might|could|would|consider|also|are|is|currently|now|still|even|happily|gladly|regularly))*|${WILLING})\s*\bsponsor(?:ing)?(?:\s*$|\s*[.!,)]|\s+(?:(?:[\w'-]+\s+){0,4}visas?|you|(?:(?:the|right|best|strong|exceptional|successful|suitable|eligible|overseas|international)\s+)*(?:candidates?|applicants?|people|person|individuals?|talent|graduates?))\b(?!\s+(?:through|for\s+your|to\s+(?:stud|complete|train))))`,
    String.raw`(?:\bsponsors|(?<!\byou\s)\b(?:can|will)\s+(?:also\s+|\w+ly\s+)?sponsor)\s+(?:[\w'-]+\s+){0,3}visas?\b`,
    String.raw`\b(?:role|position|job|post|vacancy|candidates?|applicants?|you|visas?)\b${part(20)}\bcan\s+(?:also\s+)?be\s+sponsored\b(?!\s+(?:through|to|by))`,
  ].join("|"),
  "i"
);
// "May", "case by case", "some roles", "not every role": no answer for this job. "Not for this role" is one.
const MAYBE_RE = /\b(?:may|might|could|possibly|potentially|unlikely|guarantee\w*|promise\w*|depend(?:s|ing|ent)|case[- ]by[- ]case|discretion\w*|only|where\s+possible|limited\s+(?:number|visa|sponsorship)|consider(?:ed|ing)?|rarely|seldom|hardly|internal|(?:current|existing)\s+(?:staff|employees|colleagues)|exceptional\s+(?:cases?|circumstances)|role[- ]by[- ]role|subject\s+to|unless|information|guidance|details|advice|training\s+(?:on|in|about)|requests?\s+for|(?:if|whether)\b[^.;]{0,60}\bsponsor\w*)\b/i;
const NOT_ALWAYS_RE = /\bguarantee|\bpromise|\balways\b|\bfor\s+(?:all|every|each)\s+(?:of\s+our\s+)?(?:\w+\s+){0,2}(?:roles?|positions?|jobs?|hires?|cases?|candidates?|applicants?)\b/i;
const SOME_ROLES_RE = new RegExp(
  String.raw`\bnot\s+(?:all|every)\b|(?:\bsponsor${part(80)}|^\W*(?:for\s+)?)\b(?:some|certain|most|many|other|specific|selected|senior|experienced)\s+(?:of\s+our\s+)?(?:\w+\s+){0,2}(?:roles?|positions?|jobs?|hires?|cases?|candidates?|applicants?|countries)\b|\bcitizenship\s+from\b`,
  "i"
);
const THIS_ROLE_RE = /\bthis\s+(?:\w+\s+)?(?:role|position|job|post|vacancy|one)\b/i;
// "For our US office we do not sponsor", "visas in Germany", "US candidates": another country's rule. Upper case,
// because "us" is also a pronoun.
const PLACE = "(?:US|USA|United States|America|EU|EEA|Europe|Ireland|Canada|Australia|New Zealand|Germany|Netherlands|France|Spain|Italy|India|Singapore|Switzerland|Sweden|Denmark|Norway|Finland|Poland|Portugal|Belgium|Austria|Japan|UAE|New York|San Francisco|Berlin|Amsterdam|Dublin|Paris)";
const ABROAD_RE = new RegExp(
  String.raw`\b[Ss]ponsor[^.;,]{0,60}\b(?:in|for|at)\s+(?:our\s+|the\s+)?${PLACE}\b|^\W*(?:[Ff]or|[Ii]n|[Aa]t)\s+(?:[\w-]+\s+){0,4}?${PLACE}\b|^\W*(?:(?:[Oo]ur|[Tt]he)\s+)?${PLACE}(?:-based)?\s+(?:candidates|applicants|roles|positions|employees|office|team)\b`
);
const HOME_RE = /\b(?:UK|United Kingdom|Britain|British|England|Scotland|Wales|Northern Ireland|London)\b/i;
// "Manage right to work checks and visa sponsorship", "You will draft sponsor licence applications": the job itself.
const DUTY_RE =
  /^\W*(?:(?:in\s+this\s+(?:role|position|job),?\s+)?you(?:'(?:ll|ve|re))?\b|(?:manag|coordinat|administ|overse|process|handl|advis|maintain|support|assist|draft|prepar|review|monitor|ensur|lead|own|run)\w*\b|(?:\w+\s+){0,2}(?:experience|knowledge|understanding)\b)|\badvis\w+\s+(?:\w+\s+){0,2}(?:employers|clients|companies)\b/i;
// "If you need sponsorship, please tell us": what follows a condition may answer, the condition does not.
const CONDITION_RE =
  /^\W*(?:if|whether|unless|should\s+(?:you|candidates|applicants))\b.{8,}?(?:,\s*(?=(?:we|please|you|this|it|our|unfortunately|then|sponsorship|visa|no|there)\b)|\s(?=(?:we|please|unfortunately)\b)|$)/i;

// A plain no that would be lost when "a sponsor" or "sponsored" is taken out below: "we cannot act as a sponsor", "this role is not sponsored".
const PLAIN_NO_RE = new RegExp([
  String.raw`(?:\b(?:not|cannot|unable|never)\b|n't\b)[^.;!?,]{0,40}?\b(?:act\s+as|be|become)\s+(?:(?:a|an|your|their|the)\s+)?(?:visa\s+)?sponsor\b(?!-|\s+(?:of|for\s+(?:the\s+)?(?:project|programme|event)))`,
  String.raw`(?:\bnot|n't)\s+(?:currently\s+|yet\s+|presently\s+)?an?\s+(?:visa\s+)?sponsor(?:ing)?(?:\s+organi[sz]ation)?\b(?!-)`,
  String.raw`\b(?:role|position|job|post|vacancy)\s+(?:is|will)\s+not\s+(?:be\s+)?sponsored\b(?!\s+by)`,
  String.raw`\bno\s+(?:tier\s*\d\s+|t2\s+|skilled\s+worker\s+)?(?:visa\s+)?sponsorship\b(?!\s+(?:restrictions?|limits?|issues?|deals?|experience))|\bno\s+certificates?\s+of\s+sponsorship\b|\bno\s+visas?\s+sponsored\b`,
  String.raw`\bno\s+(?:ability|capacity|means|budget)\s+to\s+sponsor\b(?!\s+(?:events?|clearance|sc|dv))`,
  String.raw`\bsponsorships?\b[^.;!?]{0,25}?\b(?:does\s+not|doesn't|will\s+not|not)\s+appl(?:y|icable)\b`,
  String.raw`\bsponsorships?\b[^.;!:?]{0,40}?(?:[:=]|\s[-\u2013\u2014|])\s*(?:nil\b|no\b(?!\s+(?:problem|restrictions?|limits?))|[\u2717\u2718\u274c])`,
].join("|"), "iu");
// A label with its answer: "Visa sponsorship is available: No", "Can sponsor visas: No", "Sponsorship available for this role? \u274c"
const LABEL_NO_RE = /\bsponsor\w*\b[^.;!:=?]{0,60}(?:[:=?]|\s[-\u2013\u2014|])\s*(?:[-\u2013\u2014|]\s*)?(?:(?:no|none|not|n|nope|false|n\/a|unfortunately|x)\b(?!\s+(?:problem|restrictions?|limits?))|[\u2717\u2718\u274c])/iu;
// An offer that the same sentence takes back for this job, this level or now. "But we cannot help with housing" takes nothing back.
const TURN = String.raw`(?:\b(?:but|however|although|though|while|whilst|except|excluding|exception|unfortunately|withdrawn|ended|paused)\b|\((?=\s*(?:not|excluding|except)\b)|,(?=\s*(?:just\s+)?not\b))`;
const TAKEN_BACK_RE = new RegExp(
  String.raw`${TURN}[^.;!?]{0,120}?\b(?:this\s+(?:particular\s+|specific\s+)?(?:role|position|post|job|vacancy|one|level|scheme|programme|is|has)|not\s+(?:for\s+)?(?:this|these|yet|now|right|currently|at)|yet|right\s+now|at\s+(?:the|this)\s+(?:moment|time|level|stage)|graduates?|interns?|internships?|placements?|apprentice\w*|juniors?|trainees?|entry[- ]level|eligible|qualif(?:y|ies)|excluded|threshold|(?:can't|cannot|unable\s+to|not\s+able\s+to)(?=\W*$|\s+(?:do\s+so|for|at|on|offer\s+(?:it|this|that))\b))`
  + String.raw`|^\W*(?:although|though|while|whilst|even\s+though)\b[^.;!?]*,[^.;!?]*(?:\b(?:not|cannot|unable|below|excluded)\b|n't\b)`, "i");

const mainPart = (t: string) => t.replace(CONDITION_RE, "").replace(/\bif\s+(?:you|they|candidates|applicants)\s+(?:do\s+not|don't|will\s+not|won't)\s[^.;,]*\W*$/i, "");
const plainText = (text: string) => text.replace(/[’‘]/g, "'").replace(/\*+/g, "").replace(/\b([UE])\.([KS])\b\.?/g, "$1$2").replace(/\s+/g, " ");
const asksPermanent = (sentence: string) => {
  const t = mainPart(sentence);
  const found = CITIZEN_RE.exec(t)?.[0];
  return !!found && !CITIZEN_NOT_ASKED_RE.test(t) && !OR_VISA_RE.test(t) && (!/citizens$/i.test(found) || CITIZENS_CHOSEN_RE.test(t));
};
// "Must have the right to work in the UK", or the same as a list: citizenship, settled status or a visa.
const asksToWork = (t: string) => RTW_REQ_RE.test(t) || (CITIZEN_RE.test(t) && OR_VISA_RE.test(t) && /\b(?:must|need|require[ds]?|only|essential)\b/i.test(t));

/**
 * What one sentence says about sponsoring a visa: "no" (also when it asks for citizenship or a permanent right to
 * work), "yes", or "asks" when it is about sponsorship and gives no answer: a question, "if you need it", some roles,
 * another country. Null when it is about something else.
 */
export function sponsorAnswer(sentence: string): "no" | "yes" | "asks" | null {
  if (asksPermanent(sentence)) return "no";
  if (!/\bsponsor/i.test(sentence)) return /\bvisas? /i.test(sentence) && NO_VISA_HELP_RE.test(plainText(sentence)) ? "no" : null;
  let t = plainText(sentence).replace(EQUAL_RE, " ").replace(/^\W*you (?:do not|don't) (?:need|require) (?:any |visa )*sponsorship to apply\b/i, "sponsorship is asked");
  const visa = VISA_RE.test(t);
  if (!/\?\W*$/.test(t) && !(ABROAD_RE.test(t) && !HOME_RE.test(t)) && !NOT_ALWAYS_RE.test(t) && PLAIN_NO_RE.test(mainPart(t)) && (visa || !STUDY_RE.test(t))) return "no";
  for (const other of OTHER_SPONSORS) t = t.replace(other, " ");
  if (!/\bsponsor/i.test(t)) return null;
  // Both cost time on a long text, so they wait until they are needed.
  const asks = () => ((visa && !DUTY_RE.test(t)) || /\b(?:need|requir)\w*\b[^.;]{0,40}\bsponsorship\b|^\W*sponsorship (?:is|will|can|may|might|for this)\b/i.test(t) || VISA_YES_RE.test(t) ? "asks" : null);
  const partly = () => SOME_ROLES_RE.test(t) && !THIS_ROLE_RE.test(t);
  if (/\?\W*$/.test(t) || (ABROAD_RE.test(t) && !HOME_RE.test(t) && !RTW_COUNTRY_RE.test(t))) return asks();
  const main = mainPart(t);
  if (VISA_NO_RE.test(main) || NEEDS_IT_NO_RE.test(t)) return NOT_ALWAYS_RE.test(t) || partly() ? "asks" : "no";
  const yes = VISA_YES_RE.exec(main);
  if (yes) {
    if (LABEL_NO_RE.test(main)) return "no";
    if (TAKEN_BACK_RE.test(main.slice(yes.index)) || /^\W*(?:although|though|while|whilst|even\s+though)\b/i.test(main) && TAKEN_BACK_RE.test(main)) return "asks";
    return !visa && STUDY_RE.test(t) ? null : MAYBE_RE.test(main) || partly() ? "asks" : "yes";
  }
  return asks();
}

const LABEL_RE = /[:?]\W*$/;
/** `asking` collects the gates that only ask for the right to work: an offer elsewhere in the advert answers them. */
function detectSponsorship(u: Unit, asking?: Set<Gate>): Gate | null {
  const t = u.text;
  const turnedAway = VISA_TURNED_AWAY_RE.exec(t);
  const relevant =
    /\bvisa (?:support|assistance|applications?|transfers?)\b|\bsponsor|\bright to work|\bwork authori|\beligib\w+ to work|\bauthori[sz]ed to work|\bentitled to work|\bcitizen|\bILR\b|\bindefinite leave|\bsettled status|\bgreen card|\bpermanent residen|\b(?:permanent|indefinite) right|\bsole (?:british|uk) national/i.test(t);
  if (!relevant && !turnedAway) return null;
  if (/\bcountry of (?:your )?choice\b/i.test(t)) return null; // working abroad for a while, a benefit
  if (/^\W*(?:visa )?sponsorship\W*$/i.test(t)) return null; // the name of a topic, in a list of topics
  const answer = sponsorAnswer(t);
  // A short line without a full stop may be a heading ("Sponsorship", "Right to work in the UK"): only a clear answer counts.
  // "Visa sponsorship available:" is a label. Its answer stands on the next line, so only a no counts there.
  if (u.heading && answer !== "no" && (answer !== "yes" || LABEL_RE.test(t)) && !turnedAway) return null;
  const countryMatch = RTW_COUNTRY_RE.exec(t);
  const country = countryMatch ? normalizeCountry(countryMatch[1]) : null;
  const citizenship = asksPermanent(t);
  const future = FUTURE_RTW_RE.test(t) || (answer === "no" && FUTURE_NO_SPONSOR_RE.test(t));
  let sponsorship: "unavailable" | "available" | "unstated" = "unstated";
  if (answer === "no" || future || (answer !== "yes" && asksToWork(mainPart(t)))) sponsorship = "unavailable";
  else if (answer === "yes") sponsorship = "available";
  // Export rules turn on where you were last a citizen: that is not a demand for citizenship here. And some employers
  // do not take one kind of visa. Only the user knows whether that is them, so they are asked.
  const check = answer === "no" ? undefined : answer === null && sponsorship === "unstated" && PASSPORT_RE.test(t) ? "export"
    : (turnedAway?.[1] ?? turnedAway?.[2])?.replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(?:Or|And|An?)\b/g, (w) => w.toLowerCase());
  if (answer === null && sponsorship === "unstated" && !countryMatch && !check) return null; // a stray "citizen"-ish word with nothing to say
  // "We cannot sponsor" below a "Nice to have" heading is no wish. What is asked of the applicant there stays one.
  const refusal = answer === "no" && !citizenship && !/\b(?:without|need|requir)/i.test(t);
  const gate: Gate = {
    category: "sponsorship",
    requirement: snippet(t),
    strictness: (refusal ? PREFERRED_RE.test(t) : contextOf(u).preferred) ? "preferred" : "must",
    source: "detector",
    value: check ? { kind: "sponsorship", sponsorship: "unstated", citizenship: false, country: null, check } : { kind: "sponsorship", sponsorship, citizenship, country, ...(future ? { future } : {}) },
  };
  if (answer !== "no" && answer !== "yes" && !future && !check && (!country || country === "uk")) asking?.add(gate);
  return gate;
}

// Security clearance
const CLEARANCE_CONTEXT_RE = /\bclear(?:ance|ed|ances)\b|\bvetting\b|\bvetted\b|\bsecurity check\b|\bTS\/SCI\b|\btop secret\b/i;
const CLEARANCE_LEVELS: [RegExp, ClearanceLevel][] = [
  [/\bSC ?(?:or|\/) ?e?DV\b/, "sc"], // either will do, so the lower one
  [/\b(?:e?DV|developed vetting)\b/, "dv"],
  [/\bTS\/SCI\b|\btop[- ]secret\b/i, "us_ts"],
  [/\bSC\b|\bsecurity check(?:ed)?\b/, "sc"],
  [/\bCTC\b|\bcounter[- ]terrorist check\b/i, "ctc"],
  [/\bNPPV\s?[23]?\b/, "nppv"],
  [/\bBPSS\b|\bbaseline personnel security standard\b/i, "bpss"],
  [/\bsecret\b(?![- ]service)/i, "us_secret"],
];
const CLEARANCE_ELIGIBLE_RE =
  /\beligible\s+(?:for|to\s+(?:obtain|gain|undergo|get|hold|achieve))\b|\bwilling(?:ness)?\s+to\s+(?:undergo|obtain|go through|be)\b|\b(?:ability|able)\s+to\s+(?:obtain|gain|achieve|pass)\b|\b(?:will|may)\s+be\s+(?:required|expected|asked)\s+to\s+(?:undergo|obtain|gain|achieve|pass|complete)\b|\bmust\s+be\s+(?:able|willing|eligible)\s+to\s+(?:obtain|gain|undergo|achieve|pass)\b|\bsubject\s+to\b[^.;\n]{0,25}?\b(?:vetting|clearance|checks?)\b|\bcapable\s+of\s+(?:obtaining|gaining|achieving)\b|\bcan\s+be\s+(?:obtained|gained|sponsored)\b|\b(?:we|company)\s+(?:will|can)\s+sponsor\b/i;

function detectClearance(u: Unit): Gate | null {
  const t = u.text;
  if (!CLEARANCE_CONTEXT_RE.test(t)) return null;
  let level: ClearanceLevel | null = null;
  for (const [re, lv] of CLEARANCE_LEVELS) {
    if (re.test(t)) { level = lv; break; }
  }
  if (!level) return null;
  const mustHold = !CLEARANCE_ELIGIBLE_RE.test(t);
  const { preferred } = contextOf(u);
  return {
    category: "clearance",
    requirement: snippet(t),
    strictness: preferred ? "preferred" : "must",
    source: "detector",
    value: { kind: "clearance", level, mustHold },
  };
}

// Years of experience
const YEARS_RE =
  /\b(?:(minimum(?:\s+of)?|at\s+least|over|more\s+than|min\.?)\s+)?(\d{1,2})(\s*(?:\+|plus))?(?:\s*(?:-|–|to)\s*(\d{1,2}))?\s*(?:\+\s*)?(?:years?|yrs?)(?:['’]s?)?\s+(?:of\s+)?((?:[\w/+#.-]+\s+){0,4}?)(?:experience|exp\b|expertise|background|track record)(?:\s+(?:in|with|of|using|across)\s+([\w/+#.,& -]{2,50}?))?(?=[.;:)!?]|\s+(?:and|or|is|are|as|-|–)\b|$|\b)/i;

// The same with the experience named first: "Risk experience: 3+ years required".
const YEARS_LAST_RE =
  /\b(?:experience|expertise|background)(?: ?[:(,–-] ?| (?:of |is )?)(?:(minimum(?: of)?|at least|over|more than|min\.?) )?(\d{1,2})( ?(?:\+|plus))?(?: ?(?:-|–|to) ?(\d{1,2}))? ?(?:\+ ?)?(?:years?|yrs?)\b(?!['’]? ?(?:old|ago|contract|fixed|FTC|programme|program|placement|scheme)\b)/i;
// Who the sentence is about, for a stated maximum: "we offer up to 2 years of experience abroad" is not a condition.
const ABOUT_APPLICANT_RE = /\b(?:you|your|candidates?|applicants?|graduates?|experience)\b/i;
const OFFER_RE = /\b(?:we|us|offers?|gain|receive|programme|program|scheme)\b/i;

// "We bring more than 25 years of experience", "a manager with 10 years of experience": theirs, not yours.
const THEIR_YEARS_RE = /\b(?:we|our (?:[\w-]+ ){1,3}|the (?:company|firm|team|business) )(?:'ve| have| has|have|has|bring|brings|combine|combines|share|shares| bring| combine| share)\b(?:(?! (?:for|with|role|roles|need|you|someone|looking)\b)[^.;\n]){0,30}$|\b(?:alongside|report(?:ing)? to|led by|mentored by|learn(?:ing)? from) [^.;,\n]{0,50}\bwith (?:over |more than )?$/i;
const YEAR_WORDS: Record<string, string> = { two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10" };

function detectYears(unit: Unit): Gate | null {
  const u = { ...unit, text: unit.text.replace(/\b(two|three|four|five|six|seven|eight|nine|ten)(?=(?: or more|\+| plus)? years?\b)/gi, (w) => YEAR_WORDS[w.toLowerCase()]) };
  if (!/\d/.test(u.text) || !/years?|yrs?/i.test(u.text)) return null;
  const { must, preferred } = contextOf(u);
  const gate = (years: number, subject: string | null, max?: number): Gate => ({
    category: "years",
    requirement: snippet(unit.text),
    strictness: preferred ? "preferred" : "must",
    source: "detector",
    value: { kind: "years", years, subject: subject?.replace(/\s+/g, " ").slice(0, 60).trim() || null, ...(max ? { max } : {}) },
  });
  const text = u.text.replace(/\s+/g, " ");
  let m = YEARS_RE.exec(text);
  let subject = m ? (m[6] || "").trim() || (m[5] || "").trim() : "";
  if (!m) {
    m = YEARS_LAST_RE.exec(text);
    if (!m) return null;
    const lead = text.slice(0, m.index).trim();
    subject = lead.length <= 60 && !/[.;:]/.test(lead) ? lead : "";
  }
  const years = parseInt(m[2], 10);
  if (!Number.isFinite(years) || years > 40) return null;
  const at = m.index + m[0].search(/\d/);
  const before = text.slice(0, at);
  if (THEIR_YEARS_RE.test(before.slice(-120)) || employersYears(text)) return null;
  // "Between 3 and 5 years": the first number is the least.
  const low = /\bbetween ([1-9]\d?) and $/i.exec(before.slice(-20));
  if (low) return must || preferred ? gate(parseInt(low[1], 10), subject) : null;
  const top = m[4] ? parseInt(m[4], 10) : null;
  // A number is never a minimum when the words around it make it the most they take.
  const limit = yearsLimit(before, text.slice(at).replace(/^.{0,30}?(?:years?|yrs?)\b/i, ""), !!m[3]);
  if (limit === "most" || (years === 0 && top)) {
    if (!must && !preferred && (!ABOUT_APPLICANT_RE.test(text) || OFFER_RE.test(text))) return null;
    return gate(pairedMinimum(before) ?? 0, subject.replace(/^or (?:less|fewer|below)(?: of)?\b/i, ""), top ?? years);
  }
  if (years <= 0) return null;
  const explicitFloor = !!(m[1] || m[3]) || limit === "least";
  if (!must && !preferred && !explicitFloor) return null; // "we've been going 10 years" and similar prose
  return gate(years, subject);
}

// Location / on-site
const ONSITE_RE = /\b(?:(?:fully|100%|full[- ]time|entirely)\s+)?(?:on[- ]?site|in[- ]?office|office[- ]based|in\s+the\s+office|from\s+(?:our|the)\s+office)\b/i;
const HYBRID_RE = /\bhybrid\b/i;
const HYBRID_DAYS_RE = /\b(\d|one|two|three|four|five)\s*(?:-\s*\d\s*)?days?\s*(?:a|per|each|\/)\s*week\b|\b(\d|one|two|three|four|five)\s+days?\s+(?:in|on)\s+(?:the\s+)?(?:office|site)\b/i;
const REMOTE_RE = /\b(?:fully\s+|100%\s+)?remote\b/i;
const PLACE_RE =
  /\b(?:based|located|commutable|commuting distance|within (?:easy )?reach|reside|residing|live|living|relocate|relocation|office|offices|HQ|headquarters|site)\b[^.;\n]{0,30}?\b(?:in|to|of|near|around|from|at)\s+(?:the\s+)?((?:[A-Z][\w'-]+)(?:\s+(?:[A-Z][\w'-]+|of|the|upon|on|and))*)/;
const PLACE_BASED_RE = /\b((?:[A-Z][\w'-]+)(?:\s+[A-Z][\w'-]+)?)[- ]based\b/;
const PLACE_OFFICE_RE = /\b(?:our\s+)?((?:[A-Z][\w'-]+)(?:\s+[A-Z][\w'-]+)?)\s+(?:office|offices|HQ|headquarters|hub|campus)\b/;
// "Support Hub, Liverpool - Permanent": a workplace named by its city with no
// on-site/hybrid word anywhere. Checked before the other place patterns so the
// city wins over the word before "Hub".
const PLACE_HUB_RE = /\b(?:[Hh]ub|[Oo]ffices?|HQ|[Hh]eadquarters|[Ss]tudio|[Cc]ampus),\s+((?:[A-Z][\w'-]+)(?:\s+[A-Z][\w'-]+)?)\b/;
const COUNTRY_ONLY_RE = /\b(uk|united kingdom|us|usa|united states|eu|europe|ireland|canada|australia|germany|netherlands|india|singapore)[- ]?(?:only|based|residents?|residing)\b/i;
const RELOCATION_RE = /\brelocat(?:e|ion|ing)\b/i;
const COMMUTE_RE = /\bcommut(?:e|ing|able)\b/i;
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
const NOT_A_PLACE_RE = /^(?:Our|The|A|An|This|You|We|Hybrid|Remote|Office|Monday|Tuesday|Wednesday|Thursday|Friday|Team|Role|Company|Home|Site|Central|Head)$/i;

function placeFrom(t: string): string | null {
  const m = PLACE_HUB_RE.exec(t) || PLACE_RE.exec(t) || PLACE_BASED_RE.exec(t) || PLACE_OFFICE_RE.exec(t);
  if (m) {
    const p = m[1].replace(/\s+(?:of|the|upon|on|and)$/i, "").trim();
    if (p.length >= 2 && p.length <= 40 && !NOT_A_PLACE_RE.test(p)) return p;
  }
  const c = COUNTRY_ONLY_RE.exec(t);
  return c ? c[1] : null;
}

// "Lunch and snacks in the office", "On site gym": something they offer there, not where you work.
const OFFICE_PERK_RE = /\b(?:gym|bar|lunch(?:es)?|snacks?|drinks|breakfast|barista|canteen|caf[eé]|activities|perks|parking|massages?)\b/i;
const WORK_PLACE_RE = /\b(?:work(?:ing)?|role|based|days?|must|required|requires?|expect\w*|hybrid|remote|commut\w*|relocat\w*)\b/i;

function detectLocation(u: Unit): Gate | null {
  const t = u.text;
  // Every location gate names one of these. Most lines name none, and the place patterns are slow.
  if (!/hybrid|remote|relocat|commut|site|office|hub|hq|headquarters|studio|campus/i.test(t)) return null;
  const onsite = ONSITE_RE.test(t);
  if (onsite && (/\b(?:meal voucher|(?:paid|free) lunch)/i.test(t) || (OFFICE_PERK_RE.test(t) && !WORK_PLACE_RE.test(t)))) return null;
  const hybrid = HYBRID_RE.test(t);
  const remote = REMOTE_RE.test(t);
  const relocation = RELOCATION_RE.test(t);
  const place = placeFrom(t);
  // "commute to our Bristol office three days per week" is a location gate
  // without the words on-site or hybrid.
  const commute = COMMUTE_RE.test(t) && place !== null;
  // "Support Hub, Liverpool - Permanent": a workplace with a city and no
  // working-mode word. Kept as mode "unstated" so it can never fail hard.
  const hub = !onsite && !hybrid && !remote && place !== null && PLACE_HUB_RE.test(t);
  const countryOnly =
    COUNTRY_ONLY_RE.test(t) || (place !== null && isCountry(place) && /\bmust\b|\bonly\b|\brequired\b|\bbased\b/i.test(t));
  if (!onsite && !hybrid && !commute && !relocation && !hub && !(remote && countryOnly)) return null;
  let daysInOffice: number | null = null;
  const d = HYBRID_DAYS_RE.exec(t);
  if (d) {
    const raw = (d[1] || d[2] || "").toLowerCase();
    daysInOffice = NUMBER_WORDS[raw] ?? (parseInt(raw, 10) || null);
  }
  let mode: "onsite" | "hybrid" | "remote" | "unstated" = "unstated";
  if (hybrid || (commute && daysInOffice !== null && daysInOffice < 5)) mode = "hybrid";
  else if (onsite || commute) mode = "onsite";
  else if (remote) mode = "remote";
  let reloc: "required" | "assisted" | "none" = "none";
  if (relocation) reloc = /\b(?:assist\w*|package|support\w*|help|allowance|paid|cover\w*)\b/i.test(t) ? "assisted" : "required";
  if (!onsite && !hybrid && reloc === "assisted" && !countryOnly) return null; // a relocation package alone is not a gate
  const { preferred } = contextOf(u);
  return {
    category: "location",
    requirement: snippet(t),
    strictness: preferred ? "preferred" : "must",
    source: "detector",
    value: { kind: "location", mode, daysInOffice, place, relocation: reloc },
  };
}

// Degree
// "Every single qualification" and "CIPD Level 3 or equivalent qualification" are not about a degree.
const DEGREE_ANCHOR_RE = /\bdegree\b|\b(?:academic|university|higher education|graduate|level [67]) qualification\b|\bbsc\b|\bmsc\b|\bmeng\b|\bbeng\b|\bphd\b|\bph\.d\b|\bmba\b|\bbachelor|\bmaster['’]?s\b|\bdoctorate\b|(?<!\bfrom )\bgraduate\b/i;
// Lowest first: a sentence that names several levels asks for the lowest
// ("enrolled on a Masters or PhD course" was read as "Requires a PhD" on the
// owner's Mercedes-AMG placement). A bare "degree" is a bachelor's.
const DEGREE_LEVELS: [RegExp, DegreeLevel][] = [
  [/\b(?:bachelor['’]?s?|bsc|b\.?sc|beng|b\.?eng|ba\b|undergraduate)\b/i, "bachelors"],
  [/\bB\.S\.?|\bBS\b(?=\s*(?:\/|,|or\b|and\b|in\b|degree\b|[(]))/, "bachelors"],
  [/\bM\.S\.?|\bMS\b(?=\s*(?:\/|,|or\b|and\b|in\b|degree\b|[(]))/, "masters"],
  [/\b(?:master['’]?s?|msc|m\.?sc|meng|mba|ma\b|postgraduate|advanced degree)\b/i, "masters"],
  [/\b(?:phd|ph\.d|doctorate|doctoral)\b/i, "phd"],
];
// A bracketed note that is conditional ("(*please note that if you will be
// enrolled on a Masters or PhD course you will need to evidence enrolment)")
// states no requirement of its own.
const CONDITIONAL_NOTE_RE = /\([^()]*\b(?:if\s+you|please\s+note)\b[^)]*\)?/gi;
const DEGREE_CLASS_RE = /\b(2[:.]1|upper[- ]second|2[:.]2|lower[- ]second|first[- ]class|1st[- ]class|a first)\b/i;
// "No degree required" asks for none.
const NO_DEGREE_RE = /\b(?:no|(?:don['’]t|do not|not|never) (?:need|require)(?: to have)?|regardless of|with or without)(?: (?:an?|any|formal|university|prior|specific))* degrees?\b/i;
const OR_EQUIVALENT_RE = /\bor\s+equivalent\b|\bor\s+(?:relevant|comparable|equivalent|similar)\s+(?:experience|qualification|background)|\bequivalent\s+(?:practical\s+|work\s+)?experience\b|\bor\s+experience\b|\(e\.?g\.?,? [^()]{0,40}\bdegree\b/i; // a degree given as one example

function detectDegree(u: Unit): Gate | null {
  // "A high degree of accuracy" and "360 degree feedback" are not about study.
  const t = u.text.replace(CONDITIONAL_NOTE_RE, " ")
    .replace(/\b(?:high|higher|good|great|strong|certain|large|reasonable|some|any|exceptional) degree of (?!(?:an? )?(?:\d|first|science|arts|engineering|law)\b)|\bdegree of (?:accuracy|flexibility|freedom|independence|autonomy|detail|care|confidence|responsibility|professionalism|initiative|discretion|skill|risk|self)|\b(?:90|180|360)[- ]?degrees?\b/gi, " ");
  if (!DEGREE_ANCHOR_RE.test(t) || NO_DEGREE_RE.test(t)) return null;
  const { must, preferred } = contextOf(u);
  if (!must && !preferred) return null; // "our graduate scheme" and similar prose
  let level: DegreeLevel | "unstated" = DEGREE_LEVELS.find(([re]) => re.test(t))?.[1] ?? "unstated";
  if (level === "unstated" && /\bdegree\b/i.test(t)) level = "bachelors";
  const cm = DEGREE_CLASS_RE.exec(t);
  let classification: DegreeClass | null = null;
  if (cm) {
    const c = cm[1].toLowerCase();
    classification = /2[:.]1|upper/.test(c) ? "2:1" : /2[:.]2|lower/.test(c) ? "2:2" : "first";
  }
  return {
    category: "degree",
    requirement: snippet(u.text),
    strictness: preferred ? "preferred" : "must",
    source: "detector",
    value: { kind: "degree", level, classification, orEquivalent: OR_EQUIVALENT_RE.test(t) },
  };
}

// Graduation window. A new-grad posting screens on WHEN the degree was
// completed ("graduated within the last year"), which a degree-level check
// never sees: the owner's Deliveroo application passed "degree" with a 2023
// BSc and a 2027 MSc and nothing said the window was missed.
const GRAD_NUMBER_WORDS: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, twelve: 12, eighteen: 18 };
const GRAD_WINDOW_RE =
  /\bgraduat\w*\s+(?:with)?in\s+the\s+(?:last|past|previous)\s+(\d{1,2}|one|two|three|four|five|six|twelve|eighteen)?\s*(years?|months?)\b/i;
const GRAD_WINDOW2_RE = /\b(?:with)?in\s+(\d{1,2}|one|two|three|twelve|eighteen)\s+(years?|months?)\s+of\s+(?:your\s+)?graduat/i;
// Graduation years. "graduated in 2025, 2026, or 2027" is all three years (the
// first version read two and failed a 2027 graduate on Revolut's programme);
// "between 2024 and 2026" is a range. "Graduate Programme 2027" is the
// programme's intake, "graduated by September 2026" a deadline and "2024
// onwards" open-ended: none of them is read as a list of years.
const GRAD_MONTH = String.raw`(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+|(?:summer|autumn|spring|winter|fall)\s+(?:of\s+)?)?`;
const GRAD_YEAR_LIST = String.raw`${GRAD_MONTH}(?:19|20)\d{2}(?:\s*(?:,\s*(?:or|and)|,|or|and|\/|–|-|to)\s*${GRAD_MONTH}(?:19|20)\d{2})*`;
const GRAD_YEARS_AFTER_RE = new RegExp(
  String.raw`\b(?:graduat(?:ed|ing|ion)|graduates?\s+(?:of|from|in|between)|class\s+of)\b([^.;()\n\d]{0,30}?)(${GRAD_YEAR_LIST})(\s*(?:onwards?|or\s+(?:later|after|earlier|before)|and\s+(?:later|after|earlier|before)|\+))?`,
  "gi"
);
const GRAD_YEARS_BEFORE_RE = new RegExp(
  String.raw`(${GRAD_YEAR_LIST})\s+(?:graduates\b|graduate\b(?!\s+(?:programme|program|scheme|intake|role|position|job|opportunit|recruit|cohort|level|salary|software|engineer|developer|analyst|trainee|academy|talent)))`,
  "i"
);
const GRAD_OPEN_GAP_RE = /\b(?:by|before|until|no\s+later\s+than|prior\s+to|since|after)\b/i;

function yearsIn(list: string, ranged: boolean): number[] {
  const years = [...list.matchAll(/\b((?:19|20)\d{2})\b/g)].map((m) => Number(m[1]));
  if (years.length === 2 && ranged && years[1] > years[0] && years[1] - years[0] <= 4)
    return Array.from({ length: years[1] - years[0] + 1 }, (_, i) => years[0] + i);
  return [...new Set(years)].sort((x, y) => x - y);
}

function graduationYears(t: string): number[] {
  if (!/(?:19|20)\d\d/.test(t)) return [];
  for (const m of t.matchAll(GRAD_YEARS_AFTER_RE)) {
    // A deadline or an open end says nothing a year list could compare.
    if (GRAD_OPEN_GAP_RE.test(m[1]) || m[3]) continue;
    return yearsIn(m[2], /\bbetween\b/i.test(m[0]) || /\d\s*(?:–|-|to)\s*\D{0,12}(?:19|20)\d/i.test(m[2]));
  }
  const b = GRAD_YEARS_BEFORE_RE.exec(t);
  return b ? yearsIn(b[1], /\d\s*(?:–|-|to)\s*\D{0,12}(?:19|20)\d/i.test(b[1])) : [];
}
const RECENT_GRAD_RE = /\brecent(?:ly)?\s+graduat\w*|\bnew\s+grad(?:uate)?s?\b/i;
const FINAL_YEAR_RE =
  /\bfinal[- ]year\s+(?:students?|undergraduates?|university\s+students?)|\bstudents?\s+in\s+(?:their\s+)?final\s+year\b|\bgraduating\s+(?:this|next)\s+year\b/i;

function detectGraduation(u: Unit): Gate | null {
  const t = u.text;
  let withinMonths: number | null = null;
  const w = GRAD_WINDOW_RE.exec(t) || GRAD_WINDOW2_RE.exec(t);
  if (w) {
    const n = w[1] ? (/^\d+$/.test(w[1]) ? parseInt(w[1], 10) : GRAD_NUMBER_WORDS[w[1].toLowerCase()] ?? 1) : 1;
    withinMonths = /month/i.test(w[2]) ? n : n * 12;
  }
  const years = graduationYears(t);
  const finalYearOk = FINAL_YEAR_RE.test(t);
  const recent = RECENT_GRAD_RE.test(t);
  if (withinMonths === null && years.length === 0 && !finalYearOk && !recent) return null;
  const { must, preferred } = contextOf(u);
  // "Our new grads love it here" is prose; a stated window or year never is.
  if (withinMonths === null && years.length === 0 && !must && !preferred) return null;
  return {
    category: "graduation",
    requirement: snippet(t),
    strictness: preferred ? "preferred" : "must",
    source: "detector",
    value: { kind: "graduation", withinMonths, years, finalYearOk, recent },
  };
}

// Licences / certifications that must already be held
const LICENCE_RE =
  /\b(?:hold(?:s|ing|er)?|valid|current|full|clean|possess(?:es|ing)?|have|has|with)\b[^.;\n]{0,30}?\b((?:uk\s+)?driving\s+licen[cs]e|(?:[A-Z]{2,6}(?:[- ][A-Z]{2,6})?\s+)?certif(?:ied|ication|icate)(?:\s+in\s+[\w\s]{2,30}?)?|registered\s+manager|PMP|CISSP|CISM|CISA|CCNP|CCNA|PRINCE2|ITIL(?:\s+v?\d)?|AWS\s+certified(?:\s+[\w\s]{2,30}?)?|azure\s+certified(?:\s+[\w\s]{2,30}?)?|CSCS\s+card|NEBOSH|IOSH|DBS\s+check|enhanced\s+DBS)\b/i;
const MUST_BE_CERTIFIED_RE = /\bmust\s+be\b[^.;\n]{0,25}?\b(certified|chartered|licen[cs]ed|registered|accredited)\b/i;

function detectLicence(u: Unit, publicList = false): Gate | null {
  const t = u.text;
  const needs = requiredQualifications({ text: t, preferred: u.sectionPreferred && !MUST_RE.test(t), offer: u.offer });
  if (needs.length)
    return { category: "licence", requirement: snippet(t), strictness: "must", source: "detector", value: { kind: "licence", name: needs[0].join(" or ").slice(0, 60), needs } };
  const { must } = contextOf(u);
  const driving = publicList && !u.offer && /^(?:a )?(?:full|valid|clean) (?:uk )?driving licen[cs]e(?: for [^.!?]+)?[.]?$/i.test(t);
  if ((!must || u.heading) && !driving) return null;
  const m = LICENCE_RE.exec(t) || MUST_BE_CERTIFIED_RE.exec(t);
  // "Working towards ACCA certification" was read above and asks for nothing.
  if (!m || namesAQualification(m[0])) return null;
  const name = m[1].replace(/\s+/g, " ").trim().slice(0, 60);
  if (!name || /^certif(?:ied|icate|ication)$/i.test(name)) return null; // bare "certification" says nothing
  return {
    category: "licence",
    requirement: snippet(t),
    strictness: "must",
    source: "detector",
    value: { kind: "licence", name },
  };
}

// A human language other than English that the job needs. One the advert only hopes for is no gate.
function detectLanguage(u: Unit): Gate | null {
  if (!namesALanguage(u.text)) return null;
  const needs = requiredLanguages({ text: u.text, preferred: u.sectionPreferred && !MUST_RE.test(u.text), languageList: u.languageList, heading: u.heading });
  if (!needs.length) return null;
  return { category: "language", requirement: snippet(u.text), strictness: "must", source: "detector", value: { kind: "language", needs } };
}

// Employment type
const CONTRACT_MONTHS_RE = /\b(\d{1,2})[- ]months?\b[^.;\n]{0,25}?\b(?:contract|FTC|fixed[- ]term|assignment)\b|\b(?:contract|FTC|fixed[- ]term)\b[^.;\n]{0,15}?\b(\d{1,2})[- ]months?\b/i;
const FIXED_TERM_RE = /\bfixed[- ]term\b|\bFTC\b/;
const CONTRACT_RE = /\bcontract(?:or)?\b[^.;\n]{0,15}?\b(?:role|position|basis|opportunity|only|assignment|engagement)\b|\bday[- ]rate\b|\b(?:inside|outside)\s+IR35\b|\bfreelance\b|\bcontract\s+(?:to\s+)?(?:hire|perm)\b|\b\d{1,2}[- ]months?\s+contract\b/i;
const PERMANENT_RE = /\bpermanent\b|\bperm\b/i;
const INTERN_RE = /\binternship\b|\bintern\b|\bplacement\s+(?:year|student)\b/i;
// "A job, internship or project counts" is about the applicant's past, not this role.
const INTERN_PAST_RE = /\b(?:previous|prior|past|completed|through|via|from|such as|including)\b[^.;\n]{0,40}\bintern|\b(?:jobs?|work|roles?|employment|projects?)\s*(?:,|\/|\bor\b|\band\b)\s*(?:an?\s+)?intern|\binternships?\s*(?:,|\/|\bor\b)\s?[^.;\n]{0,60}\b(?:projects?|experience|work)\b|\bintern\s+interviews?\b/i;
const PART_TIME_RE = /\bpart[- ]time\b/i;
const IR35_RE = /\b(inside|outside)\s+IR35\b/i;

function detectEmployment(u: Unit): Gate | null {
  // A privacy notice: "your application for employment or an independent contractor role".
  const t = u.text.replace(/\bemployment\s+or\s+(?:an?\s+)?independent\s+contractor\s+(?:role|position)\b/gi, "employment");
  const isContract = CONTRACT_RE.test(t) || FIXED_TERM_RE.test(t);
  const isPerm = PERMANENT_RE.test(t);
  if (isContract && isPerm) return null; // "permanent or contract" - not a gate
  let type: EmploymentType | null = null;
  if (INTERN_RE.test(t) && !INTERN_PAST_RE.test(t)) type = "internship";
  else if (FIXED_TERM_RE.test(t)) type = "fixed_term";
  else if (isContract) type = "contract";
  else if (PART_TIME_RE.test(t)) type = "part_time";
  else if (isPerm) type = "permanent";
  if (!type) return null;
  const mm = CONTRACT_MONTHS_RE.exec(t);
  const months = mm ? parseInt(mm[1] || mm[2], 10) || null : null;
  const ir = IR35_RE.exec(t);
  const { must, preferred } = contextOf(u);
  return {
    category: "employment_type",
    requirement: snippet(t),
    strictness: must && !preferred ? "must" : "preferred",
    source: "detector",
    value: { kind: "employment_type", type, months, ir35: ir ? (ir[1].toLowerCase() as "inside" | "outside") : null },
  };
}

const DETECTORS: Record<GateCategory, (u: Unit) => Gate | null> = {
  sponsorship: detectSponsorship,
  clearance: detectClearance,
  years: detectYears,
  location: detectLocation,
  degree: detectDegree,
  graduation: detectGraduation,
  licence: detectLicence,
  language: detectLanguage,
  employment_type: detectEmployment,
};

function gateKey(g: Gate): string {
  return `${g.category}|${normalizeForMatch(g.requirement).slice(0, 60)}`;
}

export function detectGates(jd: string, options?: { publicList: true }): Gate[] {
  const out: Gate[] = [];
  const seen = new Set<string>();
  const perCategory = new Map<GateCategory, number>();
  const languages = namesALanguage(jd || "");
  const read = new Set<string>();
  // An advert that offers to sponsor has answered the lines that only ask for the right to work.
  const asking = new Set<Gate>();
  const answered = () => (out.some((g) => g.value.kind === "sponsorship" && g.value.sponsorship === "available") ? out.filter((g) => !asking.has(g)) : out);
  for (const u of toUnits(jd || "")) {
    // The same line again, in the same kind of section, says nothing new.
    const line = [u.text, u.sectionMust, u.sectionPreferred, u.languageList, u.offer, u.heading].join("|");
    if (read.has(line)) continue;
    read.add(line);
    for (const category of GATE_CATEGORIES) {
      if (category === "language" ? !languages : u.heading && category !== "licence" && category !== "sponsorship") continue;
      // A public reading reports what is stated, without inferring visa policy
      // from a right to work requirement or comparing it with a person's answers.
      const publicList = options?.publicList;
      const bareRight = publicList && u.heading && /^right to work in (?:the )?(?:UK|United Kingdom)$/i.test(u.text);
      const g = category === "sponsorship" ? detectSponsorship(bareRight ? { ...u, heading: false } : u, asking)
        : publicList && category === "licence" ? detectLicence(u, true) : DETECTORS[category](u);
      if (publicList && g?.value.kind === "sponsorship" && asking.has(g)) g.value.sponsorship = "unstated";
      if (!g) continue;
      const k = gateKey(g);
      if (seen.has(k)) continue;
      // The same category rarely needs more than a few distinct sentences.
      const n = perCategory.get(g.category) ?? 0;
      if (n >= 4) continue;
      seen.add(k);
      perCategory.set(g.category, n + 1);
      out.push(g);
      if (out.length >= MAX_GATES) return answered();
    }
  }
  return answered();
}

/** A sentence about a job or an office in another country. Its rules are not the rules here. */
export const aboutAbroad = (sentence: string) => ABROAD_RE.test(sentence) && !HOME_RE.test(sentence);

/** The same reading for a whole advert, for the public list: "silent" when it only asks for the right to work. A no wins. */
export function sponsorshipIn(jd: string): "no" | "yes" | "silent" {
  const answers = new Set(toUnits(jd).map((u) => { const says = sponsorAnswer(u.text); return says === "yes" && u.heading && LABEL_RE.test(u.text) ? null : says; }));
  return answers.has("no") ? "no" : answers.has("yes") ? "yes" : "silent";
}

// Re-parse a snippet as one category, for gates proposed by the model.
export function parseGateValue(category: GateCategory, text: string): GateValue {
  const g = DETECTORS[category]({ text, sectionMust: true, sectionPreferred: false });
  return g ? g.value : { kind: "unparsed" };
}

// Model-proposed gates (from the JD analysis call) are accepted only when the
// quoted requirement is actually in the JD; the value is re-parsed here and a
// detector gate for the same sentence wins.
export function mergeModelGates(detected: Gate[], modelGates: unknown, jd: string): Gate[] {
  const out = [...detected];
  if (!Array.isArray(modelGates)) return out;
  const seen = new Set(out.map(gateKey));
  const normJd = normalizeForMatch(jd || "");
  const offers = detected.some((g) => g.value.kind === "sponsorship" && g.value.sponsorship === "available");
  let considered = 0;
  for (const raw of modelGates) {
    if (considered >= 12) break;
    considered++;
    const m = obj(raw);
    if (typeof m.category !== "string" || !(GATE_CATEGORIES as readonly string[]).includes(m.category)) continue;
    const category = m.category as GateCategory;
    const requirement = typeof m.requirement === "string" ? snippet(m.requirement.slice(0, MAX_GATE_SNIPPET * 2)) : "";
    if (requirement.length < 8) continue;
    const norm = normalizeForMatch(requirement.replace(/…$/, ""));
    if (!norm || !normJd.includes(norm.slice(0, 120))) continue; // not verbatim -> dropped
    const gate: Gate = {
      category,
      requirement,
      strictness: m.strictness === "preferred" ? "preferred" : "must",
      source: "model",
      value: parseGateValue(category, requirement),
    };
    const k = gateKey(gate);
    if (seen.has(k)) continue;
    // detectGates took this line out because the advert offers to sponsor. The model must not bring it back.
    if (offers && category === "sponsorship" && gate.value.kind === "sponsorship" && !gate.value.check && !gate.value.future && !gate.value.citizenship && sponsorAnswer(requirement) !== "no") continue;
    // A detector gate whose sentence overlaps this one already covers it.
    const head = norm.slice(0, 40);
    if (out.some((g) => g.category === category && (normalizeForMatch(g.requirement).includes(head) || norm.includes(normalizeForMatch(g.requirement).slice(0, 40))))) continue;
    seen.add(k);
    out.push(gate);
    if (out.length >= MAX_GATES) break;
  }
  return out;
}

// ── Comparison ───────────────────────────────────────────────────────────────

const CLEARANCE_RANK: Record<string, number> = { bpss: 1, ctc: 2, nppv: 2, sc: 3, dv: 4 };
const DEGREE_RANK: Record<string, number> = { none: 0, bachelors: 1, masters: 2, phd: 3 };
const CLASS_RANK: Record<string, number> = { "2:2": 1, "2:1": 2, first: 3 };
const CLEARANCE_LABEL: Record<ClearanceLevel, string> = {
  bpss: "BPSS", ctc: "CTC", sc: "SC", dv: "DV", nppv: "NPPV", us_secret: "Secret", us_ts: "Top Secret",
};
const DEGREE_LABEL: Record<string, string> = { bachelors: "a bachelor's degree", masters: "a master's degree", phd: "a PhD", unstated: "a degree" };
const TYPE_LABEL: Record<EmploymentType, string> = {
  permanent: "a permanent", contract: "a contract", fixed_term: "a fixed-term", internship: "an internship", part_time: "a part-time",
};

function v(gate: Gate, verdict: Verdict, reason: string, wording?: string): GateVerdict {
  return wording ? { gate, verdict, reason, wording } : { gate, verdict, reason };
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function placeMatches(place: string, bases: string[]): boolean {
  const p = normalizeForMatch(place);
  return bases.some((b) => {
    const n = normalizeForMatch(b);
    return n === p || n.includes(p) || p.includes(n) || normalizeCountry(b) === normalizeCountry(place);
  });
}

// The base city named as a whole word inside the requirement sentence
// ("central London near Tottenham Court Road" for a London base). A base
// written as "Leeds, UK" counts by its first part.
function baseNamedIn(text: string, bases: string[]): string | null {
  const t = ` ${normalizeForMatch(text)} `;
  for (const b of bases) {
    const city = normalizeForMatch(b.split(",")[0]);
    if (city.length >= 3 && t.includes(` ${city} `)) return b.split(",")[0].trim();
  }
  return null;
}

function countryOk(country: string | null, countries: string[]): boolean | null {
  if (!country) return true;
  if (countries.length === 0) return null;
  return countries.some((c) => normalizeCountry(c) === normalizeCountry(country));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// "2027-01" → "Jan 2027", for verdict text and the Customize summary line.
export function monthLabel(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m) return ym;
  return `${MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
}

// cvText: the main CV, read only for the languages and qualifications it lists. Without it they stay a question.
export function compareGate(gate: Gate, e: Eligibility, now: Date = new Date(), cvText = ""): GateVerdict {
  const val = gate.value;
  const pref = gate.strictness === "preferred";
  // A preferred gate can never fail hard.
  const hard = (reason: string, wording?: string) => (pref ? v(gate, "soft", reason, wording) : v(gate, "hard", reason, wording));

  switch (val.kind) {
    case "sponsorship": {
      const s = e.rightToWork.status;
      if (val.check && s === "full") return v(gate, "pass", "You have the right to work this role asks for.");
      if (val.check === "export") return v(gate, "unknown", "Export rules stop this employer from taking people from some countries. Can they take you? The advert says which countries.");
      if (val.check) return v(gate, "unknown", `The advert does not take people on a ${val.check} visa. Do you have a different one?`);
      if (val.sponsorship === "available") return v(gate, "pass", "Sponsorship is offered for this role.");
      if (s === "unknown") return v(gate, "unknown", "Set your right-to-work status on My CV to check this.");
      if (s === "needs_sponsorship") {
        if (val.sponsorship === "unavailable")
          return hard("This role won't sponsor a visa and your profile says you need sponsorship. Applications failing this are usually rejected automatically, without the CV being read.");
        return v(gate, "soft", "The job description asks about your right to work without saying whether it sponsors.", "State plainly that you would need visa sponsorship and ask whether they can offer it.");
      }
      if (s === "time_limited") {
        // Work is allowed now without sponsorship; it ends when the visa does.
        const ends = e.rightToWork.permissionEnds ? ` (until ${monthLabel(e.rightToWork.permissionEnds)})` : "";
        if (val.citizenship)
          return hard(`This asks for permanent right to work, settled status or citizenship; your permission is time-limited${ends}. Applications failing this are usually rejected automatically, without the CV being read.`);
        if (val.future)
          return hard(`This needs the right to work now and in the future, with no sponsorship; your permission is time-limited${ends}. Applications failing this are usually rejected automatically, without the CV being read.`);
        const ok = countryOk(val.country, e.rightToWork.countries);
        if (ok === false) return v(gate, "unknown", `You've listed right to work in ${e.rightToWork.countries.join(", ")}; this role needs it in ${val.country}. Check before applying.`);
        if (val.sponsorship === "unavailable")
          return v(gate, "soft", `You can start without sponsorship${ends}, but this employer says it won't sponsor and you will need it when your permission ends.`, "State plainly that you can start without sponsorship and the month from which you would need it.");
        return v(gate, "pass", `You can work this role without sponsorship now${ends}; the form may ask when you would need it.`);
      }
      if (val.citizenship) return v(gate, "unknown", "This asks for citizenship or settled status, not just the right to work; confirm yours qualifies.");
      const ok = countryOk(val.country, e.rightToWork.countries);
      if (ok === false) return v(gate, "unknown", `You've listed right to work in ${e.rightToWork.countries.join(", ")}; this role needs it in ${val.country}. Check before applying.`);
      return v(gate, "pass", "You have the right to work this role asks for.");
    }
    case "clearance": {
      const held = e.clearance.held;
      const label = CLEARANCE_LABEL[val.level];
      if (held === "unknown") return v(gate, "unknown", "Set your clearance status on My CV to check this.");
      if (val.level === "us_secret" || val.level === "us_ts") return v(gate, "unknown", `This asks for US ${label} clearance; your profile records UK clearance only. Check it yourself.`);
      const need = CLEARANCE_RANK[val.level] ?? 0;
      const have = held === "none" ? 0 : CLEARANCE_RANK[held] ?? 0;
      if (have >= need) return v(gate, "pass", `You hold ${label} clearance or higher.`);
      if (val.mustHold)
        return hard(`Requires active ${label} clearance and you don't hold it. Clearance takes months to obtain, and applications failing this are usually rejected automatically, without the CV being read.`);
      if (e.clearance.eligible === true)
        return v(gate, "pass", `You don't hold ${label} yet, but the role only asks that you can obtain it.`, `Say you meet the residency requirement and are willing to undergo ${label} vetting.`);
      if (e.clearance.eligible === false) return hard(`The role needs you to be eligible for ${label} clearance and your profile says you aren't.`);
      return v(gate, "unknown", `The role asks that you can obtain ${label} clearance; say on My CV whether you're eligible.`);
    }
    case "years": {
      const y = e.yearsExperience;
      if (y === null) return v(gate, "unknown", "Add your years of experience on My CV to check this.");
      const need = val.years;
      if (val.max) {
        // The advert is for people early in their career. Some employers bend this, so it is never a stop.
        if (y > val.max) return v(gate, "unknown", `The advert asks for no more than ${val.max} years; you have ${y}. Check that this job suits you.`);
        if (y >= need) return v(gate, "pass", `Asks for no more than ${val.max} years; you have ${y}.`);
      }
      const subj = val.subject ? ` (${val.subject})` : "";
      if (y >= need) return v(gate, "pass", `Asks for ${need}+ years${subj}; you have ${y}.`);
      const shortfall = need - y;
      if (pref || shortfall <= YEARS_SOFT_SHORTFALL)
        return v(gate, "soft", `Asks for ${need}+ years${subj}; you have ${y}. Close enough to argue.`, `Lead with the depth of what you did in those ${y} years rather than the count; don't round up.`);
      return hard(`Asks for ${need}+ years${subj}; you have ${y}. A years question on the form is answered with a number, and yours falls short.`);
    }
    case "location": {
      const loc = e.location;
      const place = val.place;
      if (val.mode === "remote") {
        if (!place) return v(gate, "pass", "Remote role.");
        const ok = countryOk(place, loc.base.length ? loc.base : e.rightToWork.countries);
        if (ok === true || placeMatches(place, loc.base)) return v(gate, "pass", `Remote within ${place}, where you're based.`);
        if (ok === null) return v(gate, "unknown", `Remote but restricted to ${place}; add your base location on My CV to check.`);
        return v(gate, "unknown", `Remote but restricted to ${place}; your profile lists elsewhere. Check before applying.`);
      }
      if (val.relocation === "required" && val.mode === "unstated") {
        if (loc.relocateOk === true) return v(gate, "pass", "Relocation required and you're open to it.");
        if (loc.relocateOk === false) return v(gate, "soft", "Relocation is required and you've said you won't relocate.", "Only apply if you'd genuinely consider moving; say so plainly.");
        return v(gate, "unknown", "Relocation is required; say on My CV whether you'd relocate.");
      }
      const modeLabel =
        val.mode === "hybrid" ? `hybrid${val.daysInOffice ? ` (${val.daysInOffice} days in the office)` : ""}` : val.mode === "onsite" ? "on-site" : "located";
      if (place) {
        if (loc.base.length === 0) return v(gate, "unknown", `${cap(modeLabel)} in ${place}; add your base location on My CV to check the commute.`);
        // "central London near Tottenham Court Road": the place parsed is a
        // street, but the sentence names your base city — that is a pass.
        const base = placeMatches(place, loc.base) ? place : baseNamedIn(gate.requirement, loc.base);
        if (base) return v(gate, "pass", `${cap(modeLabel)} in ${base}, where you're based.`);
        if (loc.relocateOk === true) return v(gate, "soft", `${cap(modeLabel)} in ${place}; you're based in ${loc.base.join(", ")}.`, `Say you're willing to relocate to ${place}, and when.`);
        if (loc.relocateOk === false) {
          if (val.mode === "onsite") return hard(`On-site in ${place}; you're based in ${loc.base.join(", ")} and not relocating.`);
          return v(gate, "soft", `${cap(modeLabel)} in ${place}; you're based in ${loc.base.join(", ")} and not relocating. Office days are sometimes negotiable.`, "Ask how fixed the office days are before you commit.");
        }
        return v(gate, "unknown", `${cap(modeLabel)} in ${place}; say on My CV whether you'd relocate.`);
      }
      const ok = val.mode === "hybrid" ? loc.hybridOk ?? loc.onsiteOk : loc.onsiteOk;
      if (ok === true) return v(gate, "pass", `${cap(modeLabel)} role and you're fine with that.`);
      if (ok === false) return v(gate, "soft", `${cap(modeLabel)} role; you've said you'd rather not.`, "Decide whether you'd actually do the office days before applying.");
      return v(gate, "unknown", `${cap(modeLabel)} role; say on My CV whether that works for you.`);
    }
    case "degree": {
      const d = e.degree;
      if (d.level === "unknown") return v(gate, "unknown", "Add your highest degree on My CV to check this.");
      const need = val.level === "unstated" ? 1 : DEGREE_RANK[val.level];
      const have = DEGREE_RANK[d.level] ?? 0;
      const label = DEGREE_LABEL[val.level];
      if (have < need) {
        if (val.orEquivalent) return v(gate, "soft", `Asks for ${label} or equivalent experience; you don't hold the degree.`, "Point to the equivalent experience the job description allows, specifically.");
        return hard(`Requires ${label}; your profile says you don't hold one.`);
      }
      if (val.classification) {
        if (d.classification === "unknown") return v(gate, "unknown", `Asks for a ${val.classification}; add your degree classification on My CV.`);
        if (d.classification === "other") return v(gate, "unknown", `Asks for a ${val.classification}; your classification isn't on the UK scale, so check how they'd treat it.`);
        if ((CLASS_RANK[d.classification] ?? 0) < (CLASS_RANK[val.classification] ?? 0))
          return hard(`Requires a ${val.classification} and your profile records a ${d.classification}. Degree class is a form question.`);
      }
      return v(gate, "pass", `You hold ${label}${val.classification ? ` at ${val.classification} or better` : ""}.`);
    }
    case "graduation": {
      const g = e.graduation;
      if (!g.completed && !g.expected) return v(gate, "unknown", "Add your graduation dates on My CV (Eligibility) to check this.");
      const monthIndex = (s: string) => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1;
      const nowIdx = now.getFullYear() * 12 + now.getMonth();
      const expectedIn = g.expected ? monthIndex(g.expected) - nowIdx : null;
      const inProgress = expectedIn !== null && expectedIn > 0;
      // A degree whose expected month has passed counts as completed then.
      const lastDone = expectedIn !== null && expectedIn <= 0 ? -expectedIn : g.completed ? nowIdx - monthIndex(g.completed) : null;
      const facts = [
        g.completed ? `your last completed degree was ${monthLabel(g.completed)}` : "",
        inProgress ? `your current degree completes ${monthLabel(g.expected!)}` : g.expected && !inProgress ? `your degree completed ${monthLabel(g.expected)}` : "",
      ]
        .filter(Boolean)
        .join("; ");
      const say = inProgress ? `State the date plainly: "I complete my degree in ${monthLabel(g.expected!)}."` : undefined;
      if (val.years.length > 0) {
        const contiguous = val.years.every((y, i) => i === 0 || y === val.years[i - 1] + 1);
        const span =
          val.years.length === 1
            ? String(val.years[0])
            : contiguous
              ? `${val.years[0]}–${val.years[val.years.length - 1]}`
              : `${val.years.slice(0, -1).join(", ")} or ${val.years[val.years.length - 1]}`;
        const doneYear = lastDone !== null ? Math.floor((nowIdx - lastDone) / 12) : null;
        const progYear = inProgress ? Number(g.expected!.slice(0, 4)) : null;
        if ((doneYear !== null && val.years.includes(doneYear)) || (progYear !== null && val.years.includes(progYear)))
          return v(gate, "pass", `Asks for ${span} graduates; ${facts}.`, say);
        return hard(`Asks for ${span} graduates; ${facts}. A graduation-year question on the form is answered with a year, and yours is outside it.`);
      }
      if (val.withinMonths !== null) {
        const span = val.withinMonths % 12 === 0 ? (val.withinMonths === 12 ? "year" : `${val.withinMonths / 12} years`) : `${val.withinMonths} months`;
        if (lastDone !== null && lastDone <= val.withinMonths) return v(gate, "pass", `Asks for graduation within the last ${span}; ${facts}.`);
        if (inProgress)
          return v(gate, "soft", `Asks for graduation within the last ${span}; ${facts}. Many graduate programmes also take students finishing their degree, but not all, and the form will ask for your date.`, say);
        return hard(`Asks for graduation within the last ${span}; ${facts}. A graduation-date question on the form is answered with a date, and yours falls outside it.`);
      }
      // "Recent graduate" / final-year students, no window stated.
      if (val.finalYearOk && inProgress && expectedIn! <= 18) return v(gate, "pass", `Open to final-year students; ${facts}.`, say);
      if ((lastDone !== null && lastDone <= 24) || (inProgress && expectedIn! <= 12)) return v(gate, "pass", `Asks for a recent graduate; ${facts}.`, say);
      return v(gate, "soft", `Asks for a recent graduate; ${facts}. "Recent" isn't defined in the job description, so check what they mean before applying.`, say);
    }
    case "licence": {
      if (val.needs) {
        // What the user listed under licences counts like a line of the CV.
        const ask = qualificationQuestion(val.needs, heldQualifications([cvText, ...e.licences].join("\n"), now.getFullYear()));
        return ask ? v(gate, "unknown", ask) : v(gate, "pass", "Your CV or your licences list the qualification this advert asks for.");
      }
      if (e.licences.length === 0) return v(gate, "unknown", `Asks that you hold ${val.name}; list your licences and certifications on My CV to check.`);
      const want = normalizeForMatch(val.name);
      const has = e.licences.some((l) => {
        const n = normalizeForMatch(l);
        return n === want || n.includes(want) || want.includes(n);
      });
      if (has) return v(gate, "pass", `You hold ${val.name}.`);
      return v(gate, "soft", `Asks that you hold ${val.name}, which isn't in your list.`, `Confirm whether you actually hold ${val.name}; if not, don't claim it.`);
    }
    case "language": {
      const ask = languageQuestion(val.needs, spokenLanguages(cvText));
      return ask
        ? v(gate, "unknown", ask)
        : v(gate, "pass", "Your CV lists the language this advert asks for. Check the level they want.");
    }
    case "employment_type": {
      if (e.employmentTypes.length === 0) return v(gate, "pass", `This is ${TYPE_LABEL[val.type]} role.`);
      if (e.employmentTypes.includes(val.type)) return v(gate, "pass", `This is ${TYPE_LABEL[val.type]} role, which you'd take.`);
      return v(gate, "soft", `This is ${TYPE_LABEL[val.type]} role${val.months ? ` (${val.months} months)` : ""}; your profile lists ${e.employmentTypes.join(", ")}.`, "Only apply if you'd genuinely accept these terms.");
    }
    default:
      return v(gate, "unknown", "Check this requirement yourself before applying.");
  }
}

export function compareGates(gates: Gate[], e: Eligibility, now: Date = new Date(), cvText = ""): GateVerdict[] {
  return gates.map((g) => compareGate(g, e, now, cvText));
}

/** The question to put to the user before anything is made or sent, when the advert needs a language
 *  or a professional qualification their CV does not show, or turns away some visas or citizens. Not a fail: only they know the answer.
 *  An advert that needs both asks both. */
export function openLanguage(verdicts: readonly GateVerdict[]): string | null {
  const ask = (open: (x: GateVerdict) => boolean) => verdicts.find((x) => x.verdict === "unknown" && open(x))?.reason;
  return [
    ask(({ gate }) => gate.value.kind === "sponsorship" && !!gate.value.check),
    ask(({ gate }) => gate.value.kind === "language"),
    ask(({ gate }) => gate.value.kind === "licence" && !!gate.value.needs && gate.strictness === "must"),
  ].filter(Boolean).join(" ") || null;
}

export type Coverage = { matched: number; total: number } | null;

// The one-line read: any hard fail is a skip; a soft fail, weak required-skill
// coverage or a thin keyword overlap is a long shot; otherwise apply. Unknown
// gates never move the read - they're listed for the user to check. The one
// exception is a language or a qualification the CV does not show: "apply" would be a guess.
export function readVerdict(verdicts: GateVerdict[], required: Coverage, top15: Coverage): { read: GateRead; reason: string } {
  const hardOnes = verdicts.filter((x) => x.verdict === "hard");
  if (hardOnes.length > 0) {
    return {
      read: "skip",
      reason: `${hardOnes.length === 1 ? "One eligibility gate" : `${hardOnes.length} eligibility gates`} you can't pass right now. Applications failing a gate are usually rejected automatically, without the CV being read.`,
    };
  }
  const reasons: string[] = [];
  const soft = verdicts.filter((x) => x.verdict === "soft").length;
  if (soft > 0) reasons.push(`${soft} eligibility ${soft === 1 ? "gate is" : "gates are"} arguable`);
  if (required && required.total > 0 && required.matched / required.total < 0.5)
    reasons.push(`your CV shows ${required.matched} of ${required.total} required skills`);
  if (top15 && top15.total > 0 && top15.matched < 10 && (!required || required.total === 0))
    reasons.push(`${top15.matched} of ${top15.total} of the role's terms are in your CV`);
  const language = openLanguage(verdicts);
  if (reasons.length > 0) return { read: "long_shot", reason: (language ? `${language} Also, ` : "") + reasons.join("; ") + ". Worth applying if you can address that head-on." };
  if (language) return { read: "long_shot", reason: `${language} Apply only if you do.` };
  const unknown = verdicts.filter((x) => x.verdict === "unknown").length;
  return {
    read: "apply",
    reason: unknown > 0 ? `No gate you'd fail; ${unknown} to check yourself below.` : "No eligibility gate you'd fail, and your CV covers the role's requirements.",
  };
}

export function jdQuality(jd: string): { chars: number; partial: boolean } {
  const chars = (jd || "").trim().length;
  return { chars, partial: chars > 0 && chars < MIN_FULL_JD_CHARS };
}

export function summarizeGates(verdicts: GateVerdict[], read: GateRead): GatesSummary {
  const count = (k: Verdict) => verdicts.filter((x) => x.verdict === k).length;
  return {
    read,
    hard: count("hard"),
    soft: count("soft"),
    unknown: count("unknown"),
    items: verdicts.slice(0, MAX_GATES).map((x) => ({ category: x.gate.category, verdict: x.verdict, requirement: x.gate.requirement })),
  };
}

export const CATEGORY_LABEL: Record<GateCategory, string> = {
  sponsorship: "Right to work",
  clearance: "Security clearance",
  years: "Years of experience",
  location: "Location",
  degree: "Degree",
  graduation: "Graduation date",
  licence: "Licence / certification",
  language: "Language",
  employment_type: "Contract type",
};

// ── The CV's own degree classifications ──────────────────────────────────────
// For Customize's consistency warning (30 Sep audit): the classes a CV text
// names — "First", "2:1", "2:2", and the master's-scale "Distinction" and
// "Merit" — against the Eligibility answer. Warn only; a CV can honestly
// carry a First and a Distinction for two degrees, so the warning fires only
// when the CV names classes and the Eligibility answer is not among them.
export type CvDegreeClass = "first" | "2:1" | "2:2" | "distinction" | "merit";
export const CLASS_LABEL: Record<CvDegreeClass | "other" | "unknown", string> = { first: "First", "2:1": "2:1", "2:2": "2:2", distinction: "Distinction", merit: "Merit", other: "Other", unknown: "Not set" };
const CV_CLASS_RE =
  /\b(?:(first[- ]class|1st[- ]class|first class honou?rs|(?:with|achieved|awarded|obtained|graduated with|received)\s+a\s+first|\(first\)|with a first)|(2[:.]1|upper[- ]second(?:[- ]class)?|second class \(upper\)|2\.i)|(2[:.]2|lower[- ]second(?:[- ]class)?|second class \(lower\)|2\.ii)|(with distinction|distinction)|(with merit|merit))\b/gi;
export function classificationsInText(text: string): CvDegreeClass[] {
  const out = new Set<CvDegreeClass>();
  for (const m of (text || "").matchAll(CV_CLASS_RE)) {
    if (m[1]) out.add("first");
    else if (m[2]) out.add("2:1");
    else if (m[3]) out.add("2:2");
    else if (m[4]) out.add("distinction");
    else if (m[5]) out.add("merit");
  }
  return [...out];
}
export function classificationDisagrees(text: string, answer: Eligibility["degree"]["classification"]): { cv: CvDegreeClass[]; answer: "first" | "2:1" | "2:2" } | null {
  if (answer !== "first" && answer !== "2:1" && answer !== "2:2") return null;
  const cv = classificationsInText(text);
  if (cv.length === 0 || cv.includes(answer)) return null;
  return { cv, answer };
}
