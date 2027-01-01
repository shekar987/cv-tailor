"use client";

import { useRef, useState } from "react";
import { bookingTime, isTest } from "../../lib/interviewAgenda.ts";
import { clockTime, dayKey, DEFAULT_TIMEZONE as uk, zonedTimeToMs } from "../../lib/planTime.ts";
import { trackedFetch } from "../../lib/writeTracker.ts";

export function askDeadline(row: {id: string; next_deadline?: string | null}, stage: string,
  events: readonly {application_id: string | null; kind: string; status: string}[]) {
  return stage === "assessment" && !row.next_deadline && !events.some(e =>
    e.application_id === row.id && isTest(e.kind) && ["scheduled", "to_book"].includes(e.status));
}

export function deadlineInput(id: string, date: string, time: string, now: number) {
  const due = zonedTimeToMs(date, time || "12:00", uk);
  if (!Number.isFinite(due) || dayKey(due, uk) !== date || date < dayKey(now, uk)
    || (time && (due <= now || clockTime(due, uk) !== time))) return null;
  return {
    application_id: id, kind: "assessment", status: "scheduled", title: "Online test",
    starts_at: null, due_at: new Date(due).toISOString(), date_only: !time, timezone: uk,
  };
}

export default function AssessmentDeadline({id, onSkip, onSaved}: {
  id: string; onSkip: () => void; onSaved: () => void;
}) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  function focusStatus() { document.getElementById("status-" + id)?.focus(); }
  function skip() {
    if (pending.current) return;
    focusStatus();
    onSkip();
  }
  async function save(form: HTMLFormElement) {
    if (pending.current) return;
    const data = new FormData(form);
    const event = deadlineInput(id, String(data.get("date")), String(data.get("time")), Date.now());
    if (!event) { setError("Choose a date and UK time that have not passed."); return; }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await trackedFetch("/api/events", {
        method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(event),
      });
      if (!response.ok) throw new Error();
      setSaved(bookingTime(event, dayKey(Date.now(), uk)).when);
      focusStatus();
      onSaved();
    } catch {
      pending.current = false;
      setBusy(false);
      setError("The status was saved. We could not save the deadline. Try again.");
    }
  }
  if (saved) return <span role="status">{saved}</span>;
  return <form className="pendingBanner deadlineAsk" onSubmit={e => { e.preventDefault(); void save(e.currentTarget); }}
    onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); skip(); } }}>
    <label>When does it close? <input type="date" name="date" autoFocus required disabled={busy} /></label>
    <label>UK time (optional) <input type="time" name="time" disabled={busy} /></label>
    <button type="submit" className="appsActionBtn" disabled={busy}>Save</button>
    <button type="button" className="inlineLink" disabled={busy} onClick={skip}>Skip</button>
    {error && <span role="alert">{error}</span>}
  </form>;
}
