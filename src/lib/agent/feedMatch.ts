import { feedEvidence } from "./feedEvidence.ts";
import { skipLabel } from "../todayView.ts";
import { payFloor, runFitGate } from "../fitGate.ts";
import { compareGates, detectGates, normalizeEligibility } from "../knockouts.ts";
import { classifySeniority, seniorityFit } from "../seniority.ts";
import { companyNamesMatch } from "../companyMatch.ts";
import { normaliseJobUrl } from "./ats.ts";
import type { Posting } from "./feed.ts";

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

export function feedVerdict(cvText: string, targets: readonly string[], settings: unknown, existingApps: Past[], now: number) {
  const overlap = feedEvidence(cvText || "", targets);
  const eligibility = normalizeEligibility(settings);
  const salaryFloor = payFloor(eligibility.salaryExpectation);
  const roleReason = "We couldn’t match both the role and three skills in your CV.";
  const screen = (job: Posting) => {
    const date = job.posted_at ?? job.first_seen_at;
    if (date && Date.parse(date) < now - 180 * 86400000) return skip("This advert is over 6 months old.");
    if (!ukOnly([job]).length) return skip("The location is outside the UK.");
    if (!overlap.hasRole(job.title)) return skip(roleReason);
    return existingApps.some(app => Date.parse(app.date_applied) >= now - 90 * 86400000 &&
      companyNamesMatch(app.company, job.company)) ? "recent" : "read";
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
    const jobText = job.title + "\n" + job.description;
    const gate = runFitGate({ jobText, ats: job.board, existingApps, salaryFloor });
    if (gate.verdict !== "strong") return skip(skipLabel(gate.reasons[0]).replace(/^Salary below floor$/, "The pay is below what you asked for."), gate.verdict === "stretch" ? "review" : "excluded");
    const hard = compareGates(detectGates(jobText), eligibility).find(item => item.verdict === "hard");
    if (hard) return skip(skipLabel(hard.reason));
    return { verdict: "Apply" as const, score, reason: `The role and ${score} skills match your CV.` };
  };
  // An early soft skip might have hidden a later hard failure.
  const canSuggest = (job: Posting) => {
    const jobText = job.title + "\n" + job.description;
    return runFitGate({jobText, ats: job.board, existingApps, salaryFloor}).verdict !== "skip" &&
      !compareGates(detectGates(jobText), eligibility).some(item => item.verdict === "hard");
  };
  return Object.assign(decide, {screen, canSuggest});
}
