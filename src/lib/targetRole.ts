// The job a user wants (JH-116, 27 Dec 2026). Matching used to know a role only from
// the job titles already on the CV, so a graduate with projects and a shop job was shown
// no jobs at all. The CV gives a first guess, the user sees it before it is saved, and
// one tap changes it. Saved as preferences.targetRoles, which the job feed already reads.
//
// A guess is made only when the CV is plain about it. Anything else is null, and the user
// is asked. Years are always asked: two review rounds broke every way of counting them
// from a CV, and the saved number can reach the top line of the next one.
import { parseMasterExperience } from "./bulletIds.ts";

/** `search` finds the same kind of job in the list of all UK jobs. */
export type RoleChoice = { id: string; label: string; titles: readonly string[]; search: string };
type Rule = RoleChoice & { held: RegExp; says: RegExp; skills: RegExp };

// `titles` are what the feed compares with an advert's title. `held` is a whole job title of this
// kind, without its grade. `says` is the kind of work in the user's own words. `skills` is used only for a
// student or graduate whose CV never names a role.
const RULES: readonly Rule[] = [
  { id: "software", label: "Software engineer", titles: ["Software Engineer"], search: "software",
    held: /^(?:software|web|full[- ]?stack|back[- ]?end|front[- ]?end)(?: application)? (?:engineer|developer|programmer)$|^(?:mobile|ios|android|java|python|\.net|php|react|node(?:\.js)?) (?:developer|programmer|software engineer)$/i,
    says: /\b(?:software|web|full[- ]?stack|back[- ]?end|front[- ]?end|mobile|ios|android)\s+(?:engineer(?:ing)?|develop(?:er|ment)|programmer)\b/gi,
    skills: /\b(?:react|angular|vue|node(?:\.js)?|javascript|typescript|java|c#|\.net|django|flask|fastapi|spring|rest apis?|kotlin|swift|php)\b/gi },
  { id: "ai", label: "AI or machine learning engineer", titles: ["Machine Learning Engineer", "AI Engineer"], search: "machine learning",
    held: /^(?:machine learning|ml|ai|artificial intelligence|deep learning|nlp) (?:engineer|developer|researcher)$/i,
    says: /\b(?:machine learning|ml|ai|artificial intelligence|deep learning|nlp)\s+(?:engineer(?:ing)?|develop(?:er|ment)|research(?:er)?)\b/gi,
    skills: /\b(?:pytorch|tensorflow|keras|llms?|langchain|hugging ?face|transformers|rag|computer vision|nlp|deep learning)\b/gi },
  { id: "data-analyst", label: "Data analyst", titles: ["Data Analyst", "Business Intelligence Analyst"], search: "data analyst",
    held: /^(?:data|business intelligence|bi|reporting|insights?) analyst$/i,
    says: /\b(?:data|business intelligence|bi|reporting|insights?)\s+analy(?:st|tics)\b/gi,
    skills: /\b(?:power ?bi|tableau|looker|excel|dashboards?|statistics|data visuali[sz]ation)\b/gi },
  { id: "data-scientist", label: "Data scientist", titles: ["Data Scientist"], search: "data scientist",
    held: /^data scientist$/i,
    says: /\bdata\s+scien(?:tist|ce)\b/gi,
    skills: /\b(?:pandas|numpy|scikit-learn|jupyter|statistical model(?:l)?ing|regression|a\/b test(?:ing|s)?)\b/gi },
  { id: "data-engineer", label: "Data engineer", titles: ["Data Engineer"], search: "data engineer",
    held: /^data engineer$/i,
    says: /\bdata\s+engineer(?:ing)?\b/gi,
    skills: /\b(?:airflow|dbt|spark|kafka|snowflake|databricks|bigquery|redshift|etl)\b/gi },
  { id: "cloud", label: "Cloud or DevOps engineer", titles: ["DevOps Engineer", "Cloud Engineer", "Platform Engineer"], search: "platform",
    held: /^(?:dev ?ops|cloud|platform|site reliability) engineer$/i,
    says: /\b(?:dev ?ops|cloud|platform|site reliability)\s+engineer(?:ing)?\b/gi,
    skills: /\b(?:kubernetes|terraform|ansible|jenkins|helm|prometheus|grafana)\b/gi },
  { id: "product", label: "Product manager", titles: ["Product Manager", "Associate Product Manager"], search: "product manager",
    held: /^(?:associate )?product (?:manager|owner)$/i,
    says: /\bproduct\s+(?:manager|management|owner)\b/gi,
    skills: /\b(?:product roadmaps?|user stories|product backlogs?)\b/gi },
  { id: "marketing", label: "Marketing", titles: ["Marketing Executive", "Marketing Assistant", "Marketing Associate", "Marketing Coordinator", "Marketing Specialist", "Marketing Manager",
      "Digital Marketing Executive", "Digital Marketing Manager", "Content Marketing Executive", "Content Marketing Manager", "Social Media Executive", "Social Media Manager"], search: "marketing",
    held: /^(?:digital |content |social media |email |growth )?marketing (?:executive|assistant|manager|associate|coordinator|specialist|officer)$/i,
    says: /\bmarketing\s+(?:executive|assistant|manager|associate|coordinator|specialist|officer|graduate|roles?|jobs?|career)\b/gi,
    skills: /\b(?:seo|hubspot|copywriting|mailchimp|google ads|email marketing|social media marketing)\b/gi },
];

export const ROLE_CHOICES: readonly RoleChoice[] = RULES.map(({ id, label, titles, search }) => ({ id, label, titles, search }));
export const MAX_ROLES = 3;
const OWN = "own:";
const clean = (value: string) => value.replace(/[,;\n\r|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
const count = (text: string, re: RegExp) => new Set((text.match(re) ?? []).map((hit) => hit.toLowerCase())).size;

/** A role typed by hand, kept beside the listed ones. "" when nothing is left of it. */
export const ownRole = (typed: string): string => (clean(typed).length > 1 ? OWN + clean(typed) : "");
/** The choices, with a job typed but not yet added. */
export const withTyped = (ids: readonly string[], typed: string): string[] => {
  const id = ownRole(typed);
  return id && ids.length < MAX_ROLES && !ids.includes(id) ? [...ids, id] : [...ids];
};
export const roleLabel = (id: string): string =>
  id.startsWith(OWN) ? id.slice(OWN.length) : ROLE_CHOICES.find((role) => role.id === id)?.label ?? "";

export const roleSearch = (id: string): string =>
  id.startsWith(OWN) ? id.slice(OWN.length) : ROLE_CHOICES.find((role) => role.id === id)?.search ?? "";

/** What is saved for the feed: job titles, in the order chosen. */
export function rolesToSave(ids: readonly string[]): string[] {
  const titles = ids.slice(0, MAX_ROLES).flatMap((id) =>
    id.startsWith(OWN) ? [id.slice(OWN.length)] : ROLE_CHOICES.find((role) => role.id === id)?.titles ?? []);
  return [...new Set(titles)];
}

/** The choices behind saved titles. A title that is on no list was typed by hand. */
export function savedChoices(preferences: unknown): string[] {
  const raw = (preferences as { targetRoles?: unknown } | null | undefined)?.targetRoles;
  const titles = (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,;\n]/) : [])
    .filter((title): title is string => typeof title === "string").map(clean).filter(Boolean);
  const ids = titles.map((title) => ROLE_CHOICES.find((role) => role.titles.includes(title))?.id ?? OWN + title);
  return [...new Set(ids)].slice(0, MAX_ROLES);
}

// Grades and dates around a title, never part of it.
const GRADE = /^(?:(?:senior|junior|graduate|lead|principal|staff|mid[- ]level|entry[- ]level|trainee|jr\.?|sr\.?)\s+)+/i;
const AFTER = /\s*(?:\(.*|\b(?:I{1,3}|IV)$)/;
const titleOf = (header: string) => header.split(/\s*[|,·•@]\s*|\s+[–—-]\s+|\s+at\s+/i)[0].trim().replace(AFTER, "").replace(GRADE, "").trim();
const STUDENT = /\b(?:student|graduate|graduating|undergraduate)\b/i;
const STUDENT_JOB = /\b(?:sales assistant|shop|retail|store assistant|customer (?:service|assistant)|cashier|barista|bar(?:tender| staff)|wait(?:er|ress)|waiting staff|kitchen|crew|team member|warehouse|delivery|driver|tutor|steward|intern(?:ship)?|placement|volunteer)\b/i;
const WANTS = /(?<!\bnot |n't |n’t |\bnever |\bno longer )\b(?:looking for|seeking|aspiring|aiming (?:for|to)|hoping to|(?:want|would like) to (?:work|become|be|start))\b(.*)$/i;

// Filling software jobs is not the same as doing one.
const NOT_THE_JOB = /\b(?:recruit\w*|talent acquisition|sales)\b/i;
const lastYear = (header: string) => (/\b(?:present|now|current)\b/i.test(header) ? Infinity : Math.max(0, ...(header.match(/\b(?:19|20)\d{2}\b/g) ?? []).map(Number)));

/**
 * The role this CV points to, or null when it does not say. What they say they want comes
 * first, then the title of their latest job. Skills are read only for a student or graduate
 * whose other work is plainly a student job: for anyone else, a tool on the page says
 * little about what they do.
 */
export function guessRole(cvText: string): string | null {
  const text = cvText || "";
  const top = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(1, 12);
  const single = (matches: Rule[]) => (matches.length === 1 ? matches[0].id : null);

  // Only what follows "looking for", and not the employer it is said about.
  const wanted = top.join("\n").split(/\n|(?<=[.!?])\s+/)
    .map((line) => (NOT_THE_JOB.test(line) ? "" : WANTS.exec(line)?.[1] ?? "").split(/\s(?:at|with|within|for)\s/i)[0]).join("\n");
  const named = RULES.filter((rule) => count(wanted, rule.says));
  if (named.length) return single(named);

  const jobs = parseMasterExperience(text).map((role) => role.header);
  // A CV that starts with the oldest job does not say what they do now.
  const newestFirst = jobs.every((job) => lastYear(job) <= lastYear(jobs[0]));
  const held = jobs.length && newestFirst ? RULES.filter((rule) => rule.held.test(titleOf(jobs[0]))) : [];
  if (held.length) return single(held);
  if (!STUDENT.test(top.join("\n")) || !jobs.every((job) => STUDENT_JOB.test(job))) return null;

  const ranked = RULES.map((rule) => ({ id: rule.id, score: 3 * Math.min(1, count(top.join("\n"), rule.says)) + Math.min(6, count(text, rule.skills)) }))
    .sort((a, b) => b.score - a.score);
  return ranked[0].score >= 3 && ranked[0].score > ranked[1].score ? ranked[0].id : null;
}
