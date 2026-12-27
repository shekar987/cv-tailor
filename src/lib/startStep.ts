// Guided setup on /start (10 Dec 2026, Chunk JH-15A).
//
// Step 1 is a saved master CV. Step 2 stays up while any of these is missing:
// the details confirmed, a right-to-work answer, or years of experience.
// Step 3 is done — the Tailor page. Years of 0 count as set (a graduate);
// only null means the question was never asked, which is what makes a
// mid-level job say "Tailor anyway" before the person has answered.
//
// Import-free except contactCheck, so node:test can run the step and the
// button's reason together.

import { contactBlockMessage, type ContactProblem } from "./contactCheck.ts";

export type StartRightToWork = "full" | "time_limited" | "needs_sponsorship" | "unknown";

export type StartState = {
  hasCv: boolean;
  detailsConfirmed: boolean;
  rightToWork: StartRightToWork;
  yearsExperience: number | null;
};

const RTW_SET = new Set<StartRightToWork>(["full", "time_limited", "needs_sponsorship"]);

/** 1 = upload a CV, 2 = details, right to work and years, 3 = done. */
export function startStep(state: StartState): 1 | 2 | 3 {
  if (!state.hasCv) return 1;
  const yearsSet = typeof state.yearsExperience === "number" && Number.isFinite(state.yearsExperience);
  if (!state.detailsConfirmed || !RTW_SET.has(state.rightToWork) || !yearsSet) return 2;
  return 3;
}

// The exact number, because it can be printed on a CV: "1-2" used to be saved as 2.
// 0 is a graduate. Six covers senior, and "6 or more" is saved as 6 until they say
// a larger number on My CV, which a return visit here keeps.
export const YEAR_CHIPS = [
  { id: "0", label: "None yet", years: 0 },
  { id: "1", label: "1", years: 1 },
  { id: "2", label: "2", years: 2 },
  { id: "3", label: "3", years: 3 },
  { id: "4", label: "4", years: 4 },
  { id: "5", label: "5", years: 5 },
  { id: "6+", label: "6 or more", years: 6 },
] as const;

export type YearChipId = (typeof YEAR_CHIPS)[number]["id"];

export function yearsForChip(id: YearChipId): number {
  return YEAR_CHIPS.find((c) => c.id === id)!.years;
}

/** The chip a stored number belongs to, or null when years were never set. */
export function yearChipFor(years: number | null): YearChipId | null {
  if (typeof years !== "number" || !Number.isFinite(years)) return null;
  const whole = Math.max(0, Math.floor(years));
  if (whole < 6) return String(whole) as YearChipId;
  return "6+";
}

/** Keep a precise number already in this band. A newly chosen chip writes the band's number. */
export function yearsToSave(chip: YearChipId, stored: number | null): number {
  if (stored !== null && yearChipFor(stored) === chip) return stored;
  return yearsForChip(chip);
}

/**
 * The saved eligibility with only the two setup answers changed. Every other
 * answer stays as it was, including an unsaved draft this screen never held.
 */
export function withStartAnswers<E extends { rightToWork: { status: StartRightToWork }; yearsExperience: number | null }>(
  saved: E,
  answers: { rightToWork: Exclude<StartRightToWork, "unknown">; yearsExperience: number }
): E {
  return {
    ...saved,
    rightToWork: { ...saved.rightToWork, status: answers.rightToWork },
    yearsExperience: answers.yearsExperience,
  };
}

/** What is still missing before the last tap can save, one thing at a time, or "". */
export function startReadyBlock(problems: ContactProblem[], roles: readonly string[], yearChip: YearChipId | null, rightToWork: StartRightToWork): string {
  if (problems.length > 0) return contactBlockMessage(problems);
  if (!roles.length) return "Choose the job you want.";
  if (yearChip === null) return "Choose your years.";
  if (!RTW_SET.has(rightToWork)) return "Choose your right to work.";
  return "";
}
