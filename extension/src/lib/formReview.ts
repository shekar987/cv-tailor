import { diversity, manual, roleChoice } from "./questions.ts";

export type ReviewDecision = { question: string; value: string | null };
export type FormReview = { open: string[]; choices: string[]; skipped?: string[] };
type Field = { label: string; type: string; empty: boolean; required?: boolean; invalid?: boolean; manualChoice?: boolean };

export function reviewFields(fields: Field[], decisions: readonly ReviewDecision[] = []): FormReview | null {
  if (!fields.length || fields.some(f => !f.label.trim() || f.label === "Unnamed field")) return null;
  const skipped = new Set(decisions.filter(d => d.value === null).map(d => d.question));
  const open = new Set<string>();
  const choices = new Set<string>();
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
  return { open: [...open], choices: [...choices] };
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
