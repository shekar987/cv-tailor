import { checkContact } from "./contactCheck.ts";

export const RTW_CHECK = "Add right to work";

type Details = Parameters<typeof checkContact>[0] & {
  name: string;
  email: string;
  detailsConfirmedAt?: string | null;
};

// A failed settings read gives null, never an assumed right-to-work answer.
export function cvChecks(profile: Details | null, sections: string[], status: string | null) {
  const lines: string[] = [];
  if (profile) {
    if (!profile.name.trim()) lines.push("Add your name");
    for (const { field } of checkContact(profile)) {
      if (field === "email" && !profile.email.trim()) lines.push("Add your email");
      else lines.push("Check your " + ({ linkedin: "LinkedIn link", github: "GitHub link", phone: "phone number",
        email: "email", website: "website" })[field]);
    }
    for (const section of sections) lines.push("Check " + section);
    if (!lines.length && !profile.detailsConfirmedAt) lines.push("Confirm your details");
  } else lines.push("Check your details");
  if (status === "unknown") lines.push(RTW_CHECK);
  return lines;
}

// The eligibility selector is a separate answer. Never use it to rewrite education.
export function savedEducation(entries: readonly import("./profile.ts").Education[]) {
  return entries.map(e => [e.degree, e.note, e.institution, e.dates].filter(Boolean).join(" — "))
    .filter(Boolean).join(" · ");
}
