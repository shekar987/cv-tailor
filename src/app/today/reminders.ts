import { nextCadenceDate } from "@/lib/cadence";
import { addDays } from "@/lib/planTime";
import type { Need, NeedRow } from "@/lib/needsYou";
import { applicationTasks } from "@/lib/todayList";

async function read(url: string) {
  const response = await fetch(url, {cache: "no-store"});
  if (!response.ok) throw new Error();
  return response.json();
}

async function applications() {
  const rows: NeedRow[] = [];
  let offset = 0;
  for (;;) {
    const page = await read(`/api/applications?limit=1000&offset=${offset}`);
    if (!Array.isArray(page.applications)) throw new Error();
    rows.push(...page.applications);
    if (page.next == null) return rows;
    if (!Number.isInteger(page.next) || page.next <= offset) throw new Error();
    offset = page.next;
  }
}

export async function loadTasks() {
  const [rows, actions] = await Promise.all([applications(), read("/api/actions")]);
  if (!Array.isArray(actions.events)) throw new Error();
  return applicationTasks(rows, actions.events, Date.now());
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
  // A manual reminder on the same application can also appear on the deadline radar.
  for (const id of item.reminderIds ?? []) {
    const result = await put("/api/events", sent ? {id, status:"done"} :
      {id, due_at:followup_date + "T09:00:00Z", date_only:true});
    if (result.event?.id !== id) throw new Error();
  }
  return followup_date;
}
