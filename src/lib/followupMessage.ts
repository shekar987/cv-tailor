import { dayMonthYear, isDayKey } from "./planTime.ts";

type Facts = { company: string; role: string; dateApplied?: string | null; contactName?: string | null; again?: boolean; cold?: boolean };

/** A row for a message that answered no advert: its "role" is a label, never a job to name to the employer. */
const NO_ADVERT = /\b(?:cold (?:e-?mail|outreach)|speculative)\b/i;

/** "(remote UK)" and "(via an agency)" are notes to yourself. "(Backend)" is part of the job. */
const plain = (name: string) => name.replace(/\s*\((?:via|remote|hybrid|on-?site)\b[^()]*\)/gi, "").trim() || name.trim();

export function followupMessage({ company, role, dateApplied, contactName, again, cold: coldRow }: Facts) {
  const greeting = contactName?.trim() ? `Hello ${contactName.trim()},` : "Hello,";
  const when = isDayKey(dateApplied) ? ` on ${dayMonthYear(dateApplied)}` : "";
  const cold = !!coldRow || NO_ADVERT.test(role);
  const job = role.trim() ? ` for the ${plain(role)} role` : "";
  const employer = company.trim() ? ` at ${plain(company)}` : "";
  const open = cold || !job ? "Are you hiring now" : "Are you hiring for a role like this now";
  const before = cold ? `I wrote to you about work${employer}${when}.` : `I applied${job}${employer}${when}.`;
  const ask = again
    ? `${before} It did not work out then, but I would still like to work with you.

${open}, or do you expect to in the next few months? If so, could you tell me the best way to apply? I can send you my latest CV.`
    : cold
      ? `${before} I am writing to ask whether you have had time to read my message.

Are you hiring now, or do you expect to in the next few months? If someone else looks after hiring, could you tell me who I should write to? I can send you my CV or any other information you need.`
      : `${before} I am writing to ask whether there is any news about my application.

Could you let me know what the next step is and when I might expect to hear back? If you need any more information from me to review my application, please let me know.`;
  return `${greeting}

${ask}

Thank you for your time.

Kind regards`;
}
