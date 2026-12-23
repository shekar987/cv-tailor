import { sameCompany } from "./companyRules.ts";
import type { LoggedRow } from "./applicationLog.ts";
import { apiStatus } from "./tracker.ts";

const sharedHosts = ["gmail.com","hotmail.com","outlook.com","yahoo.com","icloud.com","linkedin.com",
  "greenhouse.io","lever.co","ashbyhq.com","workable.com","myworkdayjobs.com","indeed.com","smartrecruiters.com"];

// Treat the caller's domain as a boundary. Never reduce example.co.uk to co.uk.
export function employerDomain(input: string) {
  const raw = input.trim();
  if (!raw || /[\s@]/.test(raw)) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw);
    const host = url.hostname.replace(/^www\./,"").replace(/\.$/,"");
    if (!/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/.test(host) ||
        /^(?:ac|co|com|net|gov|org|sch|edu)\.[a-z]{2}$/.test(host) ||
        sharedHosts.some(site => site === host || host.endsWith("." + site))) return "";
    return host;
  } catch { return ""; }
}

type HistoryRow = LoggedRow & { contact_email?: string | null; notes?: string | null; source?: string | null };

export function earlierRows(rows: HistoryRow[], company: string, domain: string) {
  return rows.filter(row => {
    if (sameCompany(company,row.company_name)) return true;
    if (!domain) return false;
    const hosts = [row.company_name, row.contact_email?.split("@").pop() ?? "",
      ...(row.notes?.match(/https?:\/\/[^\s<>"']+/gi) ?? [])];
    return hosts.some(value => {
      const host = employerDomain(value);
      return host === domain || host.endsWith("." + domain);
    });
  }).map(row => ({
    id: row.id, company_name: row.company_name, role: row.role, status: apiStatus(row.status),
    date_applied: row.date_applied, created_at: row.created_at, source: row.source,
  }));
}
