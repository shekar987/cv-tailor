"use client";

import { TodayMatches } from "../jobs/JobResults";
import type { BoardPage } from "@/lib/agent/jobsBoard";
import { useApplyReturn } from "@/components/ApplyReturn";
import { useBrowser } from "@/components/useBrowser";
import { byHandLine } from "@/lib/agent/canUseExtension";
import { postApplied } from "@/lib/applyReturn";
import ApplicationLabels from "@/components/ApplicationLabels";
import type { ApplicationFlags } from "@/lib/applicationFlags";
import { rateLine, type Rate } from "@/lib/replyRates";
import type { Need } from "@/lib/needsYou";
import TodayTasks from "./TodayTasks";
import { loadTasks } from "./reminders";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import AppHeader from "@/components/ui/AppHeader";
import {
  groupToday,
  todayDateLine,
  todaySummary,
  type TodayRow,
  type TodayView,
} from "@/lib/todayView";

const EMPTY: TodayView = { apply: [], stretch: [], skipped: [] };

function queuedCount(view: TodayView): number {
  return view.apply.length + view.stretch.length + view.skipped.reduce((sum, item) => sum + item.count, 0);
}

function withViewTransition(update: () => void) {
  if (typeof document === "undefined") {
    update();
    return;
  }
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start = (document as Document & { startViewTransition?: (cb: () => void) => void }).startViewTransition;
  if (!reduce && typeof start === "function") {
    start.call(document, () => {
      flushSync(update);
    });
    return;
  }
  update();
}

function whereLine(row: TodayRow): string {
  return row.location ? `${row.company} · ${row.location}` : row.company;
}

function JobRow({
  row,
  index,
  kind,
  applied,
  thump,
  logging,
  error,
  gapOpen,
  onOpen,
  onLog,
  onToggleGap,
}: {
  row: TodayRow;
  index: number;
  kind: "apply" | "stretch";
  applied: boolean;
  thump: boolean;
  logging: boolean;
  error: string;
  gapOpen: boolean;
  onOpen: () => void;
  onLog: () => void;
  onToggleGap: () => void;
}) {
  // Nothing to win here and nothing to press but the advert: the same rule as on Apply.
  if (row.appliedOn && !applied) return (
    <li className="td-row" style={{ "--td-i": index } as React.CSSProperties}>
      <div className="td-copy">
        <h2 className="td-title">{row.title}</h2>
        <p className="td-where">{whereLine(row)}{row.age && ` · ${row.age}`}</p>
        <ApplicationLabels flags={row.applicationFlags} />
        <p className="td-before">You applied to {row.company} on {row.appliedOn}.</p>
        {/^https?:\/\//i.test(row.jobUrl) && <a className="td-quiet" href={row.jobUrl} target="_blank" rel="noopener noreferrer">Open<span className="srOnly"> {row.title} at {row.company}</span></a>}
      </div>
      <div className="td-meta">
        {row.board ? <span>{row.board}</span> : null}
      </div>
    </li>
  );
  const mode = applied ? "applied" : row.applicationFlags?.referralPending ? "stretch" : kind;
  const label = applied ? "APPLIED" : row.applicationFlags?.referralPending ? "WAIT" : kind === "apply" ? "FITS" : "STRETCH";
  return (
    <li className="td-row" style={{ "--td-i": index } as React.CSSProperties}>
      <div className="td-copy">
        <h2 className="td-title">{!applied && !row.applicationFlags?.referralPending && /^https?:\/\//i.test(row.jobUrl) ? (
          <a href={row.jobUrl} target="_blank" rel="noopener noreferrer" onClick={onOpen}>{row.title}</a>
        ) : row.title}</h2>
        <p className="td-where">{whereLine(row)}{row.age && ` · ${row.age}`}</p>
        <ApplicationLabels flags={row.applicationFlags} />
        <p className="td-chip">{row.evidence}</p>
      </div>
      <div className="td-meta">
        {row.board ? <span>{row.board}</span> : null}
      </div>
      <span
        className={`td-stamp td-stamp--${mode}${thump ? " td-stamp--thump" : ""}`}
        aria-label={label}
      >
        {label}
      </span>
      {row.applicationFlags?.referralPending ? (
        <button type="button" className="td-quiet" disabled>Referral pending</button>
      ) : kind === "apply" && !applied ? (
        <div className="td-actions">
          <Link className="td-tailor" href={`/app?job=${encodeURIComponent(row.jobUrl)}`}>
            Tailor CV
          </Link>
          <button type="button" className="td-quiet" onClick={onLog} disabled={logging}>
            {logging ? "Saving…" : "Log applied"}
          </button>
        </div>
      ) : null}
      {kind === "stretch" && !applied ? (
        <div className="td-actions">
          <button
            type="button"
            className="td-quiet"
            aria-expanded={gapOpen}
            onClick={onToggleGap}
          >
            Check the gap
          </button>
        </div>
      ) : null}
      {kind === "stretch" && gapOpen ? (
        <ul className="td-gap">
          {(row.reasons.length > 0 ? row.reasons : ["Not checked yet"]).map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="td-row-error" role="alert">{error}</p> : null}
    </li>
  );
}

type Props = {
  returning?: boolean;
  hasCv?: boolean | null;
  /** Fixture rows for a local preview. Omitted on /today, which reads the queue. */
  jobs?: unknown[];
  hasApplications?: boolean;
  tasks?: Need[] | null;
};

export default function TodayBoard({ jobs, hasApplications: initialHistory = false, tasks: initialTasks = [], returning: initialReturning = false, hasCv: initialCv = null }: Props) {
  const browser = useBrowser();
  const seeded = jobs ? groupToday(jobs) : EMPTY;
  const [returning, setReturning] = useState(initialReturning);
  const [hasCv, setHasCv] = useState<boolean | null>(initialCv);
  type Marked = { id: string; company_name: string; role: string; applicationFlags: ApplicationFlags };
  const [marked, setMarked] = useState<Marked[]>([]);
  const [tasks, setTasks] = useState<Need[] | null | undefined>(jobs ? initialTasks : undefined);
  const [hasApplications, setHasApplications] = useState(initialHistory);
  const [checkingFeed, setCheckingFeed] = useState(!jobs);
  // "No new job" is said only once the list of new jobs has answered.
  const [feedRead, setFeedRead] = useState(false);
  const [suggestions, setSuggestions] = useState<BoardPage | null>(null);
  const [view, setView] = useState<TodayView>(seeded);
  const [phase, setPhase] = useState<"loading" | "ready" | "empty" | "error">(
    jobs ? (queuedCount(seeded) === 0 ? "empty" : "ready") : "loading",
  );
  const [whyOpen, setWhyOpen] = useState(false);
  const [applied, setApplied] = useState<Record<string, boolean>>({});
  const [thumpId, setThumpId] = useState<string | null>(null);
  const [loggingId, setLoggingId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [gaps, setGaps] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (jobs) return;
    let cancel = false;
    loadTasks().then(result => {
      if (cancel) return;
      setTasks(result.items);
      setHasApplications(result.hasApplications);
    }).catch(() => {
      if (!cancel) setTasks(null);
    });
    (async () => {
      try {
        const res = await fetch("/api/agent/jobs?today=1");
        if (res.status === 401) {
          window.location.assign("/auth/login?next=/today");
          return;
        }
        const data = (await res.json().catch(() => null)) as { returning?:boolean; hasCv?: boolean | null; jobs?: unknown; flaggedApplications?: Marked[] } | null;
        if (!res.ok || !data || !Array.isArray(data.jobs)) {
          if (!cancel) setPhase("error");
          return;
        }
        if (cancel) return;
        setReturning(!!data.returning);
        setHasCv(data.hasCv ?? null);
        setMarked(data.flaggedApplications ?? []);
        const grouped = groupToday(data.jobs);
        setView(grouped);
        if (data.hasCv !== false) {
          fetch("/api/jobs?today=1", {cache:"no-store"}).then(async response => {
            if (!response.ok) return;
            const page:BoardPage = await response.json();
            if (cancel) return;
            setFeedRead(true);
            if (page.total) setSuggestions(page);
          }).catch(() => { /* Keep the ordinary empty state if the feed is unavailable. */ })
            .finally(() => { if (!cancel) setCheckingFeed(false); });
        } else setCheckingFeed(false);
        setPhase(queuedCount(grouped) === 0 ? "empty" : "ready");
      } catch {
        if (!cancel) setPhase("error");
      }
    })();
    return () => {
      cancel = true;
    };
  }, [jobs]);

  const rows = [...view.apply.map((row) => ({ row, stretch: false })), ...view.stretch.map((row) => ({ row, stretch: true }))];
  const skippedCount = view.skipped.reduce((n, item) => n + item.count, 0);
  const total = view.apply.length + view.stretch.length + skippedCount;

  const applicationReturn = useApplyReturn(logApplied);
  async function logApplied(row: TodayRow) {
    if (loggingId || applied[row.id]) return;
    setLoggingId(row.id);
    setErrors((prev) => ({ ...prev, [row.id]: "" }));
    try {
      const res = await postApplied(row);
      if (res.status === 401) {
        window.location.assign("/auth/login?next=/today");
        return;
      }
      const data = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
      if (!res.ok) {
        setErrors((prev) => ({ ...prev, [row.id]: data?.message || data?.error || "Could not log that application." }));
        return;
      }
      withViewTransition(() => {
        setApplied((prev) => ({ ...prev, [row.id]: true }));
        setThumpId(row.id);
      });
    } catch {
      setErrors((prev) => ({ ...prev, [row.id]: "Could not log that application." }));
    } finally {
      setLoggingId(null);
    }
  }

  const [rates, setRates] = useState<Rate[] | null>(null);
  const [ratesFailed, setRatesFailed] = useState(false);
  async function loadRates(event: React.SyntheticEvent<HTMLDetailsElement>) {
    if (!event.currentTarget.open || jobs) return;
    setRatesFailed(false);
    try {
      const response = await fetch("/api/applications/reply-rates", { cache: "no-store" });
      if (!response.ok) throw new Error();
      setRates(await response.json());
    } catch {
      setRates(null);
      setRatesFailed(true);
    }
  }

  const more = (
    <details className="td-more" onToggle={loadRates}>
      <summary>More</summary>
      <Link className="td-quiet" href="/agent">Apply</Link>
      <section className="td-card">
        <h2>Recorded replies · last 30 days</h2>
        <p>Answered means any reply, even a rejection or a test. Interviews have their own count.</p>
        {rates ? rates.map(rate => <p key={rate.source}>{rateLine(rate)}</p>)
          : <p role="status">{ratesFailed || jobs ? "Could not load reply rates." : "Loading…"}</p>}
      </section>
      <section className="td-card">
        <h2>Before anything is sent</h2>
        <p>{browser === "phone" || browser === "computer" ? byHandLine(browser === "phone", false) : "We fill the forms in your own Chrome. Nothing goes without your press."}</p>
      </section>
      <p className="td-soon"><Link href="/agent">See your applications</Link></p>
    </details>
  );

  return (
    <div className="td-root-inner">
      <AppHeader />

      <main className="td-main" id="content">
        {applicationReturn.prompt}
        {tasks === undefined ? <p role="status">Checking your applications…</p> :
          tasks === null ? <p role="alert">We could not load your applications. Refresh the page to try again.</p> :
          <TodayTasks items={tasks} remove={id => setTasks(current => current?.filter(item => item.id !== id))} />}
        {suggestions && <TodayMatches page={suggestions} />}
        {phase === "loading" ? <p className="td-status" role="status">Checking your jobs…</p> : null}
        {phase === "error" ? (
          <p className="td-status" role="alert">We could not load your jobs. Refresh the page to try again.</p>
        ) : null}
        {!!marked.length && (
          <section className="td-list" aria-label="Flagged applications">
            {marked.filter(row => !tasks?.some(item => item.id === row.id)).map(item => <p key={item.id}>
              <Link href={"/applications?saved=" + item.id}>{item.company_name} · {item.role}</Link>
              <ApplicationLabels flags={item.applicationFlags} />
            </p>)}
          </section>
        )}
        {phase === "empty" && hasCv !== false && hasApplications && !checkingFeed && !suggestions && tasks?.length === 0 && (
          <p role="status">That is all for today.</p>
        )}
        {phase === "empty" && !suggestions && tasks?.length === 0 && !marked.length ? (
          <div className="td-empty">
            <p className="td-date jh-meta">{todayDateLine()}</p>
            <h1 className="td-h1">{hasCv === false ? "Start with your CV" : returning ? "Check a job" : "Check your first job"}</h1>
            <p className="td-actions">
              {hasCv === false ? <Link className="td-tailor" href="/start?setup=1">Add my CV</Link>
                : <Link className="td-tailor" href="/app">Check a job</Link>}
            </p>
          </div>
        ) : null}
        {phase === "ready" ? (
          <div className="td-layout">
            <section>
              {suggestions ? <h2 className="td-more-head">Jobs you added</h2> : <>
                <p className="td-date jh-meta">{todayDateLine()}</p>
                <h1 className="td-h1">{todaySummary(total, skippedCount, feedRead ? rows.filter(({ row }) => row.appliedOn && !applied[row.id]).length : 0)}</h1>
              </>}
              <ul className="td-list">
                {rows.map(({ row, stretch }, index) => (
                  <JobRow
                    key={row.id}
                    row={row}
                    index={index}
                    kind={stretch ? "stretch" : "apply"}
                    applied={!!applied[row.id]}
                    thump={thumpId === row.id}
                    logging={loggingId === row.id}
                    error={errors[row.id] ?? ""}
                    gapOpen={!!gaps[row.id]}
                    onOpen={() => applicationReturn.opened(row)}
                    onLog={() => { void logApplied(row); }}
                    onToggleGap={() => withViewTransition(() => setGaps((prev) => ({ ...prev, [row.id]: !prev[row.id] })))}
                  />
                ))}
              </ul>
            </section>
            <aside className="td-side">
              {skippedCount > 0 && <section className="td-card" aria-label="Skipped jobs">
                <h2>{skippedCount} skipped</h2>
                <button
                  type="button"
                  className="td-toggle"
                  aria-expanded={whyOpen}
                  onClick={() => withViewTransition(() => setWhyOpen((open) => !open))}
                >
                  {whyOpen ? "Hide why" : "See why"}
                </button>
                {whyOpen ? (
                  <ul className="td-reasons">
                    {view.skipped.map((item) => (
                      <li key={item.reason}>
                        <span>{item.reason}</span>
                        <span>{item.count}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>}
              {more}
            </aside>
          </div>
        ) : null}
        {phase === "empty" && more}
      </main>
    </div>
  );
}
