// The rules behind the public list of graduate and junior jobs (JH-130): which titles belong on it,
// which tab they go under, how a place is written, and what an advert says about sponsorship.
// Measured on 2,518 real adverts, 28 Dec 2026. When a rule is not sure, the job stays off the list or
// the answer is "silent": a job left out costs less than a wrong line about an employer.
import { ukOnly } from "./agent/feedMatch.ts";
import type { Posting } from "./agent/feed.ts";
import { classifySeniority } from "./seniority.ts";

/** The advert says it can sponsor ("yes"), it says no ("no"), or it does not say ("silent"). The same reading as a user's own checks. */
export { sponsorshipIn as whatItSays } from "./knockouts.ts";

export type Kind = "software" | "data" | "business";
export type Says = "yes" | "silent" | "no";
export type PublicJob = {
  url: string; title: string; company: string; place: string;
  /** The London day the advert went up, "2026-12-25". */
  posted: string | null;
  says: Says; kind: Kind; placement: boolean;
};

/** Count each displayed advert once, excluding the separate refusals list. */
export function publicCounts(jobs: readonly PublicJob[]) {
  const open = jobs.filter(job => job.says !== "no");
  const internships = open.filter(job => job.placement).length;
  const yes = open.filter(job => job.says === "yes").length;
  const silent = open.length - yes;
  const roles = open.length - internships;
  // The title of the page says "graduate and junior", so the numbers do not say it again.
  const total = [(roles || !internships) && `${roles} ${roles === 1 ? "job" : "jobs"}`, internships && `${internships} ${internships === 1 ? "internship" : "internships"}`]
    .filter(Boolean).join(" and ");
  const statement = !open.length ? "" : !yes
    ? silent === 1 ? "The advert does not say if it can sponsor a visa." : "No advert says it can sponsor a visa."
    : (yes === 1 ? "1 advert says it can sponsor" : `${yes} adverts say they can sponsor`) +
      (silent === 0 ? "." : silent === 1 ? ", the other does not say." : ", the others do not say.");
  return {roles, internships, yes, silent, total, statement};
}

// ── Titles ───────────────────────────────────────────────────────────────────

/** For the database, which can only look for text. The patterns below then read whole words. */
export const TITLE_WORDS = ["graduate", "new grad", "junior", "entry level", "entry-level", "trainee", "apprentice", "intern", "placement",
  "associate software", "associate data", "early career"] as const;

// "Placement" is also a part of insurance, finance and advertising. Here it must stand alone or name the student kind.
const PLACEMENT = /(?<!\b(?:private|product|debt|equity|capital|media|ad|job) )\bplacements?(?=\s*(?:$|[,:(\u2013-]|year|student|scheme|programme|program|20\d\d))/i;
const INTERN = /\b(?:interns?|internships?)\b/i;
const EARLY = /\b(?:graduates?|new grads?|junior|entry[- ]level|trainees?|apprentices?|apprenticeships?|associate (?:software|data)|early[- ]careers?)\b/i;
const SENIOR = /\b(?:senior|snr|sr|staff|principal|lead|leader|head|director|manager|chief|vp|vice president)\b/i;
const NOT_THE_JOB = [
  // People who hire graduates or look after them.
  /\brecruit(?:er|ers|ment|ing)\b|\b(?:re)?sourcers?\b|\bresourcing\b|\btalent (?:acquisition|attraction|partner|co-?ordinator|specialist|advis[eo]r|associate|consultant)\b/i,
  /\b(?:careers?|programmes?|programs?|schemes?|internships?|placements?|apprenticeships?|admissions) (?:co-?ordinator|officer|advis[eo]r|administrator|partner|specialist|consultant|coach|tutor|assessor|trainer|mentor|assistant|associate|executive)\b/i,
  /\bapprentices? (?:coach|tutor|assessor|trainer|mentor)\b|\bgraduate (?:admissions|outcomes|school)\b/i,
  // A school, a site or a savings account for children.
  /\bjunior (?:school|academy|isas?)\b|\bjunior sites?\s*(?:$|[,;)\u2013-])/i,
  // Nothing to apply for yet.
  /\bwait(?:ing)? ?list\b|\btalent (?:pool|community|network)\b|\bregister your interest\b/i,
];

export const isPlacement = (title: string) => INTERN.test(title) || PLACEMENT.test(title);
export const isEarly = (title: string) =>
  (EARLY.test(title) || isPlacement(title)) && !SENIOR.test(title) && !NOT_THE_JOB.some((pattern) => pattern.test(title));

/**
 * A junior word in the title is not the last word: the advert asks for five years or more, or its own level field
 * says mid or senior. Pay and three or four years do not count: "up to 4 years" is how real junior adverts put it.
 */
export const asksForMore = (advert: string, title: string) => classifySeniority(advert, title).signals.some(({ kind, level }) =>
  kind === "years" ? level === "senior" : (kind === "title" || kind === "label") && level !== "junior");

// Whole words, unlike roleFamily (lib/roleTitle), which finds "ios" in Studios and a developer in Business Developer.
const CODE = /\bsoftware\b|(?<!\b(?:business|property|land|sales|channel|learning|training|curriculum) )\b(?:developer|programmer)\b/i;
const DATA = /\bdata\b(?! (?:cent(?:re|er)|protection|entry|privacy))|\b(?:analytics|machine learning|deep learning|computer vision|nlp|ml|ai|quant\w*|statistic\w*)\b/i;
const SYSTEMS = /\b(?:web|front[- ]?end|back[- ]?end|full[- ]?stack|mobile|ios|android|cloud|platform|site reliability|infrastructure|security|qa|test|embedded|firmware|forward deployed)\b[^,(|]*\bengineer(?:ing)?\b|\b(?:dev ?ops|cyber ?security|qa)\b/i;

export const kindOf = (title: string): Kind =>
  CODE.test(title) ? "software" : DATA.test(title) ? "data" : SYSTEMS.test(title) ? "software" : "business";

// ── Places ───────────────────────────────────────────────────────────────────

// The page is about the UK, so the country says nothing more. "Office Based - London, UK" is London.
const COUNTRY = /^(?:uk\d*|u\.k\.|gb|united kingdom|great britain|england|scotland|wales|northern ireland|(?:office|home)[- ]based)$/i;
const NATION = /\b(?:england|scotland|wales|northern ireland)\b/i;
const inUk = (location: string) => ukOnly([{ location, url: location } as Posting]).length > 0;

/** The places an advert names, UK ones first: an advert for ten cities still shows the one that matters here. */
export function placesIn(location: string, company: string): string[] {
  const parts = location.replace(/\((?:uk|gb|united kingdom)\)/gi, "").split(/[;,/|]|\s[\u2013-]\s/)
    .map((part) => part.trim().replace(/[\s-]+(?:uk|united kingdom)$/i, "")).filter((part) => part && !COUNTRY.test(part) && part.toLowerCase() !== company.toLowerCase());
  if (!parts.length) return [NATION.exec(location)?.[0] ?? "UK"];
  return [...new Set([...parts.filter(inUk), ...parts])];
}
