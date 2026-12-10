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

// One number per chip, so the free check's seniority line can run (null years
// is the "Tailor anyway" hold). 0 is a graduate. 2 sits in 1-2 and under the
// mid-level line (3). 4 sits in 3-5, covers mid, and stays under senior (5).
// 6 covers senior. A number already saved in the same band is kept, so an
// exact figure typed later on My CV is not rounded by a return visit here.
export const YEAR_CHIPS = [
  { id: "0", label: "0 (graduate)", years: 0 },
  { id: "1-2", label: "1-2", years: 2 },
  { id: "3-5", label: "3-5", years: 4 },
  { id: "6+", label: "6+", years: 6 },
] as const;

export type YearChipId = (typeof YEAR_CHIPS)[number]["id"];

export function yearsForChip(id: YearChipId): number {
  return YEAR_CHIPS.find((c) => c.id === id)!.years;
}

/** The chip a stored number belongs in, or null when years were never set. */
export function yearChipFor(years: number | null): YearChipId | null {
  if (typeof years !== "number" || !Number.isFinite(years)) return null;
  if (years <= 0) return "0";
  if (years <= 2) return "1-2";
  if (years <= 5) return "3-5";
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

/**
 * Why "Save and continue" stays off, or "" when it may save.
 * A contact problem wins, then a missing right-to-work answer, then years.
 */
export function startContinueBlock(
  problems: ContactProblem[],
  rightToWork: StartRightToWork,
  yearsExperience: number | null
): string {
  if (problems.length > 0) return contactBlockMessage(problems);
  if (!RTW_SET.has(rightToWork)) return "Choose your right to work.";
  if (typeof yearsExperience !== "number" || !Number.isFinite(yearsExperience)) return "Choose your years of experience.";
  return "";
}
