import { signedIn, unauthorized } from "@/lib/routeAuth";
import { canAutoClose } from "@/lib/cadence";
import { hasPendingEnding } from "@/lib/followupsDue";
import { dayKey, DEFAULT_TIMEZONE, isDayKey } from "@/lib/planTime";

export async function GET(request: Request) {
  const caller = await signedIn();
  if (!caller) return unauthorized();
  const params = new URL(request.url).searchParams;
  const date = params.get("date") ?? dayKey(Date.now(), DEFAULT_TIMEZONE);
  const size = Number(params.get("limit") ?? 200);
  const offset = Number(params.get("offset") ?? 0);
  if (!isDayKey(date) || !Number.isSafeInteger(size) || size < 1 || !Number.isSafeInteger(offset) || offset < 0) {
    return Response.json({ error: "Use YYYY-MM-DD, a positive limit and an offset of zero or more." }, { status: 400 });
  }
  const limit = Math.min(size, 500);
  const applications = [];
  let total = 0;
  // Count after the cadence guard, retaining only the requested page.
  for (let start = 0; ; ) {
    const { data, error } = await caller.supabase.from("applications")
      .select("id, company_name, role, status, date_applied, followup_date, last_contact_from, closed_at, pending_outcome, notes")
      .eq("user_id", caller.userId)
      .lte("followup_date", date)
      .order("followup_date", { ascending: true })
      .order("id", { ascending: true })
      .range(start, start + 499);
    if (error || !data) return Response.json({ error: "Could not load your follow-ups." }, { status: 500 });
    if (!data.length) break;
    for (const row of data) {
      if (!canAutoClose(row) || row.closed_at || hasPendingEnding(row.pending_outcome)) continue;
      if (total >= offset && applications.length < limit) {
        const { notes, ...application } = row;
        applications.push(application);
      }
      total++;
    }
    start += data.length;
  }
  return Response.json({ applications, total, date, limit, offset });
}
