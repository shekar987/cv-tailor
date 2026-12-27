// Last-pass fact guard on the finished sections (29 Oct 2026). A CareerSet
// run through OpenRouter wrote "BSc Computer Science" for a master CV that
// says BTech, listed "OpenAI API" under the AI tools although the master CV
// never names it, and summarised a role as "live translation AI development"
// lifted from the job description. Each fix here is deterministic and only
// ever moves the text back towards the master CV:
//   1. degree labels: a degree abbreviation the master CV never uses is
//      replaced by the one it does (BSc → BTech), when the master has one;
//   2. skills: a commonly over-claimed tool that the master CV never names is
//      removed from the skills text;
//   3. summary: a sentence that leans on a phrase found in the job
//      description but nowhere in the master CV is reported (not deleted),
//      so the page can flag it before download.
//   4. (31 Oct, Chunk 6) "OpenAI API" stays only when the user's own skills
//      list names it — the claims registry, which is where the extracted
//      skills are kept (the stored profile, cv_profiles.data, has no skills
//      field), else the CV's skills section; a bullet that once called the
//      API is not a listed skill. "GitHub Actions" never sits in the first
//      TOOLS_LEAD_SLOTS Technical Tools: it moves rather than failing the
//      claims check — to the end of Cloud & DevOps (CareerSet; Other only if
//      that is still a lead slot) or of the flat line — and leaves only a
//      list too short to hold it anywhere else. "Java" joins the over-claimed
//      tools (Burendo, 30 Oct).
//
// Imports only import-free siblings (relative .ts paths), so it runs under
// node:test.
import { FLAT_SKILLS, type SkillsShape } from "./formatStyles/ids.ts";
import { parseSkillsBlock, toolItems, toolLines, writeToolLines, addToolItem } from "./skillsLines.ts";

const DEGREES = ["BTech", "B.Tech", "BSc", "B.Sc", "BEng", "BA", "MSc", "MEng", "MA", "MBA", "PhD"] as const;
const UNDERGRAD = /\b(?:BTech|B\.Tech|BSc|B\.Sc|BEng|BA)\b/g;

// Tools models add from the JD or from habit. Only removed when the master
// CV does not name them anywhere.
export const OVERCLAIMED_TOOLS = [
  "OpenAI API",
  "Kafka",
  "Azure",
  "GCP",
  "Google Cloud",
  "Kubernetes",
  "WebSockets",
  "Claude Code",
  "Rust",
  "Scala",
  "Kotlin",
  "C#",
  ".NET",
  // 30 Oct, Burendo: "Java" reached a header for a master CV with none
  // ("Java" never matches inside "JavaScript").
  "Java",
] as const;

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentions(text: string, term: string): boolean {
  return new RegExp(`(^|[^A-Za-z0-9])${esc(term)}(?=$|[^A-Za-z0-9])`, "i").test(text);
}

// The master's own undergraduate label ("BTech"), if it uses exactly one.
export function masterUndergrad(master: string): string | null {
  const found = new Set((master.match(UNDERGRAD) || []).map((d) => d.replace(".", "")));
  return found.size === 1 ? [...found][0] : null;
}

export function fixDegreeLabels(text: string, master: string): { text: string; fixed: string[] } {
  const own = masterUndergrad(master);
  if (!own || typeof text !== "string") return { text, fixed: [] };
  const fixed: string[] = [];
  const out = text.replace(UNDERGRAD, (d) => {
    const norm = d.replace(".", "");
    if (norm === own || mentions(master, d)) return d;
    fixed.push(`${d} → ${own}`);
    return own;
  });
  return { text: out, fixed };
}

// Tools kept only when the user's skills list names them; the master CV's
// prose mentioning one is not enough.
export const SKILLS_LIST_ONLY_TOOLS = ["OpenAI API"] as const;

// Whether a skills list names the tool: the item itself, or the vendor alone
// ("OpenAI" lists the OpenAI API).
export function listNames(skillNames: readonly string[], tool: string): boolean {
  const vendor = tool.replace(/\s+API$/i, "").trim().toLowerCase();
  return skillNames.some((n) => {
    const k = n.trim().toLowerCase();
    return k === tool.toLowerCase() || k === vendor || mentions(n, tool);
  });
}

// `skillNames`: the user's own skills list (the claims registry's names, or
// the CV's skills section when it has none). Without it the master CV's text
// decides every tool, as before.
export function dropUnbackedTools(skills: string, master: string, skillNames?: readonly string[]): { text: string; dropped: string[] } {
  if (typeof skills !== "string") return { text: skills, dropped: [] };
  const dropped: string[] = [];
  let out = skills;
  for (const tool of OVERCLAIMED_TOOLS) {
    const listOnly = skillNames !== undefined && (SKILLS_LIST_ONLY_TOOLS as readonly string[]).includes(tool);
    const backed = listOnly ? listNames(skillNames, tool) : mentions(master, tool);
    if (backed || !mentions(out, tool)) continue;
    // "A, OpenAI API, B" / "OpenAI API, B" / "A, OpenAI API" / "A | OpenAI API",
    // and a line whose only item it is ("Languages: Java") — that line goes.
    const t = esc(tool);
    const before = out;
    out = out
      .replace(new RegExp(`\\s*[,|;]\\s*${t}(?=\\s*(?:[,|;]|$|\\n))`, "gim"), "")
      .replace(new RegExp(`(^|[:\\n]\\s*)${t}\\s*[,|;]\\s*`, "gim"), "$1")
      .replace(new RegExp(`^[^:\\n]{1,60}:\\s*${t}\\s*(?:\\n|$)`, "gim"), "")
      .replace(/\n+$/, before.endsWith("\n") ? "\n" : "");
    if (out !== before) dropped.push(tool);
  }
  return { text: out, dropped };
}

const STOP = new Set("a an and the of for to in on with by at from as is are be or into across".split(" "));

// Phrases of 2–4 content words that appear in the JD but nowhere in the
// master CV, found inside the summary: likely lifted from the posting.
export function liftedSummaryPhrases(summary: string, master: string, jd: string): string[] {
  if (typeof summary !== "string" || !summary || !jd) return [];
  const words = summary.toLowerCase().replace(/[^a-z0-9+#.\s-]/g, " ").split(/\s+/).filter(Boolean);
  const m = master.toLowerCase();
  const j = jd.toLowerCase();
  const hits = new Set<string>();
  for (let n = 3; n >= 2; n--) {
    for (let i = 0; i + n <= words.length; i++) {
      const gram = words.slice(i, i + n);
      if (gram.some((w) => STOP.has(w)) || gram.join("").length < 10) continue;
      const phrase = gram.join(" ");
      if (j.includes(phrase) && !m.includes(phrase) && !gram.some((w) => m.includes(w) && w.length > 6 && m.split(w).length > 3)) hits.add(phrase);
    }
  }
  return [...hits].slice(0, 5);
}

// Tools that never hold one of the first TOOLS_LEAD_SLOTS Technical Tools:
// a CI service says little about what the candidate builds, and the lead
// slots are what a recruiter's eye reads first.
export const NEVER_LEAD_TOOLS = ["GitHub Actions"] as const;
// The same count as lib/claims TOOLS_LEAD_SLOTS (both styles: leadSlots 8).
export const LEAD_SLOTS = 8;

export type LeadToolsFix = { moved: string[]; dropped: string[] };

// Moves each NEVER_LEAD_TOOLS item behind the lead slots: to the end of the
// flat line, or to the grouped block's "Other" line. A list of LEAD_SLOTS
// items or fewer has no place behind them, so the tool leaves it.
export function keepOutOfLead(skills: string, shape: SkillsShape = FLAT_SKILLS): { text: string; fix: LeadToolsFix } {
  const fix: LeadToolsFix = { moved: [], dropped: [] };
  if (typeof skills !== "string") return { text: skills, fix };
  let text = skills;
  for (const tool of NEVER_LEAD_TOOLS) {
    const block = parseSkillsBlock(text, shape);
    const items = toolItems(block);
    const at = items.findIndex((i) => i.trim().toLowerCase() === tool.toLowerCase());
    if (at < 0 || at >= LEAD_SLOTS) continue;
    const item = items[at];
    const without = toolLines(block).map((l) => l.items.filter((i) => i !== item));
    if (items.length <= LEAD_SLOTS) {
      text = writeToolLines(block, without);
      fix.dropped.push(item);
      continue;
    }
    if (shape.grouped) {
      // Its own group, Cloud & DevOps, last on that line; the Other line only
      // when that still leaves it inside the lead slots.
      const devops = addToolItem(parseSkillsBlock(writeToolLines(block, without), shape), item, "Cloud & DevOps");
      const at2 = toolItems(parseSkillsBlock(devops, shape)).findIndex((i) => i === item);
      text = at2 >= LEAD_SLOTS ? devops : addToolItem(parseSkillsBlock(writeToolLines(block, without), shape), item, "Other");
    } else {
      without[without.length - 1] = [...without[without.length - 1], item];
      text = writeToolLines(block, without);
    }
    fix.moved.push(item);
  }
  return { text, fix };
}

// ── How a role is described (5 Nov 2026) ────────────────────────────────────
// A summary said "completed industrial placement" for a placement the master
// CV shows as current, and corrected CVs went out with "currently on an
// industrial placement" where the master CV no longer calls the role a
// placement at all. Read off the user's own master CV, never a name in code:
// another user's placement is real, and their own title is whatever their
// master CV says (lib/bulletIds lockRoleHeaders restores it on every run).
//   1. a claim about the candidate's own placement, internship, apprenticeship
//      or secondment, where the master CV never names one;
//   2. "completed" / "finished" one, where every such role the master CV
//      dates is still running (an end of "Present", "expected …" or a month
//      not yet reached);
//   3. "currently on" one, where every such role it dates has ended.
// Unsure (two such roles, one running and one ended; an end this calendar
// year with no month) → nothing.
//
// Detection, not surgery (6 Nov 2026): four fresh reviews of clause cuts found
// a new way to damage true text each round. So a sentence that is NOTHING BUT
// the claim ("Completed an industrial placement at Example Lab.") is removed,
// and every other sentence stays exactly as written and is FLAGGED for the user
// to check — never half a sentence, never a fact lost with the false one. A
// user who wants a phrase never to appear puts it in their retired-wording list
// (lib/retiredClaims), which removes it at tailor time and refuses the download.
// The summary's title sentence (`keep`) is flagged even when it is a pure claim.

// Case-free spelling for a pattern with no "i" flag: the employer after a role
// noun must keep its capital letter ("at Example Lab", never "and two years'").
const anyCase = (s: string) => s.replace(/\\.|[a-z]/g, (c) => (c.length === 2 ? c : `[${c}${c.toUpperCase()}]`));
const ROLE_KINDS: { noun: string; inMaster: RegExp }[] = [
  { noun: anyCase(String.raw`(?:placements?(?:\s+years?)?|year\s+in\s+industry|sandwich\s+year)`), inMaster: /\bplacements?\b|\byear\s+in\s+industry\b|\bsandwich\s+year\b/i },
  { noun: anyCase(String.raw`internships?`), inMaster: /\bintern(?:ship|ed|ing)?s?\b/i },
  { noun: anyCase(String.raw`apprenticeships?`), inMaster: /\bapprentice(?:ship)?s?\b/i },
  { noun: anyCase(String.raw`secondments?`), inMaster: /\bsecond(?:ment|ed)\b/i },
];
const ROLE_ADJ = anyCase(String.raw`(?:(?:an?|my|the|his|her|their)\s+)?(?:(?:industrial|professional|research|industry|technical|engineering|software|data|work|summer|paid|graduate|year[-\s]long|\d{1,2}[-\s]month|one[-\s]year|12[-\s]month)\s+){0,3}`);
// The rest of the claim: an organisation ("at Example Lab", "at the NHS") and a year.
const ORG_WORD = String.raw`(?!I\b)[A-Z](?:[\w&'’+-]|\.(?=\w))*`;
const ROLE_TAIL = String.raw`(?:\s+${anyCase("(?:at|with)")}\s+(?:${anyCase("the")}\s+)?${ORG_WORD}(?:\s+(?:${ORG_WORD}|&|of))*)?(?:\s+${anyCase("in")}\s+(?:19|20)\d{2})?`;
const ONGOING_RE = /\b(?:present|current|now|ongoing|to\s+date|expected|anticipated)\b/i;
const DATED_RE = /\b(?:19|20)\d{2}\b/;
// Intent BEFORE the claim in its own clause makes the role the one hoped for:
// "I am keen to spend my placement year …", "I am planning to do my placement year …".
// Phrases, not words, where the word alone has a past sense ("sprint planning").
// "planning on" only before a verb ("planning on doing"): "test plans on my placement" is a noun.
const INTENT_BEFORE_RE = /\b(?:apply|applying|keen|hope|hoping|would|will|looking\s+(?:for|to)|seeking|eager|want|wish|aim|aiming|excited|joining|join|intend|intending|interested\s+in|opportunit(?:y|ies)\s+(?:to|for)|plans?\s+to|planning\s+to|planning\s+on\s+\w+ing)\b/gi;
// The intent governs the claim unless something between them says the claim is a past
// fact: a past verb ("I am keen to bring the Python skills I built during my placement"),
// or a word that hangs the claim on the past ("skills from my placement", "after my
// placement", "the experience of my internship"). And an intent with "since" or a past
// verb right before it is a fact itself ("I became interested in … during my placement",
// "Since joining Example Lab on my placement year"). The 6 Nov review found the earlier
// allow-list of governing words flagged real intent ("I am seeking a 12-month role for my
// placement year", "I would welcome the chance to spend my placement year at Acme").
const GOVERN_BLOCK_RE = /\b(?:from|after|since|following|during|through|throughout|skills?|experience|knowledge|lessons?|insights?)\b/i;
// AFTER the claim, only a future word, only on a claim with no tense of its own
// ("During my internship I hope to learn …"), and only with no past verb between
// ("My placement taught me skills I would bring …" is a claim about the past).
// Not "would" (habitual past: "I would pair with senior engineers") and not "my aim was".
// "would like / love / welcome" is intent ("During my placement year I would like to work on …").
const INTENT_AFTER_RE = /\b(?:hope|hoping|will|intend|intending|look(?:ing)?\s+forward|keen|eager|want|wish|(?<!\bmy\s)aim(?:ing)?\s+to|seek|plans?\s+to|planning\s+to|would\s+(?:like|love|welcome|enjoy|relish|value|hope))\b/i;
const TENSED_CLAIM_RE = /\b(?:completed|finished|concluded|wrapped|undertook|undertaken|undertaking|spent|currently|now|am|was|while|whilst|when)\b|['’]m\b/i;
const PAST_VERB_RE = /\b(?:\w{3,}ed|taught|gave|given|built|led|ran|made|meant|showed|shown|let|grew|took|brought|got|won|became|wrote|drove|held|kept|left|met|saw|sold|spent|told|thought|understood)\b/i;
// A degree line's dates are the degree's, never the placement's: a line under an
// Education heading (to the next heading of any kind), or one that opens with a
// degree. "University College London Hospitals" in a role line is an employer.
const EDUCATION_HEAD_RE = /^\s*(?:education|academic(?:\s+\w+)?|qualifications|education\s+(?:&|and)\s+\w+)\s*:?\s*$/i;
// A heading: a short line of capitals, or a short line ending in a colon, with no dates.
const HEADING_SHAPE_RE = /^\s*(?:[A-Z][A-Z &/,'’-]{2,40}|[A-Z][\w &/,'’-]{2,40}:)\s*$/;
// In Education, every heading ends it except one that names an institution or a part of a
// course: "UNIVERSITY OF BATH" and "Relevant modules:" stay Education; "RELEVANT EXPERIENCE",
// "PROFESSIONAL BACKGROUND", "POSITIONS OF RESPONSIBILITY" and "Work Experience" end it.
const EDU_PART_RE = /\b(?:universit(?:y|ies)|college|school|institute|academy|polytechnic|modules?|coursework|courses?|dissertation|thesis|a[-\s]?levels?|gcses?|honours|degree|b\.?sc|m\.?sc|ba|ma|beng|meng|ph\.?d|mba|llb|bachelor|master|diploma|hnd|btec)\b/i;
// A Title Case heading with no colon ("Work Experience", "Professional Background").
const TITLE_HEADING_RE = /^\s*(?:[A-Z][\w&'’-]*\s+){0,3}(?:Experience|Employment|History|Background|Projects?|Skills|Roles|Positions|Responsibilit(?:y|ies)|Expertise|Industry|Work|Career|Placements?|Internships?|Volunteering|Leadership|Achievements|Certifications?|Awards|Publications|Interests|Languages|Profile|Summary)\s*:?\s*$/;
const DEGREE_FIRST_RE = /^\s*(?:[-•*]\s*)?(?:B\.?Sc|BEng|MEng|M\.?Sc|MBA|Ph\.?D|BA|MA|LLB|Bachelor|Master|Diploma|Degree)\b/i;
// A sentence ends before a capital: "… models in R. I recently …" are two; "J.P.
// Morgan" and "Ltd. on search" are one.
const SENTENCE_GAP = /(?<!\b[A-Z]\.[A-Z]\.)(?<!\b(?:Ltd|Inc|Co|Corp|plc|e\.g|i\.e|etc|vs|Dr|Mr|Mrs|Ms|St|No)\.)(?<=[.!?])\s+/;
const SENTENCE_SPLIT = new RegExp(SENTENCE_GAP.source + /(?=[A-Z0-9"“‘(])/.source);
// Words that say nothing once the claim is gone: "I am", "and", "recently".
const EMPTY_WORDS = new Set(["i", "am", "is", "are", "was", "were", "a", "an", "the", "and", "my", "have", "has", "had", "been", "currently", "now", "recently", "also", "just", "at", "in", "on", "with", "i'm", "i’m", "i've", "i’ve", "of", "to"]);

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const DATE_TOKEN_RE = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+((?:19|20)\d{2})\b|\b(0?[1-9]|1[0-2])\/((?:19|20)\d{2})\b|\b((?:19|20)\d{2})-(0[1-9]|1[0-2])\b|\b((?:19|20)\d{2})\b/gi;

// Where a dated line's role stands today: its LAST date is the end.
function lineState(line: string, now: Date): "ongoing" | "ended" | "unsure" {
  if (ONGOING_RE.test(line)) return "ongoing";
  let last: { year: number; month: number | null } | null = null;
  for (const m of line.matchAll(DATE_TOKEN_RE)) {
    if (m[1]) last = { year: Number(m[2]), month: MONTHS[m[1].toLowerCase()] };
    else if (m[3]) last = { year: Number(m[4]), month: Number(m[3]) };
    else if (m[5]) last = { year: Number(m[5]), month: Number(m[6]) };
    else if (m[7]) last = { year: Number(m[7]), month: null };
  }
  if (!last) return "unsure";
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  if (last.month === null) return last.year > year ? "ongoing" : last.year < year ? "ended" : "unsure";
  return last.year * 12 + last.month >= year * 12 + month ? "ongoing" : "ended";
}

type RoleState = { absent: boolean; ongoing: boolean; ended: boolean };
function roleState(master: string, inMaster: RegExp, now: Date): RoleState {
  const lines: string[] = [];
  const dated: string[] = [];
  let inEducation = false;
  for (const line of master.split(/\r?\n/)) {
    if (EDUCATION_HEAD_RE.test(line)) inEducation = true;
    else if (inEducation && (HEADING_SHAPE_RE.test(line) || TITLE_HEADING_RE.test(line)) && !DATED_RE.test(line) && !EDU_PART_RE.test(line)) inEducation = false;
    if (!inMaster.test(line)) continue;
    lines.push(line);
    // The role's own dates: a role named only in a dated note in brackets is dated by the
    // note ("Software Engineer | Acme | Sep 2025 – Present (joined after my summer internship,
    // Jun – Aug 2024)"), any other by the line outside its brackets.
    const notes = (line.match(/\([^)]*\)/g) ?? []).filter((b) => inMaster.test(b));
    const outside = line.replace(/\([^)]*\)/g, " ");
    // A role whose dates are written only in brackets ("Software Engineering Intern, Acme Ltd
    // (Jun 2025 – Aug 2025)") is dated by the whole line.
    const subject = !inMaster.test(outside) && notes.some((b) => DATED_RE.test(b)) ? notes.join(" ") : DATED_RE.test(outside) ? outside : line;
    if (DATED_RE.test(subject) && !inEducation && !DEGREE_FIRST_RE.test(line)) dated.push(subject);
  }
  const states = dated.map((l) => lineState(l, now));
  const unsure = states.includes("unsure");
  return { absent: lines.length === 0, ongoing: unsure || states.includes("ongoing"), ended: unsure || states.includes("ended") };
}

export type RoleStatusResult = { text: string; removed: string[]; flagged: string[] };

// Match the same words the guard reports, but keep offsets into the live
// paragraph so only this sentence is removed, even across inline formatting.
export function summarySentenceRange(text: string, phrase: string): { start: number; end: number } | null {
  const words = (value: string) => value.toLowerCase().replace(/[^a-z0-9+#.\s-]/g, " ").replace(/\s+/g, " ").trim();
  const needle = words(phrase);
  if (!needle) return null;
  let start = 0;
  // A hand edit after the sentence may start with a lowercase letter.
  for (const part of text.split(SENTENCE_GAP)) {
    const end = start + part.length;
    const next = end + (text.slice(end).match(/^\s+/)?.[0].length ?? 0);
    const haystack = " " + words(part) + " ";
    if (haystack.includes(" " + needle + " ") || haystack.endsWith(" " + needle + ". ")) {
      return { start: next === text.length ? text.slice(0, start).trimEnd().length : start, end: next };
    }
    start = next;
  }
  return null;
}

function sentencesOf(line: string): string[] {
  // A numbered point stays whole: "2. During my placement …" is one sentence.
  const out: string[] = [];
  for (const part of line.split(SENTENCE_SPLIT)) {
    const last = out[out.length - 1];
    // An initial before a name is no sentence end: "J. Sainsbury", never "in R. I recently".
    const initial = last !== undefined && /\b[A-Z]\.$/.test(last) && /^[A-Z][a-z]/.test(part) && !/^(?:I|We|My|Our|The|This|That|These|In|At|On|During|After|Before|Since|As|It|He|She|They|Then|When|While)\b/.test(part);
    if (last !== undefined && (/^\s*\d{1,2}[.)]$/.test(last) || initial)) out[out.length - 1] = `${last} ${part}`;
    else out.push(part);
  }
  return out;
}

// The last intent phrase before the claim, close enough to govern it.
function governedByIntent(before: string): boolean {
  const hits = [...before.matchAll(INTENT_BEFORE_RE)];
  const last = hits[hits.length - 1];
  if (!last || last.index === undefined) return false;
  const lead = before.slice(0, last.index);
  if (/\b(?:since|after|when|while)\s*$/i.test(lead) || PAST_VERB_RE.test(lead.split(/\s+/).slice(-3).join(" "))) return false;
  const between = before.slice(last.index + last[0].length);
  return !PAST_VERB_RE.test(between) && !GOVERN_BLOCK_RE.test(between);
}

// The clause a match sits in, as the part before the claim and the part after it.
function clauseAround(sentence: string, at: number, end: number): { before: string; after: string } {
  const head = sentence.slice(0, at);
  const start = Math.max(...[",", ";", ":", "—", "–", "("].map((c) => head.lastIndexOf(c))) + 1;
  const afterBreaks = [",", ";", ":", "—", "–", ")"].map((c) => sentence.indexOf(c, end)).filter((i) => i >= 0);
  return { before: sentence.slice(start, at), after: sentence.slice(end, afterBreaks.length ? Math.min(...afterBreaks) : sentence.length) };
}

// Nothing but the claim: once it is gone, no word that says anything is left.
function pureClaim(sentence: string, at: number, end: number): boolean {
  const rest = (sentence.slice(0, at) + " " + sentence.slice(end)).replace(/^\s*\d{1,2}[.)]\s*/, "");
  const words = (rest.toLowerCase().match(/[\p{L}\p{N}'’]+/gu) ?? []).filter((w) => !EMPTY_WORDS.has(w));
  return words.length === 0;
}

export function guardRoleStatus(text: string, master: string, opts: { keep?: (sentence: string) => boolean; now?: Date } = {}): RoleStatusResult {
  const out: RoleStatusResult = { text, removed: [], flagged: [] };
  if (typeof text !== "string" || !text.trim()) return out;
  const now = opts.now ?? new Date();
  const kinds = ROLE_KINDS.map((k) => ({
    state: roleState(master || "", k.inMaster, now),
    completed: new RegExp(String.raw`\b${anyCase(String.raw`(?:completed|finished|concluded|wrapped\s+up)`)}\s+${ROLE_ADJ}${k.noun}\b${ROLE_TAIL}`),
    current: new RegExp(String.raw`\b${anyCase(String.raw`(?:currently|now)\s+(?:on|in|doing|completing|undertaking)`)}\s+${ROLE_ADJ}${k.noun}\b${ROLE_TAIL}`),
    own: new RegExp(
      // "on placement" only with the candidate as its subject: "I mentored two students on placement" is about them.
      String.raw`\b${anyCase(String.raw`(?:during|throughout|in)\s+my\s+`)}(?:\w+\s+){0,2}${k.noun}\b${ROLE_TAIL}|\b${anyCase(String.raw`my\s+`)}(?:\w+\s+){0,2}${k.noun}\b${ROLE_TAIL}|\b${anyCase(String.raw`(?:i\s+(?:am|was)|i['’]m|while|whilst|when\s+i\s+was)\s+(?:currently\s+)?on\s+`)}${ROLE_ADJ}${k.noun}\b${ROLE_TAIL}|\b${anyCase(String.raw`as\s+an?\s+(?:\w+\s+){0,2}?(?:student|intern|engineer|developer|apprentice|trainee|analyst)\s+on\s+`)}${ROLE_ADJ}${k.noun}\b${ROLE_TAIL}|\b${anyCase(String.raw`(?:completed|finished|concluded|undertook|undertaken|undertaking|spent\s+\w+\s+\w+\s+on)\s+`)}${ROLE_ADJ}${k.noun}\b${ROLE_TAIL}`
    ),
  }));
  // The claim that makes the sentence false, or null.
  const claim = (sentence: string): RegExpMatchArray | null => {
    for (const k of kinds) {
      const patterns = k.state.absent ? [k.current, k.completed, k.own] : k.state.ongoing && !k.state.ended ? [k.completed] : k.state.ended && !k.state.ongoing ? [k.current] : [];
      for (const re of patterns) {
        const m = sentence.match(re);
        if (!m || m.index === undefined) continue;
        const clause = clauseAround(sentence, m.index, m.index + m[0].length);
        if (governedByIntent(clause.before)) continue;
        if (!TENSED_CLAIM_RE.test(m[0])) {
          const intent = INTENT_AFTER_RE.exec(clause.after);
          if (intent && !PAST_VERB_RE.test(clause.after.slice(0, intent.index))) continue;
        }
        return m;
      }
    }
    return null;
  };
  out.text = text
    .split("\n")
    .map((line) => {
      // Letter furniture is never a claim.
      if (!line.trim() || /^\s*(?:dear\b|kind regards|best regards|yours (?:sincerely|faithfully))/i.test(line)) return line;
      const kept: string[] = [];
      for (const sentence of sentencesOf(line)) {
        const m = claim(sentence);
        if (!m || m.index === undefined) {
          kept.push(sentence);
          continue;
        }
        if (pureClaim(sentence, m.index, m.index + m[0].length) && !opts.keep?.(sentence)) {
          out.removed.push(sentence.trim());
        } else {
          kept.push(sentence);
          out.flagged.push(sentence.trim());
        }
      }
      // A line that held nothing but the claim goes with it.
      return kept.length ? kept.join(" ") : null;
    })
    .filter((line): line is string => line !== null)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
  return out;
}

export type FactGuardReport = { degrees: string[]; droppedTools: string[]; liftedPhrases: string[]; roleStatus: string[]; roleStatusCheck: string[] };

export type GuardOptions = {
  // The user's own skills list (see dropUnbackedTools).
  skillNames?: readonly string[];
  confirmedTools?: readonly string[];
  // How the skills block is read (lib/formatStyles); flat when absent.
  skillsShape?: SkillsShape;
};

export function guardFacts(
  sections: { summary: unknown; skills: unknown },
  master: string,
  jd: string,
  opts: GuardOptions = {}
): { summary: unknown; skills: unknown; report: FactGuardReport; leadTools: LeadToolsFix } {
  const report: FactGuardReport = { degrees: [], droppedTools: [], liftedPhrases: [], roleStatus: [], roleStatusCheck: [] };
  let leadTools: LeadToolsFix = { moved: [], dropped: [] };
  let summary = sections.summary;
  let skills = sections.skills;
  if (typeof summary === "string") {
    const d = fixDegreeLabels(summary, master);
    summary = d.text;
    report.degrees.push(...d.fixed);
    report.liftedPhrases = liftedSummaryPhrases(d.text, master, jd);
  }
  if (typeof skills === "string") {
    // Confirmation supports a skills entry, never a claim about past work.
    const toolSources = [master, ...(opts.confirmedTools ?? [])].join("\n");
    const t = dropUnbackedTools(skills, toolSources, opts.skillNames);
    report.droppedTools = t.dropped;
    const lead = keepOutOfLead(t.text, opts.skillsShape);
    skills = lead.text;
    leadTools = lead.fix;
  }
  return { summary, skills, report, leadTools };
}

// ── The notice on /app (30 Oct) ─────────────────────────────────────────────
// What the guard did, said above "Download CV" before anyone sends it: one
// line per non-empty list, each item with its own OK. Never blocks the
// download — a flag, not a lock.

export type FactGuardKind = keyof FactGuardReport;
export type FactGuardNotice = { kind: FactGuardKind; label: string; items: string[] };

// Lifted phrases first: they are the ones that need the user's own check.
export const FACT_GUARD_LABELS: Record<FactGuardKind, string> = {
  roleStatus: "Removed, as your main CV describes the role differently:",
  roleStatusCheck: "Kept as written. Check these against your main CV. (My CV → Skill levels → \"Wording your CV must never say\" keeps a phrase out for good.)",
  liftedPhrases: "Wording taken from the job advert. Is it true for you?",
  droppedTools: "Removed tools not in your main CV:",
  degrees: "Degree name corrected to your main CV:",
};
const NOTICE_ORDER: FactGuardKind[] = ["roleStatusCheck", "roleStatus", "liftedPhrases", "droppedTools", "degrees"];
const MAX_NOTICE_ITEMS = 10;

/** A report from the response (or a stored workspace) re-bounded: strings only. */
export function normalizeFactGuard(raw: unknown): FactGuardReport | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const list = (v: unknown) =>
    Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && s.trim() !== "").map((s) => s.trim().slice(0, 160)).slice(0, MAX_NOTICE_ITEMS) : [];
  return { degrees: list(r.degrees), droppedTools: list(r.droppedTools), liftedPhrases: list(r.liftedPhrases), roleStatus: list(r.roleStatus), roleStatusCheck: list(r.roleStatusCheck) };
}

/** The key an item's OK is remembered by. */
export function factGuardItemKey(kind: FactGuardKind, item: string): string {
  return `${kind}:${item}`;
}

/** The notice's lines: the non-empty lists, items already OK'd left out. */
export function factGuardNotices(report: FactGuardReport | null, acknowledged: ReadonlySet<string> = new Set()): FactGuardNotice[] {
  if (!report) return [];
  return NOTICE_ORDER.map((kind) => ({
    kind,
    label: FACT_GUARD_LABELS[kind],
    items: report[kind].filter((item) => !acknowledged.has(factGuardItemKey(kind, item))),
  })).filter((n) => n.items.length > 0);
}

export { DEGREES };
