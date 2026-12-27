// What we can write for a question without asking: the user's own answer for this job, a
// saved answer, or a detail of theirs. Pure, so the Apply page asks before a form is opened
// exactly what the extension would ask once it is.
import { buildAnswerMap } from "./answerBank.ts";
import { matchFieldLabel } from "./fieldMatcher.ts";
import { answer, diversity, normal, sensitive, type Given } from "./questions.ts";
import type { JobApplyRequest } from "./types.ts";

export type Known = Pick<JobApplyRequest, "profile" | "answers" | "decisions" | "facts" | "uk" | "coverLetterText">;

const OTHERS = /\b(refer\w*|manager|emergency|employer|company|school|university|recruiter|previous|preferred|middle|next of kin)\b/i;

/** `ownOnly`: nothing but the user's answer for this job counts. `letterBox`: this box is for the letter, whatever it is called. */
export function known(label: string, job: Known, field: { long: boolean; list: boolean; ownOnly?: boolean; letterBox?: boolean }): Given | null {
  const own = job.decisions?.find(d => normal(d.question) === normal(label));
  if (own) return { value: own.value, ...(diversity(label) ? {} : { check: true }) };
  if (field.ownOnly) return null;
  const given = answer(label, job.answers, job.facts, job.uk, field.list);
  if (given) return given;
  const { profile } = job;
  if (/^(?:full |your |legal |full legal )*name$/i.test(label))
    return { value: [profile.firstName, profile.lastName].join(" ").trim() };
  if (/^(?:country|country code|country of residence|(?:what|which) country (?:do you live in|are you (?:based|located) in)\??)$/i.test(label))
    return /\b(uk|united kingdom|england|scotland|wales|northern ireland|london)\b/i.test(profile.location) || /^(?:\+44|0044|07)/.test(profile.phone.replace(/[^\d+]/g, ""))
      ? { value: "United Kingdom" } : null;
  const key = field.letterBox ? "cover_letter" : matchFieldLabel(label.normalize("NFD").replace(/[\u0300-\u036f]/g, "")).key;
  if (key === "cover_letter") return field.long && job.coverLetterText && !/own words/i.test(label) ? { value: job.coverLetterText } : null;
  if (OTHERS.test(label) || sensitive(label) || label.split(" ").length > 9 ||
      (/\?|\b(?:why|explain|describe)\b/i.test(label) && !/^(?:what is |what’s |what's )?your [\w ]{4,24}\??$/i.test(label))) return null;
  const value = buildAnswerMap(profile)[key];
  return value ? { value } : null;
}
