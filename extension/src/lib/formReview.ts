import { diversity, manual, roleChoice } from "./questions.ts";

export type ReviewDecision = { question: string; value: string | null };
export type FormReview = { open: string[]; choices: string[]; optionalChoices?: string[]; skipped?: string[] };
type Field = { label: string; type: string; empty: boolean; required?: boolean; invalid?: boolean; manualChoice?: boolean };

export function reviewFields(fields: Field[], decisions: readonly ReviewDecision[] = [], seenChoices: readonly string[] = []): FormReview | null {
  if (!fields.length || fields.some(f => !f.label.trim() || f.label === "Unnamed field")) return null;
  const skipped = new Set(decisions.filter(d => d.value === null).map(d => d.question));
  const open = new Set<string>();
  const choices = new Set<string>();
  // A repeated label is never optional if any matching control needs attention.
  const blocking = new Set(fields.filter(f => (f.required && f.empty) || f.invalid).map(f => f.label));
  const seen = new Set(seenChoices);
  for (const { label, type, empty, required, invalid, manualChoice } of fields) {
    if (invalid) {
      choices.add(label);
      continue;
    }
    if (!empty) continue;
    const text = ["textarea", "text", "search"].includes(type);
    const question = type === "textarea" || /\?$|^(why|what|how|describe|tell us|explain)\b/i.test(label);
    if (!text) {
      // Referrals and employment history can mention a role without asking the
      // applicant to choose one. Leave the autofill guard in place for both.
      const background = /\bhear(?:d)? about\b|\b(?:current|previous|last) (?:role|position)\b/i.test(label);
      if (required || (!background && (manualChoice || manual(label) || roleChoice(label)))) choices.add(label);
    } else if (required || (question && !diversity(label))) {
      if (manual(label)) choices.add(label);
      else if (required || !skipped.has(label)) open.add(label);
    }
  }
  const visible = [...choices].filter(label => blocking.has(label) || !seen.has(label));
  const optionalChoices = visible.filter(label => !blocking.has(label));
  return { open: [...open], choices: visible, ...(optionalChoices.length ? { optionalChoices } : {}) };
}

// Only acknowledge the exact optional labels shown in this job's latest review.
export function seenChoicesFor(review: FormReview, submitted: unknown): string[] | null {
  const offered = review.optionalChoices ?? [];
  if (!Array.isArray(submitted) || submitted.length !== offered.length ||
      !offered.every((label, i) => label === submitted[i] && review.choices.includes(label))) return null;
  return offered;
}

// Labels come from the last review for this job, never from the submitted form.
export function decisionsFor(open: string[], values: unknown): ReviewDecision[] | null {
  if (!Array.isArray(values) || values.length !== open.length) return null;
  const decisions: ReviewDecision[] = [];
  for (const [i, question] of open.entries()) {
    const value = values[i];
    if (manual(question) || (value !== null && (typeof value !== "string" || !value.trim() || value.length > 4000))) return null;
    decisions.push({ question, value: value === null ? null : value.trim() });
  }
  return decisions;
}
