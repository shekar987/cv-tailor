import { undoUntil } from "@/lib/agent/undoSent";
import { visibleFacts } from "@/lib/agent/visibleFacts";
import { patchPreferences } from "@/lib/preferenceWrites";
// Chunk 33: the Local Agent queue, website side. Queue jobs from pasted URLs,
// list them with their latest event, and cancel / retry / switch a job's mode.
// Every write is the signed-in user's own under RLS; the PC worker never comes
// through here (it uses the device-token RPCs).
import { NextRequest, NextResponse } from "next/server";
import { flagsForJob, readFlags } from "@/lib/applicationFlags";
import { readApplicationFlags } from "@/lib/readApplicationFlags";
import { signedIn, unauthorized, readJsonBody, invalidBody } from "@/lib/routeAuth";
import { checkBurstLimit } from "@/lib/apiRateLimit";
import { detectAts, normaliseJobUrl, isLinkedIn, atsForQueue, type Ats } from "@/lib/agent/ats";
import { LINKEDIN_BLOCKED, LINKEDIN_BLOCKED_MESSAGE } from "@/lib/agent/guardrails";
import { fitPerson, runFitGate } from "@/lib/fitGate";
import { boardOf, UNSUPPORTED_SITE } from "@/lib/agent/oneClick";
import { holdKind } from "@/lib/agent/perJobCv";
import { onGreenhouse } from "@/lib/agent/ownSite";
import { slotsLeft, validateBoard } from "@/lib/agent/jobsBoard";
import { confirmHeldJob, releaseExpiredCvWaits, remakeCv, tailorNewJobs, type QueueJob } from "@/lib/agent/queueTailor";
import { manualAnswers } from "@/lib/agent/manualAnswers";
import { askBeforeApply, formPerson, savedAnswers, savedAsks } from "@/lib/agent/askFirst";
import { applyRules, livePress, oneClickStops, tookText } from "@/lib/agent/oneClickSend";
import { normalizeEligibility } from "@/lib/knockouts";
import { normalizeProfile } from "@/lib/profile";
import type { ApplyStatus } from "../../../../../extension/src/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_URLS_PER_REQUEST = 50;

import { readExample, readFeed, selectBatch, type Feed } from "@/lib/agent/feedStore";
import type { SignedIn } from "@/lib/routeAuth";
import { previousApplication, recentApplications, sentOn, shortDay, trackedAs, trackerRows } from "@/lib/agent/recentApplications";
import { readOutcomes } from "@/lib/agent/outcomes";
import { claimRetry, needsCheck, readControls, updateControls } from "@/lib/agent/controls";
import { isRunStep, readStoppedRun, stoppedRun } from "@/lib/agent/stoppedRun";

async function dailyFeed({ supabase, userId }: SignedIn, countAll = false): Promise<Feed> {
  const remaining = await slotsLeft(supabase, userId);
  return remaining || countAll ? readFeed(supabase, userId, remaining, undefined, countAll) : {apply: [], skipped: []};
}

/** The job stopped, so its press is used up: "Apply" on another job must not send this one too. */
async function clearPress(db: SignedIn["supabase"], userId: string, jobId: string) {
  const { data } = await db.from("apply_events").select("step,ts").eq("user_id", userId).eq("job_id", jobId)
    .in("step", ["one_click", "one_click_off"]).order("ts", { ascending: false }).limit(5).throwOnError();
  if (livePress(data))
    await db.from("apply_events").insert({ user_id: userId, job_id: jobId, step: "one_click_off", message: "Apply needs a new press" }).throwOnError();
}

type QueueMode = "dry_run" | "submit";

function splitUrls(input: unknown): string[] {
  if (Array.isArray(input)) return input.filter((u): u is string => typeof u === "string");
  if (typeof input === "string") return input.split(/[\r\n]+/);
  return [];
}

// ─── POST /api/agent/jobs — queue one or more URLs ────────────────────────────
export async function POST(req: NextRequest) {
  try {
    const caller = await signedIn();
    if (!caller) return unauthorized();
    const { supabase, userId } = caller;

    const burst = await checkBurstLimit(userId, "agent-queue", { limit: 30, windowSeconds: 60 });
    if (!burst.ok) {
      return NextResponse.json(
        { error: "Too many requests. Try again in a moment." },
        { status: 429, headers: { "Retry-After": String(burst.retryAfterSeconds ?? 30) } }
      );
    }

    const body = await readJsonBody(req);
    if (!body) return invalidBody();

    const board = body.board === true;
    const mode: QueueMode = !board && body.feed !== true && body.mode === "submit" ? "submit" : "dry_run";
    const pasted = splitUrls(body.urls).map((l) => l.trim()).filter(Boolean);
    const lines = board || body.feed === true ? pasted : await onGreenhouse(pasted.slice(0, MAX_URLS_PER_REQUEST + 1));
    if (lines.length === 0) {
      return NextResponse.json({ error: "Paste at least one job link." }, { status: 400 });
    }
    if (!board && lines.length > MAX_URLS_PER_REQUEST) {
      return NextResponse.json(
        { error: `Too many links at once — paste up to ${MAX_URLS_PER_REQUEST}.` },
        { status: 400 }
      );
    }

    const checked = board ? await validateBoard(supabase, userId, body.urls, await slotsLeft(supabase, userId)) : null;
    if (checked?.error) return NextResponse.json(checked, { status: checked.rejected ? 409 : 400 });
    const batch = board ? checked?.jobs : body.feed === true ? selectBatch((await dailyFeed(caller)).apply, lines) : null;
    if ((board || body.feed === true) && !batch)
      return NextResponse.json({ error: "Your matches have changed. Refresh before filling." }, { status: 409 });

    // Classify each line. LinkedIn is rejected outright; everything else gets an
    // ATS tag (even "other"/"unknown"), and we dedupe within the paste by the
    // normalised URL before we ever touch the database.
    const rejected: Array<{ url: string; reason: string }> = [];
    const seen = new Set<string>();
    const candidates: Array<{ job_url: string; job_url_norm: string; ats: string }> = [];
    for (const url of lines) {
      if (LINKEDIN_BLOCKED && isLinkedIn(url)) {
        rejected.push({ url, reason: LINKEDIN_BLOCKED_MESSAGE });
        continue;
      }
      const ats = detectAts(url);
      if (ats === "unknown") {
        rejected.push({ url, reason: "That doesn't look like a job link — check the address." });
        continue;
      }
      if (!boardOf(url)) {
        rejected.push({ url, reason: UNSUPPORTED_SITE });
        continue;
      }
      const norm = normaliseJobUrl(url);
      if (seen.has(norm)) continue; // same link twice in one paste
      seen.add(norm);
      candidates.push({ job_url: url, job_url_norm: norm, ats });
    }

    const duplicates: string[] = [];
    let inserted: unknown[] = [];

    if (candidates.length > 0) {
      // Which of these are already queued for this user?
      const { data: existing, error: existErr } = await supabase
        .from("apply_jobs")
        .select("job_url_norm")
        .eq("user_id", userId)
        .in("job_url_norm", candidates.map((c) => c.job_url_norm));
      if (existErr) {
        if (existErr.code === "PGRST205" || existErr.code === "42P01") {
          return NextResponse.json(
            { error: "needs_migration", migration: "20261119120000_agent_queue.sql" },
            { status: 503 }
          );
        }
        console.error("agent jobs exist-check error:", existErr.message);
        return NextResponse.json({ error: "Failed to queue jobs" }, { status: 500 });
      }
      const existingNorms = new Set((existing ?? []).map((r) => r.job_url_norm as string));
      const toInsert = candidates.filter((c) => {
        if (existingNorms.has(c.job_url_norm)) {
          duplicates.push(c.job_url);
          return false;
        }
        return true;
      });

      if (board && duplicates.length) return NextResponse.json({
        error: "These jobs are already queued.", rejected: duplicates.map(url => ({url, reason:"Already queued."})),
      }, {status:409});
      if (toInsert.length > 0) {
        // Run the fit gate for each candidate. A pasted link has no job text yet, so
        // only the CAPTCHA-ATS check runs. A job from the list is read for this user.
        const [answers, mainCv] = batch ? await Promise.all([
          supabase.from("user_settings").select("eligibility").eq("user_id", userId).maybeSingle().throwOnError(),
          supabase.from("master_cvs").select("text").eq("user_id", userId).maybeSingle().throwOnError(),
        ]) : [];
        const person = fitPerson(answers?.data?.eligibility, mainCv?.data?.text);
        type GateResult = { verdict: string; reasons: string[]; matched: number; total: number };
        const gateResults = new Map<string, GateResult>();
        const rows = toInsert.map((c) => {
          const posting = batch?.find(item => item.url === c.job_url);
          const gate = runFitGate({ jobText: posting?.description ?? "", ats: c.ats, existingApps: [], person });
          gateResults.set(c.job_url_norm, gate);
          const status =
            gate.verdict === "skip"
              ? "cancelled"
              : gate.verdict === "stretch"
              ? "needs_review"
              : "queued";
          return {
            user_id: userId,
            job_url: c.job_url,
            job_url_norm: c.job_url_norm,
            ats: atsForQueue(c.ats as Ats),
            mode,
            status: posting && status === "queued" ? "needs_review" : status,
            ...(posting ? { company: posting.company, role: posting.title } : {}),
          };
        });
        const { data, error: insErr } = await supabase.from("apply_jobs").insert(rows).select();
        if (insErr) {
          // A concurrent paste can still race the unique index.
          if (insErr.code === "23505") {
            return NextResponse.json(
              { error: "Some of those are already queued — refresh and try again." },
              { status: 409 }
            );
          }
          console.error("agent jobs insert error:", insErr.message);
          return NextResponse.json({ error: "Failed to queue jobs" }, { status: 500 });
        }
        inserted = data ?? [];
        // Write a fit_gate event for every inserted job so the UI can show why a
        // job was skipped or held for review. Non-fatal if the events insert fails.
        // This one is the queue-time read (no posting text yet). The tailor below
        // writes a newer fit_gate once the posting has been read.
        if (Array.isArray(data) && data.length > 0) {
          const eventRows = (data as Array<{ id: string; job_url_norm: string }>).map((row) => {
            const gate = gateResults.get(row.job_url_norm) ?? { verdict: "strong", reasons: [], matched: 0, total: 0 };
            return {
              user_id: userId,
              job_id: row.id,
              level: "info",
              step: "fit_gate",
              message: gate.verdict + (gate.reasons.length > 0 ? `: ${gate.reasons[0]}` : ""),
              data: gate,
            };
          });
          const { error: evtErr } = await supabase.from("apply_events").insert(eventRows);
          if (evtErr) console.error("agent fit_gate events insert error:", evtErr.message);
        }
        // A tick on Jobs already confirms a stretch. Honesty checks still run.
        if (Array.isArray(inserted) && inserted.length > 0) {
          // One press, on a page that said so. Recorded now, so opening /agent by itself never sends anything.
          if (body.oneClick === true && (await readControls(supabase, userId)).oneClick)
            await supabase.from("apply_events").insert((inserted as QueueJob[]).map(job => ({
              user_id: userId, job_id: job.id, step: "one_click", message: "You pressed Apply" }))).throwOnError();
          await tailorNewJobs(supabase, userId, inserted as QueueJob[], batch ?? undefined, board);
        }
      }
    }

    return NextResponse.json({
      queued: inserted,
      queuedCount: inserted.length,
      duplicates,
      rejected,
    });
  } catch (err) {
    console.error("POST /api/agent/jobs error:", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}

// ─── GET /api/agent/jobs — the user's queue with each job's latest event ──────
export async function GET(request: NextRequest) {
  try {
    const caller = await signedIn();
    if (!caller) return unauthorized();
    const { supabase, userId } = caller;

    if (request.nextUrl.searchParams.has("example")) {
      return NextResponse.json({example: await readExample(supabase, userId)},
        {headers: {"Cache-Control": "private, no-store"}});
    }
    if (request.nextUrl.searchParams.has("feed")) {
      const {apply, skipped, closest, message, total} = await dailyFeed(caller, true);
      const preview = ({ url, title, company, location, posted_at, verdict, reason }: Feed["apply"][number]) =>
        ({ url, title, company, location, posted_at, verdict, reason });
      return NextResponse.json({ feed: apply.map(preview), total, skipped: skipped.map(preview), closest, message },
        { headers: { "Cache-Control": "private, no-store" } });
    }
    if (request.nextUrl.searchParams.has("rules")) {
      const [profile, settings, saved] = await Promise.all([
        supabase.from("cv_profiles").select("data").eq("user_id", userId).maybeSingle().throwOnError(),
        supabase.from("user_settings").select("eligibility").eq("user_id", userId).maybeSingle().throwOnError(),
        supabase.from("apply_events").select("data").eq("user_id", userId).eq("step", "approved_answer")
          .order("ts", { ascending: false }).limit(500).throwOnError(),
      ]);
      const manual = request.nextUrl.searchParams.get("manual");
      if (manual) {
        // ask_first on the list has already removed answered questions. Read the original for this job.
        const latest = (step:string) => supabase.from("apply_events").select("data")
          .eq("user_id",userId).eq("job_id",manual).eq("step",step).order("ts",{ascending:false})
          .limit(1).maybeSingle().throwOnError();
        const ukJob = async () => {
          const {data:own} = await supabase.from("apply_jobs").select("job_url").eq("user_id",userId).eq("id",manual).maybeSingle().throwOnError();
          if (!own?.job_url) return false;
          return !!(await supabase.from("public_job_feed").select("url").eq("url",own.job_url).limit(1).maybeSingle()).data;
        };
        const [asked,review,uk] = await Promise.all([latest("ask_first"),latest("form_review"),ukJob()]);
        const asks = savedAsks(asked.data?.data?.asks);
        const rows = manualAnswers(asks,review.data?.data?.decisions ?? [],savedAnswers(saved.data),
          normalizeProfile(profile.data?.data), normalizeEligibility(settings.data?.eligibility), uk);
        return NextResponse.json({known:!!asks.length,rows},{headers:{"Cache-Control":"private, no-store"}});
      }
      return NextResponse.json({ ...applyRules(normalizeProfile(profile.data?.data), normalizeEligibility(settings.data?.eligibility)),
        saved: Object.entries(savedAnswers(saved.data)).filter(([, value]) => value.trim()).map(([key, value]) => ({ key, value })) },
        { headers: { "Cache-Control": "private, no-store" } });
    }
    const timeline = request.nextUrl.searchParams.get("timeline");
    if (timeline) {
      const events = [];
      for (let offset = 0; ; offset += 200) {
        const { data } = await supabase.from("apply_events").select("ts,step,message")
          .eq("user_id", userId).eq("job_id", timeline).order("ts").order("id")
          .range(offset, offset + 199).throwOnError();
        events.push(...data);
        if (data.length < 200) break;
      }
      return NextResponse.json({ events }, { headers: { "Cache-Control": "private, no-store" } });
    }
    try {
      await releaseExpiredCvWaits(supabase, userId);
    } catch (err) {
      console.error("agent cv wait release error:", err instanceof Error ? err.message : "unknown");
    }

    const { data: jobs, error } = await supabase
      .from("apply_jobs")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) {
      if (error.code === "PGRST205" || error.code === "42P01") {
        return NextResponse.json({ jobs: [], needsMigration: true });
      }
      console.error("agent jobs list error:", error.message);
      return NextResponse.json({ error: "Failed to load jobs" }, { status: 500 });
    }

    // The newest event per job, attached for the "last event" column, plus the
    // newest "observed" event's data (the numbered field list the Fields drawer
    // renders — it travels in the event, no storage round-trip needed).
    const { data: events } = await supabase
      .from("apply_events")
      .select("job_id, ts, level, step, message, data")
      .eq("user_id", userId)
      .order("ts", { ascending: false })
      .limit(1000);
    // Busy queues can push a recent manual send or hand reservation outside the timeline window.
    if (events?.length === 1000 && jobs?.length) {
      const {data} = await supabase.from("apply_events").select("job_id, ts, level, step, message, data")
        .eq("user_id",userId).in("job_id",jobs.map(job=>job.id)).in("step",["sent_by_user","one_click_off"])
        .order("ts",{ascending:false}).limit(1000).throwOnError();
      events.push(...data);
    }
    const results = new Map<string,unknown>();
    const pressed = new Map<string, string>();
    const reported = new Map<string, string>();
    const lastEvent = new Map<string, unknown>();
    const observer = new Map<string, unknown>();
    const fitGate = new Map<string, unknown>();
    const cvHold = new Map<string, unknown>();
    const tailoredCv = new Map<string, unknown>();
    const accepted = new Map<string, boolean>();
    const runStep = new Map<string, string>();
    const manual = new Set<string>();
    const byHand = new Map<string, NonNullable<typeof events>[number]>();
    for (const e of events ?? []) {
      const jid = e.job_id as string;
      if (isRunStep(e.step) && !runStep.has(jid)) runStep.set(jid, e.step);
      if (e.step === "one_click_off" && e.data?.byHand) manual.add(jid);
      if (e.step === "sent_by_user" && !byHand.has(jid)) byHand.set(jid, e);
      // Ticked after this CV was made: the same rule as when a form is filled.
      if (["tailored_cv", "honesty_hold", "cv_accepted"].includes(e.step) && !accepted.has(jid)) accepted.set(jid, e.step === "cv_accepted");
      if(e.step==="extension" && !results.has(jid)) { results.set(jid,e.data); reported.set(jid, e.ts); }
      // Newest first. A cleared press stays cleared until the user presses again.
      if ((e.step === "one_click" || e.step === "one_click_off") && !pressed.has(jid)) pressed.set(jid, e.step === "one_click" ? e.ts : "");
      if (!lastEvent.has(jid)) {
        // The "last event" column shouldn't carry the big observer payload.
        lastEvent.set(jid, { ts: e.ts, level: e.level, step: e.step, message: e.message });
      }
      if (e.step === "observed" && !observer.has(jid) && e.data) observer.set(jid, e.data);
      if (e.step === "fit_gate" && !fitGate.has(jid) && e.data) fitGate.set(jid, e.data);
      if ((e.step === "honesty_hold" || e.step === "cv_wait") && !cvHold.has(jid) && e.data) {
        const data = e.data as { flaggedLines?: unknown; waitUntil?: unknown };
        cvHold.set(jid, {
          kind: e.step === "honesty_hold" ? "needs_check" : "waiting",
          message: e.message,
          flaggedLines: Array.isArray(data.flaggedLines) ? data.flaggedLines.filter((line): line is string => typeof line === "string") : [],
          waitUntil: typeof data.waitUntil === "string" ? data.waitUntil : null,
        });
      }
      if (e.step === "tailored_cv" && !tailoredCv.has(jid) && e.data) {
        const data = e.data as { cvFileName?: unknown; letterFileName?: unknown; source?: unknown; cvPath?: unknown; letterPath?: unknown; whole?: unknown; flaggedLines?: unknown };
        tailoredCv.set(jid, {
          cvFileName: typeof data.cvFileName === "string" ? data.cvFileName : null,
          letterFileName: typeof data.letterFileName === "string" ? data.letterFileName : null,
          source: data.source === "pipeline" || data.source === "smart" || data.source === "own" ? data.source : null,
          stored: typeof data.cvPath === "string" && data.cvPath.length > 0 && data.whole === true,
          old: typeof data.cvPath === "string" && data.cvPath.length > 0 && data.whole !== true,
          unchecked: Array.isArray(data.flaggedLines) && data.flaggedLines.length > 0 && !accepted.get(jid),
        });
      }
    }

    // A short-lived signed URL for each job's screenshot (read as the owner
    // under the bucket's SELECT policy). Missing bucket / column → no thumbnail.
    const screenshotUrl = new Map<string, string>();
    const paths = (jobs ?? [])
      .map((j) => (typeof j.screenshot_path === "string" ? j.screenshot_path : ""))
      .filter(Boolean);
    if (paths.length > 0) {
      const { data: signed } = await supabase.storage
        .from("agent-artifacts")
        .createSignedUrls(paths, 3600);
      for (const s of signed ?? []) {
        if (s.signedUrl && s.path) screenshotUrl.set(s.path, s.signedUrl);
      }
    }

    // Applied to, withdrawn, rejected or closed in the tracker: such a job asks for nothing any more. Nothing is deleted.
    const unsent = (jobs ?? []).filter(j => j.status !== "submitted");
    // One that went out without a confirmation has its day in the tracker too.
    const unproven = (jobs ?? []).filter(j => j.status !== "submitted" || !j.confirmation_url);
    const [tracked, flagged] = await Promise.all([trackerRows(supabase, userId, unproven).catch(err => {
      console.error("agent tracker lookup error:", err instanceof Error ? err.message : "unknown");
      return [];
    }), readApplicationFlags(supabase, userId)]);
    const finished = new Map(unsent.map(j => [j.id as string, trackedAs(j, tracked)]));
    const flaggedApplications = flagged.filter(row => !unsent.some(job =>
      job.status !== "cancelled" && !finished.get(job.id) && (fitGate.get(job.id) as {verdict?:string} | undefined)?.verdict !== "skip" && flagsForJob(job, [row])
    )).map(({id,company_name,role,notes}) => ({
      id, company_name, role, applicationFlags: readFlags(notes),
    }));
    // Every job that Today or Apply still offers.
    const waiting = unsent.filter(j => j.company && j.status !== "cancelled" && !finished.get(j.id));
    const warnings = new Map<string, ReturnType<typeof previousApplication>>();
    if (waiting.length) {
      const [history, choices] = await Promise.all([
        recentApplications(supabase, userId, 90),
        supabase.from("apply_events").select("job_id,data").eq("user_id", userId).eq("step", "apply_anyway")
          .in("job_id", waiting.map(j => j.id)).order("ts", {ascending:false}).throwOnError(),
      ]);
      for (const job of waiting) {
        const prior = previousApplication(job, history);
        if (prior && choices.data.find(e => e.job_id === job.id)?.data?.applicationId !== prior.applicationId)
          warnings.set(job.id, prior);
      }
    }
    // Never in the way: without it, the open form asks the same questions.
    const first = await questionsFirst().catch(() => new Map<string, never>());
    async function questionsFirst() {
      const open = (jobs ?? []).filter(j => j.status === "queued" && tailoredCv.has(j.id)).slice(0, 20);
      const rows = (step: string) => supabase.from("apply_events").select("job_id,data").eq("user_id", userId).eq("step", step)
        .in("job_id", open.map(j => j.id)).order("ts", { ascending: false }).limit(100).throwOnError();
      if (!open.length) return new Map<string, never>();
      const asked = (await rows("ask_first")).data;
      if (!asked.length) return new Map<string, never>();
      const [decided, saved, profile, settings, uk] = await Promise.all([
        rows("form_review"),
        supabase.from("apply_events").select("data").eq("user_id", userId).eq("step", "approved_answer")
          .order("ts", { ascending: false }).limit(500).throwOnError(),
        supabase.from("cv_profiles").select("data").eq("user_id", userId).maybeSingle().throwOnError(),
        supabase.from("user_settings").select("eligibility").eq("user_id", userId).maybeSingle().throwOnError(),
        supabase.from("public_job_feed").select("url").in("url", open.map(j => j.job_url)).throwOnError(),
      ]);
      return askBeforeApply(open, asked, decided.data, { profile: formPerson(normalizeProfile(profile.data?.data)),
        answers: savedAnswers(saved.data), facts: normalizeEligibility(settings.data?.eligibility) }, new Set(uk.data.map(row => row.url)));
    }
    const policy = await readControls(supabase, userId);
    const withEvents = (jobs ?? []).map((j) => ({
      applicationFlags: flagsForJob(j, flagged),
      ...j,
      by_hand: manual.has(j.id),
      undo_until: undoUntil(j, byHand.get(j.id)),
      appliedBefore: warnings.get(j.id),
      finished: finished.get(j.id) ?? null,
      stopped: stoppedRun(j, runStep.get(j.id)),
      sent_on: sentOn(j, tracked) ?? (j.status === "submitted" && byHand.has(j.id) ? shortDay(byHand.get(j.id)!.ts) : null),
      extension: j.status === "queued" ? null : results.get(j.id) ?? null,
      last_event: lastEvent.get(j.id as string) ?? null,
      ask_first: first.get(j.id as string) ?? null,
      one_click_at: pressed.get(j.id as string) || null,
      one_click_stop: policy.oneClick && j.status === "dry_run_done"
        ? oneClickStops((results.get(j.id as string) as ApplyStatus | undefined)?.review, policy)[0] ?? null : null,
      // Only for a form that we saw go out: "It was sent" says nothing about when.
      took: j.status === "submitted" && (results.get(j.id as string) as ApplyStatus | undefined)?.status === "submitted" ? tookText(pressed.get(j.id as string), reported.get(j.id as string)) : null,
      observer: observer.get(j.id as string) ?? null,
      fit_gate: fitGate.get(j.id as string) ?? null,
      cv_hold: j.status === "needs_review" ? cvHold.get(j.id as string) ?? null : null,
      tailored_cv: tailoredCv.get(j.id as string) ?? null,
      screenshot_url:
        typeof j.screenshot_path === "string" && j.screenshot_path
          ? screenshotUrl.get(j.screenshot_path) ?? null
          : null,
    }));
    async function savedCv() {
      if (withEvents.some(job => job.status !== "submitted")) return null;
      const {count, error} = await supabase.from("master_cvs").select("user_id", {count:"exact", head:true})
        .eq("user_id", userId).neq("text", "");
      return error || count == null ? null : count > 0;
    }
    async function hasHistory() {
      if (withEvents.length) return true;
      const {data} = await supabase.from("applications").select("id").eq("user_id",userId).limit(1);
      return !!data?.length;
    }
    const visible = request.nextUrl.searchParams.has("today")
      ? withEvents.filter(j=>!j.finished && !["submitted","cancelled"].includes(j.status)) : [];
    const [hasCv, controls, outcomes, history, facts] = await Promise.all([
      savedCv().catch(() => null), policy, readOutcomes(supabase, userId).catch(() => null), hasHistory(),
      visibleFacts(supabase,visible.map(j=>j.job_url)).catch(()=>null),
    ]);
    for (const job of visible) Object.assign(job,facts?.get(job.job_url));
    return NextResponse.json({ jobs: withEvents, hasCv, returning: history || controls.hasCheckedJob, controls, outcomes, flaggedApplications }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("GET /api/agent/jobs error:", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}

// ─── PATCH /api/agent/jobs — cancel, retry, or switch a job's mode ────────────
export async function PATCH(req: NextRequest) {
  try {
    const caller = await signedIn();
    if (!caller) return unauthorized();
    const { supabase, userId } = caller;

    const body = await readJsonBody(req);
    if (!body) return invalidBody();
    const id = typeof body.id === "string" ? body.id : "";
    const action = typeof body.action === "string" ? body.action : "";
    if (action === "controls") {
      const preferences = updateControls({}, body);
      if (!preferences) return invalidBody();
      await patchPreferences(supabase, userId, preferences);
      return NextResponse.json({ ok: true });
    }
    if (action === "forget_answer") {
      // The newest saved answer wins, so an empty one means "ask me again".
      const key = typeof body.key === "string" ? body.key.slice(0, 500) : "";
      const { data: any } = await supabase.from("apply_events").select("job_id").eq("user_id", userId).eq("step", "approved_answer")
        .eq("data->>key", key).order("ts", { ascending: false }).limit(1).maybeSingle().throwOnError();
      if (!any) return NextResponse.json({ error: "That answer is not saved." }, { status: 404 });
      await supabase.from("apply_events").insert({ user_id: userId, job_id: any.job_id, step: "approved_answer",
        message: "Answer removed. We will ask again.", data: { key, value: "" } }).throwOnError();
      return NextResponse.json({ ok: true });
    }
    if (!id) return NextResponse.json({ error: "Missing job id" }, { status: 400 });
    if (action === "remake") {
      const { data: job } = await supabase.from("apply_jobs").select("id, job_url, ats, status, company, role, confirmation_url")
        .eq("user_id", userId).eq("id", id).in("status", ["needs_review", "queued", "needs_human", "dry_run_done"]).maybeSingle().throwOnError();
      const { data: last } = await supabase.from("apply_events").select("step,data").eq("user_id", userId).eq("job_id", id)
        .in("step", ["extension", "submit_unconfirmed", "captcha_after_submit"]).order("ts", { ascending: false }).limit(1).maybeSingle().throwOnError();
      if (!job || job.confirmation_url || (job.status === "needs_human" && needsCheck(last?.step, last?.data?.status)))
        return NextResponse.json({ error: "This job cannot get a new CV now." }, { status: 409 });
      const burst = await checkBurstLimit(userId, "agent-remake", { limit: 10, windowSeconds: 600 });
      if (!burst.ok) return NextResponse.json({ error: "Too many new CVs in a row. Try again in a few minutes." }, { status: 429 });
      await clearPress(supabase, userId, id);
      await remakeCv(supabase, userId, job as QueueJob);
      return NextResponse.json({ ok: true });
    }
    if (action === "apply_anyway") {
      const {data: job} = await supabase.from("apply_jobs").select("id,company,application_id")
        .eq("user_id", userId).eq("id", id).in("status", ["queued","needs_review","needs_human","dry_run_done"])
        .maybeSingle().throwOnError();
      const prior = job && previousApplication(job, await recentApplications(supabase, userId, 90));
      if (!prior || prior.applicationId !== body.applicationId)
        return NextResponse.json({error:"Your applications changed. Refresh the page."}, {status:409});
      await supabase.from("apply_events").insert({user_id:userId, job_id:id, step:"apply_anyway",
        message:"You chose to apply again", data:{applicationId:prior.applicationId}}).throwOnError();
      return NextResponse.json({ok:true});
    }
    if (["cancel", "retry", "confirm"].includes(action)) await clearPress(supabase, userId, id);
    let retryStatus: string | undefined;
    let stale: { claimed_at: string | null; heartbeat_at: string | null; stopped: ReturnType<typeof stoppedRun> } | undefined;
    let patch: Record<string, unknown>;
    if (action === "cancel") {
      patch = { status: "cancelled" };
    } else if (action === "retry") {
      // A job held for a CV check, a stretch tap, or tomorrow's free CVs is not
      // put back on the queue by a plain retry — that would send the master CV.
      const { data: held } = await supabase
        .from("apply_jobs")
        .select("id, job_url, ats, status, company, role, claimed_at, heartbeat_at, confirmation_url")
        .eq("id", id)
        .eq("user_id", userId)
        .maybeSingle();
      // Nothing was sent by a run that only filled the form, so there is no email to check first.
      const stopped = held && await readStoppedRun(supabase, userId, held);
      const decision = held && (stopped ? stopped === "filling" || body.checked === true ? "retry" : "check" : claimRetry(held, body.checked === true));
      if (!held || held.confirmation_url || decision === "live" ||
          (!decision && !["failed","needs_human","needs_review","cancelled","dry_run_done"].includes(held.status)))
        return NextResponse.json({ error: "Cannot retry this job." }, { status: 409 });
      if (decision === "check")
        return NextResponse.json({ error: "Check your email before retrying" }, { status: 409 });
      if (decision === "retry") stale = { ...held, stopped };
      retryStatus = held.status;
      const { data: prior } = await supabase.from("apply_events").select("step,data")
        .eq("user_id", userId).eq("job_id", id)
        .in("step", ["extension", "submit_unconfirmed", "captcha_after_submit"])
        .order("ts", { ascending: false }).limit(1).maybeSingle().throwOnError();
      if (prior?.data?.status === "submitted") return invalidBody();
      if (!stale && needsCheck(prior?.step, prior?.data?.status)) {
        if (body.checked !== true)
          return NextResponse.json({ error: "Check your email before retrying" }, { status: 409 });
        await supabase.from("apply_events").insert({ user_id: userId, job_id: id,
          step: "retry_checked", message: "Email checked before retry" }).throwOnError();
      }
      const { data: ev } = await supabase
        .from("apply_events")
        .select("step, data")
        .eq("job_id", id)
        .eq("user_id", userId)
        .in("step", ["honesty_hold", "cv_wait", "cv_accepted", "tailored_cv", "fit_gate"])
        .order("ts", { ascending: false })
        .limit(40);
      const kind = holdKind(ev ?? []);
      if (held.status === "needs_review") {
        // AA-3 already holds every new stretch. A retry must not silently override this hold.
        if (kind === "stretch" && (await readOutcomes(supabase, userId)).holdStretch)
          return NextResponse.json({ error: "Review this stretch job and confirm it explicitly." }, { status: 409 });
        if (kind === "waiting" || kind === "stretch" || kind === "needs_check") {
          try {
            // Trying again never accepts a CV that is waiting for a check. It writes a new one.
            if (kind === "needs_check") await remakeCv(supabase, userId, held as QueueJob);
            else await confirmHeldJob(supabase, userId, held as QueueJob);
          } catch (err) {
            console.error("agent jobs retry error:", err instanceof Error ? err.message : "unknown");
            return NextResponse.json({ error: "Failed to update job" }, { status: 500 });
          }
          const { data: updated } = await supabase.from("apply_jobs").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
          return NextResponse.json({ job: updated ?? held });
        }
      }
      // Nothing to put back: a run that was cut off, or a file that was never saved. Write the CV now.
      const made = (ev ?? []).find(e => e.step === "tailored_cv")?.data as { cvPath?: string; whole?: boolean } | undefined;
      if (kind === "none" && !stale && !(made?.cvPath && made.whole)) {
        await remakeCv(supabase, userId, held as QueueJob);
        const { data: updated } = await supabase.from("apply_jobs").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
        return NextResponse.json({ job: updated ?? held });
      }
      // Back to the queue; keep the attempt count, clear the last run's marks.
      // A job cancelled while its CV waited for a check goes back to that check, not past it.
      patch = { status: kind === "needs_check" || kind === "stretch" || kind === "waiting" ? "needs_review" : "queued", last_error: null, claimed_by: null, claimed_at: null, heartbeat_at: null };
    } else if (action === "set_mode") {
      const mode: QueueMode = body.mode === "submit" ? "submit" : "dry_run";
      patch = { mode };
    } else if (action === "confirm") {
      const { data: held, error: heldErr } = await supabase
        .from("apply_jobs")
        .select("id, job_url, ats, status, company, role")
        .eq("id", id)
        .eq("user_id", userId)
        .maybeSingle();
      if (heldErr) {
        console.error("agent jobs confirm read error:", heldErr.message);
        return NextResponse.json({ error: "Failed to update job" }, { status: 500 });
      }
      if (!held) return NextResponse.json({ error: "Job not found" }, { status: 404 });
      if (held.status !== "needs_review") {
        return NextResponse.json({ error: "That job is not waiting for you." }, { status: 409 });
      }
      try {
        const right = Array.isArray(body.right) ? body.right.filter((line): line is string => typeof line === "string") : [];
        const missing = await confirmHeldJob(supabase, userId, held as QueueJob, right);
        if (missing) return NextResponse.json({ error: missing }, { status: 409 });
      } catch (err) {
        console.error("agent jobs confirm error:", err instanceof Error ? err.message : "unknown");
        return NextResponse.json({ error: "Failed to update job" }, { status: 500 });
      }
      const { data: updated } = await supabase.from("apply_jobs").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
      return NextResponse.json({ job: updated ?? held });
    } else {
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }

    const update = supabase
      .from("apply_jobs")
      .update(patch)
      .eq("id", id)
      .eq("user_id", userId);
    if (retryStatus) update.eq("status", retryStatus);
    if (stale) {
      // Compare both timestamps atomically with the status. Never clear a refreshed lease.
      for (const column of ["claimed_at", "heartbeat_at"] as const) {
        const value = stale[column];
        if (value === null) update.is(column, null);
        else update.eq(column, value);
      }
      update.is("confirmation_url", null);
    } else {
      update.not("status", "in", "(submitted,processing,claimed)");
    }
    const { data, error } = await update.select().maybeSingle();
    if (error) {
      console.error("agent jobs patch error:", error.message);
      return NextResponse.json({ error: "Failed to update job" }, { status: 500 });
    }
    if (stale) {
      if (!data) return NextResponse.json({ error: "Job activity changed. Refresh the queue." }, { status: 409 });
      await supabase.from("apply_events").insert({ user_id: userId, job_id: id, ...(stale.stopped === "filling"
        ? { step: "run_stopped", message: "Chrome stopped before this form was ready. We sent nothing." }
        : { step: "retry_checked", message: "Email checked before retrying an inactive job" }) }).throwOnError();
    }
    if (!data) return NextResponse.json({ error: "Job not found" }, { status: 404 });
    return NextResponse.json({ job: data });
  } catch (err) {
    console.error("PATCH /api/agent/jobs error:", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}

// ─── DELETE /api/agent/jobs?id=… — remove a job from the queue ────────────────
export async function DELETE(req: NextRequest) {
  try {
    const caller = await signedIn();
    if (!caller) return unauthorized();
    const { supabase, userId } = caller;
    const id = new URL(req.url).searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Missing job id" }, { status: 400 });
    const { error } = await supabase.from("apply_jobs").delete().eq("id", id).eq("user_id", userId);
    if (error) {
      console.error("agent jobs delete error:", error.message);
      return NextResponse.json({ error: "Failed to delete job" }, { status: 500 });
    }
    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    console.error("DELETE /api/agent/jobs error:", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
