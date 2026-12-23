import { feedEvidence } from "./feedEvidence.ts";
import { runFitGate } from "../fitGate.ts";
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
  const overlap = feedEvidence(cvText || "", targets);
  return (job: Posting) => {
    const score = overlap(job.title, job.description);
    return score >= 3 && eligible(job, settings, existingApps, now) ? score : 0;
  };
}

function eligible(job: Posting, settings: unknown, existingApps: Past[], now: number) {
  if (!ukOnly([job]).length || (job.posted_at && Date.parse(job.posted_at) < now - 30 * 86400000)) return false;
  if (existingApps.some(app => Date.parse(app.date_applied) >= now - 90 * 86400000 &&
      companyNamesMatch(app.company, job.company))) return false;
  const eligibility = normalizeEligibility(settings);
  const fit = seniorityFit(classifySeniority(job.description, job.title), eligibility.yearsExperience, eligibility);
  if (fit.fits === false) return false;
  const jobText = job.title + "\n" + job.description;
  const gate = runFitGate({ jobText, ats: job.board, existingApps });
  if (gate.verdict !== "strong") return false;
  return !compareGates(detectGates(jobText), eligibility).some(item => item.verdict === "hard");
}
