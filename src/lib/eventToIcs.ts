import { isTest } from "./interviewAgenda.ts";
import { clockTime, DEFAULT_TIMEZONE, HOUR_MS } from "./planTime.ts";
import type { IcsEvent } from "./ics.ts";
import { sequenceFromNotes } from "./eventClashes.ts";
import { EVENT_KIND_LABELS, type EventKind } from "./plan.ts";

const UID_HOST = "jobhuntz.app";

export function eventToIcs(ev: Record<string, unknown>, baseUrl: string): IcsEvent {
  const id = String(ev.id ?? "");
  const kind = String(ev.kind ?? "");
  const kindLabel = kind in EVENT_KIND_LABELS ? EVENT_KIND_LABELS[kind as EventKind] : kind;
  const title = String(ev.title || kindLabel || "Event");
  const description = ev.prep_notes ? String(ev.prep_notes) : undefined;
  const location = ev.location_or_link ? String(ev.location_or_link) : undefined;

  const url = id ? `${baseUrl}/app/next` : undefined;

  const testDeadline = isTest(kind) && !ev.starts_at;
  if (ev.date_only && ev.due_at) {
    const day = String(ev.due_at).slice(0, 10);
    return { uid: `${id}@${UID_HOST}`, title: testDeadline ? "Finish today: " + title : title, start: day, dateOnly: true, description, location, url };
  }
  if (ev.starts_at) {
    const sequence = sequenceFromNotes(ev.prep_notes ? String(ev.prep_notes) : null);
    return {
      uid: `${id}@${UID_HOST}`,
      title,
      start: String(ev.starts_at),
      end: ev.ends_at ? String(ev.ends_at) : undefined,
      durationMinutes: 60,
      description,
      location,
      url,
      sequence: sequence > 0 ? sequence : undefined,
    };
  }
  if (ev.due_at && testDeadline) {
    const end = String(ev.due_at);
    const due = Date.parse(end);
    return {
      uid: `${id}@${UID_HOST}`,
      title: `Finish before ${clockTime(due, DEFAULT_TIMEZONE)}: ${title}`,
      start: new Date(due - HOUR_MS).toISOString(),
      end, description, location, url,
    };
  }
  if (ev.due_at) {
    return { uid: `${id}@${UID_HOST}`, title, start: String(ev.due_at), durationMinutes: 60, description, location, url };
  }
  // Fallback: no time — use today as a date-only placeholder.
  const today = new Date().toISOString().slice(0, 10);
  return { uid: `${id}@${UID_HOST}`, title, start: today, dateOnly: true, description, location, url };
}
