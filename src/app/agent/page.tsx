"use client";

import { useApplyReturn } from "@/components/ApplyReturn";
import { postApplied, type ApplyJob } from "@/lib/applyReturn";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { PROTOCOL, readyJobs } from "@/lib/agent/oneClick";
import { onDesk, pool } from "@/lib/agent/applyDesk";
import AppHeader from "@/components/ui/AppHeader";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import SectionHeading from "@/components/ui/SectionHeading";
import EmptyState from "@/components/ui/EmptyState";
import Skeleton from "@/components/ui/Skeleton";
import StatusText from "@/components/ui/StatusText";
import { useConfirm } from "@/components/ConfirmDialog";
import { createClient } from "@/lib/supabase/client";
import { ATS_LABELS, type Ats } from "@/lib/agent/ats";
import { workerPresence } from "@/lib/agent/deviceStatus";
import { formatDate } from "@/lib/formatDate";
import ApplyDesk from "./ApplyDesk";
import JobFeed, { type DailyJobs } from "./JobFeed";
import { FieldsDrawer, type ObserverData } from "./FieldsDrawer";

import { claimExpiry, claimRetry, eventLabel, needsCheck } from "@/lib/agent/controls";

const PAGE_TAGLINE = "We fill the forms in your own Chrome, each with its own CV. You check once, then press Send.";

type JobEvent = { ts: string; level: string; step: string | null; message: string | null } | null;

type FitGateData = {
  verdict: "strong" | "stretch" | "skip";
  reasons: string[];
  matched: number;
  total: number;
} | null;

type CvHold = {
  kind: "needs_check" | "waiting";
  message: string | null;
  flaggedLines: string[];
  waitUntil: string | null;
} | null;

type TailoredCv = {
  cvFileName: string | null;
  letterFileName: string | null;
  source: "pipeline" | "smart" | null;
  stored: boolean;
} | null;

type Job = {
  id: string;
  job_url: string;
  company: string | null;
  role: string | null;
  ats: Ats;
  status: string;
  mode: "dry_run" | "submit";
  attempts: number;
  claimed_at?: string | null;
  heartbeat_at?: string | null;
  last_error: string | null;
  confirmation_url: string | null;
  application_id?: string | null;
  applicationFlags?: import("@/lib/applicationFlags").ApplicationFlags;
  screenshot_path?: string | null;
  screenshot_url?: string | null;
  observer?: ObserverData | null;
  fit_gate?: FitGateData;
  cv_hold?: CvHold;
  tailored_cv?: TailoredCv;
  created_at: string;
  extension?: import("../../../extension/src/lib/types").ApplyStatus;
  last_event: JobEvent;
};

type Device = {
  id: string;
  name: string;
  last_seen_at: string | null;
  revoked: boolean;
  created_at: string;
};

const STATUS_LABELS: Record<string, string> = {
  queued: "Queued",
  claimed: "Claimed",
  processing: "Working…",
  needs_review: "Needs your review",
  needs_human: "Needs you",
  dry_run_done: "Ready to send",
  filled_dry_run: "Ready to send",
  check_needed: "We pressed Submit but saw no confirmation",
  needs_you: "Needs you",
  filling: "Filling",
  submitted: "Submitted",
  failed: "Failed",
  cancelled: "Cancelled",
};

// The colour family each status wears (reusing the design tokens via CSS).
const STATUS_TONE: Record<string, "neutral" | "amber" | "success" | "danger"> = {
  queued: "neutral",
  claimed: "amber",
  processing: "amber",
  needs_review: "amber",
  needs_human: "amber",
  dry_run_done: "success",
  submitted: "success",
  failed: "danger",
  cancelled: "neutral",
};

function statusLabel(j: Job): string {
  if (j.cv_hold?.kind === "needs_check") return "Needs your check";
  if (j.cv_hold?.kind === "waiting") return "Waiting for tomorrow's free CVs";
  if (j.status === "processing") return "Filling";
  if (j.extension && ["needs_human", "dry_run_done"].includes(j.status))
    return STATUS_LABELS[j.extension.status] ?? j.extension.status;
  return STATUS_LABELS[j.status] ?? j.status;
}

function jobTitle(j: Job): string {
  if (j.company && j.role) return `${j.company} — ${j.role}`;
  if (j.company) return j.company;
  if (j.role) return j.role;
  try {
    return new URL(j.job_url).hostname.replace(/^www\./, "") + new URL(j.job_url).pathname;
  } catch {
    return j.job_url;
  }
}

function Timeline({ job }: { job: Job }) {
  const [events, setEvents] = useState<NonNullable<JobEvent>[] | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setEvents(null);
    fetch("/api/agent/jobs?timeline=" + encodeURIComponent(job.id), { signal: controller.signal })
      .then(response => response.json())
      .then(data => setEvents(data.events ?? []))
      .catch(() => { if (!controller.signal.aborted) setEvents([]); });
    return () => controller.abort();
  }, [open, job.id, job.last_event?.ts, job.status]);
  return (
    <details onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>Timeline</summary>
      {events === null ? "Loading…" : !events.length ? "No updates available." : events.map((event, index) => (
        <p key={index} style={{ overflowWrap: "anywhere" }}>
          <time dateTime={event.ts}>{new Date(event.ts).toLocaleString("en-GB")}</time>
          <br />{eventLabel(event.step || "Update")}{event.message && " · " + event.message}
        </p>
      ))}
      {job.status === "submitted" && job.confirmation_url && /^https:\/\//i.test(job.confirmation_url) &&
        <a href={job.confirmation_url} target="_blank" rel="noopener noreferrer">View confirmation ↗</a>}
    </details>
  );
}

export default function AgentPage() {
  const [confirm, confirmDialog] = useConfirm();
  const [outcomes, setOutcomes] = useState<{ summary: string; holdStretch: boolean } | null>(null);
  const [policy, setPolicy] = useState({ paused: false, cap: 10, sent: 0, blocked: false });
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function canLog(job: ApplyJob) {
    return !jobs?.some(row => row.job_url === job.jobUrl &&
      (row.application_id || row.status === "submitted" || row.applicationFlags?.referralPending));
  }
  const applicationReturn = useApplyReturn(async (job: ApplyJob) => {
    if (!canLog(job)) return;
    setError("");
    setNotice("");
    try {
      const response = await postApplied(job);
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(data?.message || data?.error || "Could not log that application.");
        return;
      }
      setNotice(`Logged your application to ${job.company}.`);
    } catch {
      setError("Could not log that application.");
    }
  });
  function openedJob(job: ApplyJob) {
    if (canLog(job)) applicationReturn.opened(job);
  }
  const [needsMigration, setNeedsMigration] = useState(false);
  // A ticking clock so "Worker last seen" and the online/offline pill update
  // without a reload — including flipping to "offline" after the worker stops.
  const [now, setNow] = useState(() => Date.now());

  // The paste box.
  const [urls, setUrls] = useState("");
  const [mode, setMode] = useState<"dry_run" | "submit">("dry_run");
  const [queuing, setQueuing] = useState(false);
  const [queueResult, setQueueResult] = useState<{
    queuedCount: number;
    duplicates: string[];
    rejected: Array<{ url: string; reason: string }>;
  } | null>(null);

  // Which job rows have their "Fields" drawer open.
  const [openFields, setOpenFields] = useState<Set<string>>(() => new Set());
  const toggleFields = useCallback((id: string) => {
    setOpenFields((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // The one-time device token.
  const [creatingDevice, setCreatingDevice] = useState(false);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Chrome extension detection (content-site.ts posts JH_EXT_HELLO on load).
  const [extId, setExtId] = useState<string | null>(null);
  const [extOld, setExtOld] = useState(false);
  const [extConnecting, setExtConnecting] = useState(false);
  const [pairedId, setPairedId] = useState<string | null>(null);
  const extConnected = !extOld && !!pairedId && !!devices?.some((d) => d.id === pairedId && !d.revoked);
  useEffect(() => {
    if (!extId) return;
    void chrome.runtime
      .sendMessage(extId, { type: "JH_PAIRED" })
      .then((r) => setPairedId(r?.ok ? r.deviceId : null))
      .catch(() => setPairedId(null));
  }, [extId]);

  const loadJobs = useCallback(async () => {
    try {
      const res = await fetch("/api/agent/jobs");
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setError("Your session has expired — sign in again.");
        return;
      }
      if (!res.ok) {
        setError(data.error || "Could not load your queue.");
        return;
      }
      if (data.needsMigration) setNeedsMigration(true);
      setOutcomes(data.outcomes ?? null);
      if (data.controls) setPolicy(data.controls);
      setJobs(Array.isArray(data.jobs) ? (data.jobs as Job[]) : []);
    } catch {
      setError("Couldn't reach the server. Check your connection.");
    }
  }, []);

  const loadDevices = useCallback(async () => {
    try {
      const res = await fetch("/api/agent/devices");
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.needsMigration) setNeedsMigration(true);
        setDevices(Array.isArray(data.devices) ? (data.devices as Device[]) : []);
      } else setDevices([]);
    } catch {
      setDevices([]);
    }
  }, []);

  useEffect(() => {
    void loadJobs();
    void loadDevices();
  }, [loadJobs, loadDevices]);

  // Live updates: whenever this user's jobs or events change, re-read the queue.
  const loadJobsRef = useRef(loadJobs);
  loadJobsRef.current = loadJobs;
  useEffect(() => {
    const supabase = createClient();
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      const uid = data.user?.id;
      if (!active || !uid) return;
      channel = supabase
        .channel("agent-queue")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "apply_jobs", filter: `user_id=eq.${uid}` },
          () => loadJobsRef.current(),
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "apply_events", filter: `user_id=eq.${uid}` },
          () => loadJobsRef.current(),
        )
        .subscribe();
    });
    return () => {
      active = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, []);

  // Refresh capacity when the next inactive claim expires, even without a realtime event.
  useEffect(() => {
    const now = Date.now();
    const next = Math.min(...(jobs ?? []).map(job => claimExpiry(job) ?? 0).filter(expiry => expiry > now));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => void loadJobsRef.current(), next - now + 1000);
    return () => clearTimeout(timer);
  }, [jobs]);

  // Tick the clock and re-read devices every 15s. last_seen_at is only written
  // while the worker is running (it bumps it on every poll), so nothing pushes
  // an update when it stops — this timer is what flips the pill to "offline".
  const loadDevicesRef = useRef(loadDevices);
  loadDevicesRef.current = loadDevices;
  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
      void loadDevicesRef.current();
    }, 15_000);
    return () => clearInterval(t);
  }, []);

  // Listen for the extension handshake and status relays from content-site.ts.
  // loadJobsRef is already defined + kept current above, so this is safe.
  useEffect(() => {
    function handleExtMessage(e: MessageEvent) {
      if (e.source !== window || e.origin !== location.origin) return;
      if (
        e.data?.type === "JH_EXT_HELLO" &&
        typeof e.data.extId === "string" &&
        /^[a-p]{32}$/.test(e.data.extId)
      ) {
        setExtOld(e.data.v !== PROTOCOL);
        setExtId(e.data.extId as string);
      }
      if (e.data?.type === "JH_STATUS") {
        void loadJobsRef.current();
      }
    }
    window.addEventListener("message", handleExtMessage);
    window.postMessage({ type: "JH_DISCOVER" }, location.origin);
    return () => window.removeEventListener("message", handleExtMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function connectExtension() {
    if (!extId) return;
    setExtConnecting(true);
    try {
      const res = await chrome.runtime.sendMessage(extId, { type: "JH_CONNECT" });
      if (!res?.ok || !res.deviceId) throw Error();
      setPairedId(res.deviceId);
      await loadDevices();
    } catch {
      setError("Could not reach the extension. Make sure it is installed and enabled.");
    } finally {
      setExtConnecting(false);
    }
  }

  async function handleQueue(e: React.FormEvent) {
    e.preventDefault();
    if (queuing || !urls.trim()) return;
    setQueuing(true);
    setError("");
    setQueueResult(null);
    try {
      const res = await fetch("/api/agent/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ urls, mode }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 503 && data.error === "needs_migration") {
        setNeedsMigration(true);
        return;
      }
      if (!res.ok) {
        setError(data.error || "Could not queue those links.");
        return;
      }
      setQueueResult({
        queuedCount: data.queuedCount ?? 0,
        duplicates: Array.isArray(data.duplicates) ? data.duplicates : [],
        rejected: Array.isArray(data.rejected) ? data.rejected : [],
      });
      if ((data.queuedCount ?? 0) > 0) setUrls("");
      await loadJobs();
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setQueuing(false);
    }
  }

  async function patchJob(id: string, action: string, extra: Record<string, unknown> = {}) {
    try {
      const res = await fetch("/api/agent/jobs", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, action, ...extra }),
      });
      if (res.ok) await loadJobs();
      else setError((await res.json()).error || "Could not update the queue.");
    } catch {
      setError("Could not update the queue.");
    }
  }

  async function retry(job: Job) {
    const checked = claimRetry(job, false) === "check" || needsCheck(job.last_event?.step, job.extension?.status);
    if (checked && !(await confirm({
      title: "Check your email before retrying",
      message: "The employer may already have your application. Only retry if you have checked.",
      confirmLabel: "I checked, retry", cancelLabel: "Cancel", danger: true,
    }))) return;
    await patchJob(job.id, "retry", { checked });
  }

  async function switchToSubmit(job: Job) {
    const ok = await confirm({
      title: "Switch this job to submit mode?",
      message:
        "In submit mode the worker fills in the form AND presses submit for real. In dry run it stops before submitting so you can check everything first. You can switch back any time.",
      confirmLabel: "Switch to submit",
      cancelLabel: "Keep dry run",
      danger: true,
    });
    if (ok) await patchJob(job.id, "set_mode", { mode: "submit" });
  }

  async function createDevice() {
    if (creatingDevice) return;
    setCreatingDevice(true);
    setError("");
    setNewToken(null);
    setCopied(false);
    try {
      const res = await fetch("/api/agent/devices", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "My PC" }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 503 && data.error === "needs_migration") {
        setNeedsMigration(true);
        return;
      }
      if (!res.ok) {
        setError(data.error || "Could not create a device token.");
        return;
      }
      setNewToken(data.token as string);
      await loadDevices();
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setCreatingDevice(false);
    }
  }

  async function revokeDevice(id: string) {
    const ok = await confirm({
      title: "Revoke this device?",
      message: "Its token stops working immediately. You can connect a new device whenever you like.",
      confirmLabel: "Revoke",
      cancelLabel: "Keep it",
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await fetch("/api/agent/devices?id=" + encodeURIComponent(id), { method: "DELETE" });
      if (!res.ok) throw Error();
      if (extId && id === pairedId) {
        setPairedId(null);
        await chrome.runtime.sendMessage(extId, { type: "JH_DISCONNECT", deviceId: id }).catch(() => {});
      }
      await loadDevices();
    } catch {
      /* ignore */
    }
  }

  async function copyToken() {
    if (!newToken) return;
    try {
      await navigator.clipboard.writeText(newToken);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const loading = jobs === null && !error;
  async function answerJobs(answers: Map<string, { label: string; value: string }[]>) {
    const errors = await pool([...answers], 4, async ([jobId, list]) => {
      const response = await fetch("/api/agent/extension", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "answers", jobId, answers: list }),
      });
      if (!response.ok) throw Error("Could not save every answer. Check them and try again.");
    });
    if (errors.length) setError(errors.join(" "));
    await applyJobs((jobs ?? []).filter(job => answers.has(job.id)));
  }
  async function sentMyself(jobId: string) {
    const response = await fetch("/api/agent/extension", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "sent", jobId }),
    }).catch(() => null);
    if (response?.ok) setNotice("Saved in your tracker as sent.");
    else setError("Could not save that. Try again.");
    await loadJobs();
  }
  async function showForm(jobId: string) {
    const shown = extId && await chrome.runtime.sendMessage(extId, { type: "JH_SHOW", jobId }).catch(() => null);
    const job = jobs?.find(row => row.id === jobId);
    // The form's own tab may be gone. A new tab opens the advert, not our filled form.
    if (!shown?.ok && job) window.open(job.job_url, "_blank", "noopener");
  }

  const [daily, setDaily] = useState<DailyJobs>({apply: [], skipped: []});
  const feed = daily.apply;
  const [preparing, setPreparing] = useState(false);
  const [working, setWorking] = useState<Record<string, "filling" | "sending">>({});
  const applying = Object.keys(working).length > 0;
  const loaded = jobs !== null;
  useEffect(() => {
    if (!loaded || policy.blocked || preparing || applying || needsMigration) {
      setDaily({apply: [], skipped: []});
      return;
    }
    const controller = new AbortController();
    fetch("/api/agent/jobs?feed=1", { signal: controller.signal, cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (!controller.signal.aborted) setDaily({apply: data?.feed ?? [], skipped: data?.skipped ?? [], closest: data?.closest, message: data?.message}); })
      .catch(() => { if (!controller.signal.aborted) setDaily({apply: [], skipped: []}); });
    return () => controller.abort();
  }, [loaded, policy.blocked, policy.cap, policy.sent, preparing, applying, needsMigration, queuing]);

  async function fillFeed() {
    if (preparing || applying || policy.blocked || !extConnected || !feed.length) return;
    setPreparing(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/agent/jobs", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ feed: true, urls: feed.map(item => item.url), mode: "dry_run" }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Could not prepare the jobs.");
      const ids = new Set(data.queued.map((item: Job) => item.id));
      const queue = await fetch("/api/agent/jobs", { cache: "no-store" });
      if (!queue.ok) throw Error("Could not check the prepared jobs.");
      const rows: Job[] = (await queue.json()).jobs;
      const byUrl = new Map(rows.filter(item => ids.has(item.id)).map(item => [item.job_url, item]));
      const prepared = readyJobs(feed.flatMap(item => byUrl.get(item.url) ?? []));
      if (prepared.length < feed.length) setNotice("Some jobs need review or were already queued. Check Your jobs below.");
      if (prepared.length) await applyJobs(prepared);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not prepare the jobs.");
    } finally {
      await loadJobs();
      setPreparing(false);
    }
  }

  const ready = readyJobs(jobs ?? []);
  const priority = (j: Job) => (readyJobs([j]).length ? 0 : j.status === "needs_human" ? 1 : 2);
  const left = policy.cap - policy.sent;
  // Jobs on the desk above are not listed twice.
  const boardRows = (jobs ?? []).filter(j => !working[j.id] && !onDesk(j)).sort((a, b) => priority(a) - priority(b));
  const readyCount = boardRows.filter((j) => priority(j) === 0).length;

  // Three forms at a time: quick, and gentle on a slow connection.
  async function applyJobs(batch: Job[], send = false) {
    if (!extId || !extConnected || policy.blocked || applying || !batch.length) return;
    const list = batch.slice(0, left);
    setWorking(Object.fromEntries(list.map(row => [row.id, send ? "sending" : "filling"])));
    setError("");
    setNotice("");
    let sent = 0;
    try {
      const errors = await pool(list, 3, async row => {
        try {
          const response = await fetch("/api/agent/extension", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "prepare", jobId: row.id, ...(send ? { send, review: row.extension?.review } : {}) }),
          });
          const job = await response.json();
          if (!response.ok) throw new Error(job.error);
          job.resume = row.status === "needs_human";
          const result = await chrome.runtime.sendMessage(extId, { type: "JH_APPLY", job });
          if (!result?.ok) throw new Error(result?.error || "Reconnect the extension.");
          if (result.status === "submitted") sent++;
        } finally {
          await loadJobs();
          setWorking(({ [row.id]: _done, ...rest }) => rest);
        }
      });
      if (errors.length) setError(errors.join(" "));
      if (errors.some(message => /reconnect/i.test(message))) setPairedId(null); // Shows Connect again.
      if (sent) setNotice(`${sent} ${sent === 1 ? "application" : "applications"} sent and saved in your tracker.`);
    } finally {
      await loadJobs();
      setWorking({});
    }
  }

  // "Apply" on the Jobs page queues the jobs, then lands here with ?run=1.
  const [autoRun, setAutoRun] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(location.search).get("run") !== "1") return;
    setAutoRun(true);
    history.replaceState(null, "", location.pathname);
  }, []);
  useEffect(() => {
    if (!autoRun || !extConnected || extOld || !loaded || policy.blocked || applying || preparing) return;
    setAutoRun(false);
    void applyJobs(ready);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun, extConnected, extOld, loaded, policy.blocked, applying, preparing]);

  const activeDevices = (devices ?? []).filter((d) => !d.revoked);

  return (
    <main className="page applyBoard">
      <div className="container container--narrow">
        <AppHeader />
        <h1 className="ad-h1">Apply in one go</h1>
        <p className="ad-note">{PAGE_TAGLINE}</p>
        {confirmDialog}
        {applicationReturn.prompt}
        {jobs && !needsMigration && (
          <div className="ad-bar">
            <span>{policy.sent} of {policy.cap} sent today</span>
            <label>Daily limit <select value={policy.cap} onChange={event =>
              patchJob("", "controls", { cap: Number(event.target.value) })}>
              {Array.from({ length: 10 }, (_, i) => <option key={i}>{i + 1}</option>)}
            </select></label>
            <button type="button" className="ad-quiet" onClick={() => patchJob("", "controls", { paused: !policy.paused })}>
              {policy.paused ? "Resume" : "Pause all"}
            </button>
            {policy.paused && <span>Chrome applications paused</span>}
            {extConnected && <span data-ext-connected>Chrome connected</span>}
            {extConnected && <button type="button" className="ad-quiet" onClick={() => pairedId && revokeDevice(pairedId)}>Disconnect</button>}
          </div>
        )}

        {outcomes && <p className="cvHelp">Last 30 days · {outcomes.summary}</p>}
        {outcomes?.holdStretch && (
          <p className="limitNotice">No replies from at least 10 stretch applications in the last 30 days.
            New stretch jobs are held until you confirm them individually.</p>
        )}
        {error && <StatusText role="alert">{error}</StatusText>}
        {notice && (
          <div className="limitNotice" role="status">
            {notice}
          </div>
        )}
        {needsMigration && (
          <div className="limitNotice" role="status">
            Auto-apply isn&apos;t switched on yet for this account — the database update is still to be applied.
          </div>
        )}

        {!extConnected && devices && !needsMigration && (
          <section className="ad-part ad-desk" data-ext-card>
            <div>
              <h2>{extOld ? "Update the extension" : extId ? "Connect Chrome" : "Add Jobhuntz to Chrome"}</h2>
              <p className="ad-note">
                {autoRun ? "Your jobs are ready. One set-up step, then the forms fill themselves." :
                  "Set this up once, on a computer. It is free, it works in your own Chrome, and it only opens job application sites."}
              </p>
              {extId && !extOld ? (
                <button type="button" className="ad-main" onClick={() => void connectExtension()} disabled={extConnecting}>
                  {extConnecting ? "Connecting…" : "Connect"}
                </button>
              ) : (
                <ol className="ad-steps" data-ext-not-found>
                  <li><a className="inlineLink" href="/jobhuntz-extension.zip" download>Download the extension</a> and unzip it.</li>
                  <li>Open <strong>chrome://extensions</strong> and switch on <strong>Developer mode</strong>, top right.</li>
                  <li>{extOld ? <>Remove the old Jobhuntz extension. Choose</> : <>Choose</>} <strong>Load unpacked</strong> and
                    pick the unzipped folder. Then reload this page and press Connect.</li>
                </ol>
              )}
            </div>
          </section>
        )}

        <ApplyDesk
          jobs={jobs ?? []}
          working={working}
          left={left}
          disabled={!extConnected || policy.blocked || applying || preparing}
          onAnswer={answers => void answerJobs(answers)}
          onSend={ids => void applyJobs((jobs ?? []).filter(job => ids.includes(job.id)), true)}
          onShow={id => void showForm(id)}
          onAgain={id => void applyJobs((jobs ?? []).filter(job => job.id === id))}
          onSent={id => void sentMyself(id)}
          onDrop={id => void patchJob(id, "cancel")}
        />

        <JobFeed onOpen={openedJob} data={daily} preparing={preparing} disabled={!extConnected || policy.blocked || applying}
          onFill={() => void fillFeed()} />

        {/* The live queue */}
        {(!jobs?.length || !!boardRows.length) && <Card variant="ruled" data-queue-table>
          <div className="boardHeading">
            <div>
              <SectionHeading>Your jobs</SectionHeading>
              <p className="cvHelp" aria-live="polite">
                {readyCount ? `${readyCount} with a tailored CV, ready to fill` : "Every job you added, and where it stands"}
              </p>
            </div>
            {!!ready.length && <Button
              type="button"
              disabled={!extConnected || policy.blocked || applying || preparing}
              onClick={() => void applyJobs(ready)}
            >
              {applying ? "Working…" : ready.length > 1 ? `Fill ${Math.min(ready.length, left)} forms` : "Fill the form"}
            </Button>}
          </div>
          {loading ? (
            <Skeleton lines={3} label="Loading your queue" />
          ) : !jobs || jobs.length === 0 ? (
            <EmptyState title="Nothing queued yet">
              Pick jobs on the Jobs page, or paste a link below. We make a CV for each one first.
            </EmptyState>
          ) : (
            <div className="agentTableWrap">
              <table className="agentTable" data-agent-jobs>
                <thead>
                  <tr>
                    <th>Job</th>
                    <th>Status</th>
                    <th>Last update</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {boardRows.map((j) => {
                    const stale = !j.confirmation_url && claimRetry(j, false, now) === "check";
                    const fieldsOpen = openFields.has(j.id);
                    const fieldCount = j.observer?.field_count ?? j.observer?.elements?.length ?? null;
                    return (
                      <Fragment key={j.id}>
                        <tr data-job-row data-status={j.status}>
                          <td className="agentTable__job">
                            <span className="agentAts">{ATS_LABELS[j.ats] ?? j.ats}</span>
                            <div className="agentTable__jobTop">
                              {j.screenshot_url && (
                                <button
                                  type="button"
                                  className="agentShotThumb"
                                  onClick={() => toggleFields(j.id)}
                                  title="Show the fields and screenshot"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={j.screenshot_url} alt="Page screenshot" data-shot-thumb />
                                </button>
                              )}
                              <a
                                href={j.job_url}
                                onClick={() => openedJob({ jobUrl: j.job_url, company: j.company || (URL.canParse(j.job_url) ? new URL(j.job_url).hostname : "this employer"), title: j.role || jobTitle(j) })}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inlineLink"
                                title={j.job_url}
                              >
                                {jobTitle(j)}
                              </a>
                            </div>
                            {j.fit_gate && j.fit_gate.verdict !== "strong" && (
                              <div className="agentFitGate" data-fit-verdict={j.fit_gate.verdict}>
                                <span className="agentFitBadge">
                                  {j.fit_gate.verdict === "skip" ? "Skipped" : "Needs review"}
                                </span>
                                {j.fit_gate.reasons.length > 0 && (
                                  <span className="agentFitReason">{j.fit_gate.reasons[0]}</span>
                                )}
                              </div>
                            )}
                            {j.cv_hold?.kind === "needs_check" && j.cv_hold.flaggedLines.length > 0 && (
                              <ul className="cvHelp" data-flagged-lines>
                                {j.cv_hold.flaggedLines.map((line) => (
                                  <li key={line}>{line}</li>
                                ))}
                              </ul>
                            )}
                            {j.tailored_cv?.cvFileName && (
                              <span className="cvHelp" data-tailored-cv>
                                {j.tailored_cv.cvFileName}
                                {j.tailored_cv.letterFileName ? ` · ${j.tailored_cv.letterFileName}` : ""}
                              </span>
                            )}
                            {j.last_error && (
                              <span className="agentErr" title={j.last_error}>
                                {j.last_error}
                              </span>
                            )}
                            <Timeline job={j} />
                            {j.status === "submitted" && j.confirmation_url && /^https:\/\//i.test(j.confirmation_url) && (
                              <a
                                href={j.confirmation_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inlineLink agentConfirmLink"
                                data-confirm-link
                              >
                                View confirmation ↗
                              </a>
                            )}
                            {j.status === "needs_human" &&
                              (j.last_event?.step === "submit_unconfirmed" ||
                                j.last_event?.step === "captcha_after_submit") && (
                                <span className="agentUnconfirmed" data-unconfirmed>
                                  Submission unconfirmed — check your email
                                </span>
                              )}
                          </td>
                          <td className="jobChip">
                            <span
                              className="agentStatus"
                              data-tone={STATUS_TONE[j.status] ?? "neutral"}
                              data-cv-hold={j.cv_hold?.kind ?? ""}
                            >
                              {working[j.id] ? (working[j.id] === "sending" ? "Sending" : "Filling") : priority(j) === 0 ? "CV ready" : statusLabel(j)}
                            </span>
                          </td>
                          <td className="agentTable__event">
                            {j.last_event?.message &&
                            j.extension?.status !== "needs_you" &&
                            !["check_needed", "filled_dry_run"].includes(j.extension?.status ?? "") ? (
                              <span title={`${formatDate(j.last_event.ts)} · ${j.last_event.step ?? ""}`}>
                                {j.last_event.message}
                              </span>
                            ) : null}
                          </td>
                          <td className="agentTable__actions">
                            {j.applicationFlags?.referralPending && <Button type="button" disabled>Referral pending</Button>}
                            {!!readyJobs([j]).length && (
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={!extConnected || policy.blocked || applying || preparing}
                                onClick={() => void applyJobs([j])}
                              >
                                Fill the form
                              </Button>
                            )}
                            {(j.observer || j.screenshot_url) && (
                              <button
                                type="button"
                                className="inlineLink"
                                aria-expanded={fieldsOpen}
                                data-fields-toggle
                                onClick={() => toggleFields(j.id)}
                              >
                                {fieldsOpen
                                  ? "Hide fields"
                                  : fieldCount != null
                                    ? `Fields (${fieldCount})`
                                    : "Fields"}
                              </button>
                            )}
                            {j.status === "submitted" && j.application_id && (
                              <a
                                href={`/applications?saved=${j.application_id}`}
                                className="inlineLink"
                                data-mark-applied
                              >
                                View in tracker
                              </a>
                            )}
                            {j.status === "needs_review" &&
                              (j.fit_gate?.verdict === "stretch" || j.cv_hold?.kind === "needs_check") && (
                                <button
                                  type="button"
                                  className="inlineLink"
                                  data-queue-job
                                  onClick={() => patchJob(j.id, "confirm")}
                                >
                                  Queue it
                                </button>
                              )}
                            {!["cancelled", "submitted", "processing", "claimed"].includes(j.status) &&
                              j.extension?.status !== "check_needed" && (
                                <button
                                  type="button"
                                  className="inlineLink"
                                  onClick={() => patchJob(j.id, "cancel")}
                                >
                                  Cancel
                                </button>
                              )}
                            {(stale || j.status === "cancelled" || (j.extension?.status !== "needs_you" &&
                              !(outcomes?.holdStretch && j.fit_gate?.verdict === "stretch" && j.status === "needs_review") &&
                              j.cv_hold?.kind !== "waiting" &&
                              (j.status === "failed" ||
                                j.status === "cancelled" ||
                                j.status === "dry_run_done" ||
                                j.status === "needs_review" ||
                                j.status === "needs_human"))) && (
                                <button
                                  type="button"
                                  className="inlineLink"
                                  onClick={() => retry(j)}
                                >
                                  Retry
                                </button>
                              )}
                          </td>
                        </tr>
                        {fieldsOpen && (
                          <tr className="agentTable__fieldsRow" data-fields-row>
                            <td colSpan={4}>
                              <FieldsDrawer observer={j.observer ?? null} screenshotUrl={j.screenshot_url} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>}

        {/* Paste & queue */}
        <Card variant="ruled" data-queue-form>
          <SectionHeading>Add jobs</SectionHeading>
          <form onSubmit={handleQueue}>
            <label className="cvHelp" htmlFor="agent-urls">
              Paste one link per line from Greenhouse, Lever, Ashby or Workable.
            </label>
            <textarea
              id="agent-urls"
              className="textInput agentUrls"
              rows={2}
              placeholder={"https://boards.greenhouse.io/acme/jobs/1234567\nhttps://jobs.lever.co/acme/…"}
              value={urls}
              onChange={(e) => setUrls(e.target.value)}
              spellCheck={false}
            />
            <div className="agentQueueRow">
              <Button type="submit" disabled={queuing || !urls.trim()}>
                {queuing ? "Queuing…" : "Add to queue"}
              </Button>
            </div>
          </form>

          {queueResult && (
            <div className="agentQueueResult" role="status">
              {queueResult.queuedCount > 0 && (
                <p className="agentOk">
                  Added {queueResult.queuedCount} {queueResult.queuedCount === 1 ? "job" : "jobs"} to the queue.
                </p>
              )}
              {queueResult.duplicates.length > 0 && (
                <p className="cvHelp">Already queued (skipped): {queueResult.duplicates.length}.</p>
              )}
              {queueResult.rejected.length > 0 && (
                <ul className="agentRejected">
                  {queueResult.rejected.map((r, i) => (
                    <li key={i}>
                      <span className="agentRejected__url">{r.url}</span>
                      <span className="agentRejected__why">{r.reason}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Card>

        <details className="boardMore">
          <summary>More</summary>
          <details>
            <summary>Advanced</summary>
            <p className="cvHelp">
              These settings only affect the PC worker, not Chrome.
            </p>
            <fieldset className="agentMode">
              <legend className="cvHelp">PC worker only</legend>
              <label>
                <input type="radio" name="mode" checked={mode === "dry_run"} onChange={() => setMode("dry_run")} />{" "}
                Dry run — fill in, stop before submit
              </label>
              <label>
                <input type="radio" name="mode" checked={mode === "submit"} onChange={() => setMode("submit")} />{" "}
                Submit for real
              </label>
            </fieldset>
            {(jobs ?? [])
              .filter((j) => !["submitted", "cancelled", "processing", "claimed"].includes(j.status))
              .map((j) => (
                <div className="agentDeviceRow" key={j.id}>
                  <span>
                    {jobTitle(j)} · {j.mode === "submit" ? "Submit" : "Dry run"}
                  </span>{" "}
                  {j.mode === "dry_run" ? (
                    <button type="button" className="inlineLink" onClick={() => switchToSubmit(j)}>
                      Switch PC to submit
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="inlineLink"
                      onClick={() => patchJob(j.id, "set_mode", { mode: "dry_run" })}
                    >
                      Back to dry run
                    </button>
                  )}
                </div>
              ))}
            {/* Connect a device */}
            <Card variant="ruled" data-devices>
              <SectionHeading>Connect a device</SectionHeading>
              <p className="cvHelp">
                The PC worker signs in with a one-time token, so it never needs your password. Create one here,
                paste it into the worker on your computer, and it starts claiming jobs from this queue.
              </p>

              {newToken && (
                <div className="agentToken" role="status" data-new-token>
                  <p className="agentToken__label">
                    Your device token — copy it now. You won&apos;t see it again.
                  </p>
                  <code className="agentToken__value">{newToken}</code>
                  <div className="agentToken__row">
                    <Button type="button" onClick={copyToken}>
                      {copied ? "Copied ✓" : "Copy token"}
                    </Button>
                    <span className="cvHelp">
                      Paste it into the Jobhuntz worker when you set it up (set up on the Auto-apply page).
                    </span>
                  </div>
                </div>
              )}

              <div className="agentDeviceRow">
                <Button type="button" onClick={createDevice} disabled={creatingDevice}>
                  {creatingDevice ? "Creating…" : "Connect a device"}
                </Button>
              </div>

              {devices && devices.length > 0 && (
                <ul className="agentDevices" data-device-rows>
                  {devices.map((d) => {
                    const presence = workerPresence(d.last_seen_at, now);
                    const lastSeen =
                      presence.state === "never"
                        ? "Never connected"
                        : `Worker last seen: ${presence.relative ?? formatDate(d.last_seen_at)}`;
                    return (
                      <li key={d.id} data-device-row data-worker-state={d.revoked ? "revoked" : presence.state}>
                        <span>
                          <strong>{d.name}</strong>
                          {d.revoked ? (
                            <span className="agentStatus" data-tone="neutral">
                              {" "}
                              Revoked
                            </span>
                          ) : presence.state === "never" ? null : presence.online ? (
                            <span className="agentStatus" data-tone="success" data-worker-pill>
                              {" "}
                              Worker online
                            </span>
                          ) : (
                            <span className="agentStatus" data-tone="neutral" data-worker-pill>
                              {" "}
                              Worker offline
                            </span>
                          )}
                        </span>
                        <span className="cvHelp" data-worker-lastseen>
                          {lastSeen}
                        </span>
                        {!d.revoked && (
                          <button type="button" className="inlineLink" onClick={() => revokeDevice(d.id)}>
                            Revoke
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {devices && activeDevices.length === 0 && !newToken && (
                <p className="cvHelp">No device connected yet.</p>
              )}
            </Card>
          </details>
        </details>
      </div>
    </main>
  );
}
