import { nextCadenceDate } from "@/lib/cadence";
import { addDays, DAY_MS, dayMonthYear } from "@/lib/planTime";
import type { Need } from "@/lib/needsYou";
import { applicationTasks } from "@/lib/todayList";

async function read(url: string) {
  const response = await fetch(url, {cache: "no-store"});
  if (!response.ok) throw new Error();
  return response.json();
}

export async function loadTasks() {
  const [page, actions] = await Promise.all([read("/api/applications/today"), read("/api/actions")]);
  if (!Array.isArray(page.applications) || !Array.isArray(actions.events)) throw new Error();
  return {
    items: applicationTasks(page.applications, actions.events, Date.now()),
    hasApplications: page.hasApplications === true,
  };
}

async function put(url: string, body: object) {
  const response = await fetch(url, {
    method: "PUT", headers: {"Content-Type":"application/json"}, body: JSON.stringify(body),
  });
  if (response.status !== 200) throw new Error();
  return response.json();
}

/** Takes the day to write again off an ended application, and leaves that day in its notes. */
export async function dropReminder(item: Need) {
  const saved = await put("/api/applications", {id:item.id, followup_date:null, append_note:`Will not write again (the day was ${dayMonthYear(item.date)}).`});
  if (!saved.ok || saved.applied === false) throw new Error();
}

export async function saveReminder(item: Need, sent: boolean, today: string) {
  // An ended application has no next chase: once he has written, its day is done.
  const next = item.again ? null : nextCadenceDate({date_applied:item.dateApplied}, today);
  const target = sent ? next : addDays(today, 7);
  // Neither press loses a later date the user set.
  const followup_date = item.rowDate && item.rowDate > (target ?? today) ? item.rowDate : target;
  const saved = await put("/api/applications", {id:item.id, followup_date, ...(sent && {last_contact_from:"me"})});
  if (!saved.ok || saved.applied === false) throw new Error();
  // Settle every due reminder for this job, or the same line comes back. Each keeps its time and duration.
  for (const {id, starts_at, ends_at, due_at} of item.reminders ?? []) {
    const patch: Record<string,string> = {id};
    if (sent) patch.status = "done";
    else {
      const day = (starts_at ?? due_at)!.slice(0,10);
      const days = Math.round((Date.parse(target!) - Date.parse(day)) / DAY_MS);
      for (const [field, value] of Object.entries({starts_at, ends_at, due_at})) {
        if (value) patch[field] = new Date(Date.parse(value) + days * DAY_MS).toISOString();
      }
    }
    const result = await put("/api/events", patch);
    if (result.event?.id !== id) throw new Error();
  }
  return target;
}
