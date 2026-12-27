import { acceptOption, notice } from "./questions.ts";

/** An answer the user gave for one job. Several choices are kept on separate lines. */
export type ReviewDecision = { question: string; value: string };
/** A question the form needs and we cannot answer. */
export type Ask = { label: string; options?: string[]; many?: boolean; long?: boolean; draft?: string; /** Asked before the form is open: only an answer for this very job counts. */ own?: boolean };
/** `found`: the form held this before we came, or it changed after we wrote it. */
export type Filled = { label: string; value: string; check?: boolean; found?: boolean };
/** A notice and the exact option that accepts it. */
export type Consent = { label: string; value: string };
export type FormReview = {
  asks: Ask[];       // answered on Jobhuntz, before anything is sent
  consents: Consent[]; // required notices, accepted only when the user presses Send
  filled: Filled[];
  blank: string[];   // optional, left empty
  blocks: string[];  // only the user can do these, in the form's own tab
  /** This extension marks every answer it did not write (0.4.1). */
  sources?: boolean;
};
export type FormField = {
  label: string;
  kind: "text" | "long" | "one" | "many" | "tick" | "file";
  required: boolean;
  value: string;      // what the form shows now, "" when empty
  options?: string[];
  check?: boolean;
  found?: boolean;
  invalid?: boolean;
};

const TICK = ["Yes"];
export function reviewFields(fields: FormField[]): FormReview {
  const review: FormReview = { asks: [], consents: [], filled: [], blank: [], blocks: [], sources: true };
  const seen = new Set<string>();
  for (const { label, kind, required, value, options, check, found, invalid } of fields) {
    if (value && !invalid) {
      review.filled.push({ label: label || "Answer", value: value.slice(0, 4000), ...(check ? { check } : {}), ...(found ? { found } : {}) });
      continue;
    }
    if (!required && !invalid) {
      if (label) review.blank.push(label);
      continue;
    }
    if (!label) {
      review.blocks.push("A required field has no name. Fill it in the form’s tab.");
      continue;
    }
    if (seen.has(label)) continue;
    seen.add(label);
    if (kind === "file") review.blocks.push(`Add this file in the form’s tab: ${label}`);
    else if (notice(label) && kind === "tick") review.consents.push({ label, value: "Yes" });
    else if (notice(label) && kind === "one" && acceptOption(options ?? []) >= 0)
      review.consents.push({ label, value: options![acceptOption(options!)] });
    else review.asks.push({
      label,
      ...(kind === "tick" ? { options: TICK } : options?.length ? { options } : {}),
      ...(kind === "many" ? { many: true } : {}),
      ...(kind === "long" ? { long: true } : {}),
    });
  }
  return review;
}

/** Only answers to questions this job's form asked, and only options it offered. */
export function decisionsFor(asks: Ask[], submitted: unknown): ReviewDecision[] | null {
  if (!Array.isArray(submitted) || !submitted.length || submitted.length > asks.length) return null;
  const decisions: ReviewDecision[] = [];
  for (const item of submitted) {
    const ask = asks.find(a => a.label === item?.label);
    const value = typeof item?.value === "string" ? item.value.trim() : "";
    if (!ask || !value || value.length > 4000 || decisions.some(d => d.question === ask.label)) return null;
    if (ask.options) {
      const picked = value.split("\n");
      if ((!ask.many && picked.length > 1) || !picked.every((p: string) => ask.options!.includes(p))) return null;
    }
    decisions.push({ question: ask.label, value });
  }
  return decisions;
}

/** True when the form still holds what the user approved. Anything new or changed goes back to them. */
export function sameAnswers(approved: Filled[], now: Filled[], consents: Consent[]) {
  const rows = (items: Filled[]) => items.map(item => JSON.stringify([item.label, item.value]));
  // Two fields can share a label, so match one for one.
  const left = [...rows(approved), ...rows(consents)];
  for (const row of rows(now)) {
    const at = left.indexOf(row);
    if (at < 0) return false;
    left.splice(at, 1);
  }
  return !left.length;
}
