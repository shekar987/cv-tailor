// Sentence-level honesty tracer (TL-6, 27 Nov 2026).
//
// A sentence is a "claim" when it contains a past-action verb or a number.
// Neutral lines (motivation, intent, courtesy) are never flagged.
//
// A claim is traced when:
//   1. Every number it names appears verbatim in the master CV text.
//   2. Every proper noun (mid-sentence capitalised word) appears in the master CV.
//   3. Its content words overlap enough with at least one profile bullet (threshold 0.35),
//      or, as a fallback, with the master CV lines as a whole.
//
// Reuses:
//   - lib/claims      extractFigures  (figure extraction)
//   - lib/supportCheck contentOverlap / contentWords (lexical matching)
//
// Import-free from external packages; runs under node:test with no @/ alias.

import type { StructuredProfile } from "./profile/schema.ts";
import { extractFigures } from "./claims.ts";
import { contentOverlap } from "./supportCheck.ts";

export type TraceResult = {
  sentence: string;
  traced: boolean;
  sourceId?: string; // bullet id when a profile item matched
  reason: string;
};

// ── Constants ─────────────────────────────────────────────────────────────────

// Content-word overlap fraction needed to consider a sentence traced to an item.
const TRACE_THRESHOLD = 0.35;

// Past-action verbs that mark a sentence as a factual claim.
// Mirrors the EXPERIENCE_RE verbs in lib/outreachCheck.ts (same union).
const CLAIM_VERB_RE =
  /\b(?:built|created|developed|shipped|delivered|led|launched|wrote|designed|implemented|used|worked|ran|managed|reduced|increased|improved|automated|integrated|set\s+up|mentored|deployed|refactored|migrated|architected|fixed|added|removed|found|made|spent|helped|cut|joined|completed|handled|maintained|supported|tested|configured|scaled|owned)\b/i;

// Common sentence-initial or grammatical capitals that are not proper nouns.
const SKIP_CAPITALS = new Set([
  "I", "My", "By", "Using", "During", "In", "At", "On", "With", "After",
  "Before", "While", "When", "As", "Since", "For", "To", "The", "A", "An",
  "This", "That", "These", "Those", "Our", "Your", "Their", "Its", "It",
  "And", "Or", "But", "So", "Yet", "Nor", "Not", "Also", "However",
  "Dear", "Yours", "Kind", "Best",
]);

// ── Helpers ───────────────────────────────────────────────────────────────────

// A sentence is a factual claim when it contains a past-action verb or a digit.
function isClaim(sentence: string): boolean {
  return CLAIM_VERB_RE.test(sentence) || /\d/.test(sentence);
}

// Extract the numeric digits from a figure key or text (same logic as outreachCheck.ts).
function numericDigits(figKey: string, figText: string): string {
  const m = (figKey || figText).replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return m ? m[0] : "";
}

// Words at non-first positions that start with an uppercase letter and are not
// grammatical / sentence-initial capitals.  Returns the raw (un-normalised) word.
function properNouns(sentence: string): string[] {
  const words = sentence.split(/\s+/).map((w) => w.replace(/^[^\w]+|[^\w]+$/g, ""));
  return words
    .slice(1) // skip the first word (always sentence-initial)
    .filter((w) => w && /^[A-Z]/.test(w) && !SKIP_CAPITALS.has(w));
}

// Flatten a profile bullet into a single text string for contentOverlap.
function bulletText(b: { text: string; tools: string[]; metrics: { value: string }[]; source: { text: string } }): string {
  return [b.source.text, b.text, ...b.tools, ...b.metrics.map((m) => m.value)].join(" ");
}

// ── Main export ───────────────────────────────────────────────────────────────

export function traceSentence(
  sentence: string,
  profile: StructuredProfile,
  masterText: string,
): TraceResult {
  const trimmed = sentence.trim();

  // ── Neutral: no factual claim markers ────────────────────────────────────
  if (!isClaim(trimmed)) {
    return { sentence: trimmed, traced: true, reason: "neutral" };
  }

  const masterClean = masterText.replace(/,/g, "");

  // ── Numbers must appear verbatim in the master CV ─────────────────────────
  for (const fig of extractFigures(trimmed)) {
    const num = numericDigits(fig.key, fig.text);
    if (!num) continue;
    const numRe = new RegExp(`(?<!\\d)${num.replace(/\./g, "\\.")}(?!\\d)`);
    if (!numRe.test(masterClean)) {
      return { sentence: trimmed, traced: false, reason: `unknown number: ${num}` };
    }
  }

  // ── Proper nouns must appear in the master CV (case-insensitive) ──────────
  const lowerMaster = masterText.toLowerCase();
  for (const pn of properNouns(trimmed)) {
    if (!lowerMaster.includes(pn.toLowerCase())) {
      return { sentence: trimmed, traced: false, reason: `unknown proper noun: ${pn}` };
    }
  }

  // ── Content overlap against each profile bullet ───────────────────────────
  let bestId: string | undefined;
  let bestOv = 0;

  for (const exp of profile.experience) {
    for (const b of exp.bullets) {
      const ov = contentOverlap(trimmed, [bulletText(b)]);
      if (ov > bestOv) { bestOv = ov; bestId = b.id; }
    }
  }
  for (const proj of profile.projects) {
    const projContext = [...proj.tools];
    for (const b of proj.bullets) {
      const ov = contentOverlap(trimmed, [bulletText(b), ...projContext]);
      if (ov > bestOv) { bestOv = ov; bestId = b.id; }
    }
  }

  if (bestOv >= TRACE_THRESHOLD) {
    return {
      sentence: trimmed,
      traced: true,
      sourceId: bestId,
      reason: `matched ${bestId} (overlap ${bestOv.toFixed(2)})`,
    };
  }

  // ── Fallback: content overlap against all master CV lines ─────────────────
  const masterLines = masterText.split(/\n/).filter(Boolean);
  const masterOv = contentOverlap(trimmed, masterLines);
  if (masterOv >= TRACE_THRESHOLD) {
    return { sentence: trimmed, traced: true, reason: `master text (overlap ${masterOv.toFixed(2)})` };
  }

  return { sentence: trimmed, traced: false, reason: "no profile item matches" };
}
