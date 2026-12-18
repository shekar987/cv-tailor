// Claims repair: make a tailored CV and its cover letter pass the claims
// check without another tailor. Used by /api/fix-claims (the "Fix it" button
// on /app) and by the tailor route's own claims pass.
//
// Three stages, cheapest first — every change is reported:
// 1. Surgical (no model): remove only the flagged skill's own words where
//    the text makes that exact. "LLM/RAG" → "LLM"; a bracketed list
//    "(Axonius, Qualys, runZero)" loses the flagged items; a skills line
//    loses the item; a plain list item that is exactly the skill goes.
//    Every other word, figure and outcome stays. (The model, asked to
//    "drop the skill", deleted a whole clause and pinned "automated
//    business-document generation" on facial recognition instead — and
//    dropped an "11". A regex cannot misattribute.)
// 2. The model rewrites what is left, one sentence per item, with the job's
//    terms in view (/api/fix-claims; claimsRepairPrompt). A rewrite that
//    breaks a rule on its own is not applied.
// 3. Drop: a sentence that still fails is removed, so one click always ends
//    in a CV that passes.
//
// Imports only ./claims.ts and ./atsMatch.ts, so it runs under node:test.
import {
  checkClaims,
  distinctiveTokens,
  skillMentioned,
  namesRequirement,
  registryMentions,
  sentencesOf,
  describesAsCompetency,
  extractFigures,
  normalizeFigureText,
  technicalTools,
  SKILL_RULE_TEXT,
  TOOLS_LEAD_SLOTS,
  type ClaimsRegistry,
  type ClaimCheck,
  type GraftRule,
} from "./claims.ts";
import { tailoredSectionsText } from "./atsMatch.ts";
import { FLAT_SKILLS, type SkillsShape } from "./formatStyles/ids.ts";
import { splitItems, stripGroupLabels } from "./skillsLines.ts";

export type RepairSection = "summary" | "skills" | "experience" | "projects" | "coverLetter";
export type RepairSections = {
  summary: string;
  skills: string;
  experience: string;
  projects: Record<string, string[]>;
  coverLetter: string;
};
export type RepairItem = {
  id: string;
  section: RepairSection;
  // The full sentence as sentencesOf() reads it: bold markers and the
  // leading bullet removed.
  sentence: string;
  problems: string[];
  skills: string[];
  figures: string[];
  // The skills among `skills` that are posting terms the master CV never
  // shows: matched as whole terms (namesRequirement), so "go live" is not Go.
  absent: string[];
};
export type RepairChange = {
  section: RepairSection;
  before: string;
  after: string;
  how: "trimmed" | "rewritten" | "removed" | "reordered";
  // Words a trim or rewrite took out and put in, case kept — what the
  // report shows, since the sentence itself is clipped for display.
  removed?: string[];
  added?: string[];
};

export const REPAIR_SECTION_LABEL: Record<RepairSection, string> = {
  summary: "Summary",
  skills: "Skills",
  experience: "Experience",
  projects: "Projects",
  coverLetter: "Cover letter",
};

const CV_SECTIONS: RepairSection[] = ["summary", "skills", "experience", "projects"];
const BULLET_RE = /^\s*[•▪●◦\-*]\s+/;
const stripBold = (t: string) => t.replace(/\*\*/g, "");

// The same two parts the tailor route and /app check: the CV, and the letter
// (which may quote the posting's own facts about the company).
export function checkSections(
  s: RepairSections,
  registry: ClaimsRegistry | null,
  sources: (string | null | undefined)[],
  jd: string,
  grafts: GraftRule[] = [],
  shape: SkillsShape = FLAT_SKILLS
): ClaimCheck {
  return checkClaims(
    [
      {
        where: "cv",
        text: tailoredSectionsText({ summary: s.summary, skills: s.skills, experience: s.experience, projects: s.projects }, shape),
        experience: s.experience,
        skills: s.skills,
        skillsShape: shape,
      },
      { where: "coverLetter", text: s.coverLetter, extraSources: [jd] },
    ],
    registry,
    sources,
    grafts
  );
}

// How an item's skills are found in text: a posting term the master CV never
// shows by the whole term; a registered skill by the claims check's own test
// (registryMentions: "AWS" is not "AWS Lambda" when AWS is production).
function mentionsFor(it: { absent: string[] }, registered: Mentions = skillMentioned): Mentions {
  return (text, skill) => (it.absent.includes(skill) ? namesRequirement(text, skill) : registered(text, skill));
}

function sentencesIn(s: RepairSections, section: RepairSection): string[] {
  const raw =
    section === "projects"
      ? Object.values(s.projects).flat().flatMap((b) => (typeof b === "string" ? sentencesOf(b) : []))
      : sentencesOf(s[section]);
  return raw.map((x) => x.replace(BULLET_RE, "").trim()).filter(Boolean);
}

// The line of the skills section that carries tools: the "Technical Tools:"
// line, or (grouped, lib/formatStyles) any of the group lines.
function isToolLine(line: string, shape: SkillsShape): boolean {
  if (!shape.grouped) return /^technical tools\s*:/i.test(line);
  const l = line.toLowerCase();
  return shape.groups.some((g) => l.startsWith(`${g.toLowerCase()}:`));
}

// Every sentence that makes the check fail, with what is wrong in it. The
// check reports only the FIRST rule a project-level skill breaks, so fixing
// that one used to expose the next on the following check; here every
// sentence that breaks any rule for a flagged skill is listed at once, so one
// repair round (and one model call) covers them all. A sentence named by
// several problems is one item.
export type RepairScope = "all" | "invented";

export function listRepairs(
  s: RepairSections,
  check: ClaimCheck,
  registry?: ClaimsRegistry | null,
  shape: SkillsShape = FLAT_SKILLS,
  scope: RepairScope = "all"
): RepairItem[] {
  const registered = registryMentions(registry);
  const items = new Map<string, RepairItem>();
  const add = (section: RepairSection, sentence: string, problem: string, skill?: string, figure?: string, absent = false) => {
    const key = `${section} ${sentence}`;
    let it = items.get(key);
    if (!it) {
      it = { id: "", section, sentence, problems: [], skills: [], figures: [], absent: [] };
      items.set(key, it);
    }
    if (!it.problems.includes(problem)) it.problems.push(problem);
    if (skill && !it.skills.includes(skill)) it.skills.push(skill);
    if (skill && absent && !it.absent.includes(skill)) it.absent.push(skill);
    if (figure && !it.figures.includes(figure)) it.figures.push(figure);
  };

  const flagged = new Map<string, { skill: string; level: "learning" | "project" | "absent"; letter: boolean }>();
  for (const v of check.skillViolations) {
    const letter = v.where === "coverLetter";
    flagged.set(`${letter ? "L" : "C"}:${v.skill}`, { skill: v.skill, level: v.level, letter });
  }
  for (const f of flagged.values()) {
    const mentions = f.level === "absent" ? namesRequirement : registered;
    for (const section of f.letter ? (["coverLetter"] as RepairSection[]) : CV_SECTIONS) {
      for (const sentence of sentencesIn(s, section)) {
        // A "Role | Employer | Dates" header names no skill.
        if (section === "experience" && /\|/.test(sentence)) continue;
        if (!mentions(sentence, f.skill)) continue;
        if (f.level === "absent") {
          add(section, sentence, `${f.skill}: ${SKILL_RULE_TEXT.not_in_cv}`, f.skill, undefined, true);
          continue;
        }
        if (f.level === "learning") {
          add(section, sentence, `${f.skill}: ${SKILL_RULE_TEXT.learning_anywhere}`, f.skill);
          continue;
        }
        if (section === "experience") add(section, sentence, `${f.skill}: ${SKILL_RULE_TEXT.project_in_experience}`, f.skill);
        if (describesAsCompetency(sentence, f.skill, registered)) add(section, sentence, `${f.skill}: ${SKILL_RULE_TEXT.project_as_competency}`, f.skill);
      }
    }
    // Among the lead Technical Tools. demoteProjectTools() moves it down when
    // the line is long enough; on a short line it can only leave the line.
    if (!f.letter && f.level === "project" && technicalTools(s.skills, shape).slice(0, TOOLS_LEAD_SLOTS).some((t) => registered(t, f.skill))) {
      const line = sentencesIn(s, "skills").find((x) => isToolLine(x, shape) && registered(x, f.skill));
      if (line) add("skills", line, `${f.skill}: ${SKILL_RULE_TEXT.project_lead_tool}`, f.skill);
    }
  }

  for (const n of check.numberViolations) {
    if (n.kind !== "absent" && n.kind !== "combined") continue;
    for (const section of n.where === "coverLetter" ? (["coverLetter"] as RepairSection[]) : CV_SECTIONS) {
      for (const sentence of sentencesIn(s, section)) {
        if (n.kind === "combined") {
          const dash = (t: string) => t.replace(/[–—−]/g, "-").replace(/\s+/g, "");
          if (dash(sentence).includes(dash(n.figure))) {
            add(section, sentence, `${n.figure} joins two separate figures into a range the master CV never states — use each figure only where the master CV does, with the fact it belongs to, or drop them`, undefined, n.figure);
          }
          continue;
        }
        const has = extractFigures(sentence).some((f) => f.text === n.figure) || normalizeFigureText(sentence).includes(n.figure);
        if (has) {
          add(section, sentence, `${n.figure} is not on the master CV — use the master CV's exact figure for this fact, or drop the figure`, undefined, n.figure);
        }
      }
    }
  }
  const listed = [...items.values()];
  // Invented figures, tools the CV never shows, and skills the user is still
  // learning are removed. A line that also breaks a project placement rule
  // must not hand those project skills to the trim: only the learning and
  // absent skills (and the invented figures) stay on the item.
  const learningProblem = SKILL_RULE_TEXT.learning_anywhere;
  const kept =
    scope === "invented"
      ? listed.flatMap((it) => {
          const skills = it.skills.filter(
            (sk) => it.absent.includes(sk) || it.problems.some((p) => p.startsWith(`${sk}:`) && p.includes(learningProblem))
          );
          if (it.figures.length === 0 && skills.length === 0) return [];
          const problems = it.problems.filter((p) => it.figures.some((f) => p.includes(f)) || skills.some((sk) => p.startsWith(`${sk}:`)));
          return [{ ...it, skills, problems }];
        })
      : listed;
  return kept.map((it, i) => ({ ...it, id: `r${i + 1}` }));
}

// ── Locating a sentence in the section text ──────────────────────────────────
// sentencesOf() strips bold markers and bullet glyphs; the section text keeps
// them. Match on a normalised copy and map back to the original indices.

function normWithMap(s: string): { norm: string; map: number[] } {
  let norm = "";
  const map: number[] = [];
  let lastSpace = false;
  for (let i = 0; i < s.length; ) {
    if (s.startsWith("**", i)) {
      i += 2;
      continue;
    }
    const ch = s[i];
    if (/\s/.test(ch)) {
      if (!lastSpace && norm.length > 0) {
        norm += " ";
        map.push(i);
        lastSpace = true;
      }
      i++;
      continue;
    }
    norm += ch;
    map.push(i);
    lastSpace = false;
    i++;
  }
  return { norm, map };
}

export function locate(hay: string, needle: string): [number, number] | null {
  const n = normWithMap(needle.replace(BULLET_RE, "")).norm.trim();
  if (!n) return null;
  const { norm, map } = normWithMap(hay);
  const at = norm.indexOf(n);
  if (at === -1) return null;
  let start = map[at];
  let end = map[at + n.length - 1] + 1;
  // Keep bold pairs balanced: a match that starts right after an opening
  // "**" or ends right before a closing "**" takes the marker with it.
  if (hay.slice(start - 2, start) === "**" && (hay.slice(0, start - 2).match(/\*\*/g) ?? []).length % 2 === 0) start -= 2;
  if (hay.slice(end, end + 2) === "**" && (hay.slice(0, end).match(/\*\*/g) ?? []).length % 2 === 1) end += 2;
  return [start, end];
}

function tidyLine(line: string): string {
  const m = /^(\s*(?:[•▪●◦\-*]\s+)?)(.*)$/.exec(line)!;
  // Only a bullet keeps its prefix; plain prose never starts with a space
  // (a letter paragraph whose first sentence was removed did, on 26 Sep).
  if (!/[•▪●◦\-*]/.test(m[1])) m[1] = "";
  const body = m[2]
    .replace(/\*\*\s*\*\*/g, "")
    .replace(/\(\s*\)/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;:)])/g, "$1")
    .replace(/\(\s+/g, "(")
    .replace(/,\s*,/g, ",")
    .replace(/([,;:])\s*([.;])/g, "$2")
    .replace(/^[,;:\s]+/, "")
    .replace(/\s+$/, "");
  // The bullet prefix (glyph + space) is kept as it was. A leading "**" is a
  // bold marker, not a "*" bullet, and is never touched.
  return m[1].replace(/\s+$/, " ") + body;
}

function isEmptyLine(line: string): boolean {
  return !line.replace(BULLET_RE, "").replace(/\*\*/g, "").replace(/[.,;:–—\s-]/g, "");
}

// A removal must leave a whole sentence. A lowercase opening or a dangling
// clause ("and", "with", a trailing comma) is not one, so the caller drops
// the sentence instead.
export function isBrokenSentence(text: string): boolean {
  const body = text.replace(BULLET_RE, "").replace(/\*\*/g, "").trim();
  if (!body || /(?:^|\s)-[a-z]/i.test(body)) return true;
  if (/^[a-z]/.test(body)) return true;
  if (/[,:;–—]\s*$/.test(body)) return true;
  // A preposition or "and" with nothing after it, at the end or before a stop.
  if (/\b(?:and|or|but|with|for|including|of|to|by|from|via|using|into|onto|across|on|in|under|over|through|without|within)\s*[.?!]?\s*$/i.test(body)) return true;
  if (/\b(?:and|or|on|in|with|for|of|to|by|from|via|using|into|onto|across|under|over|through|without|within)\s*[,.;]/i.test(body)) return true;
  return false;
}

// Replace one sentence in a block of text; "" removes it. The line it sat on
// is tidied, and removed when nothing is left of it. null = not found.
export function replaceSentence(text: string, sentence: string, replacement: string): string | null {
  const r = locate(text, sentence);
  if (!r) return null;
  const use = replacement.trim() && isBrokenSentence(replacement) ? "" : replacement;
  const out = text.slice(0, r[0]) + use + text.slice(r[1]);
  // (lastIndexOf clamps a negative start to 0 and would find a newline AT 0.)
  const lineStart = r[0] === 0 ? 0 : out.lastIndexOf("\n", r[0] - 1) + 1;
  let lineEnd = out.indexOf("\n", r[0] + use.length);
  if (lineEnd === -1) lineEnd = out.length;
  const line = tidyLine(out.slice(lineStart, lineEnd));
  const rebuilt = isEmptyLine(line)
    ? out.slice(0, lineStart) + out.slice(Math.min(out.length, lineEnd + 1))
    : out.slice(0, lineStart) + line + out.slice(lineEnd);
  return rebuilt.replace(/\n{3,}/g, "\n\n").replace(/\s+$/, "");
}

// The sentence as it stands in the section, bold markers included; null when
// it cannot be found.
export function originalOf(s: RepairSections, section: RepairSection, sentence: string): string | null {
  if (section === "projects") {
    for (const list of Object.values(s.projects)) {
      for (const b of list) {
        if (typeof b !== "string") continue;
        const r = locate(b, sentence);
        if (r) return b.slice(r[0], r[1]);
      }
    }
    return null;
  }
  const r = locate(s[section], sentence);
  return r ? s[section].slice(r[0], r[1]) : null;
}

export function applyToSection(s: RepairSections, section: RepairSection, sentence: string, replacement: string): RepairSections | null {
  if (section === "projects") {
    for (const [key, list] of Object.entries(s.projects)) {
      const idx = list.findIndex((b) => typeof b === "string" && locate(b, sentence));
      if (idx === -1) continue;
      const next = replaceSentence(list[idx], sentence, replacement);
      if (next === null) continue;
      const bullets = [...list];
      if (isEmptyLine(next)) bullets.splice(idx, 1);
      else bullets[idx] = next;
      return { ...s, projects: { ...s.projects, [key]: bullets } };
    }
    return null;
  }
  const next = replaceSentence(s[section], sentence, replacement);
  return next === null ? null : { ...s, [section]: next };
}

// A model replacement is plain text; the bold spans of the sentence it
// replaces are put back around the same words when those words survive
// (the experience bullets bold their figures).
export function rebold(original: string, replacement: string): string {
  let out = replacement;
  for (const m of original.matchAll(/\*\*([^*\n]+?)\*\*/g)) {
    const span = m[1].trim();
    if (!span) continue;
    let from = 0;
    for (;;) {
      const at = out.indexOf(span, from);
      if (at === -1) break;
      const inBold = (out.slice(0, at).match(/\*\*/g) ?? []).length % 2 === 1;
      if (!inBold) {
        out = `${out.slice(0, at)}**${span}**${out.slice(at + span.length)}`;
        break;
      }
      from = at + span.length;
    }
  }
  return out;
}

// The words `after` dropped from `before` and the words it brought in, by a
// word-level longest common subsequence (case-insensitive, case kept).
// "LLM/RAG knowledge" → "LLM knowledge" removed ["RAG"].
export function wordChanges(before: string, after: string): { removed: string[]; added: string[] } {
  const split = (t: string) =>
    stripBold(t)
      .split(/[\s/,;()|]+/)
      .map((w) => w.replace(/^[^\w£$€#+]+|[^\w%+#]+$/g, ""))
      .filter(Boolean);
  const a = split(before);
  const b = split(after);
  const al = a.map((w) => w.toLowerCase());
  const bl = b.map((w) => w.toLowerCase());
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) dp[i][j] = al[i] === bl[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  const removed: string[] = [];
  const added: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (al[i] === bl[j]) {
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) removed.push(a[i++]);
    else added.push(b[j++]);
  }
  removed.push(...a.slice(i));
  added.push(...b.slice(j));
  return { removed, added };
}

// ── Stage 1: surgical removal ────────────────────────────────────────────────

const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A "Label: a | b | c" line (the skills section): the items mentioning the
// skill go, the label and the separator stay. At least one item must remain.
type Mentions = (text: string, skill: string) => boolean;

// `dualSplit` (a grouped line, lib/formatStyles): commas and pipes both
// separate, brackets kept whole, and the kept items are written back with
// commas — the grouped block's own separator.
function trimListLine(line: string, skill: string, mentions: Mentions = skillMentioned, dualSplit = false): string {
  const m = /^(\s*(?:\*\*)?[^:|]{1,40}:(?:\*\*)?\s*)?([\s\S]*)$/.exec(line)!;
  const label = m[1] ?? "";
  const body = m[2];
  const sep = /\s\|\s/.test(body) ? "|" : body.includes("·") ? "·" : body.includes(",") ? "," : null;
  if (dualSplit && sep) {
    const items = splitItems(body, true);
    const kept = items.filter((x) => !mentions(stripBold(x), skill));
    if (kept.length === items.length || kept.length === 0) return line;
    return label + kept.join(", ");
  }
  if (!sep) return line;
  const items = body.split(sep === "," ? /\s*,\s*/ : new RegExp(`\\s*${esc(sep)}\\s*`)).filter((x) => x.trim());
  const kept = items.filter((x) => !mentions(stripBold(x), skill));
  if (kept.length === items.length || kept.length === 0) return line;
  return label + kept.join(sep === "," ? ", " : ` ${sep} `);
}

// The sentence with the skills' own words removed where that is exact, or
// null when no exact removal clears every one of them. `listLine`: the
// sentence is a skills-section line, whose items are the unit of removal.
export function removeSkillMentions(sentence: string, skills: string[], listLine = false, mentions: Mentions = skillMentioned, dualSplit = false): string | null {
  let out = sentence;
  for (const skill of skills) {
    if (listLine) {
      out = trimListLine(out, skill, mentions, dualSplit);
      continue;
    }
    const forms = [...new Set([skill, ...distinctiveTokens(skill)])].filter((f) => f.length >= 2).sort((a, b) => b.length - a.length);
    for (const f of forms) {
      const t = esc(f);
      // A slash pair keeps its other half: "LLM/RAG" → "LLM", "RAG/LLM" → "LLM".
      out = out.replace(new RegExp(`([A-Za-z0-9][\\w.+#-]*)\\s*/\\s*${t}(?![\\w])`, "gi"), "$1");
      out = out.replace(new RegExp(`(?<![\\w])${t}\\s*/\\s*([A-Za-z0-9][\\w.+#-]*)`, "gi"), "$1");
    }
    // Bracketed lists lose the flagged items.
    out = out.replace(/\s*\(([^()]*)\)/g, (whole, inner: string) => {
      const items = inner.split(/\s*,\s*|\s+and\s+/).map((x) => x.trim()).filter(Boolean);
      const kept = items.filter((x) => !mentions(stripBold(x), skill));
      if (kept.length === items.length) return whole;
      return kept.length ? ` (${kept.join(", ")})` : "";
    });
    // "|" lists inside a sentence: the flagged item goes, a label stays.
    if (/\s\|\s/.test(out)) out = trimListLine(out, skill, mentions);
    // A plain list item that is exactly the skill: "Python, RAG, Redis",
    // "Python, RAG and Redis", "Python and RAG." The last item of "A, B and C"
    // rejoins as "A and B".
    for (const f of forms) {
      const t = esc(f);
      out = out.replace(new RegExp(`\\s*,\\s*${t}(?![\\w])(?=\\s*(?:,|and\\b|[.;)]|$))`, "gi"), "");
      out = out.replace(new RegExp(`,\\s*([^,]+?)\\s+and\\s+${t}(?![\\w])(?=\\s*(?:[.;,)]|$))`, "gi"), " and $1");
      out = out.replace(new RegExp(`\\s+and\\s+${t}(?![\\w])(?=\\s*(?:[.;,)]|$))`, "gi"), "");
    }
  }
  out = tidyLine(out);
  if (isBrokenSentence(out)) return null;
  if (out === sentence.trim() || skills.some((sk) => mentions(stripBold(out), sk))) return null;
  return out;
}

// Apply the exact removals to every item that is only about skills (a
// figure needs the model or the drop). Works on the sentence as it stands
// in the section, so bold markers around kept words stay.
export function surgicalPass(s: RepairSections, items: RepairItem[], registry?: ClaimsRegistry | null, shape: SkillsShape = FLAT_SKILLS): { sections: RepairSections; changes: RepairChange[] } {
  const registered = registryMentions(registry);
  let cur = s;
  const changes: RepairChange[] = [];
  for (const it of items) {
    if (it.skills.length === 0 || it.figures.length > 0) continue;
    const orig = originalOf(cur, it.section, it.sentence);
    if (orig === null) continue;
    const trimmed = removeSkillMentions(orig, it.skills, it.section === "skills", mentionsFor(it, registered), shape.grouped && it.section === "skills");
    if (trimmed === null) continue;
    const next = applyToSection(cur, it.section, it.sentence, trimmed);
    if (!next) continue;
    cur = next;
    const after = stripBold(trimmed);
    changes.push({ section: it.section, before: it.sentence, after, how: "trimmed", ...wordChanges(it.sentence, after) });
  }
  return { sections: cur, changes };
}

// Run the surgical pass until it stops finding anything (a trim can expose
// the next rule the same skill breaks). Bounded.
export function surgicalUntilStable(
  s: RepairSections,
  registry: ClaimsRegistry | null,
  sources: (string | null | undefined)[],
  jd: string,
  grafts: GraftRule[] = [],
  shape: SkillsShape = FLAT_SKILLS,
  scope: RepairScope = "all"
): { sections: RepairSections; changes: RepairChange[] } {
  let cur = s;
  const changes: RepairChange[] = [];
  for (let round = 0; round < 4; round++) {
    const pass = surgicalPass(cur, listRepairs(cur, checkSections(cur, registry, sources, jd, grafts, shape), registry, shape, scope), registry, shape);
    if (pass.changes.length === 0) break;
    cur = pass.sections;
    changes.push(...pass.changes);
  }
  return { sections: cur, changes };
}

// ── Stage 2: the model's edits ───────────────────────────────────────────────

export type RepairEdits = Map<string, string>;

// {"edits":[{"id":"r1","replacement":"…"}]} → id → replacement, for known
// ids only; a replacement is one sentence, bounded, with no bullet glyph.
export function normalizeRepairEdits(raw: unknown, items: RepairItem[]): RepairEdits {
  const out: RepairEdits = new Map();
  const ids = new Set(items.map((i) => i.id));
  const list = raw && typeof raw === "object" && Array.isArray((raw as { edits?: unknown }).edits) ? (raw as { edits: unknown[] }).edits : [];
  for (const e of list) {
    if (!e || typeof e !== "object") continue;
    const id = (e as { id?: unknown }).id;
    const rep = (e as { replacement?: unknown }).replacement;
    if (typeof id !== "string" || !ids.has(id) || typeof rep !== "string") continue;
    out.set(id, rep.replace(BULLET_RE, "").replace(/\s+/g, " ").trim().slice(0, 600));
  }
  return out;
}

// Whether a replacement breaks no rule on its own: no skill above its level
// and no figure absent from the sources (the letter may also quote the
// posting). A rewrite that fails is not applied.
export function replacementPasses(
  replacement: string,
  section: RepairSection,
  registry: ClaimsRegistry | null,
  sources: (string | null | undefined)[],
  jd: string,
  grafts: GraftRule[] = [],
  shape: SkillsShape = FLAT_SKILLS
): boolean {
  if (!replacement.trim()) return true;
  const letter = section === "coverLetter";
  const c = checkClaims(
    [
      {
        where: letter ? "coverLetter" : "cv",
        text: section === "skills" ? stripGroupLabels(replacement, shape) : replacement,
        experience: section === "experience" ? replacement : undefined,
        skills: section === "skills" ? replacement : undefined,
        skillsShape: shape,
        extraSources: letter ? [jd] : undefined,
      },
    ],
    registry,
    sources,
    grafts
  );
  return c.skillViolations.length === 0 && !c.numberViolations.some((n) => n.kind === "absent" || n.kind === "combined");
}

export function applyModelEdits(
  s: RepairSections,
  items: RepairItem[],
  edits: RepairEdits,
  accept: (item: RepairItem, replacement: string) => boolean = () => true
): { sections: RepairSections; changes: RepairChange[]; rejected: number } {
  let cur = s;
  const changes: RepairChange[] = [];
  let rejected = 0;
  for (const it of items) {
    const rep = edits.get(it.id);
    if (rep === undefined) continue;
    if (!accept(it, rep)) {
      rejected++;
      continue;
    }
    const orig = originalOf(cur, it.section, it.sentence);
    const next = applyToSection(cur, it.section, it.sentence, rep && orig ? rebold(orig, rep) : rep);
    if (!next) continue;
    cur = next;
    changes.push(
      rep
        ? { section: it.section, before: it.sentence, after: rep, how: "rewritten", ...wordChanges(it.sentence, rep) }
        : { section: it.section, before: it.sentence, after: "", how: "removed" }
    );
  }
  return { sections: cur, changes, rejected };
}

// ── Stage 3: drop what still fails ───────────────────────────────────────────

export function dropPass(s: RepairSections, items: RepairItem[]): { sections: RepairSections; changes: RepairChange[] } {
  let cur = s;
  const changes: RepairChange[] = [];
  for (const it of items) {
    const next = applyToSection(cur, it.section, it.sentence, "");
    if (!next) continue;
    cur = next;
    changes.push({ section: it.section, before: it.sentence, after: "", how: "removed" });
  }
  return { sections: cur, changes };
}

// Trim, then drop, until the check has nothing left to list (bounded: each
// round changes at least one sentence, and a removed sentence cannot be
// listed again). `cvText` is the user's own CV: an invented figure is cut
// out of its clause first, then the matching CV line is put back, and only
// then is the sentence dropped. A job that had bullets does not end with none
// when the CV still has bullets for that job.
export function dropUntilClean(
  s: RepairSections,
  registry: ClaimsRegistry | null,
  sources: (string | null | undefined)[],
  jd: string,
  grafts: GraftRule[] = [],
  shape: SkillsShape = FLAT_SKILLS,
  scope: RepairScope = "all",
  cvText = ""
): { sections: RepairSections; changes: RepairChange[] } {
  let cur = s;
  const changes: RepairChange[] = [];
  for (let round = 0; round < 6; round++) {
    const trimmed = surgicalUntilStable(cur, registry, sources, jd, grafts, shape, scope);
    cur = trimmed.sections;
    changes.push(...trimmed.changes);
    let items = listRepairs(cur, checkSections(cur, registry, sources, jd, grafts, shape), registry, shape, scope);
    if (items.length === 0) break;
    if (scope === "invented" && cvText) {
      const saved = salvageFigureSentences(cur, items, cvText);
      if (saved !== cur) {
        cur = saved;
        items = listRepairs(cur, checkSections(cur, registry, sources, jd, grafts, shape), registry, shape, scope);
        if (items.length === 0) break;
      }
    }
    if (scope === "invented") {
      const excised = exciseInventedSkills(cur, items, cvText);
      if (excised !== cur) {
        cur = excised;
        items = listRepairs(cur, checkSections(cur, registry, sources, jd, grafts, shape), registry, shape, scope);
        if (items.length === 0) break;
      }
    }
    const dropped = dropPass(cur, items);
    if (dropped.changes.length === 0) break;
    cur = dropped.sections;
    changes.push(...dropped.changes);
  }
  if (scope === "invented" && cvText && cur.experience !== s.experience) {
    cur = { ...cur, experience: restoreEmptiedJobs(s.experience, cur.experience, cvText) };
  }
  return { sections: cur, changes };
}

const JOB_BULLET_RE = /^\s*[•▪●◦\-*]\s+/;

// The invented figure's own clause goes. Null when that would not leave a
// whole sentence (the figure opens the sentence, or the remainder is a fragment).
export function cutInventedClause(sentence: string, figure: string): string | null {
  const at = sentence.toLowerCase().indexOf(figure.toLowerCase());
  if (at < 0) return null;
  const before = sentence.slice(0, at);
  const re = /,\s+|;\s+|\s+\band\b\s+/gi;
  let start = -1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(before))) start = m.index;
  if (start < 0) return null;
  const after = sentence.slice(at + figure.length);
  const next = after.search(/[,;]/);
  const end = next === -1 ? sentence.length : at + figure.length + next;
  let kept = (sentence.slice(0, start) + sentence.slice(end)).replace(/\s{2,}/g, " ").replace(/\s+([,.;])/g, "$1").trim();
  kept = kept.replace(/[,;]\s*$/, "").trim();
  if (!/[.!?]$/.test(kept)) kept += ".";
  if (isBrokenSentence(kept) || kept.toLowerCase().includes(figure.toLowerCase())) return null;
  return kept;
}

function masterLineFor(sentence: string, figures: string[], cv: string): string | null {
  const invented = new Set(figures.map((f) => f.toLowerCase()));
  const trueFigs = extractFigures(sentence)
    .map((f) => f.text)
    .filter((f) => !invented.has(f.toLowerCase()));
  if (trueFigs.length === 0) return null;
  for (const raw of cv.split(/\n/)) {
    const line = raw.trim();
    if (line.length < 8) continue;
    const hay = line.toLowerCase();
    if (!trueFigs.every((f) => hay.includes(f.toLowerCase()))) continue;
    if (figures.some((f) => hay.includes(f.toLowerCase()))) continue;
    return line.replace(JOB_BULLET_RE, "").trim();
  }
  return null;
}

function salvageSentence(sentence: string, figures: string[], cv: string): string | null {
  let cur = sentence;
  let cutOne = false;
  for (const fig of figures) {
    if (!cur.toLowerCase().includes(fig.toLowerCase())) continue;
    const cut = cutInventedClause(cur, fig);
    if (!cut) return masterLineFor(sentence, figures, cv);
    cur = cut;
    cutOne = true;
  }
  if (!cutOne || figures.some((f) => cur.toLowerCase().includes(f.toLowerCase())) || isBrokenSentence(cur)) {
    return masterLineFor(sentence, figures, cv);
  }
  return cur;
}

function salvageFigureSentences(s: RepairSections, items: RepairItem[], cv: string): RepairSections {
  let cur = s;
  for (const it of items) {
    if (it.figures.length === 0) continue;
    const next = salvageSentence(it.sentence, it.figures, cv);
    if (!next || next === it.sentence) continue;
    const applied = applyToSection(cur, it.section, it.sentence, next);
    if (applied) cur = applied;
  }
  return cur;
}

// A prose sentence that names a learning skill. A list loses that item and is
// rejoined with "and". A skill after a preposition or a verb takes that
// phrase with it ("on Kubernetes", "and deployed Kubernetes"). Null when the
// remainder is not a clean sentence.
const PREPOSITIONS = new Set(["on", "in", "with", "for", "of", "to", "by", "from", "via", "using", "into", "onto", "across", "under", "over", "through", "around", "about", "without", "within", "after", "before", "during", "per", "at"]);

type ProseTok = { text: string; start: number; end: number };

function proseTokens(sentence: string): ProseTok[] {
  const out: ProseTok[] = [];
  // A dot stays inside Node.js and .NET. The sentence's own full stop does not.
  const re = /(?:[A-Za-z0-9]|[.](?=[A-Za-z0-9]))(?:[A-Za-z0-9+#]|[.](?=[A-Za-z0-9]))*|[,.;]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sentence))) out.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  return out;
}

function isListName(t: ProseTok): boolean {
  return /^[A-Z0-9]/.test(t.text) || /[.+#]/.test(t.text);
}

function isListSep(t: ProseTok | undefined): boolean {
  return !!t && (t.text === "," || /^(?:and|or)$/i.test(t.text));
}

function skillAt(tokens: ProseTok[], skill: string): { i: number; n: number } | null {
  const parts = skill.toLowerCase().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  for (let i = 0; i <= tokens.length - parts.length; i++) {
    const slice = tokens.slice(i, i + parts.length);
    if (slice.some((t) => t.text === "," || t.text === "." || t.text === ";")) continue;
    if (slice.map((t) => t.text.toLowerCase()).join(" ") === parts.join(" ")) return { i, n: parts.length };
  }
  return null;
}

function rejoinList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function tidyProse(sentence: string, hadStop: boolean): string {
  let out = sentence.replace(/\s{2,}/g, " ").replace(/\s+([,.;])/g, "$1").replace(/\(\s*\)/g, "").replace(/,\s*,/g, ",").trim();
  out = out.replace(/[,:;]\s*$/g, "").replace(/^\s*(?:and|or|but)\s+/i, "").trim();
  if (hadStop && out && !/[.!?]$/.test(out)) out += ".";
  return out;
}

function acceptCut(out: string, sentence: string, skills: string[]): string | null {
  const hadStop = /[.!?]\s*$/.test(sentence.trim());
  const tidy = tidyProse(out, hadStop);
  if (!tidy || isBrokenSentence(tidy) || skills.some((sk) => skillMentioned(tidy, sk))) return null;
  return tidy;
}

function exciseOne(sentence: string, skill: string): string | null {
  const tokens = proseTokens(sentence);
  const at = skillAt(tokens, skill);
  if (!at) return null;
  const { i, n } = at;
  const before = tokens[i - 1];
  const after = tokens[i + n];
  const wholeItem = (!before || isListSep(before) || before.text === ";") && (!after || isListSep(after) || after.text === "." || after.text === ";");
  const inList = wholeItem && (isListSep(before) || isListSep(after));
  if (inList) {
    const items: { a: number; b: number }[] = [{ a: i, b: i + n }];
    let p = i;
    while (p > 0 && isListSep(tokens[p - 1])) {
      let q = p - 1;
      while (q >= 0 && isListSep(tokens[q])) q--;
      if (q < 0) break;
      let a = q;
      const prev = tokens[q - 1];
      const openPrefix = !!prev && !isListSep(prev) && prev.text !== "." && prev.text !== ";";
      if (openPrefix) {
        while (a > 0 && isListName(tokens[a - 1]) && !isListSep(tokens[a - 1])) a--;
      } else {
        while (a > 0 && !isListSep(tokens[a - 1]) && tokens[a - 1].text !== "." && tokens[a - 1].text !== ";") a--;
      }
      items.unshift({ a, b: q + 1 });
      p = a;
      if (openPrefix) break;
    }
    p = i + n;
    while (p < tokens.length && isListSep(tokens[p])) {
      let q = p;
      while (q < tokens.length && isListSep(tokens[q])) q++;
      if (q >= tokens.length || tokens[q].text === "." || tokens[q].text === ";") break;
      let b = q + 1;
      while (b < tokens.length && !isListSep(tokens[b]) && tokens[b].text !== "." && tokens[b].text !== ";") b++;
      items.push({ a: q, b });
      p = b;
    }
    const kept = items.filter((it) => !(it.a === i && it.b === i + n)).map((it) => tokens.slice(it.a, it.b).map((t) => t.text).join(" "));
    if (kept.length === 0) return null;
    const from = tokens[items[0].a].start;
    const to = tokens[items[items.length - 1].b - 1].end;
    return acceptCut(sentence.slice(0, from) + rejoinList(kept) + sentence.slice(to), sentence, [skill]);
  }
  if (!before) return null;
  let from = before.start;
  let to = tokens[i + n - 1].end;
  if (PREPOSITIONS.has(before.text.toLowerCase())) {
    // "on Kubernetes" — the preposition goes with the skill.
  } else if (/^(?:and|or|but)$/i.test(before.text)) {
    const next = tokens[i + n];
    const afterNext = tokens[i + n + 1];
    if (next && !isListSep(next) && next.text !== "." && next.text !== ";" && (!afterNext || afterNext.text === "." || afterNext.text === ";" || isListSep(afterNext))) {
      to = next.end;
    }
  } else {
    const earlier = tokens[i - 2];
    if (earlier && /^(?:and|or|but)$/i.test(earlier.text)) from = earlier.start;
  }
  return acceptCut(sentence.slice(0, from) + sentence.slice(to), sentence, [skill]);
}

function exciseSkills(sentence: string, skills: string[]): string | null {
  let out = sentence;
  for (const skill of skills) {
    const next = exciseOne(out, skill);
    if (!next) return null;
    out = next;
  }
  return out === sentence ? null : out;
}

function exciseInventedSkills(s: RepairSections, items: RepairItem[], cv: string): RepairSections {
  let cur = s;
  for (const it of items) {
    if (it.figures.length > 0 || it.skills.length === 0) continue;
    let next = exciseSkills(it.sentence, it.skills);
    if (!next && cv) {
      const line = closestCvLine(cv, it.sentence);
      if (line && !isBrokenSentence(line) && !it.skills.some((sk) => skillMentioned(line, sk))) next = line;
    }
    if (!next) continue;
    const applied = applyToSection(cur, it.section, it.sentence, next);
    if (applied) cur = applied;
  }
  return cur;
}

function isJobHeader(line: string): boolean {
  return /\|/.test(line) && /\b(?:19|20)\d{2}|present/i.test(line);
}

function jobKey(header: string): string {
  return header
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !/^(?:19|20)\d{2}$/.test(w) && !/^(engineer|developer|intern|placement|junior|senior|present)$/.test(w))
    .sort()
    .join(" ");
}

function jobsWithBullets(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let key = "";
  let bullets: string[] = [];
  const flush = () => {
    if (key && bullets.length > 0 && !out.has(key)) out.set(key, bullets);
  };
  for (const raw of text.split("\n")) {
    const t = raw.trim();
    if (!t) continue;
    if (JOB_BULLET_RE.test(t)) {
      if (key) bullets.push(t);
      continue;
    }
    if (isJobHeader(t)) {
      flush();
      key = jobKey(t);
      bullets = [];
    }
  }
  flush();
  return out;
}

function restoreEmptiedJobs(original: string, current: string, cv: string): string {
  const had = jobsWithBullets(original);
  const master = jobsWithBullets(cv);
  const lines = current.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    const t = lines[i].trim();
    if (!isJobHeader(t)) continue;
    const key = jobKey(t);
    let bullets = 0;
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j].trim();
      if (!next) continue;
      if (isJobHeader(next)) break;
      if (JOB_BULLET_RE.test(next)) bullets++;
    }
    const back = master.get(key);
    if (bullets === 0 && had.has(key) && back && back.length > 0) out.push(...back);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n");
}

export type LeftOutClaim = { item: string; reason: string; cvLine: string | null };

const CLOSE_STOP = new Set([
  "with", "from", "that", "this", "your", "have", "been", "were", "they", "their", "into", "about", "after", "before",
  "while", "which", "when", "where", "than", "then", "also", "only", "just", "over", "under", "and", "the", "for",
  "you", "our", "not", "but", "are", "was", "has", "had", "using", "used",
]);

// The closest line of the user's own CV, or null when nothing in it mentions this.
export function closestCvLine(cv: string, needle: string): string | null {
  const words = [...new Set((needle || "").toLowerCase().split(/[^a-z0-9+#]+/).filter((w) => w.length >= 4 && !CLOSE_STOP.has(w)))];
  if (words.length === 0) return null;
  let best: { line: string; score: number } | null = null;
  for (const raw of (cv || "").split(/\r?\n/)) {
    const line = raw.trim().replace(/^[•▪●◦\-*]\s+/, "");
    if (line.length < 8) continue;
    const hay = line.toLowerCase();
    let score = 0;
    for (const w of words) if (hay.includes(w)) score++;
    if (score === 0) continue;
    if (!best || score > best.score) best = { line, score };
  }
  if (!best || best.score < 2) return null;
  return best.line;
}

// Last step of a tailor: remove invented figures and tools the CV never shows.
// Placement rules are left for the writer. Each removal is one quiet line.
export function repairInvented(
  s: RepairSections,
  registry: ClaimsRegistry | null,
  sources: (string | null | undefined)[],
  jd: string,
  grafts: GraftRule[] = [],
  shape: SkillsShape = FLAT_SKILLS,
  cvText = ""
): { sections: RepairSections; leftOut: LeftOutClaim[] } {
  const before = listRepairs(s, checkSections(s, registry, sources, jd, grafts, shape), registry, shape, "invented");
  const cleaned = dropUntilClean(s, registry, sources, jd, grafts, shape, "invented", cvText);
  const learningProblem = SKILL_RULE_TEXT.learning_anywhere;
  const leftOut: LeftOutClaim[] = before.map((it) => {
    const learning = it.figures.length === 0 && it.absent.length === 0 && it.problems.some((p) => p.includes(learningProblem));
    const item = (learning ? it.skills[0] : it.figures[0] || it.absent[0] || it.skills[0]) || it.sentence.slice(0, 80);
    const reason = learning ? "Your CV says you are still learning this" : it.figures.length > 0 ? "This figure is not in your CV" : "Your CV does not show this";
    return { item, reason, cvLine: closestCvLine(cvText, `${item} ${it.sentence}`) };
  });
  return { sections: cleaned.sections, leftOut };
}
