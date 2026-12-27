// Phrases a CV or letter must never carry (4 Nov 2026, Chunk 12). Import-free,
// tests/retiredClaims.
//
// CareerSet runs on 3 and 4 Nov printed wording the owner had taken out of their CV.
// Each user keeps their own list (user_settings.preferences.retiredClaims, on
// Customize), because the wording is theirs: a rule written into the code would put
// one person's job title on another person's CV. The list only ever removes or
// replaces what the user named. No model call and no prompt change.
//
// /api/tailor fixes what it can on the finished text; /app and the download routes
// hold the file while anything on the list is still in what the user can edit, and the
// routes fix what they cannot (a project's tech line, the education), so an old tracker
// snapshot cannot bring it back and never gets stuck. BUILT_IN holds the two phrases no
// CV should ever print, for every user: both come from a removed letter point, not from
// anyone's history.

export type RetiredClaim = { phrase: string; replacement: string | null };

export const MAX_RETIRED_CLAIMS = 40;
export const MAX_RETIRED_CHARS = 200;
const MIN_PHRASE_CHARS = 2;
const ARROW_RE = /\s*(?:=>|→)\s*/;

export const BUILT_IN_RULES: readonly RetiredClaim[] = [
  { phrase: "listed in my functional competencies", replacement: null },
  { phrase: "these are the one areas", replacement: "this is the one area" },
  { phrase: "the one areas", replacement: "the one area" },
];

/** One rule a line: "phrase", or "phrase => what to write instead". */
export function parseRetiredClaims(text: unknown): RetiredClaim[] {
  if (typeof text !== "string") return [];
  const out: RetiredClaim[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const [phrasePart, ...rest] = raw.split(ARROW_RE);
    const phrase = phrasePart.trim().slice(0, MAX_RETIRED_CHARS);
    if (phrase.length < MIN_PHRASE_CHARS) continue;
    const key = phrase.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const replacement = rest.join(" ").trim().slice(0, MAX_RETIRED_CHARS);
    out.push({ phrase, replacement: replacement || null });
    if (out.length >= MAX_RETIRED_CLAIMS) break;
  }
  return out;
}

export function formatRetiredClaims(rules: readonly RetiredClaim[]): string {
  return rules.map((r) => (r.replacement ? `${r.phrase} => ${r.replacement}` : r.phrase)).join("\n");
}

/** A stored value re-bounded on read: the user can write their own row. */
export function normalizeRetiredClaims(value: unknown): RetiredClaim[] {
  if (!Array.isArray(value)) return [];
  const lines = value
    .filter((v): v is { phrase: unknown; replacement?: unknown } => !!v && typeof v === "object")
    .map((v) => {
      const phrase = typeof v.phrase === "string" ? v.phrase.replace(/\s+/g, " ").trim() : "";
      const replacement = typeof v.replacement === "string" ? v.replacement.replace(/\s+/g, " ").trim() : "";
      return replacement ? `${phrase} => ${replacement}` : phrase;
    });
  return parseRetiredClaims(lines.join("\n"));
}

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// A space, hyphen or dash in a phrase matches any of them on one line, bold markers
// between words are ignored and a straight apostrophe matches a curly one: "exactly
// once" is "exactly-once", "idempotent **Stripe**" is the phrase.
function phraseRe(phrase: string): RegExp {
  const body = phrase
    .trim()
    .split(/[\s\-–—]+/)
    .map((word) => esc(word).replace(/['’]/g, "['’]"))
    .join("[ \\t\\-–—*]+");
  return new RegExp(`(?<![A-Za-z0-9])${body}(?![A-Za-z0-9])`, "gi");
}

// Longest first, so "these are the one areas" is read before "the one areas".
function allRules(rules: readonly RetiredClaim[]): RetiredClaim[] {
  return [...rules, ...BUILT_IN_RULES].sort((a, b) => b.phrase.length - a.phrase.length);
}

// "React => React.js": where the replacement is already written, the phrase inside it
// is not a hit, or the rule would rewrite its own result and hold the file for ever.
function insideReplacement(text: string, offset: number, rule: RetiredClaim): boolean {
  if (!rule.replacement) return false;
  const lead = rule.replacement.toLowerCase().indexOf(rule.phrase.toLowerCase());
  if (lead < 0) return false;
  return text.slice(offset - lead, offset - lead + rule.replacement.length).toLowerCase() === rule.replacement.toLowerCase();
}

function hasHit(text: string, rule: RetiredClaim): boolean {
  for (const m of text.matchAll(phraseRe(rule.phrase))) if (!insideReplacement(text, m.index ?? 0, rule)) return true;
  return false;
}

/** The phrases still present in a text. */
export function findRetired(text: string, rules: readonly RetiredClaim[]): string[] {
  const t = text ?? "";
  const out: string[] = [];
  for (const rule of allRules(rules)) {
    if (hasHit(t, rule) && !out.some((p) => p.toLowerCase() === rule.phrase.toLowerCase())) out.push(rule.phrase);
  }
  return out;
}

function matchCase(replacement: string, found: string): string {
  return /^[A-Z]/.test(found) && /^[a-z]/.test(replacement) ? replacement.charAt(0).toUpperCase() + replacement.slice(1) : replacement;
}

const BULLET_RE = /^(\s*(?:[•\-*·▪◦–]|\d{1,2}[.)])\s+)/;
// A job header (two pipes ending in a date, or the preview's marker) is never deleted:
// the check reports it instead, and the user decides.
const isHeaderLine = (line: string) => line.includes("@@JOB@@") || ((line.match(/\|/g) ?? []).length >= 2 && /\b(?:19|20)\d{2}\b|\bpresent\b/i.test(line.slice(line.lastIndexOf("|"))));
const MAX_LIST_ITEM_WORDS = 6;
const MIN_UNLABELLED_ITEMS = 3;

// Items and the separator after each, outside brackets: "AWS (Lambda, S3), Docker" is two.
function splitListItems(text: string): { item: string; separator: string }[] {
  const out: { item: string; separator: string }[] = [];
  let depth = 0;
  let current = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && /[,|;]/.test(ch)) {
      const space = /^\s*/.exec(text.slice(i + 1))?.[0] ?? "";
      const lead = /\s*$/.exec(current)?.[0] ?? "";
      out.push({ item: current.trimEnd(), separator: lead + ch + space });
      i += space.length;
      current = "";
    } else {
      current += ch;
    }
  }
  out.push({ item: current, separator: "" });
  return out;
}

// One item goes, not the line, when the line reads as a list: "Label: a, b, c" or, with
// no label, three or more short items. A sentence is never a list.
function dropFromList(line: string, re: RegExp): string | null {
  const labelled = /^(\s*\*{0,2}[^:,|]{1,40}:\*{0,2}\s*)(.+)$/.exec(line);
  const bullet = BULLET_RE.exec(line)?.[1] ?? "";
  const label = labelled ? labelled[1] : bullet;
  const body = labelled ? labelled[2] : line.slice(bullet.length);
  if (/[.!?]\s*$/.test(body)) return null;
  const items = splitListItems(body);
  if (items.length < (labelled ? 2 : MIN_UNLABELLED_ITEMS)) return null;
  if (items.some(({ item }) => item.trim().split(/\s+/).length > MAX_LIST_ITEM_WORDS)) return null;
  const kept = items.filter(({ item }) => {
    re.lastIndex = 0;
    return !re.test(item);
  });
  if (kept.length === items.length || kept.length === 0) return null;
  return label + kept.map(({ item, separator }, i) => (i === kept.length - 1 ? item : item + separator)).join("");
}

function dropSentences(line: string, re: RegExp): string {
  const bullet = BULLET_RE.exec(line)?.[1] ?? "";
  const body = line.slice(bullet.length);
  const kept = body.split(/(?<=[.!?])\s+/).filter((sentence) => {
    re.lastIndex = 0;
    return !re.test(sentence);
  });
  return kept.length > 0 ? bullet + kept.join(" ") : "";
}

export type RetiredReport = { replaced: { from: string; to: string }[]; removed: string[] };

/**
 * The text with each rule applied: a replacement where the rule gives one; otherwise
 * the list item, the sentence, or the bullet that says it goes. A job header is left
 * for the check to report.
 */
export function applyRetired(text: string, rules: readonly RetiredClaim[]): { text: string; report: RetiredReport } {
  const report: RetiredReport = { replaced: [], removed: [] };
  let out = text ?? "";
  for (const rule of allRules(rules)) {
    if (!hasHit(out, rule)) continue;
    const re = phraseRe(rule.phrase);
    if (rule.replacement !== null) {
      const to = rule.replacement;
      const before = out;
      out = out.split("\n").map(line => isHeaderLine(line) ? line :
        line.replace(re, (found, offset) => insideReplacement(line, offset, rule) ? found : matchCase(to, found))
      ).join("\n");
      if (out !== before) report.replaced.push({ from: rule.phrase, to });
      continue;
    }
    let removed = false;
    out = out
      .split("\n")
      .flatMap((line) => {
        re.lastIndex = 0;
        if (!re.test(line) || isHeaderLine(line)) return [line];
        removed = true;
        const trimmed = dropFromList(line, re) ?? dropSentences(line, re);
        return trimmed.trim() ? [trimmed] : [];
      })
      .join("\n");
    if (removed) report.removed.push(rule.phrase);
  }
  return { text: out, report };
}

/** Project bullets, keyed by index: a bullet that says nothing else goes. */
export function applyRetiredToBullets(projects: Record<string, unknown> | null | undefined, rules: readonly RetiredClaim[]): { projects: Record<string, unknown>; report: RetiredReport } {
  const report: RetiredReport = { replaced: [], removed: [] };
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(projects ?? {})) {
    if (!Array.isArray(value)) {
      out[key] = value;
      continue;
    }
    out[key] = value.flatMap((bullet) => {
      if (typeof bullet !== "string") return [bullet];
      const r = applyRetired(bullet, rules);
      report.replaced.push(...r.report.replaced);
      report.removed.push(...r.report.removed);
      return r.text.trim() ? [r.text] : [];
    });
  }
  return { projects: out, report };
}

// Addresses and names are never rewritten, and a project's name is the user's to edit in
// the preview, where the check holds it.
const NOT_DOCUMENT_TEXT: ReadonlySet<string> = new Set(["name", "title", "employer", "dates", "date", "email", "phone", "linkedin", "github", "website", "location", "links", "url", "version"]);

/**
 * What the preview does not let the user edit (the header line, a project's tech, the
 * education, certificates): the same rules, so a phrase there can never hold a download
 * with nothing the user could change.
 */
export function applyRetiredToProfile<T>(value: T, rules: readonly RetiredClaim[]): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return applyRetired(v, rules).text;
    if (Array.isArray(v)) return v.map(walk).filter((item) => item !== "");
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, item]) => {
      if (NOT_DOCUMENT_TEXT.has(k)) return [k, item];
      if (k === "tagline" && typeof item === "string") return [k, editWording("Headline", item, rules).text];
      return [k, walk(item)];
    }));
    return v;
  };
  return walk(value) as T;
}

// ── Where a never-say removal happened (JH-4, 24 Nov 2026) ───────────────────
// The list is already enforced in code (applyRetired runs on the headline, summary,
// skills, experience, project bullets and the letter in /api/tailor — see applyRetired
// above, which removes a phrase whatever the claims registry or the master CV say). What
// was missing is telling the user WHERE it acted, so the result-page notice can read
// "Removed because you asked us never to say it: OpenAI API (Skills)." — and so a removal
// from the Headline, whose report the route used to discard, is shown at all.

export type RetiredWhere = "Headline" | "Summary" | "Skills" | "Experience" | "Projects" | "Cover letter";
export type RetiredLocation = { where: RetiredWhere; phrase: string; kind: "removed" | "replaced"; to?: string };

/** Located removals/replacements from one section's report. */
export function locateRetired(where: RetiredWhere, report: RetiredReport): RetiredLocation[] {
  return [
    ...report.removed.map((phrase): RetiredLocation => ({ where, phrase, kind: "removed" })),
    ...report.replaced.map((r): RetiredLocation => ({ where, phrase: r.from, kind: "replaced", to: r.to })),
  ];
}

/** A stored `locations` value re-bounded on read (the user can write their own row). */
export function normalizeRetiredLocations(value: unknown): RetiredLocation[] {
  const WHERES: ReadonlySet<string> = new Set(["Headline", "Summary", "Skills", "Experience", "Projects", "Cover letter"]);
  if (!Array.isArray(value)) return [];
  const out: RetiredLocation[] = [];
  for (const v of value) {
    if (!v || typeof v !== "object") continue;
    const r = v as Record<string, unknown>;
    if (typeof r.where !== "string" || !WHERES.has(r.where) || typeof r.phrase !== "string" || !r.phrase.trim()) continue;
    const kind = r.kind === "replaced" ? "replaced" : "removed";
    out.push({ where: r.where as RetiredWhere, phrase: r.phrase.trim().slice(0, 200), kind, ...(kind === "replaced" && typeof r.to === "string" ? { to: r.to.slice(0, 200) } : {}) });
    if (out.length >= 40) break;
  }
  return out;
}

/**
 * The one-line result-page notice: each phrase the never-say list removed, with the
 * section(s) it was taken from. "" when nothing was removed (replacements keep their own
 * "now reads" line in the notice). One line, no new panel.
 */
export function neverSayNotice(located: readonly RetiredLocation[]): string {
  const wheres = new Map<string, Set<string>>();
  for (const l of located) {
    if (l.kind !== "removed") continue;
    if (!wheres.has(l.phrase)) wheres.set(l.phrase, new Set());
    wheres.get(l.phrase)!.add(l.where);
  }
  if (wheres.size === 0) return "";
  const parts = [...wheres].map(([phrase, where]) => `${phrase} (${[...where].join(", ")})`);
  return `Removed because you asked us never to say it: ${parts.join("; ")}.`;
}

export function mergeReports(...reports: RetiredReport[]): RetiredReport {
  const replaced = new Map<string, { from: string; to: string }>();
  const removed = new Set<string>();
  for (const r of reports) {
    for (const item of r.replaced) replaced.set(item.from.toLowerCase(), item);
    for (const phrase of r.removed) removed.add(phrase);
  }
  return { replaced: [...replaced.values()], removed: [...removed] };
}

/** The sentence beside a held download. */
export function retiredBlockMessage(phrases: readonly string[]): string {
  const list = phrases.slice(0, 3).map((p) => `"${p}"`).join(", ");
  return `This still says ${list}, which your list on My CV rules out. Edit it in the preview, then download.`;
}

// Generated documents use a small set of complete constructions. Anything
// outside them stays in the preview for findRetired and the download guard.
function wholeItem(text: string, re: RegExp): boolean {
  const item = text.trim().replace(/^\*\*(.+)\*\*$/, "$1");
  re.lastIndex = 0;
  return re.exec(item)?.[0] === item;
}

function omitListItem(line: string, re: RegExp, skills: boolean): string {
  const label = skills ? /^(?:\s*\*{0,2}[^:,|]{1,40}:\*{0,2}\s*)/.exec(line)?.[0] ?? "" : "";
  const items = splitListItems(line.slice(label.length));
  const kept = items.filter(({item}) => !wholeItem(item, re));
  if (kept.length === items.length) return line;
  if (!kept.length) return "";
  return label + kept.map(({item, separator}, i) => item + (i + 1 < kept.length ? separator : "")).join("");
}

function omitSentencePart(sentence: string, re: RegExp): string {
  const body = sentence.replace(/[.!?]$/, "");
  if (wholeItem(body, re) || wholeItem(sentence, re)) return "";
  re.lastIndex = 0;
  const matches = [...sentence.matchAll(re)];
  if (matches.length !== 1) return sentence;
  const hit = matches[0];
  const left = sentence.slice(0, hit.index);
  const right = sentence.slice(hit.index! + hit[0].length);
  if (/^['’+]/.test(right)) return sentence;

  // Only a complete availability sentence or a subordinate clause can go.
  if (/^(?:available[ -]+immediately|immediately[ -]+available)$/i.test(hit[0])
      && /^(?: for (?:(?:full|part)-time employment|(?:hybrid |remote |on-site )?(?:roles?|work|positions?))(?: in [\p{L} -]+)?)?[.!?]?$/iu.test(right)) {
    if (/^(?:(?:I am|I['’]m) )?$/i.test(left)) return "";
    const clause = /^(.+?)\s+(?:as|because) (?:I am|I['’]m) $/i.exec(left);
    if (clause) return clause[1] + (right.match(/[.!?]$/)?.[0] ?? "");
  }

  // Initial adjunct with an independent first-person clause following it.
  if (/^(?:At|On|With|Using) $/i.test(left) && /^,? I \w+/.test(right)) return right.replace(/^,? /, "");

  // Only trim a prepositional phrase from a recognised, independent claim.
  // Don't treat "Led X and ..." or "X cut ..." as lists of tools.
  const prep = /^(.+?)\s+(on|with|using) $/i.exec(left);
  if (!prep) return sentence;
  const [, claim, preposition] = prep;
  if (/^my work$/i.test(claim) && /^ (?:cut|reduced|improved|increased|saved|helped)\b/i.test(right)) return claim + right;
  if (/^(?:I )?worked$/i.test(claim) && /^ for \S+ (?:years?|months?|weeks?)\b/i.test(right)) return claim + right;
  const action = claim.replace(/^At [^,]+, (?=I )/i, "");
  if (!/^(?:I )?(?:build|built|cut|deployed|designed|developed|delivered|improved|increased|maintained|reduced|saved|shipped|tested|wrote)\s+\S/i.test(action)
      || /\b(?:a|an|the|and|or|by|for|to|of|in|on|with|using)$/i.test(claim)) return sentence;
  if (/^(?:with|using)$/i.test(preposition) && /^ and [\w.+#-]+[.!?]?$/.test(right)) return left + right.slice(5);
  if (/^(?:[.!?]?| (?:using|with|by|for) .+)$/i.test(right)) return claim + right;
  return sentence;
}

function omitFromProse(line: string, re: RegExp): string {
  const bullet = BULLET_RE.exec(line)?.[1] ?? "";
  const pieces = line.slice(bullet.length).split(/(?<=[.!?])\s+(?=[A-Z])/);
  const changed = pieces.map(sentence => omitSentencePart(sentence, re));
  if (changed.every((piece, i) => piece === pieces[i])) return line;
  const kept = changed.filter(Boolean);
  return kept.length ? bullet + kept.join(" ") : "";
}

export function editWording(where: RetiredWhere, text: string, rules: readonly RetiredClaim[]) {
  const report: RetiredReport = { replaced: [], removed: [] };
  const ordered = allRules(rules);
  const edited = text.split("\n").flatMap(line => {
    if (!line.trim()) return [line];
    // The experience section can have multi-line headers. Only marked
    // bullets are editable there, even when a replacement was supplied.
    if (isHeaderLine(line) || (where === "Experience" && (!BULLET_RE.test(line) || /[|\t]/.test(line)))) return [line];
    let value = line;
    for (const rule of ordered) {
      if (!hasHit(value, rule)) continue;
      const re = phraseRe(rule.phrase);
      const to = rule.replacement;
      const next = to !== null
        ? value.replace(re, (found, offset) => {
          if (value[offset + found.length] === "+" || insideReplacement(value, offset, rule)) return found;
          return to;
        })
        : where === "Skills" || where === "Headline"
          ? omitListItem(value, re, where === "Skills")
          : omitFromProse(value, re);
      if (next === value) continue;
      // A number can be part of the rule itself. Keep all figures in a
      // bullet, even when a supplied replacement would erase one.
      if ((where === "Experience" || where === "Projects" || BULLET_RE.test(line))
        && /\d/.test(value) && String(next.match(/\d+/g)) !== String(value.match(/\d+/g))) continue;
      value = next;
      if (to === null) report.removed.push(rule.phrase);
      else report.replaced.push({from: rule.phrase, to});
    }
    return value.trim() ? [value] : [];
  });
  return {text: edited.join("\n"), report: mergeReports(report)};
}

// Apply exclusions only to the printed heading, after labels and links have
// been resolved with the original name. Keep every index and saved URL.
export function documentProjects<T extends {name: string}>(projects: T[], rules: readonly RetiredClaim[]): T[] {
  return projects.map(project => {
    const [title, ...date] = project.name.split(" | ");
    if (!findRetired(title, rules).length) return project;
    const edited = editWording("Headline", title, rules).text;
    const heading = edited && !findRetired(edited, rules).length ? edited : "Project";
    return { ...project, name: [heading, ...date].join(" | ") };
  });
}

type GeneratedSections = {
  headline?: string; summary?: string; skills?: string; experience?: string;
  projects?: Record<string, string[]>; coverLetter?: string;
};

// Run after any grounding, formatting or keyword injection that may restore CV text.
export function finishWording(input: GeneratedSections, rules: readonly RetiredClaim[]) {
  const reports: RetiredReport[] = [];
  const locations: RetiredLocation[] = [];
  function edit(where: RetiredWhere, text = "") {
    const result = editWording(where, text, rules);
    reports.push(result.report);
    locations.push(...locateRetired(where, result.report));
    return result.text;
  }
  const projects = Object.fromEntries(Object.entries(input.projects ?? {}).map(([id, lines]) =>
    [id, lines.map(line => edit("Projects", line)).filter(Boolean)]));
  const sections = {
    headline: edit("Headline", input.headline), summary: edit("Summary", input.summary),
    skills: edit("Skills", input.skills), experience: edit("Experience", input.experience),
    coverLetter: edit("Cover letter", input.coverLetter), projects,
  };
  const text = [sections.headline, sections.summary, sections.skills, sections.experience,
    ...Object.values(projects).flat(), sections.coverLetter].join("\n");
  return {...sections, retiredClaims: {...mergeReports(...reports), locations, remaining: findRetired(text, rules)}};
}
