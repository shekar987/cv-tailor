import { likePattern } from "../applicationRows.ts";
import { isEnding } from "../closing.ts";
import { companyNamesMatch } from "../companyMatch.ts";
import type { RouteSupabase } from "../routeAuth";
import { isSubmitted } from "../tracker.ts";
import { normaliseJobUrl } from "./ats.ts";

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
  return { applicationId: prior.id, date: shortDay(prior.date_applied) };
}
/** "4 Nov", from the tracker's day or from a moment. */
export const shortDay = (date: string) => new Date(date).toLocaleDateString("en-GB", {day:"numeric", month:"short", timeZone: date.length > 10 ? "Europe/London" : "UTC"});

export type TrackerRow = { id: string; status: string | null; notes: string | null; date_applied?: string | null; company_name?: string | null };
type Tracked = { application_id?: string | null; job_url: string; company?: string | null };

/** One address for a vacancy, whether the link of its advert or of its form was kept. */
const vacancy = (link: string) => normaliseJobUrl(link).replace(/\/(?:apply|application|applications\/new)(?=\?|$)/i, "");
const linksIn = (notes: string | null) =>
  (notes?.match(/https?:\/\/[^\s<>"]+/gi) ?? []).map(link => vacancy(link.replace(/[).,;:!?'’”\]]+$/, "")));

/** What the tracker says about this very job. "sent": the application went out. "over": withdrawn, rejected or closed.
 *  Nothing: still to do, also when it was only saved. */
export function trackedAs(job: Tracked, rows: readonly TrackerRow[]): "sent" | "over" | undefined {
  const own = ownRows(job, rows);
  if (own.length) return own.every(row => isEnding(row.status)) ? "over" : "sent";
}
function ownRows(job: Tracked, rows: readonly TrackerRow[]) {
  const link = vacancy(job.job_url);
  // Its own link comes first in the notes. A later one can be another job that they mention, so there the employer has to agree.
  return rows.filter(row => isSubmitted(row.status ?? "") && (row.id === job.application_id || linksIn(row.notes)[0] === link ||
    (linksIn(row.notes).includes(link) && !!job.company && !!row.company_name && companyNamesMatch(row.company_name, job.company))));
}
/** The day the tracker has for it. Of two applications for one job, the last one. */
export function sentOn(job: Tracked, rows: readonly TrackerRow[]): string | null {
  const last = ownRows(job, rows).map(row => row.date_applied ?? "").sort().at(-1);
  return last ? shortDay(last) : null;
}

/** The tracker has no column for a link, so it is looked for in the notes. A few jobs in each request: the filter rides in its address. */
export async function trackerRows(db: RouteSupabase, userId: string, jobs: readonly Tracked[]): Promise<TrackerRow[]> {
  const filters = jobs.map(job => {
    const start = likePattern(vacancy(job.job_url).replace(/^https?:\/\//, "").replace(/\?.*$/, "")).replace(/[\\"]/g, "\\$&");
    return `${job.application_id ? `id.eq.${job.application_id},` : ""}notes.like."${start}"`;
  });
  const batches = Array.from({ length: Math.ceil(filters.length / 30) }, (_, i) => filters.slice(i * 30, i * 30 + 30).join(","));
  const read = await Promise.all(batches.map(async filter =>
    (await db.from("applications").select("id,status,notes,date_applied,company_name").eq("user_id", userId).or(filter).throwOnError()).data as TrackerRow[]));
  return [...new Map(read.flat().map(row => [row.id, row])).values()];
}
