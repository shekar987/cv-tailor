// "Ask for a person to review it" on a rejected application (JH-90). The words of a short
// email the user copies and sends: we send nothing and guess no recipient. It asks, and
// never says or hints that the employer did anything wrong. Tested in tests/plan.
import { isColdEmailRow } from "./applicationLog.ts";
import { formatDate } from "./formatDate.ts";
import { normalizeStatus } from "./tracker.ts";

export const ICO_REVIEW_URL =
  "https://ico.org.uk/for-the-public/your-rights-relating-to-decisions-being-made-about-you-without-human-involvement/";
export const REVIEW_FACTS =
  "This applies when no person was meaningfully involved in the decision. Many rejections are made by people, so the answer may be that it does not apply. This is general information, not legal advice.";
export const REVIEW_NOTE = "Asked for a person to review the decision";

/** Rejected rows only. A cold email was never an application, so nothing was decided on one. */
export function canAskForReview(row: { status?: unknown; source?: string | null; role?: string | null }): boolean {
  return normalizeStatus(row.status) === "rejected" && !isColdEmailRow(row);
}

export type ReviewRow = { company_name: string; role?: string | null; date_applied?: string | null };

/** The email, with one empty line left for the user's own point. */
export function reviewRequest({ company_name, role, date_applied }: ReviewRow): string {
  const job = role?.trim() ? `the ${role.trim()} role` : "a role";
  const company = company_name.trim();
  const where = company ? ` at ${company}` : role?.trim() ? "" : " with you";
  const date = formatDate(date_applied);
  return [
    "Hello,",
    `I applied for ${job}${where}${date ? ` on ${date}` : ""}, and I was told that I was not successful.`,
    "Was this decision made without a person involved? If it was, please could a person review my application? I would also like to know how the decision was reached.",
    "",
    "Thank you for your help.",
    "Kind regards,",
  ].join("\n\n");
}

/** As copied: an own-point line left empty closes up. */
export function tidyRequest(text: string): string {
  return text.replace(/\n{3,}/g, "\n\n").trim();
}
