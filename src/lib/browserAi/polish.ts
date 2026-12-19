// Browser AI polish layer — sits on top of Smart Match results.
// Rewrites at most 3 experience bullets + the summary toward JD keywords.
// No server call, no credit spent, nothing leaves the laptop.
//
// All validation is deterministic: invented numbers are rejected, new proper
// nouns (new employers/tools) are rejected, never-say phrases are stripped.
// A line that fails any check falls back to the original Smart Match text.

import type { MLCEngineInterface } from "@mlc-ai/web-llm";
import type { SmartMatchResult } from "../smartMatch.ts";
import { generatedText } from "../generatedText.ts";
import { checkClaims, extractFigures, type ClaimsRegistry, type GraftRule } from "../claims.ts";
import { tailoredSectionsText } from "../atsMatch.ts";
import type { SkillsShape } from "../formatStyles/ids.ts";
import { applyRetired, type RetiredClaim } from "../retiredClaims.ts";

// ── Types ────────────────────────────────────────────────────────────────────

export interface PolishedLine {
  original: string;
  polished: string;
  /** True when the rewritten line passed all guards and is different from original. */
  kept: boolean;
  reason?: string;
}

export interface PolishResult {
  /** Summary entry first (index 0), then up to 3 bullet entries. */
  lines: PolishedLine[];
  /** How many lines were actually improved (kept === true). */
  keptCount: number;
  /** Set when the engine call itself failed completely. */
  error?: string;
}

// ── JD keyword extraction ─────────────────────────────────────────────────────

/** Extract capitalised technical terms from the JD for the prompt context. */
function extractJdKeywords(jdText: string): string[] {
  const matches = jdText.match(/\b[A-Z][A-Za-z0-9+#./-]{2,}\b/g) ?? [];
  return [...new Set(matches)].slice(0, 20);
}

// ── Validation helpers ────────────────────────────────────────────────────────

/**
 * Every figure in `original` must still appear in `rewritten`, and `rewritten`
 * must not introduce a figure the original line did not have. Uses the same
 * extractFigures() the claims check uses.
 *
 * Uses digit-boundary regex rather than substring includes so that "10" is
 * not treated as present when only "100" appears.
 */
function figuresPreserved(original: string, rewritten: string): boolean {
  const origFigures = extractFigures(original);
  // Strip formatting commas from the rewritten text (1,000,000 → 1000000)
  const rewNorm = rewritten.replace(/(\d),(\d)/g, "$1$2");
  for (const fig of origFigures) {
    // Extract the numeric portion from the canonical key (e.g. "10 engineer" → "10", "£2.3m" → "2.3")
    const numMatch = fig.key.match(/^[£$€₹]?\s*([\d.]+)/);
    if (!numMatch) continue;
    const numStr = numMatch[1].replace(/\./g, "\\.");
    // Require a digit-free boundary on both sides so "10" ≠ "100"
    const re = new RegExp(`(?<!\\d)${numStr}(?!\\d)`);
    if (!re.test(rewNorm)) return false;
  }
  const origKeys = new Set(origFigures.map((fig) => fig.key));
  for (const fig of extractFigures(rewritten)) {
    if (!origKeys.has(fig.key)) return false;
  }
  return true;
}

/**
 * True when every capitalised token in `rewritten` also appears in
 * `original` or in `cvText`. Guards against new employer/tool names.
 */
function noNewProperNouns(original: string, rewritten: string, cvText: string): boolean {
  const capToken = /\b[A-Z][A-Za-z0-9+#./-]{2,}\b/g;
  const sourceWords = new Set(
    ([...((original + " " + cvText).match(capToken) ?? [])]).map((w) =>
      w.toLowerCase()
    )
  );
  for (const tok of rewritten.match(capToken) ?? []) {
    if (!sourceWords.has(tok.toLowerCase())) return false;
  }
  return true;
}

// ── Prompt builders ────────────────────────────────────────────────────────────

function buildBulletPrompt(bullet: string, jdKeywords: string[]): string {
  return `Rephrase this CV bullet so it better emphasises the JD keywords listed below — but ONLY if those keywords already appear in the bullet. If none appear, return the bullet unchanged.

RULES (all mandatory):
1. Keep every number, percentage, currency, employer name, project name and date EXACTLY as written.
2. Do NOT add any tool, technology, employer or achievement that is not already in the bullet.
3. Output only the rewritten bullet — no explanation, no prefix, no quotes.
4. Keep the same approximate length (within 10 words).

ORIGINAL BULLET:
${bullet}

JD KEYWORDS TO EMPHASISE (only if already present):
${jdKeywords.slice(0, 10).join(", ")}

REWRITTEN BULLET:`;
}

function buildSummaryPrompt(summary: string, jdKeywords: string[]): string {
  return `Rephrase this CV summary so it better emphasises the JD keywords listed below — but ONLY if those keywords already appear in the summary. If none appear, return the summary unchanged.

RULES (all mandatory):
1. Keep every number, employer name, tool name and date EXACTLY as written.
2. Do NOT add any new skill or achievement not already in the summary.
3. Output only the rewritten summary — no explanation, no prefix, no quotes.
4. Keep the same number of lines and approximate length.

ORIGINAL SUMMARY:
${summary}

JD KEYWORDS TO EMPHASISE (only if already present):
${jdKeywords.slice(0, 10).join(", ")}

REWRITTEN SUMMARY:`;
}

// ── Bullet selection ───────────────────────────────────────────────────────────

const MAX_BULLETS = 3;

/** Pick up to MAX_BULLETS longest experience bullets (richest content to rephrase). */
function pickBullets(experience: string): Array<{ text: string }> {
  const lines = experience.split("\n");
  const bullets: Array<{ text: string }> = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("•") || trimmed.startsWith("-") || trimmed.startsWith("*")) {
      const text = trimmed.replace(/^[•\-*]\s*/, "").trim();
      if (text.length > 40) bullets.push({ text });
    }
  }
  return bullets
    .sort((a, b) => b.text.length - a.text.length)
    .slice(0, MAX_BULLETS);
}

// ── LLM call ──────────────────────────────────────────────────────────────────

async function callEngine(
  engine: MLCEngineInterface,
  prompt: string
): Promise<string | null> {
  try {
    const reply = await engine.chat.completions.create({
      messages: [{ role: "user", content: prompt }],
      max_tokens: 250,
      temperature: 0.1,
    });
    const text = reply.choices[0]?.message?.content?.trim() ?? null;
    return text && text.length > 0 ? text : null;
  } catch {
    return null;
  }
}

// ── Per-line validation ───────────────────────────────────────────────────────

function validateLine(
  original: string,
  rewritten: string,
  cvText: string,
  retiredClaims: readonly RetiredClaim[]
): { ok: boolean; fixed: string; reason?: string } {
  rewritten = generatedText(rewritten, cvText);
  if (!rewritten || rewritten.trim().length === 0) {
    return { ok: false, fixed: original, reason: "empty output" };
  }

  // Length guard: no more than 1.6× original words
  const origWordCount = original.split(/\s+/).length;
  const newWordCount = rewritten.split(/\s+/).length;
  if (newWordCount > origWordCount * 1.6 + 8) {
    return { ok: false, fixed: original, reason: "too long" };
  }

  // Figures must all be preserved
  if (!figuresPreserved(original, rewritten)) {
    return { ok: false, fixed: original, reason: "changed a number" };
  }

  // No new proper nouns (new employers / tools)
  if (!noNewProperNouns(original, rewritten, cvText)) {
    return { ok: false, fixed: original, reason: "added new term" };
  }

  // Apply never-say list; if anything was removed (not replaced), drop the line
  if (retiredClaims.length > 0) {
    const { text: fixed, report } = applyRetired(rewritten, retiredClaims);
    if (report.removed.length > 0) {
      return { ok: false, fixed: original, reason: "never-say phrase" };
    }
    return { ok: fixed !== original, fixed };
  }

  return { ok: rewritten !== original, fixed: rewritten };
}

// ── Main export ───────────────────────────────────────────────────────────────

export async function polishSmartMatch(params: {
  engine: MLCEngineInterface;
  result: SmartMatchResult;
  jdText: string;
  cvText: string;
  retiredClaims: readonly RetiredClaim[];
}): Promise<PolishResult> {
  const { engine, result, jdText, cvText, retiredClaims } = params;
  const jdKeywords = extractJdKeywords(jdText);
  const lines: PolishedLine[] = [];

  // 1. Polish the summary
  const originalSummary = result.sections.summary;
  if (originalSummary) {
    const raw = await callEngine(engine, buildSummaryPrompt(originalSummary, jdKeywords));
    if (raw) {
      const { ok, fixed, reason } = validateLine(originalSummary, raw, cvText, retiredClaims);
      lines.push({ original: originalSummary, polished: ok ? fixed : originalSummary, kept: ok, reason });
    } else {
      lines.push({ original: originalSummary, polished: originalSummary, kept: false, reason: "model error" });
    }
  }

  // 2. Polish up to 3 experience bullets
  const candidates = pickBullets(result.sections.experience ?? "");
  for (const { text } of candidates) {
    const raw = await callEngine(engine, buildBulletPrompt(text, jdKeywords));
    if (raw) {
      const { ok, fixed, reason } = validateLine(text, raw, cvText, retiredClaims);
      lines.push({ original: text, polished: ok ? fixed : text, kept: ok, reason });
    } else {
      lines.push({ original: text, polished: text, kept: false, reason: "model error" });
    }
  }

  const keptCount = lines.filter((l) => l.kept).length;
  return { lines, keptCount };
}

/** What the page's claims check already knows about this CV. */
export type PolishClaimsContext = {
  registry: ClaimsRegistry | null;
  sources: (string | null | undefined)[];
  grafts?: GraftRule[];
  skills?: string;
  projects?: unknown;
  coverLetter?: string;
  extraSources?: (string | null | undefined)[];
  skillsShape?: SkillsShape;
};

function claimSnapshot(summary: string, experience: string, ctx: PolishClaimsContext) {
  const sec = {
    summary,
    skills: ctx.skills ?? "",
    experience,
    projects: ctx.projects ?? {},
    coverLetter: ctx.coverLetter ?? "",
  };
  return checkClaims(
    [
      {
        where: "cv",
        text: tailoredSectionsText(sec, ctx.skillsShape),
        experience,
        skills: sec.skills,
        skillsShape: ctx.skillsShape,
      },
      { where: "coverLetter", text: sec.coverLetter, extraSources: ctx.extraSources },
    ],
    ctx.registry,
    ctx.sources,
    ctx.grafts ?? [],
  );
}

function introducesClaimViolation(
  beforeSummary: string,
  beforeExperience: string,
  afterSummary: string,
  afterExperience: string,
  ctx: PolishClaimsContext,
): boolean {
  const before = claimSnapshot(beforeSummary, beforeExperience, ctx);
  const after = claimSnapshot(afterSummary, afterExperience, ctx);
  const numbers = new Set(before.numberViolations.map((v) => `${v.where}|${v.kind}|${v.figure}`));
  for (const v of after.numberViolations) {
    if (!numbers.has(`${v.where}|${v.kind}|${v.figure}`)) return true;
  }
  const skills = new Set(before.skillViolations.map((v) => `${v.where}|${v.rule}|${v.skill}`));
  for (const v of after.skillViolations) {
    if (!skills.has(`${v.where}|${v.rule}|${v.skill}`)) return true;
  }
  return false;
}

/**
 * Put each kept line into the summary or the experience. A line whose original
 * text is the whole summary replaces the summary. Otherwise the first exact
 * copy of that text in the experience is replaced. A line that is not found,
 * or that the user undid, leaves both strings unchanged. When a claims context
 * is given, a line that adds a violation the CV did not already have stays as
 * the original.
 */
export function applyPolishedLines(
  summary: string,
  experience: string,
  lines: readonly PolishedLine[],
  undone: ReadonlySet<number> = new Set(),
  claims?: PolishClaimsContext,
): { summary: string; experience: string; lines: PolishedLine[] } {
  let nextSummary = summary;
  let nextExperience = experience;
  const out: PolishedLine[] = [];
  lines.forEach((line, i) => {
    if (!line.kept || undone.has(i) || line.polished === line.original) {
      out.push(line);
      return;
    }
    let trialSummary = nextSummary;
    let trialExperience = nextExperience;
    if (nextSummary === line.original) {
      trialSummary = line.polished;
    } else {
      const rows = nextExperience.split("\n");
      const at = rows.findIndex(row => row.replace(/^\s*[-*\u2022]\s*/, "").trim() === line.original);
      if (at === -1) {
        out.push({ ...line, kept: false, polished: line.original, reason: "edited in preview" });
        return;
      }
      rows[at] = rows[at].replace(line.original, () => line.polished);
      trialExperience = rows.join("\n");
    }
    if (claims && introducesClaimViolation(nextSummary, nextExperience, trialSummary, trialExperience, claims)) {
      out.push({ ...line, kept: false, polished: line.original, reason: "claims check" });
      return;
    }
    nextSummary = trialSummary;
    nextExperience = trialExperience;
    out.push(line);
  });
  return { summary: nextSummary, experience: nextExperience, lines: out };
}
