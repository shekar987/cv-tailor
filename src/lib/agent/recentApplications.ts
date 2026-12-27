import { companyNamesMatch } from "../companyMatch.ts";
import type { RouteSupabase } from "../routeAuth";

export type PastApplication = { id: string; session: string | null; company: string; date_applied: string };
const PAGE = 1000;

// Supabase answers at most 1,000 rows a request. A partial history would offer an employer again.
export async function recentApplications(db: RouteSupabase, userId: string, days: number, now = Date.now()): Promise<PastApplication[]> {
  const since = new Date(now - days * 86400000).toISOString().slice(0, 10);
  const past: PastApplication[] = [];
  for (let from = 0; ; from += PAGE) {
    const {data} = await db.from("applications").select("id,tailor_session_id,company_name,date_applied,status").eq("user_id", userId)
      .gte("date_applied", since).order("date_applied", {ascending: false}).order("id", {ascending: true})
      .range(from, from + PAGE - 1).throwOnError();
    for (const row of data) {
      // A saved job has not been applied to.
      if (/^saved$/i.test(row.status ?? "")) continue;
      if (row.company_name && row.date_applied) past.push({id: row.id, session: row.tailor_session_id, company: row.company_name, date_applied: row.date_applied});
    }
    if (data.length < PAGE) return past;
  }
}

type QueueRow = { id: string; company: string | null; application_id?: string | null };

// History is newest first. Ignore the tracker's own entry even during a retried delivery.
export function previousApplication(job: QueueRow, history: PastApplication[]) {
  if (!job.company) return;
  const prior = history.find(row => row.id !== job.application_id && row.session !== "extension-" + job.id &&
    companyNamesMatch(row.company, job.company));
  if (!prior) return;
  const date = new Date(prior.date_applied).toLocaleDateString("en-GB", {day:"numeric", month:"short", timeZone:"UTC"});
  return { applicationId: prior.id, date };
}
