// The job a user wants (JH-116, 27 Dec 2026). Matching used to know a role only from
// the job titles already on the CV, so a graduate with projects and a shop job was shown
// no jobs at all. The CV gives a first guess, the user sees it before it is saved, and
// one tap changes it. Saved as preferences.targetRoles, which the job feed already reads.
//
// A guess is made only when the CV is plain about it. Anything else is null, and the user
// is asked: one more tap is better than a wrong answer saved in their name. That goes
// twice for years, because the saved number can reach the top line of a CV.
import { parseMasterExperience } from "./bulletIds.ts";

/** `search` finds the same kind of job in the list of all UK jobs. */
export type RoleChoice = { id: string; label: string; titles: readonly string[]; search: string };
type Rule = RoleChoice & { held: RegExp; says: RegExp; skills: RegExp };

// `titles` are what the feed compares with an advert's title. `held` is a job title of this
// kind. `says` is the kind of work in the user's own words. `skills` is used only for a
// student or graduate whose CV never names a role.
const RULES: readonly Rule[] = [
  { id: "software", label: "Software engineer", titles: ["Software Engineer"], search: "software",
    held: /\b(?:software|web|full[- ]?stack|back[- ]?end|front[- ]?end|mobile|ios|android|java|python|\.net|php|react|node(?:\.js)?)\s+(?:application\s+)?(?:engineer|developer|programmer)\b/i,
    says: /\b(?:software|web|full[- ]?stack|back[- ]?end|front[- ]?end|mobile|ios|android)\s+(?:engineer(?:ing)?|develop(?:er|ment)|programmer)\b/gi,
    skills: /\b(?:react|angular|vue|node(?:\.js)?|javascript|typescript|java|c#|\.net|django|flask|fastapi|spring|rest apis?|kotlin|swift|php)\b/gi },
  { id: "ai", label: "AI or machine learning engineer", titles: ["Machine Learning Engineer", "AI Engineer"], search: "machine learning",
    held: /\b(?:machine learning|ml|ai|artificial intelligence|deep learning|nlp)\s+(?:engineer|developer|researcher)\b/i,
    says: /\b(?:machine learning|ml|ai|artificial intelligence|deep learning|nlp)\s+(?:engineer(?:ing)?|develop(?:er|ment)|research(?:er)?)\b/gi,
    skills: /\b(?:pytorch|tensorflow|keras|llms?|langchain|hugging ?face|transformers|rag|computer vision|nlp|deep learning)\b/gi },
  { id: "data-analyst", label: "Data analyst", titles: ["Data Analyst", "Business Intelligence Analyst"], search: "data analyst",
    held: /\b(?:data|business intelligence|bi|reporting|insights?)\s+analyst\b/i,
    says: /\b(?:data|business intelligence|bi|reporting|insights?)\s+analy(?:st|tics)\b/gi,
    skills: /\b(?:power ?bi|tableau|looker|excel|dashboards?|statistics|data visuali[sz]ation)\b/gi },
  { id: "data-scientist", label: "Data scientist", titles: ["Data Scientist"], search: "data scientist",
    held: /\bdata\s+scientist\b/i,
    says: /\bdata\s+scien(?:tist|ce)\b/gi,
    skills: /\b(?:pandas|numpy|scikit-learn|jupyter|statistical model(?:l)?ing|regression|a\/b test(?:ing|s)?)\b/gi },
  { id: "data-engineer", label: "Data engineer", titles: ["Data Engineer"], search: "data engineer",
    held: /\bdata\s+engineer\b/i,
    says: /\bdata\s+engineer(?:ing)?\b/gi,
    skills: /\b(?:airflow|dbt|spark|kafka|snowflake|databricks|bigquery|redshift|etl)\b/gi },
  { id: "cloud", label: "Cloud or DevOps engineer", titles: ["DevOps Engineer", "Cloud Engineer", "Platform Engineer"], search: "platform",
    held: /\b(?:dev ?ops|cloud|platform|site reliability)\s+engineer\b/i,
    says: /\b(?:dev ?ops|cloud|platform|site reliability)\s+engineer(?:ing)?\b/gi,
    skills: /\b(?:kubernetes|terraform|ansible|jenkins|helm|prometheus|grafana)\b/gi },
  { id: "product", label: "Product manager", titles: ["Product Manager", "Associate Product Manager"], search: "product manager",
    held: /\bproduct\s+(?:manager|owner)\b/i,
    says: /\bproduct\s+(?:manager|management|owner)\b/gi,
    skills: /\b(?:product roadmaps?|user stories|product backlogs?)\b/gi },
  { id: "marketing", label: "Marketing", titles: ["Marketing Executive"], search: "marketing",
    held: /\bmarketing\s+(?:executive|assistant|manager|associate|coordinator|specialist|officer|graduate)\b/i,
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

// Headings end a section however they are typed. The CV reader below knows them in capitals.
const WORK = /^(?:(?:work|professional|relevant|technical|commercial|industry|employment)\s+)*(?:experience|employment|history)$|^(?:work|employment|career)\s+history$/i;
const OTHER = /^(?:(?:education|qualifications?|academic|certifications?|certificates?|training|courses?|(?:technical |key |core |personal |selected |side |academic )?(?:skills|projects?|competencies)|portfolio|languages|awards|achievements|publications|references|hobbies|interests|volunteering|volunteer|summary|profile|activities|leadership|additional)(?:\s+(?:and|&)\s+\w+|\s+(?:experience|work|information|background|history))?)$/i;
function sections(cvText: string): { text: string; work: string[] } {
  const work: string[] = [];
  let inWork = false;
  const lines = cvText.split(/\r?\n/).map((raw) => {
    const name = raw.trim().replace(/^[#*\s]+|[*:\s]+$/g, "");
    if (WORK.test(name)) { inWork = true; return "EXPERIENCE"; }
    if (OTHER.test(name)) { inWork = false; return name.toUpperCase(); }
    if (inWork && raw.trim()) work.push(raw.trim());
    return raw;
  });
  return { text: lines.join("\n"), work };
}

// "Marketing" in an agency's name, or a recruiter who fills software jobs, is not the job.
const NOT_THE_JOB = /\b(?:recruit\w*|talent|sales|account\s+(?:manager|executive)|teacher|lecturer|tutor|trainer)\b/i;
const EMPLOYER = /\b(?:agency|ltd|limited|llp|plc|inc|group|company|university|college|school|consult(?:ancy|ing)|solutions|services|technologies|labs?)\b/i;
const jobTitles = (header: string) => header.split(/\s*[|,·•@]\s*|\s+[–—-]\s+|\s+at\s+/i).filter((part) => part && !EMPLOYER.test(part));
const isHeld = (header: string, rule: Rule) => !NOT_THE_JOB.test(header) && jobTitles(header).some((part) => rule.held.test(part));

const STUDENT = /\b(?:student|graduate|graduating|undergraduate|recent(?:ly)? graduat\w+)\b/i;
const WANTS = /\b(?:looking for|seeking|aspiring|aiming (?:for|to)|hoping to|(?:want|would like) to (?:work|become|be|start))\b/i;

/**
 * The role this CV points to, or null when it does not say. What they say they want comes
 * first, then their latest job. Skills are read only for a student or a graduate: for anyone
 * else, a tool on the page says little about the job they do.
 */
export function guessRole(cvText: string): string | null {
  const { text } = sections(cvText || "");
  const top = text.split("\n").filter((line) => line.trim()).slice(1, 12);
  const single = (matches: Rule[]) => (matches.length === 1 ? matches[0].id : null);

  const wanted = top.join("\n").split(/\n|(?<=[.!?])\s+/).filter((line) => WANTS.test(line)).join("\n");
  const named = RULES.filter((rule) => count(wanted, rule.says));
  if (named.length) return single(named);

  const latest = parseMasterExperience(text)[0]?.header;
  const held = latest ? RULES.filter((rule) => isHeld(latest, rule)) : [];
  if (held.length) return single(held);
  if (!STUDENT.test(top.join("\n"))) return null;

  const ranked = RULES.map((rule) => ({ id: rule.id, score: 3 * Math.min(1, count(top.join("\n"), rule.says)) + Math.min(6, count(text, rule.skills)) }))
    .sort((a, b) => b.score - a.score);
  return ranked[0].score >= 3 && ranked[0].score > ranked[1].score ? ranked[0].id : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const POINT = String.raw`(?:(\d{1,2})\/|([A-Za-z]{3,9})\.?\s+)?((?:19|20)\d{2})`;
const RANGE = new RegExp(String.raw`${POINT}\s*(?:[–—-]|to)\s*(?:${POINT}|(present))`, "i");
const monthOf = (number: string | undefined, name: string | undefined): number | null => {
  const at = number ? Number(number) - 1 : name ? MONTHS.indexOf(name.slice(0, 3).toLowerCase()) : -1;
  return at >= 0 && at < 12 ? at : null;
};
// Employers do not count these as years of experience, so neither do we.
const STUDY = /\b(?:intern(?:ship)?|placement|apprentice(?:ship)?|trainee|volunteer(?:ing)?|student|year in industry)\b/i;
// A job that could be of the chosen kind under another name: "Python Lead", "Engineering Manager".
const NEARBY = /\b(?:engineer(?:ing)?|develop(?:er|ment)|programmer|architect|devops|analyst|analytics|scientist|data|software|technical|product|marketing|digital|brand|content|it|cto)\b/i;

/**
 * Full years of work of the chosen kind, never rounded up, or null to ask. It is a number only
 * when every dated line of the work section was read. 0 is only for a student or graduate whose
 * other jobs are plainly something else.
 */
export function yearsInRole(cvText: string, ids: readonly string[], now = new Date()): number | null {
  const { text, work } = sections(cvText || "");
  const roles = parseMasterExperience(text);
  const rules = RULES.filter((rule) => ids.includes(rule.id));
  // A job typed by hand has no list of titles to look for, so its years are theirs to say.
  if (!ids.length || rules.length !== ids.length) return null;
  const student = STUDENT.test(text.split("\n").filter((line) => line.trim()).slice(0, 12).join("\n"));
  if (!work.length) return student ? 0 : null;
  const headers = roles.map((role) => role.header).join("\n");
  const unread = work.some((line) => !/^[-•*]/.test(line) && /\b(?:19|20)\d{2}\b/.test(line) && !headers.includes(line));
  if (!roles.length || unread) return null;

  const today = now.getFullYear() * 12 + now.getMonth();
  const perRole = rules.map((rule) => {
    const months = new Set<number>();
    let open = false;
    for (const { header } of roles) {
      if (STUDY.test(header)) continue;
      if (!isHeld(header, rule)) {
        open ||= NEARBY.test(header) && !NOT_THE_JOB.test(header);
        continue;
      }
      const range = RANGE.exec(header);
      const start = range && monthOf(range[1], range[2]), end = range && monthOf(range[4], range[5]);
      // "2019 - 2021" can be thirteen months or three years: that is for them to say.
      if (!range || start === null || (!range[7] && end === null)) { open = true; continue; }
      const to = Math.min(range[7] ? today : Number(range[6]) * 12 + end!, today);
      // Two jobs in the same months are counted once.
      for (let at = Number(range[3]) * 12 + start; at < to && months.size < 720; at++) months.add(at);
    }
    if (open || (!months.size && !student)) return null;
    return Math.floor(months.size / 12);
  });
  return perRole.includes(null) ? null : Math.min(...(perRole as number[]));
}
