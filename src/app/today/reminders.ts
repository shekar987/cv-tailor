import { nextCadenceDate } from "@/lib/cadence";
import { addDays, DAY_MS } from "@/lib/planTime";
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

export async function saveReminder(item: Need, sent: boolean, today: string) {
  const followup_date = sent ? nextCadenceDate({date_applied:item.dateApplied}, today) : addDays(today, 7);
  // The applications route stamps last_contact_at when the speaker changes.
  const saved = await put("/api/applications", {id:item.id, followup_date, ...(sent && {last_contact_from:"me"})});
  if (!saved.ok || saved.applied === false) throw new Error();
  // Move only the manual reminder shown here. Keep its time and duration.
  if (item.reminder) {
    const {id, starts_at, ends_at, due_at} = item.reminder;
    const patch: Record<string,string> = {id};
    if (sent) patch.status = "done";
    else {
      const days = Math.round((Date.parse(followup_date!) - Date.parse(item.date.slice(0,10))) / DAY_MS);
      for (const [field, value] of Object.entries({starts_at, ends_at, due_at})) {
        if (value) patch[field] = new Date(Date.parse(value) + days * DAY_MS).toISOString();
      }
    }
    const result = await put("/api/events", patch);
    if (result.event?.id !== id) throw new Error();
  }
  return followup_date;
}
