"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import AppHeader from "@/components/ui/AppHeader";
import PageHead from "@/components/ui/PageHead";
import Button from "@/components/ui/Button";
import Skeleton from "@/components/ui/Skeleton";
import { interviewAgenda } from "@/lib/interviewAgenda";
import type { PanelEvent } from "@/lib/interviewsPanel";
import History, { type InterviewRow, type PrepRow } from "./History";
import { readBookings } from "./bookings";
import { BookingAction } from "./BookingAction";
import "./agenda.css";

export default function InterviewsPage() {
  const [events, setEvents] = useState<PanelEvent[] | null>(null);
  const [rows, setRows] = useState<PrepRow[] | null>(null);
  const [interviews, setInterviews] = useState<InterviewRow[] | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [partial, setPartial] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [job, setJob] = useState("");

  useEffect(() => {
    let active = true;
    const clock = setInterval(() => setNow(Date.now()), 30000);
    readBookings().then(result => {
      if (active) { setEvents(result.events); setPartial(result.partial); }
    }).catch(() => { if (active) setPartial(true); });
    fetch("/api/applications").then(async res => {
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.applications)) throw new Error();
      if (active) setRows(data.applications);
    }).catch(() => { if (active) { setRows([]); setNotice("Could not load application details."); } });
    fetch("/api/interview").then(async res => {
      const data = await res.json();
      if (!active) return;
      if (!res.ok || !Array.isArray(data.interviews)) throw new Error();
      setInterviews(data.interviews);
      if (data.warning) setError(data.warning);
    }).catch(() => { if (active) setError("Could not load mock interviews."); });
    return () => { active = false; clearInterval(clock); };
  }, []);

  async function answer(id: string, status: "done" | "cancelled") {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch("/api/events", { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }) });
      if (!res.ok || (await res.json()).event?.status !== status) throw new Error();
      setEvents(list => list && list.filter(e => e.id !== id));
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }

  const { next, past, older, pending, warnings } = interviewAgenda(rows ?? [], events ?? [], now);
  const first = next[0];
  const packs = rows && rows.filter(r => r.prep_generated_at).sort((a,b) => b.prep_generated_at!.localeCompare(a.prep_generated_at!));
  const chosen = job || rows?.find(r => r.id === first?.application)?.id || rows?.[0]?.id;
  const practice = rows?.length ? <div className="practicePicker">
    <label>Mock interview
      <select value={chosen} onChange={e => setJob(e.target.value)}>
        {rows.map(r => <option value={r.id} key={r.id}>{r.company_name} · {r.role}</option>)}
      </select>
    </label>
    <Button variant={first ? "secondary" : "primary"} href={`/applications/${chosen}/interview`}>Practise</Button>
  </div> : <Link href="/applications">Choose an application to practise</Link>;

  const outcome = (item: typeof past[number]) => <details key={item.id}>
            <summary>{item.company} · {item.label} · {item.when}</summary>
            <Button disabled={busy} variant="secondary" onClick={() => answer(item.id, "done")}>Went ahead</Button>
            <Button disabled={busy} variant="ghost" onClick={() => answer(item.id, "cancelled")}>Cancelled</Button>
          </details>;

  return <div className="page">
    <div className="container container--narrow agenda">
      <AppHeader />
      <main id="content">
      <PageHead title="Interviews" />
      {partial && <p role="alert">Some bookings may be missing. <button onClick={() => location.reload()}>Retry</button></p>}
      {notice && <p role="alert">{notice}</p>}
      {!events && !partial ? <Skeleton lines={3} label="Loading interviews" /> : <>
        {rows && warnings.length > 0 && <section className="agendaWarnings">
          <h3 className="agendaWarningsHeading">Check these bookings</h3>
          {warnings.map(item => <p key={item.id}>
            <strong>{item.company}</strong> · {item.warning}
            {item.application && !item.booked && <>{" "}<Link href={`/applications/${item.application}`} className="inlineLink">Add the date</Link></>}
          </p>)}
        </section>}
        {first ? <section className="nextBooking">
          <strong>Up next</strong>
          <h2>{first.company}</h2>
          <p>{first.label} · {first.when}</p>
          <BookingAction item={first} />
        </section> : !partial && !past.length && <>
          <p>{pending.length ? "No confirmed interviews yet." : "No upcoming interviews."}</p>
          {rows && practice}
        </>}
        {failed && <p role="alert">Could not save your answer. Please try again.</p>}
        {past.length > 0 && <section>
          <h2>What happened?</h2>
          {past.slice(0, 1).map(outcome)}
        </section>}
        <details>
          <summary>More{next.length > 1 && ` · ${next.length - 1} later`}</summary>
          {next.slice(1).map(item => <p key={item.id}>{item.company} · {item.label} · {item.when}{" "}
            <BookingAction item={item} later /></p>)}
          {past.length > 1 && <h3>What happened?</h3>}
          {past.slice(1).map(outcome)}
          {older.length > 0 && <details>
            <summary>Outcome not recorded ({older.length})</summary>
            {older.map(outcome)}
          </details>}
          {pending.map(item => <p key={item.id}>{item.company} · {item.label} · To book · {item.when}</p>)}
          {(first || past.length > 0 || partial) && rows && practice}
          <History interviews={interviews} packs={packs} error={error} notice="" />
        </details>
      </>}
      </main>
    </div>
  </div>;
}
