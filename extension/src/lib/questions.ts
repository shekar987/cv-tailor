import { matchSensitiveQuestion } from "../../../src/lib/agent/guardrails.ts";
import { answerFor, type AnswerFacts } from "../../../src/lib/answerBank.ts";

export const normal = (s: string) => s.replace(/\*/g, "").replace(/\s+/g, " ").trim().toLowerCase();
export function roleChoice(label: string) {
  return /\b(programmes?|programs?|roles?|positions?|vacancies|vacancy|streams?|tracks?)\b/i.test(label);
}
export function manual(label: string) {
  if (roleChoice(label) &&
      !/^(why|explain|describe|tell us|how|what (?:appeals|attracts|interests|motivates|makes|would))\b/i.test(label.trim())) return true;
  return /\b(consent|agree|agreeing|accept|opt[ -]?in|declare|declaration|certif\w*|attest|confirm|acknowledge|authorise|authorize|privacy|gdpr|terms|subscribe|permission|truthful|accurate|understand|read and|policy)\b/i.test(
    label,
  );
}
export function choice(options: string[], value: string) {
  return options.findIndex((x) => normal(x) === normal(value));
}
export function diversity(label: string) {
  return (
    matchSensitiveQuestion(label)?.key === "diversity" ||
    /\b(gender|race|ethnic\w*|sex|veteran|pronouns|religion|lgbt\w*|racial)\b/i.test(label)
  );
}
export function sensitive(label: string) {
  return (
    !!matchSensitiveQuestion(label) ||
    diversity(label) ||
    /\b(notice|compensation|pay|visa|immigration|work authori[zs]ation)\b/i.test(label)
  );
}
export function answer(label: string, saved: Record<string, string>, facts?: AnswerFacts) {
  if (manual(label)) return null;
  const match = answerFor(label, facts);
  // A previous answer cannot override a time-limited sponsorship warning.
  if (match.note || (facts?.rightToWork.status === "time_limited" && /\bsponsor(?:ship|ed|ing|s)?\b/i.test(label))) return null;
  const key = normal(label);
  if (Object.hasOwn(saved, key) && saved[key]) return saved[key];
  if (diversity(label)) return saved["@diversity"] === "Prefer not to say" ? saved["@diversity"] : null;
  if (!facts || match.blocked || /\b(not|without|outside|except|no longer)\b/i.test(label))
    return null;
  if (
    ["right_to_work", "sponsorship", "sponsorship_future", "visa_details"].includes(match.key ?? "") &&
    !/\b(uk|united kingdom)\b/i.test(label)
  )
    return null;
  return match.answer;
}
