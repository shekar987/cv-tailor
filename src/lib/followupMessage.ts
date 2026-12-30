import { dayMonthYear, isDayKey } from "./planTime.ts";

type Facts = { company: string; role: string; dateApplied?: string | null; contactName?: string | null };

export function followupMessage({ company, role, dateApplied, contactName }: Facts) {
  const greeting = contactName?.trim() ? `Hello ${contactName.trim()},` : "Hello,";
  const when = isDayKey(dateApplied) ? ` on ${dayMonthYear(dateApplied)}` : "";
  const job = role.trim() ? ` for the ${role.trim()} role` : "";
  const employer = company.trim() ? ` at ${company.trim()}` : "";
  return `${greeting}

I applied${job}${employer}${when}. I am writing to ask whether there is any news about my application.

Could you let me know what the next step is and when I might expect to hear back? If you need any more information from me to review my application, please let me know.

Thank you for your time.

Kind regards`;
}
