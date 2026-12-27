"use client";

import { useApplyReturn } from "@/components/ApplyReturn";
import { postApplied, type ApplyJob } from "@/lib/applyReturn";
import { useCallback, useEffect, useRef, useState } from "react";
import { ExtensionInstall } from "./ExtensionInstall";
import { AskFirst } from "./AskFirst";
import { panelAnswers, formDestination } from "@/lib/agent/sidePanel";
import { STORE_URL, behind, boardOf, EXTENSION_VERSION, PROTOCOL, readyJobs, sendsInOneClick, UNSUPPORTED_SITE } from "@/lib/agent/oneClick";
import { afterSaving, answersByJob, onDesk, pool, questionsFirst, typedValues } from "@/lib/agent/applyDesk";
import AppHeader from "@/components/ui/AppHeader";
import Skeleton from "@/components/ui/Skeleton";
import StatusText from "@/components/ui/StatusText";
import { useConfirm } from "@/components/ConfirmDialog";
import { createClient } from "@/lib/supabase/client";
import { ATS_LABELS, type Ats } from "@/lib/agent/ats";
import { workerPresence } from "@/lib/agent/deviceStatus";
import { formatDate } from "@/lib/formatDate";
import ApplyDesk, { AppliedBefore } from "./ApplyDesk";
import { CvLinks, HeldCv } from "./HeldCv";
import { OneClickSetup } from "./OneClickSetup";
import { clickCounts, onePerEmployer, runSummary } from "@/lib/agent/oneClickSend";
import { companyNamesMatch } from "@/lib/companyMatch";
import { AgentGroups } from "./AgentGroups";
import { SetupDrawer } from "./SetupDrawer";
import { lookupRegisterNotes } from "./registerNotes";
import { chromeLastSeen, chromeLine, noteChromeSeen, savedSponsorshipAnswer } from "./sendFacts";
import { getUserSettings } from "@/lib/cvStore";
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
  source: "pipeline" | "smart" | "own" | null;
  stored: boolean;
  /** Made before 27 December 2026, without email, projects or education. */
  old?: boolean;
} | null;

/** Its form has a question only the user can answer, and we know it already. */
const asksFirst = (job: Pick<Job, "ask_first">) => !!job.ask_first?.asks.length;

type Job = {
  appliedBefore?: {applicationId:string; date:string};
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
  /** When the user last pressed Apply on this job, with one-click on. */
  one_click_at?: string | null;
  /** Why this filled form waits for their look. */
  one_click_stop?: string | null;
  ask_first?: import("@/lib/agent/applyDesk").DeskJob["ask_first"];
  took?: string | null;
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
  const [policy, setPolicy] = useState({ paused: false, cap: 10, sent: 0, blocked: false, oneClick: false, notices: false });
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [sponsorship, setSponsorship] = useState("Your sponsorship answer is not saved yet.");
  const [register, setRegister] = useState<Record<string, string | null>>({});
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
  const [practiceOn, setPracticeOn] = useState<boolean>();
  // undefined: not asked yet. "": connected, but too old to say.
  const [extVersion, setExtVersion] = useState<string>();
  const [extConnecting, setExtConnecting] = useState(false);
  const [pairedId, setPairedId] = useState<string | null>(null);
  // The site takes a connection for a day. The extension renews it when it is asked again.
  const stale = !!devices?.some((d) => d.id === pairedId && now - Date.parse(d.created_at) > 86_400_000);
  const extConnected = !extOld && !stale && !!pairedId && !!devices?.some((d) => d.id === pairedId && !d.revoked);
  useEffect(() => {
    if (!extId) return;
    void chrome.runtime
      .sendMessage(extId, { type: "JH_PAIRED" })
      .then((r) => setPairedId(r?.ok ? r.deviceId : null))
      .catch(() => setPairedId(null));
  }, [extId, stale]);

  // Ask the extension itself, again on every tick: an old job may say "practice" long after
  // the switch went off. An extension older than 0.4.0 does not answer, and we say nothing.
  useEffect(() => {
    if (!extId || extOld) return;
    void chrome.runtime.sendMessage(extId, { type: "JH_PRACTICE" })
      .then((r) => {
        setPracticeOn(typeof r?.practice === "boolean" ? r.practice : undefined);
        setExtVersion(typeof r?.version === "string" ? r.version : "");
      })
      .catch(() => setPracticeOn(undefined));
  }, [extId, extOld, now]);

  const loadJobs = useCallback(async (): Promise<Job[] | undefined> => {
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
      const rows = Array.isArray(data.jobs) ? (data.jobs as Job[]) : [];
      setJobs(rows);
      return rows;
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
    void getUserSettings().then(settings => setSponsorship(savedSponsorshipAnswer(settings.eligibility)));
  }, [loadJobs, loadDevices]);

  useEffect(() => {
    const companies = [...new Set((jobs ?? []).map(job => job.company).filter((name): name is string => !!name))];
    if (!companies.length) return;
    void lookupRegisterNotes(companies).then(setRegister).catch(() => {});
  }, [jobs]);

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
        noteChromeSeen(() => localStorage, Date.now());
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
      setError("");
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
        body: JSON.stringify({ urls, mode, oneClick: policy.oneClick }),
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
      const rows = await loadJobs();
      if (policy.oneClick && extConnected && rows) {
        const added = new Set((data.queued ?? []).map((row: { id: string }) => row.id));
        const made = readyJobs(rows.filter(row => added.has(row.id))), go = made.filter(job => !asksFirst(job));
        if (made.length) setSetupOpen(false); // What happens next, or what we need to ask, is on the page.
        if (go.length) void applyJobs(go, "pressed");
      }
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setQueuing(false);
    }
  }

  const applyAnyway = (id:string, applicationId:string) => void patchJob(id, "apply_anyway", {applicationId});

  async function patchJob(id: string, action: string, extra: Record<string, unknown> = {}) {
    try {
      const res = await fetch("/api/agent/jobs", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, action, ...extra }),
      });
      if (res.ok) await loadJobs();
      else setError((await res.json()).error || "Could not update the queue.");
      return res.ok;
    } catch {
      setError("Could not update the queue.");
      return false;
    }
  }

  // One job's CV at a time: making one takes up to a minute.
  const [cvBusy, setCvBusy] = useState<string | null>(null);
  async function changeCv(id: string, work: () => Promise<unknown>) {
    if (cvBusy) return;
    setCvBusy(id);
    setError("");
    try { await work(); } finally { setCvBusy(null); }
  }
  async function attachOwnCv(id: string, file: File) {
    const body = new FormData();
    body.set("job", id);
    body.set("file", file);
    const response = await fetch("/api/agent/cv", { method: "POST", body }).catch(() => null);
    if (!response?.ok) {
      const data = await response?.json().catch(() => null);
      setError(data?.error === "Document payload is too large." ? "That file is over 5 MB. Save a smaller PDF." : data?.error || "Could not save that file. Try again.");
      return;
    }
    setNotice("Your own CV is attached to this job.");
    await loadJobs();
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
  /** Typed above Apply and not saved yet. Kept here, so a reload of the list never empties a box. */
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  async function answerJobs(answers: Map<string, { label: string; value: string }[]>, next?: Job[]) {
    setSaving(true);
    const errors = await pool([...answers], 4, async ([jobId, list]) => {
      const response = await fetch("/api/agent/extension", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "answers", jobId, answers: list }),
      });
      if (!response.ok) throw Error("Could not save every answer. Check them and try again.");
    });
    setSaving(false);
    if (errors.length) { // Nothing is opened or sent, and what was typed stays on the page.
      setError(errors.join(" "));
      return;
    }
    setTyped(all => afterSaving(all, questionsFirst(readyJobs(jobs ?? [])), new Set(answers.keys())));
    if (!canRun) {
      await loadJobs();
      setNotice("Answers saved.");
      return;
    }
    // With one-click on, "Save and send" is the press for these jobs.
    await applyJobs(next ?? (jobs ?? []).filter(job => answers.has(job.id)), policy.oneClick ? "press" : "fill");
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
    const job = jobs?.find(row => row.id === jobId);
    if (!job || !formDestination(job.job_url)) return;
    const panel = {title:jobTitle(job), url:job.job_url, cv:!!job.tailored_cv?.cvFileName,
      letter:!!job.tailored_cv?.letterFileName};
    // Keep the first message on the click. Fetch the answers only for this tab.
    const shown = extId && await chrome.runtime.sendMessage(extId, {type:"JH_SHOW",jobId,panel}).catch(()=>null);
    if (!shown?.ok) {
      window.open(job.job_url,"_blank","noopener");
      return;
    }
    if (!extId || !shown.request) return;
    const [rules,letter] = await Promise.all([
      fetch("/api/agent/jobs?rules=1",{cache:"no-store"}).then(r=>r.ok ? r.json() : null).catch(()=>null),
      panel.letter ? fetch("/api/agent/cv?job="+encodeURIComponent(jobId)+"&doc=letter&text=1",{cache:"no-store"})
        .then(r=>r.ok ? r.text() : "").catch(()=>"") : "",
    ]);
    if (!rules) setError("Could not load your saved answers. Open the form again.");
    await chrome.runtime.sendMessage(extId,{type:"JH_SHOW",jobId,tabId:shown.tabId,request:shown.request,
      answers:panelAnswers(rules ?? {lines:[],saved:[]},letter)}).catch(()=>null);
  }

  const [daily, setDaily] = useState<DailyJobs>({apply: [], skipped: []});
  const [working, setWorking] = useState<Record<string, "filling" | "sending">>({});
  const applying = Object.keys(working).length > 0;
  const loaded = jobs !== null;
  useEffect(() => {
    if (!loaded || policy.blocked || applying || needsMigration) {
      setDaily({apply: [], skipped: []});
      return;
    }
    const controller = new AbortController();
    fetch("/api/agent/jobs?feed=1", { signal: controller.signal, cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (!controller.signal.aborted) setDaily({total: data?.total, apply: data?.feed ?? [], skipped: data?.skipped ?? [], closest: data?.closest, message: data?.message}); })
      .catch(() => { if (!controller.signal.aborted) setDaily({apply: [], skipped: []}); });
    return () => controller.abort();
  }, [loaded, policy.blocked, policy.cap, policy.sent, applying, needsMigration, queuing]);

  const ready = readyJobs(jobs ?? []);
  const left = policy.cap - policy.sent;
  /** Connected, but too old to send on one click. Getting the new one comes before anything else. */
  const tooOld = policy.oneClick && extConnected && extVersion !== undefined && !sendsInOneClick(extVersion);
  const canRun = extConnected && !tooOld && !policy.blocked;
  // A CV from before 27 December has to be made again before anything else can happen to its job.
  const oldCv = (j: Job) => !!j.tailored_cv?.old && ["needs_review", "queued", "needs_human", "dry_run_done"].includes(j.status) && j.extension?.status !== "check_needed";
  // Making a CV takes up to a minute or two. After that, a job without one needs a button, not patience.
  const noCv = (j: Job) => !!boardOf(j.job_url) && !j.tailored_cv && !j.cv_hold && ["queued", "needs_review"].includes(j.status) && j.fit_gate?.verdict !== "stretch" &&
    now - Date.parse(j.created_at) > 3 * 60000;
  const onDeskNow = (j: Job) => !oldCv(j) && onDesk(j);
  
  async function toExtension(body: Record<string, unknown>) {
    const response = await fetch("/api/agent/extension", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    return data;
  }
  /** The jobs a press goes on to: one at each employer, as many as today's limit allows. */
  function plan(batch: Job[], oneClick: boolean) {
    const open = batch.filter(job => !job.appliedBefore);
    const { run, later } = oneClick ? onePerEmployer(open, companyNamesMatch) : { run: open, later: [] };
    return { run, later, list: run.slice(0, Math.max(0, left)) };
  }
  // "fill": fill and wait for Send. "send": the user pressed Send on the review.
  // "press": the user pressed Apply here, with one-click on. "pressed": they did so on the Jobs page.
  // Three forms at a time is quick and gentle on a slow connection. One click goes one at a time,
  // so a second job at the same employer is seen before it is sent.
  async function applyJobs(batch: Job[], how: "fill" | "send" | "press" | "pressed" = "fill") {
    if (!extId || !canRun || applying || !batch.length) return;
    const send = how === "send", oneClick = how === "press" || how === "pressed";
    const { run, later, list } = plan(batch, oneClick);
    setWorking(Object.fromEntries(list.map(row => [row.id, send || oneClick ? "sending" : "filling"])));
    setError("");
    setNotice("");
    let sent = 0, lost = false, gone = false;
    async function deliver(jobId: string, resume: boolean, more: Record<string, unknown> = {}) {
      const job = await toExtension({ action: "prepare", jobId, ...more });
      job.resume = resume;
      const hand = () => chrome.runtime.sendMessage(extId!, { type: "JH_APPLY", job }).catch(() => null);
      const refused = "Reconnect on Jobhuntz.";
      let result = await hand();
      // Said before the job is taken, so nothing was filled or sent yet and it is safe to hand over again.
      if (result?.error === refused && (await reconnect())) {
        result = await hand();
        // Connected, and still refused: an older extension does not know this job site.
        if (result?.error === refused && behind(extVersion)) throw new Error(`It needs the new Chrome extension (${EXTENSION_VERSION}). Get it above.`);
      }
      if (!result) {
        gone = true;
        throw new Error("Chrome stopped answering. Look at the form’s tab, and check your email before you try again.");
      }
      if (!result.ok) throw new Error(result.error || "Something went wrong. Try again.");
      return result.status as string;
    }
    const failed = new Set<string>();
    try {
      const errors = await pool(list, oneClick ? 1 : 3, async row => {
        try {
          if (how === "press") await toExtension({ action: "one_click", jobId: row.id });
          let status = await deliver(row.id, row.status === "needs_human", send ? { send, review: row.extension?.review } : {});
          if (oneClick && status === "filled_dry_run") {
            const filled = (await loadJobs())?.find(job => job.id === row.id);
            // Practice, a reopened tab or a question for the user's own eyes: the review waits on the desk.
            if (filled?.extension && !filled.extension.error && !filled.one_click_stop && clickCounts(filled.one_click_at))
              status = await deliver(row.id, false, { send: true, oneClick: true, review: filled.extension.review });
          }
          if (status === "submitted") sent++;
        } catch (cause) {
          failed.add(row.id);
          const why = cause instanceof Error ? cause.message : "";
          if (/reconnect/i.test(why)) { lost = true; throw Error(`${jobTitle(row)} is still here. Chrome needs to be connected again.`); }
          throw Error(`${jobTitle(row)} ${send ? "was not sent" : "was not finished"}. ${(why || "Something went wrong. Try again.").replace(`${row.company}: `, "")}`);
        } finally {
          await loadJobs();
          setWorking(({ [row.id]: _done, ...rest }) => rest);
        }
      });
      if (errors.length) setError(errors.join(" "));
      if (gone) setPairedId(null);
      if (lost) { // Shows Connect again. Once connected, the same press carries on.
        setPairedId(null);
        if (!send) setAgain({ ids: list.filter(row => failed.has(row.id)).map(row => row.id), how: how === "press" ? "pressed" : how });
      }
      if (!oneClick && sent) setNotice(`${sent} ${sent === 1 ? "application" : "applications"} sent and saved in your tracker.`);
    } finally {
      const rows = await loadJobs();
      setWorking({});
      if (oneClick && rows) {
        const ids = new Set(list.map(row => row.id));
        setNotice([runSummary(rows.filter(row => ids.has(row.id) && !failed.has(row.id))),
          later.length ? `Left for later, one job at each employer: ${later.map(jobTitle).join(", ")}.` : "",
          run.length > list.length ? `Your daily limit left ${run.length - list.length} for tomorrow.` : ""].filter(Boolean).join(" "));
      }
    }
  }

  /** This Chrome was connected before and the user has just pressed Apply, so it is connected again without a second press. */
  function reconnect() {
    // Three forms at once ask once: a second connection would shut out the first.
    return joining.current ??= (async () => {
      const res = await chrome.runtime.sendMessage(extId!, { type: "JH_CONNECT" }).catch(() => null);
      if (!res?.ok || !res.deviceId) return false;
      setPairedId(res.deviceId);
      await loadDevices();
      return true;
    })().finally(() => { joining.current = null; });
  }
  const joining = useRef<Promise<boolean> | null>(null);
  const [again, setAgain] = useState<{ ids: string[]; how: "fill" | "pressed" } | null>(null);
  useEffect(() => {
    if (!again || !canRun || applying) return;
    setAgain(null);
    void applyJobs((jobs ?? []).filter(job => again.ids.includes(job.id)), again.how);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [again, canRun, applying]);

  // "Apply" on the Jobs page queues the jobs, then lands here with ?run=1.
  const [autoRun, setAutoRun] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(location.search).get("run") !== "1") return;
    setAutoRun(true);
    history.replaceState(null, "", location.pathname);
  }, []);
  useEffect(() => {
    if (!autoRun || !canRun || extVersion === undefined || !loaded || applying) return;
    setAutoRun(false);
    // Opening this page never sends anything by itself: each job needs its own recorded press.
    const go = policy.oneClick ? ready.filter(job => clickCounts(job.one_click_at)) : [];
    // A pressed job with a question waits for the answer above Apply, not for one half way through its form.
    void applyJobs(go.length ? go.filter(job => !asksFirst(job)) : ready, go.length ? "pressed" : "fill");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun, canRun, extVersion, loaded, applying]);

  const activeDevices = (devices ?? []).filter((d) => !d.revoked);
  const chromeStatus = devices && !needsMigration ? chromeLine({ connected: extConnected, practice: practiceOn,
    lastSeen: extId ? null : chromeLastSeen(() => localStorage, now) }) : "";
  const sentItems = (jobs ?? []).filter(j => j.status === "submitted").map(j => (
    <article key={j.id} className="ad-job" data-sent-job>
      <a href={j.job_url} target="_blank" rel="noopener noreferrer">{jobTitle(j)}</a>
      {j.confirmation_url && /^https:\/\//i.test(j.confirmation_url) &&
        <p className="ad-note"><a href={j.confirmation_url} target="_blank" rel="noopener noreferrer">View confirmation</a></p>}
      {j.took && <p className="ad-note">Sent {j.took} after you pressed Apply.</p>}
    </article>
  ));
  const first = ready.filter(job => (asksFirst(job) || job.ask_first?.written.length) && !working[job.id]);
  const answered = answersByJob(questionsFirst(first), typedValues(questionsFirst(first), typed));
  /** Goes on with these jobs. Anything typed for them is saved first. */
  function go(batch: Job[]) {
    const own = new Map([...answered].filter(([id]) => batch.some(job => job.id === id)));
    void (own.size ? answerJobs(own, batch) : applyJobs(batch, policy.oneClick ? "press" : "fill"));
  }
  const heldCv = (j: Job) => <HeldCv jobId={j.id} lines={j.cv_hold?.flaggedLines ?? []} old={!!j.tailored_cv?.old} none={noCv(j)} letter={!!j.tailored_cv?.letterFileName}
    busy={cvBusy === j.id} onAccept={right => void changeCv(j.id, () => patchJob(j.id, "confirm", { right }))}
    onRemake={() => void changeCv(j.id, () => patchJob(j.id, "remake"))} onOwn={file => void changeCv(j.id, () => attachOwnCv(j.id, file))} />;
  const manualForm = (job: Job) => extConnected && !boardOf(job.job_url) && formDestination(job.job_url) &&
    !["cancelled","submitted"].includes(job.status) &&
    <button type="button" className="ad-quiet" onClick={()=>void showForm(job.id)}>Open the form</button>;
  const checkExtra = (jobs ?? []).filter(j => !working[j.id] && !onDeskNow(j) && !["submitted", "cancelled", "needs_human", "needs_review", "failed"].includes(j.status)).map(j => (
    <article key={j.id} className="ad-job" data-check-job>
      <a href={j.job_url} onClick={() => openedJob({ jobUrl: j.job_url, company: j.company || "this employer", title: j.role || jobTitle(j) })}
        target="_blank" rel="noopener noreferrer">{jobTitle(j)}</a>
      <p className="ad-note">{working[j.id] ? "Filling" : !boardOf(j.job_url) ? UNSUPPORTED_SITE : readyJobs([j]).length ? "CV ready" : statusLabel(j)}</p>
      {!boardOf(j.job_url) && <div className="ad-links">{manualForm(j)}<a className="ad-quiet" href={`/app?job=${encodeURIComponent(j.job_url)}`}>Open it in Tailor</a>
        <button type="button" className="ad-quiet" onClick={() => void patchJob(j.id, "cancel")}>Take it off this list</button></div>}
      {!!readyJobs([j]).length && <button type="button" className={!policy.oneClick ? "ad-quiet" : ready.length > 1 || first.length ? "ad-setup-btn" : "ad-main"} disabled={!canRun || applying || saving}
        onClick={() => go([j])}>{policy.oneClick ? "Apply now" : "Fill the form"}</button>}
      {(oldCv(j) || noCv(j)) && heldCv(j)}
      {!!readyJobs([j]).length && <CvLinks jobId={j.id} cv={j.tailored_cv?.source === "own" ? j.tailored_cv.cvFileName : null} letter={!!j.tailored_cv?.letterFileName} busy={cvBusy === j.id || applying}
        onOwn={file => void changeCv(j.id, () => attachOwnCv(j.id, file))} onDrop={() => void patchJob(j.id, "cancel")} />}
    </article>
  ));
  // One main button at a time: with questions open, "Save and apply" is the one for every ready job.
  // The jobs just answered go first, so the daily limit never spends the press on another one.
  const next = plan([...first.filter(job => answered.has(job.id)), ...first.filter(job => !answered.has(job.id)),
    ...(policy.oneClick ? ready.filter(job => !first.includes(job)) : [])], policy.oneClick);
  if (first.length) checkExtra.unshift(<AskFirst key="first" jobs={first} typed={typed} onType={setTyped}
    run={next.list.length} oneClick={policy.oneClick} canApply={canRun && left > 0} busy={applying || saving}
    onSave={answers => void answerJobs(answers, next.run.concat(next.later))} onSkip={() => go(next.run.concat(next.later))} />);
  else if (policy.oneClick && ready.length > 1) checkExtra.unshift(
    <div key="all" className="ad-job"><button type="button" className="ad-main" disabled={!canRun || applying}
      onClick={() => void applyJobs(ready, "press")}>{plan(ready, true).list.length > 1 ? `Apply to all ${plan(ready, true).list.length}` : "Apply"}</button></div>);
  const jobCard = (j: Job) => (
    <article key={j.id} className="ad-job" data-finish-job>
      <a href={j.job_url} target="_blank" rel="noopener noreferrer">{jobTitle(j)}</a>
      <p className="ad-note">{statusLabel(j)}{j.last_error ? " · " + j.last_error : ""}</p>
      {["cancelled", "needs_review"].includes(j.status) && !j.cv_hold && j.fit_gate?.reasons?.[0] &&
        <p className="ad-reason">{j.fit_gate.verdict === "skip" ? "Skipped" : "A stretch"}: {j.fit_gate.reasons[0]}</p>}
      {manualForm(j)}
      <AppliedBefore job={j} onAnyway={applyAnyway} />
      {(j.cv_hold?.kind === "needs_check" || oldCv(j) || noCv(j)) && heldCv(j)}
      {(j.observer || j.screenshot_url) && (
        <button type="button" className="ad-quiet" onClick={() => toggleFields(j.id)}>
          {openFields.has(j.id) ? "Hide fields" : "Fields"}
        </button>
      )}
      {openFields.has(j.id) && <FieldsDrawer observer={j.observer ?? null} screenshotUrl={j.screenshot_url} />}
      {j.status === "needs_review" && !j.cv_hold && !j.tailored_cv && j.fit_gate?.verdict === "stretch" && (
        <button type="button" className="ad-quiet" disabled={!!cvBusy} onClick={() => void changeCv(j.id, () => patchJob(j.id, "confirm"))}>
          {cvBusy === j.id ? "Making the CV…" : "Go ahead anyway"}</button>
      )}
      {!["cancelled", "submitted", "processing", "claimed"].includes(j.status) && j.extension?.status !== "check_needed" && (
        <button type="button" className="ad-quiet" onClick={() => patchJob(j.id, "cancel")}>Cancel</button>
      )}
      {(j.status === "failed" || j.status === "cancelled" || (j.status === "needs_review" && j.cv_hold?.kind !== "needs_check") || j.status === "needs_human") && (
        <button type="button" className="ad-quiet" onClick={() => retry(j)}>Retry</button>
      )}
    </article>
  );
  const offDesk = (jobs ?? []).filter(j => !working[j.id] && !onDeskNow(j));
  const finishExtra = offDesk.filter(j => ["needs_human", "needs_review", "failed"].includes(j.status)).map(jobCard);
  const cancelled = offDesk.filter(j => j.status === "cancelled").map(jobCard);

  return (
    <main className="page applyBoard ad-shell">
      <AppHeader />
      <div className="ad-top">
        <div>
          <h1 className="ad-h1">Apply</h1>
          {chromeStatus && <p className={extConnected && practiceOn ? "ad-practice" : "ad-note"} data-chrome-line role="status">{chromeStatus}</p>}
        </div>
        <button type="button" className="ad-setup-btn" onClick={() => setSetupOpen(true)}>Setup</button>
      </div>
      {!extConnected && devices && !needsMigration && (
        <section className="ad-connect" data-connect-first>
          <p>{autoRun ? "Your jobs are ready. One step first: " : "One step first: "}{extOld ? "update the extension." : extId ? "connect Chrome." : "add Jobhuntz to Chrome on a computer."}</p>
          {STORE_URL && (!extId || extOld) ? <ExtensionInstall>{null}</ExtensionInstall> :
          <button type="button" className="ad-main" disabled={extConnecting}
            onClick={() => extId && !extOld ? void connectExtension() : setSetupOpen(true)}>
            {extConnecting ? "Connecting…" : extId && !extOld ? "Connect Chrome" : "Show me how"}
          </button>}
        </section>
      )}
      {extConnected && extVersion !== undefined && behind(extVersion) && <details className="ad-update" data-ext-update open={tooOld}>
        <summary>{tooOld ? "Get the new Chrome extension first. Yours is too old to apply in one click, so Apply is off until then." : `A newer Chrome extension is ready (${EXTENSION_VERSION}). It takes a minute.`}</summary>
        <ExtensionInstall><ol className="ad-steps">
          <li><a className={tooOld ? "ad-main ad-get" : "inlineLink"} href="/jobhuntz-extension.zip" download>{tooOld ? `Download version ${EXTENSION_VERSION}` : "Download it"}</a> and unzip it over the old folder.</li>
          <li>Open <strong>chrome://extensions</strong> and press the reload arrow on Jobhuntz.</li>
          <li>Reload this page. You stay connected.</li>
        </ol></ExtensionInstall>
      </details>}
      {!needsMigration && jobs && <section className="ad-paste" data-queue-form>
        <form onSubmit={handleQueue}>
          <label htmlFor="agent-urls">Paste a job link</label>
          <div>
            <textarea id="agent-urls" className="ad-input" rows={1} placeholder="https://…" value={urls}
              onChange={(e) => setUrls(e.target.value)} spellCheck={false} aria-describedby="agent-urls-help" />
            <button type="submit" className={ready.length || jobs.some(onDeskNow) || !extConnected || tooOld ? "ad-setup-btn" : "ad-main"} disabled={queuing || !urls.trim()}>
              {policy.oneClick ? "Apply" : "Add"}
            </button>
          </div>
          <p id="agent-urls-help" className="ad-note">From Greenhouse, Lever, Ashby, Workable, Teamtailor or Pinpoint. One link on each line.</p>
        </form>
        {queuing && <p role="status" data-making-cv><strong>Making your CV for this job.</strong> It takes about a minute. {policy.oneClick && canRun ? "Then we fill the form." : ""}</p>}
        {queueResult && (
          <div className="agentQueueResult" role="status">
            {queueResult.queuedCount > 0 && (
              <p>{queueResult.queuedCount === 1 ? "1 job is" : `${queueResult.queuedCount} jobs are`} on this page now.</p>
            )}
            {queueResult.duplicates.length > 0 && (
              <p className="ad-note">{queueResult.duplicates.length === 1 ? "1 job was" : `${queueResult.duplicates.length} jobs were`} on this page already.</p>
            )}
            {queueResult.rejected.length > 0 && (
              <ul>
                {queueResult.rejected.map((r, i) => (
                  <li key={i}>
                    <span>{r.url}</span>
                    <span>{r.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>}
      {outcomes?.holdStretch && <p className="ad-note">No replies from your last 10 stretch applications, so new ones wait until you confirm them.</p>}
      {policy.oneClick && <p className="ad-oneclick" data-one-click-on role="status"><strong>Apply in one click is on.</strong> When you press Apply, we fill the form and send it, unless something in it needs you.{" "}
        <button type="button" className="ad-quiet" onClick={() => void patchJob("", "controls", { oneClick: false })}>Switch off</button></p>}
      <p className="ad-phone">Applying needs Chrome on a computer. Save jobs here and finish later.</p>
      {confirmDialog}
      {applicationReturn.prompt}
      {error && <StatusText role="alert">{error}</StatusText>}
      {notice && <div className="limitNotice" role="status">{notice}</div>}
      {needsMigration && (
        <div className="limitNotice" role="status">
          Auto-apply isn&apos;t switched on yet for this account — the database update is still to be applied.
        </div>
      )}

      {loading ? <Skeleton lines={3} label="Loading your queue" /> : (
        <ApplyDesk
          grouped
          sentItems={sentItems}
          checkExtra={checkExtra}
          finishExtra={finishExtra}
          sponsorship={sponsorship}
          register={register}
          onAnyway={applyAnyway}
          jobs={(jobs ?? []).filter(job => !oldCv(job))}
          working={working}
          left={left}
          disabled={!canRun || applying || saving}
          onAnswer={answers => void answerJobs(answers)}
          onSend={ids => void applyJobs((jobs ?? []).filter(job => ids.includes(job.id)), "send")}
          onShow={id => void showForm(id)}
          onAgain={id => void applyJobs((jobs ?? []).filter(job => job.id === id))}
          onSent={id => void sentMyself(id)}
          onDrop={id => void patchJob(id, "cancel")}
          oneClick={policy.oneClick}
        />
      )}

      <JobFeed onOpen={openedJob} data={daily} />

      <details className="ad-more">
        <summary>More</summary>
        <JobFeed onOpen={openedJob} data={{apply: [], skipped: daily.skipped, message: daily.skipped.length ? "Why we skipped these jobs" : undefined}} />
        {!!cancelled.length && <section><h2>Cancelled</h2>{cancelled}</section>}
        {outcomes && <p className="ad-note">Last 30 days · {outcomes.summary}</p>}
      </details>

      <SetupDrawer open={setupOpen} onClose={() => setSetupOpen(false)} practiceOn={!!practiceOn}>
        {jobs && !needsMigration && <OneClickSetup key={String(policy.oneClick)} on={policy.oneClick} notices={policy.notices}
          onSave={async change => { await patchJob("", "controls", change); }}
          onForget={async key => { await patchJob("", "forget_answer", { key }); }} />}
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
            {extConnected && <button type="button" className="ad-quiet" onClick={() => pairedId && revokeDevice(pairedId)}>Disconnect</button>}
          </div>
        )}

        {!extConnected && devices && !needsMigration && (
          <section className="ad-part" data-ext-card>
            <h3>{extOld ? "Update the extension" : extId ? "Connect Chrome" : STORE_URL ? "Get the extension" : "Download the extension"}</h3>
            <p className="ad-note">
              {autoRun ? "Your jobs are ready. One set-up step, then the forms fill themselves." :
                "Set this up once, on a computer. It is free, it works in your own Chrome, and it only opens job application sites."}
            </p>
            {extId && !extOld ? (
              <button type="button" className="ad-main" onClick={() => void connectExtension()} disabled={extConnecting}>
                {extConnecting ? "Connecting…" : "Connect"}
              </button>
            ) : (
              <ExtensionInstall><ol className="ad-steps" data-ext-not-found>
                <li><a className="inlineLink" href="/jobhuntz-extension.zip" download>Download the extension</a> and unzip it.</li>
                <li>Open <strong>chrome://extensions</strong> and switch on <strong>Developer mode</strong>, top right.</li>
                <li>{extOld ? <>Remove the old Jobhuntz extension. Choose</> : <>Choose</>} <strong>Load unpacked</strong> and
                  pick the unzipped folder. Then reload this page and press Connect.</li>
              </ol></ExtensionInstall>
            )}
          </section>
        )}

        <details>
          <summary>For testers: PC worker and devices</summary>
          <p className="ad-note">These settings only affect the PC worker, not Chrome.</p>
          <fieldset className="agentMode">
            <legend className="ad-note">PC worker only</legend>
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
                  <button type="button" className="ad-quiet" onClick={() => switchToSubmit(j)}>
                    Switch PC to submit
                  </button>
                ) : (
                  <button type="button" className="ad-quiet" onClick={() => patchJob(j.id, "set_mode", { mode: "dry_run" })}>
                    Back to dry run
                  </button>
                )}
              </div>
            ))}
          <section data-devices>
            <h3>Connect a device</h3>
            <p className="ad-note">
              The PC worker signs in with a one-time token, so it never needs your password. Create one here,
              paste it into the worker on your computer, and it starts claiming jobs from this queue.
            </p>
            {newToken && (
              <div className="agentToken" role="status" data-new-token>
                <p>Your device token — copy it now. You won&apos;t see it again.</p>
                <code>{newToken}</code>
                <button type="button" className="ad-quiet" onClick={copyToken}>{copied ? "Copied ✓" : "Copy token"}</button>
              </div>
            )}
            <button type="button" className="ad-quiet" onClick={createDevice} disabled={creatingDevice}>
              {creatingDevice ? "Creating…" : "Connect a device"}
            </button>
            {devices && devices.length > 0 && (
              <ul data-device-rows>
                {devices.map((d) => {
                  const presence = workerPresence(d.last_seen_at, now);
                  const lastSeen =
                    presence.state === "never"
                      ? "Never connected"
                      : `Worker last seen: ${presence.relative ?? formatDate(d.last_seen_at)}`;
                  return (
                    <li key={d.id} data-device-row data-worker-state={d.revoked ? "revoked" : presence.state}>
                      <strong>{d.name}</strong>
                      {d.revoked ? " Revoked" : presence.state === "never" ? null : presence.online ? " Worker online" : " Worker offline"}
                      <span className="ad-note"> {lastSeen}</span>
                      {!d.revoked && (
                        <button type="button" className="ad-quiet" onClick={() => revokeDevice(d.id)}>Revoke</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {devices && activeDevices.length === 0 && !newToken && (
              <p className="ad-note">No device connected yet.</p>
            )}
          </section>
        </details>
      </SetupDrawer>
    </main>
  );
}
