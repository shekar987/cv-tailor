// The job a user wants (JH-116, 27 Dec 2026). Matching used to know a role only from
// the job titles already on the CV, so a graduate with projects and a shop job was shown
// no jobs at all. The CV gives a first guess, the user sees it before it is saved, and
// one tap changes it. Saved as preferences.targetRoles, which the job feed already reads.
//
// Years are counted from the CV's own dates, only in work of the chosen kind. Both are
// a starting point on the screen, never a line on a CV by themselves.
import { parseMasterExperience } from "./bulletIds.ts";

/** `search` finds the same kind of job in the list of all UK jobs. */
export type RoleChoice = { id: string; label: string; titles: readonly string[]; search: string };
type Rule = RoleChoice & { says: RegExp; skills: RegExp };

// `titles` are what the feed compares with an advert's title. `says` is the role in the
// user's own words. `skills` breaks a tie when the CV never names a role.
const RULES: readonly Rule[] = [
  { id: "software", label: "Software engineer", titles: ["Software Engineer"], search: "software",
    says: /\b(?:software|web|full[- ]?stack|back[- ]?end|front[- ]?end|mobile|ios|android)\s+(?:engineer(?:ing)?|develop(?:er|ment)|programmer)\b/gi,
    skills: /\b(?:react|angular|vue|node(?:\.js)?|javascript|typescript|java|c#|\.net|django|flask|fastapi|spring|rest apis?|html|kotlin|swift|php)\b/gi },
  { id: "ai", label: "AI or machine learning engineer", titles: ["Machine Learning Engineer", "AI Engineer"], search: "machine learning",
    says: /\b(?:machine learning|ml|ai|artificial intelligence|deep learning|nlp)\s+(?:engineer(?:ing)?|develop(?:er|ment)|research(?:er)?)\b/gi,
    skills: /\b(?:pytorch|tensorflow|keras|llms?|langchain|hugging ?face|transformers|rag|computer vision|nlp|deep learning)\b/gi },
  { id: "data-analyst", label: "Data analyst", titles: ["Data Analyst", "Business Intelligence Analyst"], search: "data analyst",
    says: /\b(?:data|business intelligence|bi|reporting|insights?)\s+analy(?:st|tics)\b/gi,
    skills: /\b(?:power ?bi|tableau|looker|excel|dashboards?|statistics|data visuali[sz]ation|google analytics)\b/gi },
  { id: "data-scientist", label: "Data scientist", titles: ["Data Scientist"], search: "data scientist",
    says: /\bdata\s+scien(?:tist|ce)\b/gi,
    skills: /\b(?:pandas|numpy|scikit-learn|jupyter|statistical model(?:l)?ing|regression|a\/b test(?:ing|s)?)\b/gi },
  { id: "data-engineer", label: "Data engineer", titles: ["Data Engineer"], search: "data engineer",
    says: /\bdata\s+engineer(?:ing)?\b/gi,
    skills: /\b(?:airflow|dbt|spark|kafka|snowflake|databricks|bigquery|redshift|etl)\b/gi },
  { id: "cloud", label: "Cloud or DevOps engineer", titles: ["DevOps Engineer", "Cloud Engineer", "Platform Engineer"], search: "platform",
    says: /\b(?:dev ?ops|cloud|platform|site reliability|infrastructure)\s+(?:engineer(?:ing)?|administrator)\b/gi,
    skills: /\b(?:kubernetes|terraform|ansible|jenkins|helm|prometheus|grafana|linux)\b/gi },
  { id: "product", label: "Product manager", titles: ["Product Manager", "Associate Product Manager"], search: "product manager",
    says: /\bproduct\s+(?:manager|management|owner)\b/gi,
    skills: /\b(?:roadmaps?|user stories|backlogs?|stakeholder management)\b/gi },
  { id: "marketing", label: "Marketing", titles: ["Marketing Executive", "Marketing Manager", "Marketing Associate"], search: "marketing",
    says: /\b(?:(?:digital|content|social media|email|growth)\s+)?marketing(?:\s+(?:executive|assistant|manager|associate|graduate|specialist))?\b/gi,
    skills: /\b(?:seo|hubspot|copywriting|mailchimp|google ads|social media)\b/gi },
];

export const ROLE_CHOICES: readonly RoleChoice[] = RULES.map(({ id, label, titles, search }) => ({ id, label, titles, search }));
export const MAX_ROLES = 3;
const OWN = "own:";
const clean = (value: string) => value.replace(/[,;\n\r|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
const count = (text: string, re: RegExp) => new Set((text.match(re) ?? []).map((hit) => hit.toLowerCase())).size;

/** A role typed by hand, kept beside the listed ones. "" when nothing is left of it. */
export const ownRole = (typed: string): string => (clean(typed).length > 2 ? OWN + clean(typed) : "");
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

const HEADING = /^\s*(?:(?:work|professional|relevant)\s+)?(?:experience|employment|work history|employment history|career history)\s*:?\s*$/im;
const WANTS = /\b(?:looking for|seeking|interested in|aspiring|aiming (?:for|to)|want(?:s|ing)? (?:a|to)|target(?:ing|\s+role)?|objective)\b/i;

/**
 * The role this CV points to, or null when it does not say. What the user says they want
 * counts most, then the titles they have held, then what is on the page.
 */
export function guessRole(cvText: string): string | null {
  const text = cvText || "";
  if (!text.trim()) return null;
  const wanted = text.split(/\r?\n|(?<=[.!?])\s+/).filter((line) => WANTS.test(line)).join("\n");
  const top = text.split(/\r?\n/).filter((line) => line.trim()).slice(1, 6).join("\n");
  const held = parseMasterExperience(text).map((role) => role.header).join("\n");
  const ranked = RULES.map((rule) => ({
    id: rule.id,
    score: (count(wanted, rule.says) ? 12 : 0) + (count(held, rule.says) ? 8 : 0) + (count(top, rule.says) ? 4 : 0) +
      Math.min(2, count(text, rule.says)) + Math.min(5, count(text, rule.skills)),
  })).sort((a, b) => b.score - a.score);
  // Skills alone need three, and a clear lead: a weak guess is worse than a question.
  const [first, second] = ranked;
  return first.score >= 3 && first.score > second.score ? first.id : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const POINT = String.raw`(?:(\d{1,2})\/|([A-Za-z]{3,9})\.?\s+)?((?:19|20)\d{2})`;
const RANGE = new RegExp(String.raw`${POINT}\s*(?:[–—-]|to)\s*(?:${POINT}|(present|now|current|today))`, "i");

const monthOf = (number: string | undefined, name: string | undefined): number | null => {
  const at = number ? Number(number) - 1 : name ? MONTHS.indexOf(name.slice(0, 3).toLowerCase()) : -1;
  return at >= 0 && at < 12 ? at : null;
};

// Employers do not count these as years of experience, so neither do we.
const STUDY = /\b(?:intern(?:ship)?|placement|apprentice(?:ship)?|trainee|volunteer|student)\b/i;

/** First month worked and the month after the last. Whatever the CV leaves open is read as the shorter time. */
function worked(range: RegExpExecArray, today: number): [number, number] {
  const start = monthOf(range[1], range[2]), end = range[7] ? null : monthOf(range[4], range[5]);
  const to = range[7] ? today : Number(range[6]) * 12 + (end ?? 0);
  // "2019 - 2021" is two years. "2024 - Present" could have begun in any month of 2024.
  const from = Number(range[3]) * 12 + (start ?? (range[7] || end !== null ? 11 : 0));
  return [from, Math.min(to, today)];
}

/**
 * Full years of work of the chosen kind, from the CV's dates, never rounded up: the number
 * can reach the top line of a CV. 0 when the CV lists other work or
 * none. Null when there is a work section we could not read, so the user is asked.
 */
export function yearsInRole(cvText: string, ids: readonly string[], now = new Date()): number | null {
  const roles = parseMasterExperience(cvText || "");
  if (!roles.length) return HEADING.test(cvText || "") ? null : 0;
  const words = ids.filter((id) => id.startsWith(OWN)).map((id) => id.slice(OWN.length).toLowerCase());
  const rules = RULES.filter((rule) => ids.includes(rule.id));
  const today = now.getFullYear() * 12 + now.getMonth();
  const months = new Set<number>();
  for (const { header } of roles) {
    // Building software is one trade: an engineer moving between these keeps the years.
    const kin = rules.some((rule) => ["software", "ai", "data-engineer", "cloud"].includes(rule.id))
      ? RULES.filter((rule) => ["software", "ai", "data-engineer", "cloud"].includes(rule.id)) : [];
    if (![...rules, ...kin].some((rule) => count(header, rule.says)) && !words.some((word) => header.toLowerCase().includes(word))) continue;
    if (STUDY.test(header)) continue;
    const range = RANGE.exec(header);
    if (!range) return null;
    const [from, to] = worked(range, today);
    // Two jobs in the same months are counted once.
    for (let at = from; at < to && months.size < 720; at++) months.add(at);
  }
  return Math.floor(months.size / 12);
}
