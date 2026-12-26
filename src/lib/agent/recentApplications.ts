import type { RouteSupabase } from "../routeAuth";

export type PastApplication = { company: string; date_applied: string };
const PAGE = 1000;

// Supabase answers at most 1,000 rows a request. A partial history would offer an employer again.
export async function recentApplications(db: RouteSupabase, userId: string, days: number, now = Date.now()): Promise<PastApplication[]> {
  const since = new Date(now - days * 86400000).toISOString().slice(0, 10);
  const past: PastApplication[] = [];
  for (let from = 0; ; from += PAGE) {
    const {data} = await db.from("applications").select("company_name,date_applied").eq("user_id", userId)
      .gte("date_applied", since).order("date_applied", {ascending: false}).order("id", {ascending: true})
      .range(from, from + PAGE - 1).throwOnError();
    for (const row of data) {
      if (row.company_name && row.date_applied) past.push({company: row.company_name, date_applied: row.date_applied});
    }
    if (data.length < PAGE) return past;
  }
}
