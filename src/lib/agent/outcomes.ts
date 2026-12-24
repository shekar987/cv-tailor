import { autoApplyStats, summary, stretchHold } from "../autoApplyStats.ts";
import { addDays, dayKey, DEFAULT_TIMEZONE } from "../planTime.ts";
import { isFollowupDue } from "../tracker.ts";
import type { RouteSupabase } from "../routeAuth";

export function trackerDetail(verdict: string, board: string, when: number) {
  const date_applied = dayKey(when, DEFAULT_TIMEZONE);
  return { date_applied, followup_date: addDays(date_applied, 7), detail: ["Auto-apply", verdict, board].join(" · ") };
}

type Entry = {
  id: string; company_name: string; role: string; status: string;
  last_contact_from?: string | null;
  date_applied: string; followup_date: string | null; notes: string | null;
};

export function onToday(row: Pick<Entry, "last_contact_from" | "status" | "followup_date" | "date_applied">, today: string) {
  return row.date_applied === today || isFollowupDue(row, today);
}

export async function readOutcomes(db: RouteSupabase, userId: string) {
  const today = dayKey(Date.now(), DEFAULT_TIMEZONE);
  const { data } = await db.from("applications")
    .select("id,company_name,role,status,date_applied,followup_date,last_contact_from,notes,tailor_session_id")
    .eq("user_id", userId).like("tailor_session_id", "extension-%")
    .or("date_applied.gte." + addDays(today,-29) + ",followup_date.lte." + today)
    .order("date_applied", { ascending: false }).throwOnError();
  // Require a linked, confirmed job for every tracker row.
  const confirmed: Entry[] = [];
  for (let i = 0; i < data.length; i += 80) {
    const batch = data.slice(i, i + 80);
    const { data: jobs } = await db.from("apply_jobs").select("id,application_id,confirmation_url")
      .eq("user_id", userId).eq("status", "submitted").in("application_id", batch.map(row => row.id)).throwOnError();
    confirmed.push(...batch.filter(row => jobs.some(job => job.application_id === row.id &&
      row.tailor_session_id === "extension-" + job.id && job.confirmation_url)));
  }
  const recent = confirmed.flatMap(row => {
    const { id, company_name, role, followup_date } = row;
    const replied = row.last_contact_from === "them";
    // Keep the job in the same Today slot, replacing its reminder with the reply.
    const replacesReminder = replied && isFollowupDue({ status: row.status, followup_date }, today);
    if (!onToday(row, today) && !replacesReminder) return [];
    return [{ id, company_name, role, replied, followup_date: replied ? null : followup_date,
      due: !replied && row.date_applied !== today }];
  });
  const stats = autoApplyStats(confirmed, today);
  return { recent, stats, summary: summary(stats.total), holdStretch: stretchHold(stats.byFit.stretch) };
}
