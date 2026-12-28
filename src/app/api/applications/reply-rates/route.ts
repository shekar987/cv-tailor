import { signedIn, unauthorized } from "@/lib/routeAuth";
import { addDays, dayKey, DEFAULT_TIMEZONE } from "@/lib/planTime";
import { ratesByForm, replyRates, type FormSend, type Outreach, type QueuedLink, type Send } from "@/lib/replyRates";

const headers = { "Cache-Control": "private, no-store" };
const failed = () => Response.json({ error: "Could not load reply rates." }, { status: 500 });

// The plain answer is an array (/today reads it), so the count by form has its own: ?by=form.
export async function GET(request: Request) {
  const caller = await signedIn();
  if (!caller) return unauthorized();
  const { supabase, userId } = caller;
  const today = dayKey(Date.now(), DEFAULT_TIMEZONE);
  const from = addDays(today, -29);

  /** Every row, or those whose `date` column falls in the last 30 days. */
  async function read<T>(table: string, columns: string, date?: string) {
    const rows: T[] = [];
    for (let offset = 0; ; offset += 500) {
      let query = supabase.from(table).select(columns).eq("user_id", userId);
      if (date) query = query.gte(date, from).lte(date, today);
      const { data, error } = await query.order("id").range(offset, offset + 499);
      if (error || !data) return null;
      rows.push(...(data as unknown as T[]));
      if (data.length < 500) return rows;
    }
  }

  if (new URL(request.url).searchParams.get("by") === "form") {
    const [rows, queued] = await Promise.all([
      read<FormSend>("applications", "id,date_applied,status,role,source,last_contact_from,stages_reached,notes"),
      read<QueuedLink>("apply_jobs", "application_id,job_url"),
    ]);
    if (!rows || !queued) return failed();
    return Response.json(ratesByForm(rows, queued), { headers });
  }

  const [rows, messages] = await Promise.all([
    read<Send>("applications", "date_applied,status,role,source,last_contact_from,stages_reached", "date_applied"),
    read<Outreach>("outreach_log", "logged_on,kind,note", "logged_on"),
  ]);
  if (!rows) return failed();
  return Response.json(replyRates(rows, messages, today), { headers });
}
