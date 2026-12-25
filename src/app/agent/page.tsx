"use client";

import { useApplyReturn } from "@/components/ApplyReturn";
import { postApplied, type ApplyJob } from "@/lib/applyReturn";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { diversity } from "../../../extension/src/lib/questions";
import { readyJobs } from "@/lib/agent/oneClick";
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
import FormReview from "./FormReview";
import JobFeed, { type DailyJobs } from "./JobFeed";
import { FieldsDrawer, type ObserverData } from "./FieldsDrawer";

import { claimExpiry, claimRetry, eventLabel, needsCheck } from "@/lib/agent/controls";

const PAGE_TAGLINE = "Ready jobs have a tailored CV. Review anything that needs your answer here.";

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
  dry_run_done: "Filled, not sent",
  filled_dry_run: "Filled, not sent",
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
  const [extConnecting, setExtConnecting] = useState(false);
  const [pairedId, setPairedId] = useState<string | null>(null);
  const extConnected = !!pairedId && !!devices?.some((d) => d.id === pairedId && !d.revoked);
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
  async function continueJob(row: Job, form: FormData) {
    const question = row.extension?.questions?.[0];
    const review = row.extension?.review;
    if (review && (review.open.length || review.optionalChoices?.length)) {
      const values = review.open.map((_, i) =>
        form.get(`choice-${i}`) === "skip" ? null : form.get(`answer-${i}`));
      const res = await fetch("/api/agent/extension", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "review", jobId: row.id, questions: review.open, values, seenChoices: review.optionalChoices ?? [] }),
      }).catch(() => null);
      if (!res?.ok) {
        setError("Could not save your choices. Check the form and try again.");
        return;
      }
    } else if (!review && !row.extension?.manual) {
      const res = await fetch("/api/agent/extension", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "answer",
          jobId: row.id,
          question,
          value: form.get("answer"),
          prefer: form.has("prefer"),
        }),
      });
      if (!res.ok) {
        setError("Could not save your answer. Check the question and try again.");
        return;
      }
    }
    await applyJobs([row]);
  }

  const [daily, setDaily] = useState<DailyJobs>({apply: [], skipped: []});
  const feed = daily.apply;
  const [preparing, setPreparing] = useState(false);
  const [applying, setApplying] = useState(false);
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
  const boardRows = [...(jobs ?? [])].sort((a, b) => priority(a) - priority(b));
  const readyCount = boardRows.filter((j) => priority(j) === 0).length;
  const questionsCount = boardRows.filter(
    (j) => j.status === "needs_human" && j.extension?.status === "needs_you",
  ).length;
  async function applyJobs(batch: Job[]) {
    if (!extId || !extConnected || policy.blocked || applying) return;
    setApplying(true);
    setError("");
    try {
      for (const row of batch.slice(0, policy.cap - policy.sent)) {
        const response = await fetch("/api/agent/extension", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "prepare", jobId: row.id }),
        });
        const job = await response.json();
        if (!response.ok) throw new Error(job.error);
        job.resume = row.status === "needs_human";
        const result = await chrome.runtime.sendMessage(extId, { type: "JH_APPLY", job });
        if (!result?.ok) throw new Error(result?.error || "Reconnect the extension.");
        await loadJobs();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not fill the form.");
    } finally {
      setApplying(false);
      await loadJobs();
    }
  }

  const activeDevices = (devices ?? []).filter((d) => !d.revoked);

  return (
    <main className="page applyBoard">
      <div className="container container--narrow">
        <AppHeader title="Applies only where you can win" tagline={PAGE_TAGLINE} />
        {confirmDialog}
        {applicationReturn.prompt}
        {jobs && !needsMigration && (
          <div className="limitNotice" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
            <Button type="button" onClick={() => patchJob("", "controls", { paused: !policy.paused })}>
              {policy.paused ? "Resume" : "Pause all"}
            </Button>
            <label>Daily limit <select value={policy.cap} onChange={event =>
              patchJob("", "controls", { cap: Number(event.target.value) })}>
              {Array.from({ length: 10 }, (_, i) => <option key={i}>{i + 1}</option>)}
            </select></label>
            <span>{policy.sent} of {policy.cap} today</span>
            {policy.paused && <span>Chrome applications paused</span>}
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

        <Card variant="ruled" data-ext-card>
          <SectionHeading folio={1}>Apply in Chrome</SectionHeading>
          <div className="boardConnection">
            <p className="cvHelp">
              Free, works in your own Chrome. Forms fill without sending unless you switch on “Submit for real” in
              the extension.
            </p>
            {extConnected ? (
              <div className="agentDeviceRow">
                <span className="agentStatus" data-tone="success" data-ext-connected>
                  Connected
                </span>
                <button type="button" className="inlineLink" onClick={() => pairedId && revokeDevice(pairedId)}>
                  Revoke
                </button>
              </div>
            ) : extId ? (
              <Button type="button" onClick={() => void connectExtension()} disabled={extConnecting}>
                {extConnecting ? "Connecting…" : "Connect"}
              </Button>
            ) : (
              <div className="agentInstall" data-ext-not-found>
                <ol>
                  <li>
                    <a className="inlineLink" href="/jobhuntz-extension.zip" download>
                      Download the extension
                    </a>{" "}
                    and unzip it.
                  </li>
                  <li>
                    Open <strong>chrome://extensions</strong> and switch on Developer mode.
                  </li>
                  <li>
                    Choose <strong>Load unpacked</strong>, select the unzipped folder, then reload this page and
                    press Connect.
                  </li>
                </ol>
                <svg
                  viewBox="0 0 320 104"
                  role="img"
                  aria-label="Chrome Extensions with Developer mode on and Load unpacked highlighted"
                  style={{ maxWidth: 320, width: "100%" }}
                >
                  <rect width="320" height="104" rx="10" fill="#faf9f6" />
                  <g fontSize="13" fontFamily="system-ui" fill="#222">
                    <text x="15" y="28">
                      Extensions
                    </text>
                    <text x="147" y="28">
                      Developer mode
                    </text>
                    <rect x="264" y="14" width="37" height="19" rx="10" fill="#1967d2" />
                    <circle cx="291" cy="23.5" r="7" fill="white" />
                    <rect x="15" y="52" width="136" height="35" rx="18" fill="white" stroke="#1967d2" />
                    <text x="34" y="74" fill="#174ea6">
                      Load unpacked
                    </text>
                  </g>
                  <path d="M218 69H164l12-10m-12 10 12 10" fill="none" stroke="#e8552b" strokeWidth="3" />
                </svg>
              </div>
            )}
          </div>
        </Card>

        <JobFeed onOpen={openedJob} data={daily} preparing={preparing} disabled={!extConnected || policy.blocked || applying}
          onFill={() => void fillFeed()} />

        {/* The live queue */}
        <Card variant="ruled" data-queue-table>
          <div className="boardHeading">
            <div>
              <SectionHeading folio={2}>Your jobs</SectionHeading>
              <p className="cvHelp" aria-live="polite">
                {readyCount} ready · {questionsCount} {questionsCount === 1 ? "needs" : "need"} you · Up to {policy.cap} a day
              </p>
            </div>
            <Button
              type="button"
              disabled={!extConnected || policy.blocked || applying || preparing || !ready.length}
              onClick={() => void applyJobs(ready)}
            >
              {applying ? "Filling…" : "Apply to all ready"}
            </Button>
          </div>
          {loading ? (
            <Skeleton lines={3} label="Loading your queue" />
          ) : !jobs || jobs.length === 0 ? (
            <EmptyState title="Nothing queued yet">
              Paste a job link below. Apply appears when the tailored CV is ready.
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
                            {j.status === "needs_human" && j.extension?.status === "needs_you" && (
                              <form
                                key={j.extension.questions?.[0]}
                                className="agentQuestions"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void continueJob(j, new FormData(e.currentTarget));
                                }}
                              >
                                {j.extension.review ? <FormReview review={j.extension.review} draft={j.extension.draft} /> : <>
                                  {!j.extension.manual && <strong>Answer the first question to continue</strong>}
                                  <ol>
                                    {j.extension.questions?.map((q) => (
                                      <li key={q}>{q}</li>
                                    ))}
                                  </ol>
                                  {!j.extension.manual && (
                                    <>
                                      {j.extension.draft && (
                                        <p>Draft from your CV and answers. Check it before approving.</p>
                                      )}
                                      <textarea
                                        name="answer"
                                        className="textInput"
                                        aria-label="Answer the first question"
                                        required
                                        maxLength={4000}
                                        defaultValue={j.extension.draft}
                                      />
                                      {diversity(j.extension.questions?.[0] ?? "") && (
                                        <label>
                                          <input type="checkbox" name="prefer" /> Default to “Prefer not to say” for
                                          other diversity questions
                                        </label>
                                      )}
                                    </>
                                  )}
                                </>}
                                <Button type="submit" disabled={!extConnected || policy.blocked || applying || preparing}>
                                  {j.extension.review
                                    ? (j.extension.review.open.length ? "Save and check the form" : "Check the form again")
                                    : j.extension.manual
                                    ? "Continue after checking the tab"
                                    : "Approve, save and continue"}
                                </Button>
                              </form>
                            )}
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
                              {priority(j) === 0 ? "Ready" : statusLabel(j)}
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
                                Apply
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
                            {(stale || (j.extension?.status !== "needs_you" &&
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
        </Card>

        {/* Paste & queue */}
        <Card variant="ruled" data-queue-form>
          <SectionHeading folio={3}>Add jobs</SectionHeading>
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
              These settings only affect the PC worker. Chrome uses the switch in the extension.
            </p>
            <fieldset className="agentMode">
              <legend className="cvHelp">PC worker only. Chrome uses the extension toggle.</legend>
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
              <SectionHeading folio={4}>Connect a device</SectionHeading>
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
