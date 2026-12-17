"use client";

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
import { FieldsDrawer, type ObserverData } from "./FieldsDrawer";

// /agent — "Auto-apply" (Chunk 33). Queue job links here; a free worker on your
// own PC (Chunk 34) applies to them and reports back live. This chunk is the
// bridge only: the queue, the device token and the live table. No browser
// automation yet — the empty state says so.

const PAGE_TAGLINE = "Choose jobs to fill in Chrome. Check the form before sending.";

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
  last_error: string | null;
  confirmation_url: string | null;
  application_id?: string | null;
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
  if(j.status==="processing") return "Filling";
  if(j.extension && ["needs_human","dry_run_done"].includes(j.status)) return STATUS_LABELS[j.extension.status] ?? j.extension.status;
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

export default function AgentPage() {
  const [confirm, confirmDialog] = useConfirm();
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [devices, setDevices] = useState<Device[] | null>(null);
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
  const [queueResult, setQueueResult] = useState<
    { queuedCount: number; duplicates: string[]; rejected: Array<{ url: string; reason: string }> } | null
  >(null);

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
  const [pairedId,setPairedId]=useState<string|null>(null);
  const extConnected=!!pairedId && !!devices?.some(d=>d.id===pairedId && !d.revoked);
  useEffect(()=>{
    if(!extId) return;
    void chrome.runtime.sendMessage(extId,{type:"JH_PAIRED"}).then(r=>setPairedId(r?.ok?r.deviceId:null)).catch(()=>setPairedId(null));
  },[extId]);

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
        .on("postgres_changes", { event: "*", schema: "public", table: "apply_jobs", filter: `user_id=eq.${uid}` }, () => loadJobsRef.current())
        .on("postgres_changes", { event: "*", schema: "public", table: "apply_events", filter: `user_id=eq.${uid}` }, () => loadJobsRef.current())
        .subscribe();
    });
    return () => {
      active = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, []);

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
      if (e.source !== window || e.origin!==location.origin) return;
      if (e.data?.type === "JH_EXT_HELLO" && typeof e.data.extId === "string" && /^[a-p]{32}$/.test(e.data.extId)) {
        setExtId(e.data.extId as string);
      }
      if (e.data?.type === "JH_STATUS") {
        void loadJobsRef.current();
      }
    }
    window.addEventListener("message", handleExtMessage);
    window.postMessage({type:"JH_DISCOVER"},location.origin);
    return () => window.removeEventListener("message", handleExtMessage);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function connectExtension() {
    if (!extId) return;
    setExtConnecting(true);
    try {
      const res=await chrome.runtime.sendMessage(extId,{type:"JH_CONNECT"});
      if(!res?.ok || !res.deviceId) throw Error();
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
    } catch {
      /* the live table will catch up */
    }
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
      const res=await fetch("/api/agent/devices?id="+encodeURIComponent(id),{method:"DELETE"});
      if(!res.ok) throw Error();
      if(extId && id===pairedId){
        setPairedId(null);
        await chrome.runtime.sendMessage(extId,{type:"JH_DISCONNECT",deviceId:id}).catch(()=>{});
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
  async function continueJob(row:Job,form:FormData){
    const question=row.extension?.questions?.[0];
    if(!row.extension?.manual){
      const res=await fetch("/api/agent/extension",{method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({action:"answer",jobId:row.id,question,value:form.get("answer"),prefer:form.has("prefer")})});
      if(!res.ok){ setError("Could not save your answer. Check the question and try again."); return; }
    }
    await applyJobs([row]);
  }

  const [applying,setApplying] = useState(false);
  const ready = readyJobs(jobs ?? []);
  async function applyJobs(batch: Job[]) {
    if (!extId || !extConnected || applying) return;
    setApplying(true);
    setError("");
    try {
      for (const row of batch.slice(0,10)) {
        const response = await fetch("/api/agent/extension", {
          method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({action:"prepare",jobId:row.id})
        });
        const job = await response.json();
        if (!response.ok) throw new Error(job.error);
        job.resume = row.status==="needs_human";
        const result = await chrome.runtime.sendMessage(extId,{type:"JH_APPLY",job});
        if (!result?.ok) throw new Error(result?.error || "Reconnect the extension.");
        await loadJobs();
      }
    } catch(e) { setError(e instanceof Error ? e.message : "Could not fill the form."); }
    finally { setApplying(false); await loadJobs(); }
  }

  const activeDevices = (devices ?? []).filter((d) => !d.revoked);

  return (
    <main className="page">
      <div className="container container--narrow">
        <AppHeader title="Auto-apply" tagline={PAGE_TAGLINE} />
        {confirmDialog}

        {error && <StatusText role="alert">{error}</StatusText>}
        {notice && <div className="limitNotice" role="status">{notice}</div>}
        {needsMigration && (
          <div className="limitNotice" role="status">
            Auto-apply isn&apos;t switched on yet for this account — the database update is still to be applied.
          </div>
        )}

        <Card variant="ruled" data-ext-card>
          <SectionHeading folio={1}>One-click apply</SectionHeading>
          <p className="cvHelp">Free, works in your own Chrome. Greenhouse forms fill without sending unless you turn on “Submit for real” in the extension.</p>
          {extConnected ? <span className="agentStatus" data-tone="success" data-ext-connected>Connected</span> :
            extId ? <Button type="button" onClick={()=>void connectExtension()} disabled={extConnecting}>
              {extConnecting?"Connecting…":"Connect"}
            </Button> : <div className="agentInstall" data-ext-not-found>
              <ol>
                <li><a className="inlineLink" href="/jobhuntz-extension.zip" download>Download the extension</a> and unzip it.</li>
                <li>Open <strong>chrome://extensions</strong> and switch on Developer mode.</li>
                <li>Choose <strong>Load unpacked</strong>, select the unzipped folder, then reload this page and press Connect.</li>
              </ol>
              <svg viewBox="0 0 320 104" role="img" aria-label="Chrome Extensions with Developer mode on and Load unpacked highlighted" style={{maxWidth:320,width:"100%"}}>
                <rect width="320" height="104" rx="10" fill="#faf9f6"/>
                <g fontSize="13" fontFamily="system-ui" fill="#222"><text x="15" y="28">Extensions</text><text x="147" y="28">Developer mode</text>
                  <rect x="264" y="14" width="37" height="19" rx="10" fill="#1967d2"/><circle cx="291" cy="23.5" r="7" fill="white"/>
                  <rect x="15" y="52" width="136" height="35" rx="18" fill="white" stroke="#1967d2"/>
                  <text x="34" y="74" fill="#174ea6">Load unpacked</text></g>
                <path d="M218 69H164l12-10m-12 10 12 10" fill="none" stroke="#e8552b" strokeWidth="3"/>
              </svg>
            </div>}
        </Card>

        {/* Paste & queue */}
        <Card variant="ruled" data-queue-form>
          <SectionHeading folio={2}>Queue job links</SectionHeading>
          <form onSubmit={handleQueue}>
            <label className="cvHelp" htmlFor="agent-urls">
              One job link per line. We read Greenhouse, Lever, Ashby, Workday, Pinpoint and Workable. LinkedIn isn&apos;t
              supported.
            </label>
            <textarea
              id="agent-urls"
              className="textInput agentUrls"
              rows={5}
              placeholder={"https://boards.greenhouse.io/acme/jobs/1234567\nhttps://jobs.lever.co/acme/…"}
              value={urls}
              onChange={(e) => setUrls(e.target.value)}
              spellCheck={false}
            />
            <div className="agentQueueRow">
              <fieldset className="agentMode">
                <legend className="cvHelp">PC worker only. Chrome uses the extension toggle.</legend>
                <label>
                  <input type="radio" name="mode" checked={mode === "dry_run"} onChange={() => setMode("dry_run")} /> Dry run —
                  fill in, stop before submit
                </label>
                <label>
                  <input type="radio" name="mode" checked={mode === "submit"} onChange={() => setMode("submit")} /> Submit for
                  real
                </label>
              </fieldset>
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
                <p className="cvHelp">
                  Already queued (skipped): {queueResult.duplicates.length}.
                </p>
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

        {/* The live queue */}
        <Card variant="ruled" data-queue-table>
          <SectionHeading folio={3}>Your queue</SectionHeading>
          <Button type="button" disabled={!extConnected || applying || !ready.length} onClick={()=>void applyJobs(ready)}>
            {applying ? "Filling…" : "Apply to all ready"}
          </Button>
          {loading ? (
            <Skeleton lines={3} label="Loading your queue" />
          ) : !jobs || jobs.length === 0 ? (
            <EmptyState title="Nothing queued yet">
              Paste a job link above. Apply appears when the tailored CV is ready.
            </EmptyState>
          ) : (
            <div className="agentTableWrap">
              <table className="agentTable" data-agent-jobs>
                <thead>
                  <tr>
                    <th>Job</th>
                    <th>Site</th>
                    <th>Status</th>
                    <th>PC mode</th>
                    <th>Tries</th>
                    <th>Last update</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((j) => {
                    const fieldsOpen = openFields.has(j.id);
                    const fieldCount = j.observer?.field_count ?? j.observer?.elements?.length ?? null;
                    return (
                    <Fragment key={j.id}>
                    <tr data-job-row data-status={j.status}>
                      <td className="agentTable__job">
                        {j.status==="needs_human" && j.extension?.status==="needs_you" && (
                          <form key={j.extension.questions?.[0]} className="agentQuestions" onSubmit={e=>{e.preventDefault();void continueJob(j,new FormData(e.currentTarget));}}>
                            <strong>Needs you</strong>
                            <ol>{j.extension.questions?.map(q=><li key={q}>{q}</li>)}</ol>
                            {!j.extension.manual && <>
                              {j.extension.draft && <p>Draft from your CV and answers. Check it before approving.</p>}
                              <textarea name="answer" className="textInput" aria-label="Answer the first question" required maxLength={4000} defaultValue={j.extension.draft}/>
                              {diversity(j.extension.questions?.[0]??"") && <label><input type="checkbox" name="prefer"/> Default to “Prefer not to say” for other diversity questions</label>}
                            </>}
                            <Button type="submit" disabled={!extConnected || applying}>{j.extension.manual?"Continue after checking the tab":"Approve, save and continue"}</Button>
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
                          <a href={j.job_url} target="_blank" rel="noopener noreferrer" className="inlineLink" title={j.job_url}>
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
                        {j.last_error && <span className="agentErr" title={j.last_error}>{j.last_error}</span>}
                        {j.status === "submitted" && j.confirmation_url && (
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
                      <td>
                        <span className="agentAts">{ATS_LABELS[j.ats] ?? j.ats}</span>
                      </td>
                      <td>
                        <span className="agentStatus" data-tone={STATUS_TONE[j.status] ?? "neutral"} data-cv-hold={j.cv_hold?.kind ?? ""}>
                          {statusLabel(j)}
                        </span>
                      </td>
                      <td>
                        <span className={j.mode === "submit" ? "agentMode agentMode--submit" : "agentMode"}>
                          {j.mode === "submit" ? "Submit" : "Dry run"}
                        </span>
                      </td>
                      <td>{j.attempts}</td>
                      <td className="agentTable__event">
                        {j.last_event?.message ? (
                          <span title={`${formatDate(j.last_event.ts)} · ${j.last_event.step ?? ""}`}>{j.last_event.message}</span>
                        ) : (
                          <span className="cvHelp">—</span>
                        )}
                      </td>
                      <td className="agentTable__actions">
                        {!!readyJobs([j]).length && <Button type="button" disabled={!extConnected || applying} onClick={()=>void applyJobs([j])}>Apply</Button>}
                        {(j.observer || j.screenshot_url) && (
                          <button
                            type="button"
                            className="inlineLink"
                            aria-expanded={fieldsOpen}
                            data-fields-toggle
                            onClick={() => toggleFields(j.id)}
                          >
                            {fieldsOpen ? "Hide fields" : fieldCount != null ? `Fields (${fieldCount})` : "Fields"}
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
                        {j.status === "needs_review" && (j.fit_gate?.verdict === "stretch" || j.cv_hold?.kind === "needs_check") && (
                          <button type="button" className="inlineLink" data-queue-job onClick={() => patchJob(j.id, "confirm")}>
                            Queue it
                          </button>
                        )}
                        {!["cancelled","submitted","processing","claimed"].includes(j.status) && (
                          <button type="button" className="inlineLink" onClick={() => patchJob(j.id, "cancel")}>
                            Cancel
                          </button>
                        )}
                        {j.extension?.status !== "check_needed" && j.extension?.status !== "needs_you" && j.cv_hold?.kind !== "waiting" && (j.status === "failed" || j.status === "cancelled" || j.status === "dry_run_done" || j.status === "needs_review" || j.status === "needs_human") && (
                          <button type="button" className="inlineLink" onClick={() => patchJob(j.id, "retry")}>
                            Retry
                          </button>
                        )}
                        {j.mode === "dry_run" ? (
                          <button type="button" className="inlineLink" onClick={() => switchToSubmit(j)}>
                            Switch PC to submit
                          </button>
                        ) : (
                          <button type="button" className="inlineLink" onClick={() => patchJob(j.id, "set_mode", { mode: "dry_run" })}>
                            Back to dry run
                          </button>
                        )}
                      </td>
                    </tr>
                    {fieldsOpen && (
                      <tr className="agentTable__fieldsRow" data-fields-row>
                        <td colSpan={7}>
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

        {/* Connect a device */}
        <Card variant="ruled" data-devices>
          <SectionHeading folio={4}>Connect a device</SectionHeading>
          <p className="cvHelp">
            The PC worker signs in with a one-time token, so it never needs your password. Create one here, paste it into the
            worker on your computer, and it starts claiming jobs from this queue.
          </p>

          {newToken && (
            <div className="agentToken" role="status" data-new-token>
              <p className="agentToken__label">Your device token — copy it now. You won&apos;t see it again.</p>
              <code className="agentToken__value">{newToken}</code>
              <div className="agentToken__row">
                <Button type="button" onClick={copyToken}>
                  {copied ? "Copied ✓" : "Copy token"}
                </Button>
                <span className="cvHelp">Paste it into the Jobhuntz worker when you set it up (set up on the Auto-apply page).</span>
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
                        <span className="agentStatus" data-tone="neutral"> Revoked</span>
                      ) : presence.state === "never" ? null : presence.online ? (
                        <span className="agentStatus" data-tone="success" data-worker-pill> Worker online</span>
                      ) : (
                        <span className="agentStatus" data-tone="neutral" data-worker-pill> Worker offline</span>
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


      </div>
    </main>
  );
}
