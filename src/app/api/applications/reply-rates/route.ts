import { signedIn, unauthorized } from "@/lib/routeAuth";
import { addDays, dayKey, DEFAULT_TIMEZONE } from "@/lib/planTime";
import { replyRates, type Send, type Outreach } from "@/lib/replyRates";

export async function GET() {
  const caller = await signedIn();
  if (!caller) return unauthorized();
  const { supabase, userId } = caller;
  const today = dayKey(Date.now(), DEFAULT_TIMEZONE);
  const from = addDays(today, -29);

  async function read<T>(table: string, columns: string, date: string) {
    const rows: T[] = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await supabase.from(table).select(columns).eq("user_id", userId)
        .gte(date, from).lte(date, today).order("id").range(offset, offset + 499);
      if (error || !data) return null;
      rows.push(...(data as unknown as T[]));
      if (data.length < 500) return rows;
    }
  }

  const [rows, messages] = await Promise.all([
    read<Send>("applications", "date_applied,status,role,source,last_contact_from,stages_reached", "date_applied"),
    read<Outreach>("outreach_log", "logged_on,kind,note", "logged_on"),
  ]);
  if (!rows) return Response.json({ error: "Could not load reply rates." }, { status: 500 });
  return Response.json(replyRates(rows, messages, today), { headers: { "Cache-Control": "private, no-store" } });
}
