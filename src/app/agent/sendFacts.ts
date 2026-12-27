import { SENSITIVE_QUESTIONS } from "@/lib/agent/guardrails";
import { rightToWorkStatement, type RtwFacts } from "@/lib/rightToWorkText";

const SPONSOR_KEYS = new Set(["sponsorship", "visa", "right_to_work"]);

export function savedSponsorshipAnswer(facts: Partial<RtwFacts> | null | undefined): string {
  if (!facts?.rightToWork || facts.rightToWork.status === "unknown") return "Your sponsorship answer is not saved yet.";
  return rightToWorkStatement({
    rightToWork: facts.rightToWork,
    availability: facts.availability ?? { status: "unknown", from: null },
    canWorkFullTime: facts.canWorkFullTime ?? "unknown",
  }).rtwSentence ?? "Your sponsorship answer is not saved yet.";
}

export function formSponsorshipAnswer(
  filled: { label: string; value: string }[] | undefined,
  saved: string,
): string {
  const hit = (filled ?? []).find(item =>
    SENSITIVE_QUESTIONS.some(q => SPONSOR_KEYS.has(q.key) && q.pattern.test(item.label)),
  );
  return hit?.value?.trim() ? `Sponsorship: this form will get “${hit.value.trim()}”.` : saved;
}

export function practiceOnFromJobs(jobs: { extension?: { error?: string | null } | null; last_error?: string | null }[]): boolean {
  return jobs.some(job => /Practice mode is on/i.test(job.extension?.error || job.last_error || ""));
}
