// Fit gate — deterministic rules only, no model calls (AA-3, 11 Dec 2026).
// Every link added to the auto-apply queue runs through here first.
//
// Verdicts:
//   strong  — nothing against this person, safe to queue immediately
//   stretch — something against them, or a question only they can answer; held for them to confirm
//   skip    — their own answers rule it out, or a stale posting, CAPTCHA ATS or 90-day duplicate
//
// Storage: verdicts are stored in apply_events with step "fit_gate" and
// data: { verdict, reasons, matched, total } — no migration needed.

import { runRules, extractCoreLanguages, splitSections, CLEARANCE_DETECT, type RulesOutput } from "./jd/rules.ts";
import type { RedFlag } from "./jd/schema.ts";
import { companyNamesMatch } from "./companyMatch.ts";
import { monthLabel, normalizeCountry, normalizeEligibility, type Eligibility } from "./knockouts.ts";
import { judgeClearance, judgeContract, judgeFixedTerm, judgeResidence, judgeSponsorship, judgeYears, residenceIn, type Judged } from "./ownRules.ts";
import { MID_MIN_YEARS, SENIOR_MIN_YEARS } from "./seniority.ts";
import { sectionsOf } from "./claims.ts";
import { languageChoice, showsLanguage, withoutLearning } from "./triage/jdTriage.ts";

// ATS systems known to present CAPTCHA that blocks automated apply.
const CAPTCHA_ATS = new Set(["workday"]);

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

export type FitGateInput = {
  /** The full job posting text. Pass "" when the text hasn't been fetched yet. */
  jobText: string;
  /** ATS identifier from detectAts() — e.g. "workday", "greenhouse", "other". */
  ats: string;
  /**
   * Recent applications for duplicate detection (last 90 days is enough).
   * date_applied is an ISO date string or ISO timestamp.
   */
  existingApps?: Array<{ company: string; date_applied: string }>;
  /** Whose job search this is: a rule counts only when it is true for them (fitPerson). */
  person: FitPerson;
};

/** What the rules need to know about one person. Made once, then used for every advert. */
export type FitPerson = {
  eligibility: Eligibility;
  /** The main CV without what they are still learning. */
  cv: string;
  /** The yearly pay they asked for. 0 when they gave none: then pay never holds a job back. */
  payFloor: number;
};
export function fitPerson(settings: unknown, cvText: string | null | undefined): FitPerson {
  const eligibility = normalizeEligibility(settings);
  return { eligibility, cv: withoutLearning(cvText ?? ""), payFloor: payFloor(eligibility.salaryExpectation) };
}

/** "£35,000", "35k" or "around 32,000 to 36,000" on Customize: the lowest yearly figure. */
export function payFloor(expectation: string | undefined): number {
  const found = [...(expectation ?? "").matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k\b)?/gi)];
  const thousands = found.some((m) => m[2]); // "£30-35k"
  const figures = found.map((m) => Number(m[1].replace(/,/g, ""))).map((n) => thousands && n < 1000 ? n * 1000 : n)
    .filter((n) => n >= 14_000 && n < 1_000_000);
  return figures.length ? Math.min(...figures) : 0;
}

export type FitGateOutput = {
  verdict: "strong" | "stretch" | "skip";
  /**
   * Up to 3 plain-English reasons for stretch or skip.
   * Always empty for strong.
   */
  reasons: string[];
  /**
   * Number of must-have requirements matched by the CV.
   * Currently always 0 — matching against the CV is deferred to the worker.
   */
  matched: number;
  /** Total must-have requirements extracted from the posting. */
  total: number;
  /** Set when only the user knows the answer, such as a language or a qualification the advert needs. Nothing is made until they say yes. */
  ask?: "language" | "qualification" | "visa" | "answer";
};

// ── One flag, one person ─────────────────────────────────────────────────────

/** From this many years a staff or principal job is no longer a step up. */
const PRINCIPAL_YEARS = 8;

function judgeSeniority(flag: RedFlag, title: string, { yearsExperience: years, earlyCareerOnly }: Eligibility): Judged {
  const above = `${title}\n${flag.phrase}`.match(/\b(?:principal|staff)\b(?!\s+nurse)/i)?.[0].toLowerCase();
  const mid = !above && /mid/i.test(flag.phrase);
  const job = `This looks like a ${above ?? (mid ? "mid-level" : "senior")} job`;
  if (earlyCareerOnly) return { level: "stretch", reason: `${job}, and you asked for early-career jobs.` };
  if (years === null) return { level: "stretch", reason: "Set your years of experience on My CV to check this level." };
  const least = mid ? MID_MIN_YEARS : SENIOR_MIN_YEARS;
  if (years < least) return { level: "stretch", reason: `${job}. These usually ask for ${least} or more years, and you have ${years}.` };
  if (above && years < PRINCIPAL_YEARS) return { level: "stretch", reason: `${job}, a step above senior.` };
  return null;
}

const FIRST_JOB = /\bnew\s+grad(?:uate)?s?\b|\bentry[\s-]level\b|\b(?:internship|intern|apprentice(?:ship)?)\b|^\s*graduate\b(?!\s+(?:recruit|talent|programme|program|scheme|careers?|admissions?))/i;
/** The other way round: a first job, or "up to 2 years", for somebody years in. They may still want it. */
function judgeTooFar({ meta, years_required }: RulesOutput, years: number | null): Judged {
  if (years === null) return null;
  const most = years_required?.min == null ? years_required?.max : null;
  if (most && years > most) return { level: "stretch", reason: `It asks for no more than ${most} ${most === 1 ? "year" : "years"}, and you have ${years}.` };
  if (years < MID_MIN_YEARS || !FIRST_JOB.test(meta.title)) return null;
  return { level: "stretch", reason: `This is a job for people starting out, and you have ${years} years of experience.` };
}

/** Named on one line outside the skills list: a course project in Java is not a claim to work in Java every day. */
function namedInPassing(lang: string, cv: string): boolean {
  const { skills, ...rest } = sectionsOf(cv);
  if (skills.some((line) => showsLanguage(lang, line))) return false;
  return new Set(Object.values(rest).flat().filter((line) => showsLanguage(lang, line))).size === 1;
}

function judgeLanguages(jobText: string, cv: string): Judged {
  const core = extractCoreLanguages(splitSections(jobText));
  const missing = core.filter(({ lang }) => !showsLanguage(lang, cv))
    .map(({ lang, line }) => ({ lang, choice: languageChoice(line, lang, cv) })).filter(({ choice }) => choice !== "held");
  if (!missing.length) {
    const besides = (lang: string) => cv.split("\n").filter((line) => !showsLanguage(lang, line)).join("\n");
    const thin = core.find(({ lang, line }) => namedInPassing(lang, cv) && languageChoice(line, lang, besides(lang)) !== "held");
    return thin ? { level: "stretch", reason: `It asks for ${thin.lang}. Your CV names it only once. Could you work in it every day?`, ask: true } : null;
  }
  const only = missing.find(({ choice }) => !choice);
  if (!cv.trim()) return { level: "stretch", reason: `It asks for ${missing[0].lang}. Have you worked with it?`, ask: true };
  if (only) return { level: "skip", reason: `It asks for ${only.lang}, which your CV does not show.` };
  return { level: "stretch", reason: `It asks for ${missing[0].lang} or something like it. Your CV does not show ${missing[0].lang}.`, ask: true };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** A set start date is no obstacle to someone who can start by then and may work for good. */
function judgeStart(phrase: string, { availability, rightToWork }: Eligibility, now: Date): Judged {
  const stretch = (reason: string): Judged => ({ level: "stretch", reason });
  const asked = `It has a set start date (${phrase.replace(/[\s:]+/g, " ").trim()}).`;
  const month = MONTHS.findIndex((m) => new RegExp(`\\b${m}`, "i").test(phrase));
  const year = phrase.match(/\d{4}/)?.[0];
  const starts = year && month >= 0 ? `${year}-${String(month + 1).padStart(2, "0")}` : null;
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  if (starts && starts < today) return stretch("The start date in the advert has passed.");
  const from = availability.status === "now" ? today : availability.status === "from" ? availability.from : null;
  if (!from) return stretch(`${asked} Can you start then?`);
  if (from > (starts ?? today)) return stretch(starts ? `It starts in ${monthLabel(starts)}, and you can start from ${monthLabel(from)}.` : `${asked} Can you start then?`);
  return rightToWork.status === "full" ? null : stretch(`${asked} Check that your right to work covers it.`);
}

const RANK = { skip: 2, stretch: 1 };
/** Every sentence that names a clearance. The one that asks most of this person decides. */
function judgeClearanceText(jobText: string, mine: Eligibility["clearance"]): Judged {
  let worst: Judged = null;
  for (const line of jobText.split(/\r?\n/)) {
    if (!CLEARANCE_DETECT.test(line)) continue;
    for (const sentence of line.split(/(?<=[.!?])\s+(?=[A-Z])/)) {
      if (!CLEARANCE_DETECT.test(sentence)) continue;
      const judged = judgeClearance(sentence, mine);
      if (judged && RANK[judged.level] > (worst ? RANK[worst.level] : 0)) worst = judged;
    }
  }
  return worst;
}

/** The right to work here. A full right to work in Ireland or the EU says nothing about the UK. */
function rightHere({ status, countries }: Eligibility["rightToWork"]) {
  return countries.length && !countries.some((country) => normalizeCountry(country) === "uk") ? "unknown" : status;
}

const WAY = "(?:degree|qualifi\\w+|apprenticeship|equivalent)";
const WAY_BEFORE = new RegExp(`\\b${WAY}\\b[^.;\\n]{0,40}\\bor\\b[^.;\\n]{0,20}$`, "i");
const WAY_AFTER = new RegExp(`^[^.;\\n]{0,80}\\bor\\s+(?:an?\\s+)?(?:relevant\\s+|similar\\s+)?${WAY}\\b`, "i");
/** "Degree qualified or at least 8 years": too few years is no stop when there is another way in. */
function anotherWay(judged: Judged, phrase: string, jobText: string): Judged {
  const at = judged?.level === "skip" ? jobText.indexOf(phrase) : -1;
  if (at < 0 || !(WAY_BEFORE.test(jobText.slice(Math.max(0, at - 90), at)) || WAY_AFTER.test(jobText.slice(at + phrase.length, at + phrase.length + 120)))) return judged;
  return { level: "stretch", reason: `${judged!.reason} It also names another way in, such as a degree. Do you have that?`, ask: true };
}

/** What a flag means for this person. The advert rules only say what the advert asks. */
function judgeFlag(flag: RedFlag, rules: RulesOutput, jobText: string, { eligibility, cv }: FitPerson): Judged {
  switch (flag.code) {
    case "CONTRACT_OR_DAY_RATE": return judgeContract(flag.phrase, eligibility.employmentTypes);
    case "FIXED_TERM": return judgeFixedTerm(eligibility.employmentTypes);
    case "SECURITY_CLEARANCE": return judgeClearanceText(jobText, eligibility.clearance);
    case "UK_RESIDENCE_5Y": return judgeResidence(eligibility.clearance, residenceIn(flag.phrase)[0]?.years);
    case "NO_SPONSORSHIP_EVER": return judgeSponsorship(flag.phrase, rightHere(eligibility.rightToWork));
    case "YEARS_3_PLUS": return anotherWay(judgeYears(flag.phrase, rules.years_required?.min ?? 3, eligibility.yearsExperience), flag.phrase, jobText);
    case "SENIORITY_MID_SENIOR": return judgeSeniority(flag, rules.meta.title, eligibility);
    case "UNDEFENDABLE_CORE_SKILL": return judgeLanguages(jobText, cv);
    case "SALARY_BELOW_FLOOR": return { level: "stretch", reason: "The pay is below what you asked for." };
    // "warn" in the schema. An advert over 30 days old is a skip here, for everybody.
    case "STALE_POSTING": return { level: "skip", reason: "This advert is over 30 days old." };
    case "FIXED_START_DATE": return judgeStart(flag.phrase, eligibility, new Date());
  }
}

export function runFitGate(input: FitGateInput): FitGateOutput {
  const { jobText, ats, existingApps = [], person } = input;

  // ── 1. CAPTCHA ATS ──────────────────────────────────────────────────────────
  // Check before any JD reading — no point fetching the text if the agent can
  // never apply here automatically.
  if (CAPTCHA_ATS.has(ats.toLowerCase())) {
    return {
      verdict: "skip",
      reasons: ["Workday uses CAPTCHA — the agent can't submit here automatically."],
      matched: 0,
      total: 0,
    };
  }

  // ── 2. No job text yet ──────────────────────────────────────────────────────
  // Queue-time gate: the text hasn't been fetched. Only the CAPTCHA check runs
  // before this point; everything else needs the posting.
  if (!jobText.trim()) {
    return { verdict: "strong", reasons: [], matched: 0, total: 0 };
  }

  // ── 3. Rule-based analysis ──────────────────────────────────────────────────
  // staleDays: 30 — the chunk spec treats "older than 30 days" as a skip, so
  // we override the default 60-day threshold to fire STALE_POSTING earlier.
  const rules = runRules(jobText, { staleDays: 30, salaryFloor: person.payFloor });

  const total = rules.must_have.length;

  // ── 4. 90-day duplicate ─────────────────────────────────────────────────────
  // Fuzzy company name match: "Ellipse" = "Ellipse Analytics Ltd".
  const extractedCompany = rules.meta.company ?? "";
  if (extractedCompany) {
    const now = Date.now();
    for (const app of existingApps) {
      const appTime = new Date(app.date_applied).getTime();
      if (Number.isNaN(appTime)) continue;
      if (now - appTime <= NINETY_DAYS_MS && companyNamesMatch(extractedCompany, app.company)) {
        return {
          verdict: "skip",
          reasons: [`Already applied to ${app.company} within the last 90 days.`],
          matched: 0,
          total,
        };
      }
    }
  }

  // ── 5. Red flags, as they stand for this person ─────────────────────────────
  const against = [...rules.red_flags.map((flag) => judgeFlag(flag, rules, jobText, person)),
    judgeTooFar(rules, person.eligibility.yearsExperience)].filter((judged) => judged !== null);
  const stops = against.filter((judged) => judged.level === "skip");
  // One tap answers every question, so they are said together and first.
  const asks = [...new Set(against.filter((judged) => judged.ask).map((judged) => judged.reason))];
  const reasons = (stops.length ? stops.map((judged) => judged.reason)
    : [asks.join(" "), ...against.filter((judged) => !judged.ask).map((judged) => judged.reason)].filter(Boolean)).slice(0, 3);
  if (stops.length > 0) return { verdict: "skip", reasons, matched: 0, total };
  if (against.length > 0) return { verdict: "stretch", reasons, matched: 0, total, ...(asks.length ? { ask: "answer" as const } : {}) };
  return { verdict: "strong", reasons: [], matched: 0, total };
}
