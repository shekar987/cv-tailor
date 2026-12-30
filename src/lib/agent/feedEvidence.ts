import { canonicalize, matchAtsKeywords } from "../atsMatch.ts";
import { parseMasterExperience } from "../bulletIds.ts";
import { skillKey, skillsFromCv } from "../claims.ts";
import { extractTools } from "../jd/rules.ts";
import { coreTitle, GRADES_FIRST, oneGrade, plainTitle, roleFamily } from "../roleTitle.ts";
import { OFFICE_TITLES, ownRole, rolesToSave } from "../targetRole.ts";
import { normalizeVariants, ROLE_TYPE_LABEL } from "../variants.ts";

export function savedRoles(variants: unknown, tagline: unknown, targets: unknown): string[] {
  const saved = normalizeVariants(variants)?.variants ?? [];
  const roles = saved.flatMap(v => [v.headline, ...v.roleTypes.filter(t => t !== "other").map(t => ROLE_TYPE_LABEL[t])]);
  if (typeof tagline === "string") roles.push(tagline);
  for (const value of Array.isArray(targets) ? targets : [targets]) {
    if (typeof value === "string") roles.push(...value.split(/[,;\n]/));
  }
  return roles;
}

/** The roles to match. Once the user has said which job they want, nothing else decides. */
export function searchRoles(variants: unknown, tagline: unknown, preferences: unknown): { roles: string[]; only: boolean } {
  const targets = (preferences as { targetRoles?: unknown } | null | undefined)?.targetRoles;
  // "QA" saved before it was a choice is read as that choice: no advert is called just that.
  const chosen = savedRoles(null, null, targets).flatMap(role => rolesToSave([ownRole(role)]));
  return chosen.length ? { roles: chosen, only: true } : { roles: savedRoles(variants, tagline, null), only: false };
}

// "Software Engineer Recruiter" and "Software Engineering Manager" are other jobs.
const otherJob = /\b(?:recruit\w*|talent|sales|marketing|account|manager|teacher|lecturer|trainer)\b/i;

// Analytics splits software into subfields. A shared noun like "engineer" is never enough.
function field(raw: string) {
  const title = coreTitle(oneGrade(raw)).toLowerCase().replace(/-/g, " ").replace(GRADES_FIRST, "");
  if (/^(?:(?:registered|general|clinical|community|mental health|paediatric|practice|district|staff)\s+)*nurse\b/.test(title))
    return "nursing";
  const group = roleFamily(title);
  if (otherJob.test(title)) return title;
  if (/^(?:back ?end|front ?end|full ?stack|software|web|mobile|ios|android|ai|ml|machine learning|artificial intelligence|applications?|api|product|founding|forward deployed|(?:generative|gen|applied) ai|llm|go|golang|ruby|rust|django|angular|vue|kotlin|swift|react|python|java|javascript|typescript|\.net|c#|c\+\+)(?: software| development)? (?:engineer(?:ing)?|developer|programmer)\b/.test(title)
    || /^(?:developer|programmer|software engineering|back ?end|front ?end|full ?stack)$/.test(title))
    return "software";
  if (group === "platform" && /^(?:cloud|platform|devops|site reliability|infrastructure)(?: engineer(?:ing)?)?$/.test(title))
    return "platform";
  if (group === "data" && /^data engineer(?:ing)?$/.test(title)) return "data engineering";
  // For unclassified occupations require the actual title, never a shared "other" bucket.
  return title.length > 2 ? title : "";
}

// The titles of the kinds outside software (JH-119) are compared as they are, in one spelling, and
// apart from `field`: "Software Development Engineer in Test" is a tester's job, not "software".
const OFFICE = new Set(OFFICE_TITLES.map(plainTitle));
function office(title: string) {
  // "Associate, People Operations" is written the other way round.
  return [title, title.replace(/^([^,(|]+), *([^,(|]+)/, "$2 $1")].map(plainTitle).find(plain => OFFICE.has(plain)) ?? "";
}

// Someone who chose AI wants the jobs that build it (JH-140), so there AI is not one of the software jobs. The AI
// word may stand anywhere: "Software Engineer, Machine Learning". What is no such job, the part before the comma says.
const aiWord = /\b(?:ai|ml|genai|(?:ml|llm)ops|llms?|nlp|(?:machine|deep)[ -]learning|artificial intelligence|computer vision)\b/i;
const maker = /\b(?:engineer|developer|scientist|researcher)s?\b/i;
// "AI Engineering Internship Programme" is one too. "AI Engineering Lead" is not.
const early = /\b(?:intern(?:ship)?|placement|graduate|trainee|apprentice(?:ship)?)\b/i;
const noMaker = /\b(?:(?:electrical|electronics?|mechanical|civil|structural|hardware|(?<!neural )network|data cent(?:re|er))(?: design)? engineer(?:s|ing)?|developer (?:advocate|relations)|head of|director)\b/i;
function isAi(title: string) {
  const job = coreTitle(title);
  return aiWord.test(title) && (maker.test(title) || (/\bengineering\b/i.test(title) && early.test(title))) && !otherJob.test(job) && !noMaker.test(job) && !office(title);
}

const section = /^(?:(?:(?:work|professional|relevant) )?experience|work history|employment(?: history)?|career history|(?:personal |selected |key |side )?projects?|portfolio|(?:(?:technical|core|key|clinical) )?(?:skills|competencies|tools|technologies)|tech stack|education|qualifications|certifications?|training|summary|professional summary|profile|objective|interests|languages|awards|references|volunteering|about me)(?::\s*|$)/i;
const learning = /^(?:currently\s+)?(?:learning|studying|training in)\b|\bcurrently (?:learning|studying)\b|\b(?:learning|studying)\s*:/i;

// Keep punctuation in C++ and C# and do not mistake JavaScript for Java.
const technology = /(?<![\w.])(?:C\+\+|C#|\.NET|Go(?:lang)?(?!-to-)|Ruby|Rails|Rust|Python|JavaScript|Java|TypeScript|iOS|Android|Kotlin|Scala|Swift|PHP|Django|Flask|React(?:\.js|JS)?|Angular|Vue(?:\.js)?|Node\.?js|Next\.?js|Laravel|Spring Boot|Svelte|Flutter)(?![\w+#])/gi;
const codeLanguage = /(?<![\w.])(?:Python|Java(?:Script)?|TypeScript|SQL|C\+\+|C#|Go(?:lang)?|Rust|Ruby|PHP|Kotlin|Swift|Scala|Perl|MATLAB|Bash|HTML5?|CSS3?|R)(?![\w+#])/;
function titleSkills(text: string) {
  return (text.match(technology) ?? []).filter(name => name !== "go")
    .map(name => /^ios$/i.test(name) ? "iOS" : /^android$/i.test(name) ? "Android" : name);
}
function techKey(name: string) {
  return name.toLowerCase().replace(/^golang$/, "go").replace(/\.?js$/, "");
}

// Only names shown as proof use this stricter reading. Ranking still uses the
// original text and the ATS matcher, including its aliases.
const negative = /\b(?:no|not|never|without|moved\s+away\s+from|instead\s+of)\b|n['’]t\b/i;
const ambiguous = /\b(?:go|react|excel|express|spring|teams|word|access|swift|rust|spark)\b/gi;
const nameBefore = /(?:\b(?:using|use[ds]?|require[ds]?|knowledge of|experience (?:in|with)|proficient in|familiar with|skills in|built (?:in|with)|written in|microsoft|ms|apache|language|framework|stack|tools?)|[|/+•])\s*$/i;
const nameAfter = /^\s*(?:[,|/+•]|\.js\b|(?:developer|engineer|programming|framework|experience|skills|proficiency|knowledge|expertise|development|application[s]?|screens?|components?|native|boot|spreadsheets?|pivot tables?|formulas?|macros?|required|essential|preferred|is required)\b)/i;
function positiveEvidence(text:string) {
  return text.split(/[\n;!?]|\.(?=\s|$)/).filter(clause=>!negative.test(clause))
    .map(clause=>clause.replace(ambiguous,(word:string,at:number)=>{
      if (!/^[A-Z]/.test(word)) return " ";
      const before=clause.slice(Math.max(0,at-80),at).trim();
      const after=clause.slice(at+word.length,at+word.length+80).trim();
      if (/^(?:the extra|quickly|in (?:your|this|the)|delivery|yourself|of mouth|to (?:a|an|the)|a conversation|removal|term)\b/i.test(after)) return " ";
      if (nameBefore.test(before) || nameAfter.test(after)) return word;
      // Standalone names and the final item in a list.
      if (!after && (!before || /[:,]$|\b(?:and|or)$/.test(before))) return word;
      if (/^(?:and|or)\s+[A-Z][\w+#.]*$/.test(after)) return word;
      return " ";
    })).join("\n");
}

// Collect listed skills plus named tools used in work or projects. Keep headings,
// learning sections, profile prose and qualifications outside the skill evidence.
// `only`: the user said which job they want, so the titles on the CV no longer decide.
export function feedEvidence(cv: string, targets: readonly string[], only = false) {
  const titles = only ? [...targets] : [...targets, ...parseMasterExperience(cv).map(role => role.header)];
  const listed: string[] = [], work: string[] = [];
  let area = "header";
  for (const raw of cv.split(/\r?\n/)) {
    let line = raw.trim().replace(/^\*{2}|\*{2}$/g, "");
    if (!line) continue;
    const heading = section.exec(line)?.[0];
    // "Languages: Python, SQL" inside the skills section is a line of skills, not a new
    // section. It used to end the section, and every skill after it was lost.
    const inline = area === "skills" && !!heading && /^languages/i.test(heading) && codeLanguage.test(line.slice(heading.length));
    if (heading && !inline) {
      area = /skills|competencies|tools|technologies|stack/i.test(heading) ? "skills"
        : /experience|employment|history/i.test(heading) ? "work"
        : /project|portfolio/i.test(heading) ? "projects" : "other";
      line = line.slice(heading.length).trim();
    }
    const item = line.replace(/^[-*•]\s*/, "");
    if (!item) continue;
    if (learning.test(item)) {
      if (/^(?:currently )?(learning|studying):?$/i.test(item)) area = "other";
      continue;
    }
    if (!only && (area === "header" || area === "work")) {
      if (line === item && line.length <= 150 && !/[.!?]$/.test(line))
        titles.push(line.replace(/^(?:headline|job title|role):\s*/i, "").split(/\s+at\s+|\s+@\s+/i)[0]);
    }
    if (area === "skills") listed.push(item);
    else if ((area === "work" || area === "projects") && /^(?:tech(?:nologies)?|stack|tech stack|built with):/i.test(item))
      listed.push(item);
    if (area === "work" || area === "projects") work.push(line);
  }
  const parts = titles.flatMap(title => title.split(/[|·•;]|\s+\/\s+/));
  const wantsAi = only && parts.some(isAi);
  const fields = new Set(parts.filter(title => !only || !isAi(title))
    .flatMap(title => only && office(title) ? [office(title)] : [field(title), office(title)]).filter(Boolean));
  const inOffice = [...fields].some(name => OFFICE.has(name));
  const evidence = [...listed,...work].join("\n");
  const names = skillsFromCv(listed.map(item => "Skills: " + item.replace(/^[^:|·•;,]{1,40}:\s*/, ""))
    .join("\n")).flatMap(skill => skill.name.split(/\s+and\s+/i))
    // Any one of "Java/Kotlin" is enough. Of a longer row each name counts by itself, and is looked for once.
    .flatMap(name => name.split("/").length > 4 ? name.split("/").map(part => part.trim()).filter(Boolean) : [name]);
  const tools = extractTools(evidence).filter(tool => !/^(?:go|rest|express|notion|spring)$/i.test(tool));
  const extra = matchAtsKeywords(evidence, ["SQL","C#","C++",".NET","CI/CD","triage","wound care",
    "medication administration","patient care","infection prevention","phlebotomy","safeguarding"]).matchedKeywords;
  const skills = new Map<string,string>();
  for (const name of [...names,...tools,...extra]) {
    const key = skillKey(canonicalize(name.toLowerCase()));
    if (key) skills.set(key, name);
  }
  // Each is looked for in every advert. A real CV does not name more.
  const keywords = [...skills.values()].slice(0, 120);
  const hasRole = (title: string) => fields.has(field(title)) || (inOffice && fields.has(office(title))) || (wantsAi && isAi(title));
  const overlap = (title: string, description: string) => {
    if (!cv.trim() || keywords.length < 3 || !hasRole(title)) return 0;
    return matchAtsKeywords(description, keywords).matched;
  };
  const shown = new Set(titleSkills(evidence).map(techKey));
  if (/\b(?:SwiftUI|Objective-C)\b/i.test(evidence) || shown.has("swift")) shown.add("ios");
  if (shown.has("kotlin")) shown.add("android");
  const missing = (title: string) => titleSkills(title).find(name => !shown.has(techKey(name)));
  // ATS equivalents help ranking. Only literal names shared by both texts are proof.
  const positive = positiveEvidence(evidence);
  const literal = keywords.flatMap(name => {
    if (!name.trim() || name.length > 65) return [];
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp("(?<![\\p{L}\\d+#])"+escaped+"(?![\\p{L}\\d+#])","iu");
    const own = positive.match(pattern)?.[0];
    return own ? [{own,pattern}] : [];
  });
  const shared = (text:string) => {
    const advert=positiveEvidence(text);
    return literal.filter(({pattern}) => pattern.test(advert)).map(({own}) => own);
  };
  return Object.assign(overlap, {hasRole, missing, shared});
}
