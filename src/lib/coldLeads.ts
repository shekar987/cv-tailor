// A pre-verified cold lead (28 Nov 2026). The sweep stores the person, the
// published address, where it was found and what the mailbox check said.
// Sending is refused for a catch-all address, a failed check, or a company
// contacted in the last 90 days. "Wise" is not "Wise Owl Consulting".
//
// Relative imports so node:test can run it (tests/sweepGuards).
import { sameCompany } from "./companyRules.ts";
import { LOG_DUPLICATE_DAYS, windowStart } from "./applicationLog.ts";

export const COLD_LEAD_RESULTS = ["VERIFIED_MAILBOX", "CATCHALL", "FAIL"] as const;
export type ColdLeadResult = (typeof COLD_LEAD_RESULTS)[number];

export type ColdLeadInput = {
  name: string;
  role: string;
  company: string;
  email: string;
  sourceUrl: string | null;
  verify: ColdLeadResult;
  lastContactOn: string | null;
};

export type ColdContact = { company: string; on: string | null };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isColdLeadResult(value: unknown): value is ColdLeadResult {
  return typeof value === "string" && (COLD_LEAD_RESULTS as readonly string[]).includes(value);
}

function isDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Inside the 90-day window that ends on `today`, including today. */
export function contactedRecently(on: string | null | undefined, today: string, days: number = LOG_DUPLICATE_DAYS): boolean {
  if (!on || !DATE_RE.test(on.slice(0, 10))) return false;
  const day = on.slice(0, 10);
  return day <= today && day >= windowStart(today, days);
}

export type ColdLeadDecision = { mayEmail: boolean; reasons: string[] };

/**
 * Whether this address may be emailed today. A catch-all and a failed check
 * never may. A company with a contact inside 90 days never may, even when the
 * mailbox itself verified.
 */
export function coldLeadDecision(lead: { company: string; verify: ColdLeadResult }, contacts: readonly ColdContact[], today: string): ColdLeadDecision {
  const reasons: string[] = [];
  if (lead.verify === "CATCHALL") reasons.push("Catch-all address: the mailbox accepts anything, so it is not emailed.");
  else if (lead.verify === "FAIL") reasons.push("Verification failed: this address is not emailed.");
  const recent = contacts.find((c) => sameCompany(c.company, lead.company) && contactedRecently(c.on, today));
  if (recent) {
    const when = recent.on ? recent.on.slice(0, 10) : "recently";
    reasons.push(`This company was contacted on ${when}, inside the last ${LOG_DUPLICATE_DAYS} days.`);
  }
  return { mayEmail: reasons.length === 0, reasons };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The body of POST /api/cold-leads, or why it is wrong. Nothing is guessed. */
export function readColdLead(body: Record<string, unknown>): { lead: ColdLeadInput } | { error: string } {
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const name = text(body.name, 200);
  const role = text(body.role, 200);
  const company = text(body.company, 200);
  const email = text(body.email, 254).toLowerCase();
  const source = typeof body.source_url === "string" ? body.source_url.trim().slice(0, 2000) : "";
  const verify = body.verify_result;
  const contact = typeof body.last_contact_on === "string" ? body.last_contact_on.trim() : "";
  if (!name) return { error: "name is required." };
  if (!role) return { error: "role is required." };
  if (!company) return { error: "company is required." };
  if (!email || !EMAIL_RE.test(email)) return { error: "email must be an email address." };
  if (!isColdLeadResult(verify)) return { error: 'verify_result must be VERIFIED_MAILBOX, CATCHALL or FAIL.' };
  if (contact && !isDate(contact)) return { error: "last_contact_on must be a date, YYYY-MM-DD." };
  if (source && !/^https?:\/\//i.test(source)) return { error: "source_url must be an http(s) address." };
  return {
    lead: {
      name,
      role,
      company,
      email,
      sourceUrl: source || null,
      verify,
      lastContactOn: contact || null,
    },
  };
}
