import { bookingTime, isTest } from "./bookingTime.ts";
import { clockTime, dayKey, DEFAULT_TIMEZONE, HOUR_MS } from "./planTime.ts";
import type { IcsEvent } from "./ics.ts";
import { sequenceFromNotes } from "./eventClashes.ts";
import { EVENT_KIND_LABELS, type EventKind } from "./plan.ts";

export function calendarUid(id: string) {
  return `${id}@jobhuntz.app`;
}

export function testDeadlineIcs(kind: string, title: string, dueOnly: string | null, dateOnly: boolean) {
  if (!dueOnly || !isTest(kind)) return null;
  if (dateOnly) return { title: "Finish today: " + title, start: dueOnly.slice(0, 10), dateOnly: true };
  const due = Date.parse(dueOnly);
  return {
    title: `Finish before ${clockTime(due, DEFAULT_TIMEZONE)}: ${title}`,
    start: new Date(due - HOUR_MS).toISOString(),
    end: dueOnly,
  };
}

// A real booking keeps its own slot. Anchor the year to that slot so repeat
// downloads are stable even when the calendar is refreshed months later.
export function testDescription(notes: string | undefined, kind: string, start: string, due: string | null, dateOnly: boolean) {
  if (!due) return notes;
  const deadline = bookingTime({ kind, due_at: due, date_only: dateOnly},
    dayKey(Date.parse(start), DEFAULT_TIMEZONE)).when;
  return notes ? notes + "\n" + deadline : deadline;
}

export function eventToIcs(ev: Record<string, unknown>, baseUrl: string): IcsEvent {
  const id = String(ev.id ?? "");
  const kind = String(ev.kind ?? "");
  const kindLabel = kind in EVENT_KIND_LABELS ? EVENT_KIND_LABELS[kind as EventKind] : kind;
  const title = String(ev.title || kindLabel || "Event");
  const notes = ev.prep_notes ? String(ev.prep_notes) : undefined;
  const start = String(ev.starts_at ?? "");
  const due = String(ev.due_at ?? "");
  const later = isTest(kind) && Date.parse(due) > Date.parse(start);
  const description = testDescription(notes, kind, start, later ? due : null, !!ev.date_only);
  const location = ev.location_or_link ? String(ev.location_or_link) : undefined;

  const url = id ? `${baseUrl}/app/next` : undefined;

  const uid = calendarUid(id);
  const deadline = testDeadlineIcs(kind, title, !ev.starts_at && ev.due_at ? String(ev.due_at) : null, !!ev.date_only);
  if (deadline) return { uid, ...deadline, description, location, url };
  if (ev.date_only && ev.due_at) {
    const day = (later ? start : due).slice(0, 10);
    return { uid, title, start: day, dateOnly: true, description, location, url };
  }
  if (ev.starts_at) {
    const sequence = sequenceFromNotes(ev.prep_notes ? String(ev.prep_notes) : null);
    return {
      uid,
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
  if (ev.due_at) {
    return { uid, title, start: String(ev.due_at), durationMinutes: 60, description, location, url };
  }
  // Fallback: no time — use today as a date-only placeholder.
  const today = new Date().toISOString().slice(0, 10);
  return { uid, title, start: today, dateOnly: true, description, location, url };
}
