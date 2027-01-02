import { feedEvidence } from "./feedEvidence.ts";
import { skipLabel } from "../todayView.ts";
import { fitPerson, runFitGate } from "../fitGate.ts";
import { compareGates, detectGates, openLanguage } from "../knockouts.ts";
import { classifySeniority, seniorityFit } from "../seniority.ts";
import { mayBeSameCompany } from "../companyMatch.ts";
import { normaliseJobUrl } from "./ats.ts";
import type { Posting } from "./feed.ts";
import { checkCompanyRules, type CompanyRule } from "../companyRules.ts";
import { buildTriageProfile, stretchReason, triageJd, triageLine } from "../triage/jdTriage.ts";
import { visaStretch } from "../visaSalary.ts";

const uk = /\b(UK|GB|United Kingdom|Great Britain|England|Scotland|Wales|Northern Ireland|London|Manchester|Bristol|Belfast|Cambridge|Oxford|Leeds|Glasgow|Edinburgh|Cardiff|Newcastle upon Tyne|Birmingham|Nottingham|Brighton|Sheffield|Liverpool|Reading|Bath|Southampton|Bournemouth|Aberdeen|Dundee|Coventry|Leicester|Exeter|York|Milton Keynes|Basingstoke|Guildford|Swindon|Cheltenham|Swansea|Portsmouth)\b/i;
const overseas = /\b(New York|Ontario|Canada|Massachusetts|USA|United States|Alabama|Australia|Pennsylvania|New Zealand|Connecticut|India|South Africa|East London, ZA)\b|,\s*(ON|MA|AL|PA|NY|CT|CA|US|AU|IN|VA|TX|GA|OH|MD|WA|KY|MO)\b/i;

export function ukOnly(rows: Posting[]) {
  const unique = new Map<string, Posting>();
  for (const job of rows) {
    if (uk.test(job.location) && !overseas.test(job.location))
      unique.set(normaliseJobUrl(job.url), job);
  }
  return [...unique.values()];
}

export type Past = { company: string; date_applied: string };
export function matches(job: Posting, settings: unknown, existingApps: Past[], cvText: string,
  targetRoles: readonly string[] = [], now = Date.now()) {
  return matchScore(cvText, targetRoles, settings, existingApps, now)(job) > 0;
}

export function matchScore(cvText: string, targets: readonly string[], settings: unknown, existingApps: Past[], now: number) {
  const decide = feedVerdict(cvText, targets, settings, existingApps, now);
  return (job: Posting) => decide(job).score;
}

// Soft skips ranked by the last check reached. Hard failures cannot be suggestions.
const progress = {excluded: 0, skills: 1, seniority: 2, review: 3};
function skip(reason: string, stage: keyof typeof progress = "excluded") {
  return { verdict: "Skip" as const, score: 0, progress: progress[stage], reason: reason.replace(/\s+/g, " ").trim() };
}

// The same checks as Tailor, in the same order: a job that says Apply here must not
// turn into Stretch or Skip when the user opens it there.
export function feedVerdict(cvText: string, targets: readonly string[], settings: unknown, existingApps: Past[], now: number,
  rules: readonly CompanyRule[] = [], onlyTargets = false) {
  const overlap = feedEvidence(cvText || "", targets, onlyTargets);
  const person = fitPerson(settings, cvText);
  const { eligibility } = person;
  const triageProfile = buildTriageProfile(settings, cvText);
  const today = new Date(now).toLocaleDateString("en-CA", {timeZone: "Europe/London"});
  const rows = existingApps.map(app => ({company_name: app.company, date_applied: app.date_applied, status: "applied"}));
  const blocked = new Map<string, string | undefined>();
  function companyRule(job: Posting) {
    const key = JSON.stringify([job.company, job.title]);
    if (!blocked.has(key)) blocked.set(key, checkCompanyRules({company: job.company, role: job.title, rules, rows, today})
      .find(hit => hit.level === "skip")?.phrase);
    return blocked.get(key);
  }
  const roleReason = "We couldn’t match both the role and three skills in your CV.";
  // Reading an advert for its terms is most of the work, and a job that nearly fits is asked about twice.
  const read = new Map<string, { gate?: ReturnType<typeof runFitGate>; triage?: ReturnType<typeof triageJd>; gates?: ReturnType<typeof compareGates> }>();
  const advert = (job: Posting) => {
    const jobText = job.title + "\n" + job.description;
    const key = job.company + "\n" + job.board + "\n" + jobText;
    let facts = read.get(key);
    if (!facts) read.set(key, facts = {});
    const known = facts;
    return {
      gate: () => known.gate ??= runFitGate({ jobText, ats: job.board, existingApps, person }),
      triage: () => known.triage ??= triageJd(jobText, triageProfile, job.company),
      gates: () => known.gates ??= compareGates(detectGates(jobText), eligibility, undefined, cvText),
    };
  };
  // One answer for an employer: its adverts are many, and a long tracker is read for each new name.
  const lately = [...new Set(existingApps.filter(app => Date.parse(app.date_applied) >= now - 90 * 86400000).map(app => app.company))];
  const asked = new Map<string, boolean>();
  const appliedLately = (company: string) => {
    let known = asked.get(company);
    if (known === undefined) asked.set(company, known = lately.some(name => mayBeSameCompany(name, company)));
    return known;
  };
  const screen = (job: Posting) => {
    const date = job.posted_at ?? job.first_seen_at;
    if (date && Date.parse(date) < now - 180 * 86400000) return skip("This advert is over 6 months old.");
    if (!ukOnly([job]).length) return skip("The location is outside the UK.");
    if (!overlap.hasRole(job.title)) return skip(roleReason);
    const rule = rules.length ? companyRule(job) : undefined;
    if (rule) return skip(`${rule[0].toUpperCase()}${rule.slice(1)}.`);
    return appliedLately(job.company) ? "recent" : "read";
  };
  const decide = (job: Posting, check = screen(job)) => {
    if (typeof check !== "string") return check;
    const missing = overlap.missing(job.title);
    if (missing) return skip(`The title asks for ${missing}, which your CV does not show.`, "skills");
    const score = overlap(job.title, job.description);
    if (score < 3) return skip(roleReason, "skills");
    if (check === "recent") return skip("You applied to this employer in the last 90 days.");
    const fit = seniorityFit(classifySeniority(job.description, job.title), eligibility.yearsExperience, eligibility);
    if (fit.fits === false) return skip(fit.reason.split(". ")[0] + ".", "seniority");
    const about = advert(job);
    const gate = about.gate();
    if (gate.verdict === "stretch" && openLanguage(about.gates())) return skip(openLanguage(about.gates())!, "review");
    if (gate.verdict !== "strong") return skip(skipLabel(gate.reasons[0]), gate.verdict === "stretch" ? "review" : "excluded");
    const gates = about.gates();
    const language = openLanguage(gates);
    const hard = gates.find(item => item.verdict === "hard");
    if (hard) return skip(skipLabel(hard.reason));
    // Tailor calls these a stretch: a contract type the user did not ask for, a year short.
    const soft = gates.find(item => item.verdict === "soft");
    const triage = about.triage();
    if (triage.verdict === "skip") return skip(triageLine(triage.hits[0]));
    // A main tool changes the explanation, never the list or its limit.
    const tool = triage.hits.find(h => h.rule === "tool_required");
    const stretch = language ?? visaStretch(job.description, job.title, job.company, eligibility.rightToWork.status) ?? soft?.reason ?? stretchReason(triage, eligibility.yearsExperience);
    if (stretch) return skip(stretch, "review");
    if (fit.fits === null && fit.level !== "unknown") return skip("Set your years of experience on My CV to check this level.", "review");
    return { verdict: "Apply" as const, score, reason: tool ? triageLine(tool) : `The role and ${score} skills match your CV.` };
  };
  // An early soft skip might have hidden a later hard failure.
  const canSuggest = (job: Posting) => {
    const about = advert(job);
    return about.gate().verdict !== "skip" && about.triage().verdict !== "skip" && !about.gates().some(item => item.verdict === "hard");
  };
  return Object.assign(decide, {screen, canSuggest});
}
