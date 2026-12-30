"use client";

import { useApplyReturn } from "@/components/ApplyReturn";
import { postApplied, type ApplyJob } from "@/lib/applyReturn";
import { useCallback, useEffect, useRef, useState } from "react";
import { ExtensionInstall } from "./ExtensionInstall";
import { AskFirst } from "./AskFirst";
import { panelAnswers, formDestination } from "@/lib/agent/sidePanel";
import { STORE_URL, behind, boardOf, EXTENSION_VERSION, PROTOCOL, readyJobs, sendsInOneClick } from "@/lib/agent/oneClick";
import { afterSaving, answersByJob, groupOf, jobTitle, mainStep, nextStep, oldCv, onDesk, pool, questions, questionsFirst, sendable, typedValues, unsure } from "@/lib/agent/applyDesk";
import { ChromeOffer } from "./ChromeOffer";
import { byHandLine, CHECK_MS, connectionMode } from "@/lib/agent/canUseExtension";
import AppHeader from "@/components/ui/AppHeader";
import Skeleton from "@/components/ui/Skeleton";
import StatusText from "@/components/ui/StatusText";
import { useConfirm } from "@/components/ConfirmDialog";
import { useBrowser } from "@/components/useBrowser";
import { createClient } from "@/lib/supabase/client";
import { workerPresence } from "@/lib/agent/deviceStatus";
import { formatDate } from "@/lib/formatDate";
import ApplyDesk from "./ApplyDesk";
import type { Job } from "./job";
import { JobCard, type CardActions } from "./JobCard";
import { SentJob, SentNotice, sentMessage } from "./SentJob";
import { OneClickSetup } from "./OneClickSetup";
import { clickCounts, onePerEmployer, runSummary } from "@/lib/agent/oneClickSend";
import { companyNamesMatch } from "@/lib/companyMatch";
import { SetupDrawer } from "./SetupDrawer";
import { lookupRegisterNotes } from "./registerNotes";
import { chromeLastSeen, chromeLine, noteChromeSeen, savedSponsorshipAnswer } from "./sendFacts";
import { getUserSettings } from "@/lib/cvStore";
import JobFeed, { type DailyJobs } from "./JobFeed";
import { claimExpiry, claimRetry, needsCheck } from "@/lib/agent/controls";
import { quietAt } from "@/lib/agent/stoppedRun";

/** Its form has a question only the user can answer, and we know it already. */
const asksFirst = (job: Pick<Job, "ask_first">) => !!job.ask_first?.asks.length;

type Device = {
  id: string;
  name: string;
  last_seen_at: string | null;
  revoked: boolean;
  created_at: string;
};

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
  const browser = useBrowser();
  const [undoSaving, setUndoSaving] = useState(false);
  const [undoJob, setUndoJob] = useState<string | null>(null);
  const [sentByHand, setSentByHand] = useState(false);
  const [practiceOn, setPracticeOn] = useState<boolean>();
  // undefined: not asked yet. "": connected, but too old to say.
  const [extVersion, setExtVersion] = useState<string>();
  const [extConnecting, setExtConnecting] = useState(false);
  const [pairedId, setPairedId] = useState<string | null>();
  // The site takes a connection for a day. The extension renews it when it is asked again.
  const stale = !!devices?.some((d) => d.id === pairedId && now - Date.parse(d.created_at) > 86_400_000);
  const extConnected = !extOld && !stale && !!pairedId && !!devices?.some((d) => d.id === pairedId && !d.revoked);
  const [timedOut, setTimedOut] = useState(false);
  const connection = connectionMode(browser, extConnected, extOld || pairedId === null, timedOut);
  const checking = connection === "checking";
  const byHand = connection === "manual";
  /** The first answer is in. A later check never takes the page, and what is typed on it, away. */
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it changes once, after the first answer
    if (!checking) setSettled(true);
  }, [checking]);
  // One deadline for the entire handshake. A later renewal gets its own window.
  useEffect(() => {
    if (extConnected) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the next renewal gets its own window
      setTimedOut(false);
      return;
    }
    if (!checking) return;
    const timer = setTimeout(() => setTimedOut(true), CHECK_MS);
    return () => clearTimeout(timer);
  }, [checking, extConnected]);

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
      await loadJobs(); // It is finished now, so it leaves the list.
    } catch {
      setError("Could not log that application.");
    }
  });
  function openedJob(job: ApplyJob) {
    if (canLog(job)) applicationReturn.opened(job);
  }

  const loadDevices = useCallback(async () => {
    try {
      const res = await fetch("/api/agent/devices");
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.needsMigration) setNeedsMigration(true);
        setDevices(Array.isArray(data.devices) ? (data.devices as Device[]) : []);
      } else setDevices(known => known ?? []);
    } catch {
      setDevices(known => known ?? []); // One failed read does not disconnect anybody.
    }
  }, []);

  useEffect(() => {
    if (!extId || extOld) return;
    let current = true;
    void chrome.runtime.sendMessage(extId, { type: "JH_PAIRED" })
      .then(r => {
        if (!current) return;
        setPairedId(r?.ok ? r.deviceId : null);
        // Renewal keeps the same id. Read its new expiry before showing a button.
        if (r?.ok && stale) void loadDevices();
      })
      .catch(() => { if (current) setPairedId(null); });
    return () => { current = false; };
  }, [extId, extOld, stale, loadDevices]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first read; loadJobs sets state after its fetch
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
  useEffect(() => { loadJobsRef.current = loadJobs; });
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

  // Refresh when a run counts as stopped, and its capacity when the claim expires, even without a realtime event.
  // The server decides by its own clock: if this one is ahead, ask again in a minute.
  useEffect(() => {
    const now = Date.now();
    const next = Math.min(...(jobs ?? []).flatMap(job => {
      const quiet = job.stopped ? null : quietAt(job), expiry = claimExpiry(job);
      return [quiet && Math.max(quiet, now + 60_000), expiry && expiry > now && expiry].filter(time => typeof time === "number");
    }));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => void loadJobsRef.current(), next - now + 1000);
    return () => clearTimeout(timer);
  }, [jobs]);

  // Tick the clock and re-read devices every 15s. last_seen_at is only written
  // while the worker is running (it bumps it on every poll), so nothing pushes
  // an update when it stops — this timer is what flips the pill to "offline".
  const loadDevicesRef = useRef(loadDevices);
  useEffect(() => { loadDevicesRef.current = loadDevices; });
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
  }, []);

  async function connectExtension() {
    if (!extId) return;
    setExtConnecting(true);
    try {
      // What a stopped run left to say goes out first: a new connection may not speak for it any more.
      await chrome.runtime.sendMessage(extId, { type: "JH_PAIRED" }).catch(() => null);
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
        body: JSON.stringify({ urls, mode, oneClick: policy.oneClick && !byHand }), // "Prepare" is not a press to send.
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
      const added = new Set((data.queued ?? []).map((row: { id: string }) => row.id));
      // The tracker says that they applied before, so it is not on this page. Say where it is.
      const past = (rows ?? []).filter(row => added.has(row.id) && row.finished);
      if (past.length) setNotice(past.map(row => `You applied for ${jobTitle(row)} before. It is in Applications.`).join(" "));
      if (policy.oneClick && extConnected && rows) {
        const made = readyJobs(rows.filter(row => added.has(row.id) && !row.finished)), go = made.filter(job => !asksFirst(job));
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
    const checked = job.stopped === "sending" || claimRetry(job, false) === "check" || needsCheck(job.last_event?.step, job.extension?.status);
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
  function recordSend(jobId: string, action: "sent" | "undo_sent") {
    return fetch("/api/agent/extension", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({action, jobId}),
    }).catch(() => null);
  }
  async function keepAsSent(job: Job) {
    const response = await recordSend(job.id, "sent");
    if (response?.ok) {
      const receipt = await response.json().catch(() => null);
      const reversible = receipt?.undo === true;
      setSentByHand(true);
      setNotice(reversible ? "" : sentMessage(receipt));
      setError("");
      setUndoJob(reversible ? job.id : null);
    }
    await loadJobs();
    return !!response?.ok;
  }
  async function undoSent(jobId: string) {
    if (undoSaving) return;
    setUndoSaving(true);
    try {
      setError("");
      const response = await recordSend(jobId, "undo_sent");
      if (response?.ok) setNotice("Put back. It stays in Applications as Saved.");
      else setError((await response?.json().catch(() => null))?.error || "Could not put it back. Try again.");
      if (response?.ok || response?.status === 409) setUndoJob(id => id === jobId ? null : id);
      await loadJobs();
    } finally {
      setUndoSaving(false);
    }
  }
  async function sentMyself(jobId: string) {
    const job = jobs?.find(row => row.id === jobId);
    if (job && !(await keepAsSent(job))) setError("Could not save that. Try again.");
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
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the old list goes while no new one can be read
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

  /** A finished job asks for nothing and is never sent. Only "Sent" still shows it. */
  const unfinished = (jobs ?? []).filter(job => !job.finished);
  const ready = readyJobs(unfinished);
  const left = policy.cap - policy.sent;
  /** Connected, but too old to send on one click. Getting the new one comes before anything else. */
  const tooOld = policy.oneClick && extConnected && extVersion !== undefined && !sendsInOneClick(extVersion);
  const canRun = connection === "connected" && !tooOld && !policy.blocked;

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
      // One press for all of them, kept now: a form that is opened by hand meanwhile clears its own.
      if (how === "press") await pool(list, 4, row => toExtension({ action: "one_click", jobId: row.id }));
      const errors = await pool(list, oneClick ? 1 : 3, async row => {
        try {
          let status = await deliver(row.id, row.status === "needs_human", send ? { send, review: row.extension?.review } : {});
          if (oneClick && status === "filled_dry_run") {
            const filled = (await loadJobs())?.find(job => job.id === row.id);
            // Practice, a reopened tab or a question for the user's own eyes: the review waits on the desk.
            if (filled?.extension && !filled.finished && !filled.extension.error && !filled.one_click_stop && clickCounts(filled.one_click_at))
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
    if (checking || new URLSearchParams(location.search).get("run") !== "1") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is known only in the browser
    setAutoRun(true);
    history.replaceState(null, "", location.pathname);
  }, [checking]);
  useEffect(() => {
    if (!autoRun || !canRun || extVersion === undefined || !loaded || applying) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one press runs once, so it is switched off first
    setAutoRun(false);
    // Opening this page never sends anything by itself: each job needs its own recorded press.
    const go = policy.oneClick ? ready.filter(job => clickCounts(job.one_click_at)) : [];
    // A pressed job with a question waits for the answer above Apply, not for one half way through its form.
    void applyJobs(go.length ? go.filter(job => !asksFirst(job)) : ready, go.length ? "pressed" : "fill");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun, canRun, extVersion, loaded, applying]);

  if (checking && !settled) return <div className="page applyBoard ad-shell">
    <AppHeader />
    <main id="content">
      <h1 className="ad-h1">Apply</h1>
      {browser === "chrome" && <p className="ad-note" role="status">Checking Chrome…</p>}
      {unfinished.filter(job => groupOf(job) === "check" || groupOf(job) === "finish").map(job =>
        <article className="ad-job" key={job.id}>{jobTitle(job)}</article>)}
    </main>
  </div>;

  const activeDevices = (devices ?? []).filter((d) => !d.revoked);
  const chromeStatus = devices && !needsMigration ? chromeLine({ connected: extConnected, practice: practiceOn,
    lastSeen: extId ? null : chromeLastSeen(() => localStorage, now) }) : "";
  const sentItems = (jobs ?? []).filter(j => groupOf(j) === "sent").map(j => <SentJob saving={undoSaving} key={j.id} job={j} now={now} undo={() => void undoSent(j.id)} />);
  const first = byHand ? [] : ready.filter(job => (asksFirst(job) || job.ask_first?.written.length) && !working[job.id]);
  const answered = answersByJob(questionsFirst(first), typedValues(questionsFirst(first), typed));
  /** Goes on with these jobs. Anything typed for them is saved first. */
  function go(batch: Job[]) {
    const own = new Map([...answered].filter(([id]) => batch.some(job => job.id === id)));
    void (own.size ? answerJobs(own, batch) : applyJobs(batch, policy.oneClick ? "press" : "fill"));
  }
  /** A run that stopped still holds its job on the server, so what the user presses lets go of it first.
   *  Refused: the run had news after all, and the list shows it. */
  function freed(job: Job, then: () => unknown) {
    if (job.stopped) void patchJob(job.id, "retry").then(ok => ok ? then() : loadJobs());
    else void then();
  }
  const on: CardActions = {
    opened: job => {
      if (!job.appliedBefore && nextStep(job, now, byHand) !== "by_hand" && (groupOf(job) === "check" || !boardOf(job.job_url)))
        openedJob({ jobUrl: job.job_url, company: job.company || "this employer", title: job.role || jobTitle(job) });
    },
    go: job => freed(job, () => go([job])),
    show: job => void showForm(job.id),
    accept: (job, right) => void changeCv(job.id, () => patchJob(job.id, "confirm", { right })),
    remake: job => freed(job, () => changeCv(job.id, () => patchJob(job.id, "remake"))),
    own: (job, file) => freed(job, () => changeCv(job.id, () => attachOwnCv(job.id, file))),
    confirm: job => void changeCv(job.id, () => patchJob(job.id, "confirm")),
    anyway: job => freed(job, () => applyAnyway(job.id, job.appliedBefore!.applicationId)),
    retry: job => void retry(job),
    leave: job => freed(job, () => patchJob(job.id, "cancel")),
    sent: keepAsSent,
    wasSent: job => void sentMyself(job.id),
    fields: job => toggleFields(job.id),
  };
  // Forms that are filled, or that wait for an answer, are on the desk. Every other job has a card.
  const idle = unfinished.filter(job => !working[job.id]);
  // Where no extension runs the desk cannot send anything either, so those jobs are sent by hand like the others.
  const desk = idle.filter(job => !oldCv(job) && onDesk(job) && ((!byHand && !job.by_hand) || unsure(job) || !!job.appliedBefore));
  const cards = (group: ReturnType<typeof groupOf>) => idle.filter(job => !desk.includes(job) && groupOf(job, byHand) === group);
  const main = tooOld ? "update" : mainStep({
    send: !!sendable(desk).length, answers: !!questions(desk.filter(job => !job.appliedBefore)).length,
    ask: !!first.length, all: policy.oneClick && !byHand && ready.length > 1,
    cards: [...cards("check"), ...cards("finish"), ...desk].map(job => ({ id: job.id, step: nextStep(job, now, byHand) })),
  });
  // Which links work is worth reading before the first job, or when a link goes in.
  const pasteHelp = main === "paste" || !!urls;
  const card = (job: Job) => <JobCard key={job.id} job={job} step={nextStep(job, now, byHand)} main={main === job.id} now={now} oneClick={policy.oneClick}
    off={!canRun || applying || saving} busy={cvBusy === job.id} held={!!cvBusy || applying} fieldsOpen={openFields.has(job.id)} on={on} />;
  const checkExtra = cards("check").map(card);
  // The jobs just answered go first, so the daily limit never spends the press on another one.
  const next = plan([...first.filter(job => answered.has(job.id)), ...first.filter(job => !answered.has(job.id)),
    ...(policy.oneClick ? ready.filter(job => !first.includes(job)) : [])], policy.oneClick);
  if (first.length) checkExtra.unshift(<AskFirst key="first" jobs={first} typed={typed} onType={setTyped} main={main === "ask"}
    run={next.list.length} oneClick={policy.oneClick} canApply={canRun && left > 0} busy={applying || saving}
    onSave={answers => void answerJobs(answers, next.run.concat(next.later))} onSkip={() => go(next.run.concat(next.later))} />);
  else if (policy.oneClick && !byHand && ready.length > 1) checkExtra.unshift(
    <div key="all" className="ad-job"><button type="button" className={main === "all" ? "ad-main" : "ad-setup-btn"} disabled={!canRun || applying}
      onClick={() => void applyJobs(ready, "press")}>{plan(ready, true).list.length > 1 ? `Apply to all ${plan(ready, true).list.length}` : "Apply"}</button></div>);

  // Keep the ready forms first. Another link can still be added under More.
  const foldPaste = browser === "chrome" && byHand && main !== "paste" &&
    idle.some(job => nextStep(job, now, true) === "by_hand");
  const paste = !needsMigration && jobs && <section className="ad-paste" data-queue-form>
        <form onSubmit={handleQueue}>
          <label htmlFor="agent-urls">Paste a job link</label>
          <div>
            <textarea id="agent-urls" className="ad-input" rows={1} placeholder="https://…" value={urls}
              onChange={(e) => setUrls(e.target.value)} spellCheck={false} aria-describedby={pasteHelp ? "agent-urls-help" : undefined} />
            <button type="submit" className={main === "paste" ? "ad-main" : "ad-setup-btn"} disabled={queuing || !urls.trim()}>
              {byHand ? "Prepare" : policy.oneClick ? "Apply" : "Add"}
            </button>
          </div>
          {pasteHelp && <p id="agent-urls-help" className="ad-note">From Greenhouse, Lever, Ashby, Workable, Teamtailor or Pinpoint.{urls && " One link on each line."}</p>}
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
              <ul className="ad-lines" data-refused>
                {queueResult.rejected.map((r, i) => (
                  <li key={i}>
                    <span className="ad-who">{r.url}</span>
                    <span>{r.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>;

  return (
    <div className="page applyBoard ad-shell">
      <AppHeader />
      <main id="content">
      <div className="ad-top">
        <div>
          <h1 className="ad-h1">Apply</h1>
          {byHand ? browser && browser !== "chrome" && jobs && <p className="ad-note" data-by-hand-line>{byHandLine(browser === "phone", idle.some(job => nextStep(job, now, true) === "by_hand"))}</p>
            : chromeStatus && <p className={extConnected && practiceOn ? "ad-practice" : "ad-note"} data-chrome-line role="status">{chromeStatus}</p>}
        </div>
        {!byHand && <button type="button" className={browser ? "ad-setup-btn" : "ad-setup-btn ad-wait"} onClick={() => setSetupOpen(true)}>Setup</button>}
      </div>
      {browser === "chrome" && byHand && !needsMigration && <div data-connect-first>
        {extId && !extOld
          ? <button type="button" className="ad-quiet" disabled={extConnecting} onClick={() => void connectExtension()}>Connect Chrome</button>
          : <ChromeOffer sent={sentByHand} open={() => setSetupOpen(true)} />}
      </div>}
      {extConnected && extVersion !== undefined && behind(extVersion) && <details className="ad-update" data-ext-update open={tooOld}>
        <summary>{tooOld ? "Get the new Chrome extension first. Yours is too old to apply in one click, so Apply is off until then." : `A newer Chrome extension is ready (${EXTENSION_VERSION}). It takes a minute.`}</summary>
        <ExtensionInstall><ol className="ad-steps">
          <li><a className={tooOld ? "ad-main ad-get" : "inlineLink"} href="/jobhuntz-extension.zip" download>{tooOld ? `Download version ${EXTENSION_VERSION}` : "Download it"}</a> and unzip it over the old folder.</li>
          <li>Open <strong>chrome://extensions</strong> and press the reload arrow on Jobhuntz.</li>
          <li>Reload this page. You stay connected.</li>
        </ol></ExtensionInstall>
      </details>}
      {!foldPaste && paste}
      {outcomes?.holdStretch && <p className="ad-note">No replies from your last 10 stretch applications, so new ones wait until you confirm them.</p>}
      {policy.oneClick && !byHand && <p className="ad-oneclick" data-one-click-on role="status"><strong>Apply in one click is on.</strong>{extConnected && " Pressing Apply also sends the form."}{" "}
        <button type="button" className="ad-quiet" onClick={() => void patchJob("", "controls", { oneClick: false })}>Switch off</button></p>}
      {confirmDialog}
      {applicationReturn.prompt}
      {error && <StatusText role="alert">{error}</StatusText>}
      {policy.blocked && !byHand && <p className="ad-note">{policy.paused ? "Applying is paused. You can switch it on in Setup." : "Your daily limit is reached. You can change it in Setup."}</p>}
      {undoJob && <SentNotice saving={undoSaving} key={undoJob} undo={() => void undoSent(undoJob)} />}
      {notice && <div className="limitNotice" role="status">{notice}</div>}
      {needsMigration && (
        <div className="limitNotice" role="status">
          Apply is not switched on for this account yet. The database update is still to be applied.
        </div>
      )}

      {loading ? <Skeleton lines={3} label="Loading your queue" /> : (
        <ApplyDesk
          grouped
          sentItems={sentItems}
          checkExtra={checkExtra}
          finishExtra={cards("finish").map(card)}
          sponsorship={sponsorship}
          register={register}
          onAnyway={applyAnyway}
          jobs={unfinished.filter(job => working[job.id] || desk.includes(job))}
          working={working}
          main={main}
          left={left}
          disabled={!canRun || applying || saving}
          onAnswer={answers => void answerJobs(answers)}
          onSend={ids => void applyJobs((jobs ?? []).filter(job => ids.includes(job.id)), "send")}
          onShow={id => void showForm(id)}
          onAgain={id => void applyJobs((jobs ?? []).filter(job => job.id === id))}
          onSent={id => void sentMyself(id)}
          onDrop={id => void patchJob(id, "cancel")}
          onRetry={id => void retry(unfinished.find(job => job.id === id)!)}
          oneClick={policy.oneClick}
        />
      )}

      <JobFeed onOpen={openedJob} data={daily} />

      <details className="ad-more">
        <summary>More</summary>
        {foldPaste && paste}
        <JobFeed onOpen={openedJob} data={{apply: [], skipped: daily.skipped, message: daily.skipped.length ? "Why we skipped these jobs" : undefined}} />
        {!!cards("cancelled").length && <section><h2>Taken off this list</h2>{cards("cancelled").map(card)}</section>}
        {outcomes && <p className="ad-note">Last 30 days · {outcomes.summary}</p>}
        {byHand && <button type="button" className="ad-quiet" onClick={() => setSetupOpen(true)}>Setup</button>}
      </details>

      <SetupDrawer open={setupOpen} onClose={() => setSetupOpen(false)} practice={byHand ? undefined : practiceOn ?? null}>
        {jobs && !needsMigration && !byHand && <OneClickSetup key={String(policy.oneClick)} on={policy.oneClick} notices={policy.notices}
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

        {browser === "chrome" && !extConnected && devices && !needsMigration && (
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

        {!byHand && <details>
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
          {unfinished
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
        </details>}
      </SetupDrawer>
      </main>
    </div>
  );
}
