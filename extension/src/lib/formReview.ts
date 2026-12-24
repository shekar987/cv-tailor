import { manual } from "./questions.ts";

export type ReviewDecision = { question: string; value: string | null };
export type FormReview = { open: string[]; choices: string[]; skipped?: string[] };
type Field = { label: string; type: string; empty: boolean; required?: boolean; invalid?: boolean };

export function reviewFields(fields: Field[]): FormReview | null {
  if (!fields.length || fields.some(f => !f.label.trim() || f.label === "Unnamed field")) return null;
  const open = new Set<string>();
  const choices = new Set<string>();
  for (const { label, type, empty, required, invalid } of fields) {
    if (invalid) choices.add(label);
    else if (empty) {
      if (manual(label)) choices.add(label);
      else if (["textarea", "text", "search"].includes(type)) open.add(label);
      else if (required || type.startsWith("select") || type === "radio" || type === "checkbox") choices.add(label);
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
