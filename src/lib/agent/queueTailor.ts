// Attach a tailored CV and cover letter to one auto-apply job (AA-4).
//
// Storage uses the existing private application-cvs bucket
// (<user id>/<job id>/<file name>). The timeline (apply_events.data) records
// the paths, the writer (pipeline or Smart Match) and any lines the honesty
// gate flagged. No new table and no new column.
//
// The daily counter is the same one /app uses. Smart Match spends a daily
// slot and no Claude credit. The paid pipeline spends both, through
// resolveLlmRoute. When the daily cap is already used, the job waits.

import { tailorSectionsForAgent } from "@/app/api/tailor/route";
import { checkBurstLimit } from "@/lib/apiRateLimit";
import { normalizeClaims, type ClaimsRegistry } from "@/lib/claims";
import { fetchPage, FetchPageError, UnsafeUrlError } from "@/lib/fetchPage";
import { FORMAT_STYLES } from "@/lib/formatStyles";
import { normalizeFormatStyle } from "@/lib/formatStyles/ids";
import { isImportFetchHost } from "@/lib/importJob/parse";
import { readJobFromAnyUrl, type PageFetcher } from "@/lib/importJob/readJob";
import type { JobFetcher } from "@/lib/importJob/fetchJob";
import type { Posting } from "./feed";
import { runFitGate } from "@/lib/fitGate";
import { normalizeEligibility } from "@/lib/knockouts";
import { CLAUDE_LIFETIME_LIMIT, DAILY_TAILOR_LIMIT } from "@/lib/limits";
import { loadOwnOpenRouterKey, resolveLlmRoute, sessionIsAdmin, WINDOW_MS } from "@/lib/llmRouting";
import { normalizePreferences } from "@/lib/preferences";
import { normalizeProfile } from "@/lib/profile";
import type { RetiredClaim } from "@/lib/retiredClaims";
import { SENT_CV_BUCKET } from "@/lib/sentCv";
import type { Project } from "@/lib/smartMatch";
import {
  chooseTailorPath,
  holdKind,
  NEEDS_YOUR_CHECK,
  preparePerJobCv,
  WAITING_FOR_FREE_CVS,
  type PerJobCvResult,
  type TailorBudget,
} from "./perJobCv.ts";

type Supabase = Parameters<typeof resolveLlmRoute>[0];

export type QueueJob = {
  id: string;
  job_url: string;
  ats: string;
  status: string;
  company?: string | null;
  role?: string | null;
};

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
const READ_LIMIT = { limit: 100, windowSeconds: 3600 };

const boardFetcher: JobFetcher = async (url, { maxBytes }) => {
  try {
    const page = await fetchPage(url, { timeoutMs: 10_000, maxBytes, allowHost: isImportFetchHost });
    return { status: page.status, body: page.body, url: page.url };
  } catch (e) {
    if (e instanceof UnsafeUrlError || e instanceof FetchPageError) return null;
    throw e;
  }
};

const pageFetcher: PageFetcher = async (url, { maxBytes }) => {
  try {
    const page = await fetchPage(url, { timeoutMs: 12_000, maxBytes });
    return { status: page.status, body: page.body, url: page.url, contentType: page.contentType };
  } catch (e) {
    if (e instanceof UnsafeUrlError || e instanceof FetchPageError) return null;
    throw e;
  }
};

type TailorContext = {
  masterCv: string;
  candidateName: string;
  projects: Project[];
  claims: ClaimsRegistry | null;
  retiredClaims: RetiredClaim[];
  eligibility: ReturnType<typeof normalizeEligibility>;
  preferences: ReturnType<typeof normalizePreferences>;
  profile: ReturnType<typeof normalizeProfile> | null;
  budget: TailorBudget;
  resetAt: string | null;
  existingApps: Array<{ company: string; date_applied: string }>;
};

function budgetFromProfile(row: {
  tailor_count?: unknown;
  tailor_count_reset_at?: unknown;
  claude_tailors_used?: unknown;
  is_unlimited?: unknown;
} | null, hasOwnKey: boolean): { budget: TailorBudget; resetAt: string | null } {
  const unlimited = row?.is_unlimited === true;
  const resetAt = typeof row?.tailor_count_reset_at === "string" ? row.tailor_count_reset_at : null;
  const windowExpired = resetAt === null || new Date(resetAt).getTime() <= Date.now();
  const rawDaily = typeof row?.tailor_count === "number" ? row.tailor_count : 0;
  const rawClaude = typeof row?.claude_tailors_used === "number" ? row.claude_tailors_used : 0;
  const aiCredit = unlimited || rawClaude < CLAUDE_LIFETIME_LIMIT;
  return {
    resetAt: windowExpired ? null : resetAt,
    budget: {
      dailyUsed: windowExpired ? 0 : rawDaily,
      dailyLimit: DAILY_TAILOR_LIMIT,
      aiCredit,
      hasOwnKey,
      unlimited,
    },
  };
}

export async function freeFeedSlots(supabase: Supabase, userId: string) {
  const [master, profile] = await Promise.all([
    supabase.from("master_cvs").select("text").eq("user_id", userId).maybeSingle().throwOnError(),
    supabase.from("profiles").select("tailor_count,tailor_count_reset_at").eq("id", userId).maybeSingle().throwOnError(),
  ]);
  if (!master.data?.text?.trim() || !profile.data) return 0;
  const { budget } = budgetFromProfile(profile.data, false);
  return Math.max(0, budget.dailyLimit - budget.dailyUsed);
}

function nameFrom(profileName: string, masterCv: string): string {
  if (profileName.trim()) return profileName.trim().slice(0, 80);
  const line = masterCv.split("\n").map((l) => l.trim()).find((l) => l && !/^[A-Z\s]{4,}$/.test(l));
  return (line ?? "Candidate").slice(0, 80);
}

async function loadContext(supabase: Supabase, userId: string, freeOnly = false): Promise<TailorContext> {
  const admin = !freeOnly && await sessionIsAdmin(supabase);
  const [cvRes, profileRes, settingsRes, appsRes, profRes, ownKey] = await Promise.all([
    supabase.from("master_cvs").select("text").eq("user_id", userId).maybeSingle(),
    supabase.from("cv_profiles").select("data").eq("user_id", userId).maybeSingle(),
    supabase.from("user_settings").select("eligibility, claims, preferences").eq("user_id", userId).maybeSingle(),
    supabase.from("applications").select("company_name, date_applied").eq("user_id", userId).limit(500),
    supabase.from("profiles").select("tailor_count, tailor_count_reset_at, claude_tailors_used, is_unlimited").eq("id", userId).maybeSingle(),
    admin
      ? loadOwnOpenRouterKey(supabase, userId)
      : Promise.resolve({ key: null as string | null, geminiOnly: false, error: null as "lookup" | "decrypt" | null }),
  ]);

  const masterCv = typeof cvRes.data?.text === "string" ? cvRes.data.text : "";
  const profile = profileRes.data?.data ? normalizeProfile(profileRes.data.data) : null;
  const settings = (settingsRes.data ?? {}) as { eligibility?: unknown; claims?: unknown; preferences?: unknown };
  const preferences = normalizePreferences(settings.preferences);
  const claims = normalizeClaims(settings.claims);
  const since = Date.now() - NINETY_DAYS_MS;
  const existingApps = (appsRes.data ?? [])
    .map((row) => ({
      company: typeof row.company_name === "string" ? row.company_name : "",
      date_applied: typeof row.date_applied === "string" ? row.date_applied : "",
    }))
    .filter((row) => row.company && row.date_applied && new Date(row.date_applied).getTime() >= since);

  const { budget, resetAt } = budgetFromProfile(profRes.data, admin && !!ownKey.key);
  const projects: Project[] = (profile?.projects ?? []).map((project) => ({
    name: project.name,
    tech: project.tech.split(/[,|]/).map((item) => item.trim()).filter(Boolean),
    originalBullets: project.originalBullets,
  }));

  return {
    masterCv,
    candidateName: nameFrom(profile?.name ?? "", masterCv),
    projects,
    claims,
    retiredClaims: preferences.retiredClaims,
    eligibility: normalizeEligibility(settings.eligibility),
    preferences,
    profile,
    budget: freeOnly ? { ...budget, aiCredit: false, hasOwnKey: false, unlimited: false } : budget,
    resetAt,
    existingApps,
  };
}

async function logEvent(
  supabase: Supabase,
  userId: string,
  jobId: string,
  level: "info" | "warn",
  step: string,
  message: string,
  data: Record<string, unknown>,
) {
  const { error } = await supabase.from("apply_events").insert({
    user_id: userId,
    job_id: jobId,
    level,
    step,
    message,
    data,
  });
  if (error) console.error("agent tailor event error:", error.message);
}

async function setJob(
  supabase: Supabase,
  userId: string,
  jobId: string,
  patch: Record<string, unknown>,
) {
  const { error } = await supabase.from("apply_jobs").update(patch).eq("id", jobId).eq("user_id", userId);
  if (error) console.error("agent tailor status error:", error.message);
}

async function readPosting(userId: string, url: string): Promise<{ company: string; role: string; text: string } | null> {
  const burst = await checkBurstLimit(userId, "jd-from-url", READ_LIMIT);
  if (!burst.ok) return null;
  const read = await readJobFromAnyUrl(url, { board: boardFetcher, page: pageFetcher });
  if (!read.ok) return null;
  const text = read.job.description.trim();
  if (!text) return null;
  return {
    company: read.job.company.trim(),
    role: read.job.title.trim(),
    text,
  };
}

function waitResult(): PerJobCvResult {
  return {
    outcome: "wait",
    message: WAITING_FOR_FREE_CVS,
    source: null,
    flaggedLines: [],
    sections: null,
    files: null,
  };
}

async function incrementDaily(supabase: Supabase, userId: string): Promise<{ ok: true; resetAt: string | null } | { ok: false; reason: string; resetAt: string | null }> {
  const { data, error } = await supabase.rpc("check_and_increment_tailor_count", {
    uid: userId,
    daily_limit: DAILY_TAILOR_LIMIT,
    window_seconds: Math.floor(WINDOW_MS / 1000),
  });
  if (error || !data) return { ok: false, reason: "unavailable", resetAt: null };
  const resetAt = typeof data.reset_at === "string" ? data.reset_at : null;
  if (!data.allowed) return { ok: false, reason: typeof data.reason === "string" ? data.reason : "refused", resetAt };
  return { ok: true, resetAt };
}

async function storePdfs(
  supabase: Supabase,
  userId: string,
  jobId: string,
  files: NonNullable<PerJobCvResult["files"]>,
): Promise<{ cvPath: string | null; letterPath: string | null }> {
  const storage = supabase.storage.from(SENT_CV_BUCKET);
  const folder = `${userId}/${jobId}`;
  const { data: existing } = await storage.list(folder, { limit: 100 });
  const stale = (existing ?? []).filter((file) => file.name && file.id).map((file) => `${folder}/${file.name}`);
  if (stale.length > 0) await storage.remove(stale);

  async function put(name: string, bytes: Uint8Array): Promise<string | null> {
    const path = `${folder}/${name}`;
    const { error } = await storage.upload(path, bytes, { contentType: "application/pdf", upsert: false });
    if (error) {
      console.error("agent tailor upload error:", error.message);
      return null;
    }
    return path;
  }
  const [cvPath, letterPath] = await Promise.all([
    put(files.cvName, files.cvPdf),
    put(files.letterName, files.letterPdf),
  ]);
  return { cvPath, letterPath };
}

async function writeOutcome(
  supabase: Supabase,
  userId: string,
  job: QueueJob,
  company: string,
  role: string,
  result: PerJobCvResult,
  waitUntil: string | null,
) {
  const names: Record<string, unknown> = {};
  if (company) names.company = company;
  if (role) names.role = role;

  if (result.outcome === "wait") {
    await setJob(supabase, userId, job.id, { status: "needs_review", ...names });
    await logEvent(supabase, userId, job.id, "warn", "cv_wait", WAITING_FOR_FREE_CVS, {
      waitUntil,
      reason: "daily_limit",
    });
    return;
  }

  const stored = await storePdfs(supabase, userId, job.id, result.files);
  const record = {
    source: result.source,
    flaggedLines: result.flaggedLines,
    cvFileName: result.files.cvName,
    letterFileName: result.files.letterName,
    cvPath: stored.cvPath,
    letterPath: stored.letterPath,
    company,
    role,
  };
  await logEvent(supabase, userId, job.id, "info", "tailored_cv", "Tailored CV attached", record);

  if (result.outcome === "needs_check") {
    await setJob(supabase, userId, job.id, { status: "needs_review", ...names });
    await logEvent(supabase, userId, job.id, "warn", "honesty_hold", NEEDS_YOUR_CHECK, record);
    return;
  }
  await setJob(supabase, userId, job.id, { status: "queued", ...names });
}

async function produce(
  supabase: Supabase,
  userId: string,
  ctx: TailorContext,
  posting: { company: string; role: string; text: string },
): Promise<{ result: PerJobCvResult; waitUntil: string | null }> {
  const path = chooseTailorPath(ctx.budget);
  if (path === "wait") return { result: waitResult(), waitUntil: ctx.resetAt };

  const input = {
    masterCv: ctx.masterCv,
    jdText: posting.text,
    company: posting.company || "Company",
    role: posting.role || "Role",
    candidateName: ctx.candidateName,
    projects: ctx.projects,
    retiredClaims: ctx.retiredClaims,
    claims: ctx.claims,
  };

  if (path === "smart") {
    const slot = await incrementDaily(supabase, userId);
    if (!slot.ok) return { result: waitResult(), waitUntil: slot.resetAt ?? ctx.resetAt };
    try {
      const result = await preparePerJobCv({ ...input, budget: { ...ctx.budget, dailyUsed: 0, aiCredit: false, hasOwnKey: false, unlimited: false } });
      return { result, waitUntil: slot.resetAt };
    } catch (err) {
      await supabase.rpc("refund_tailor_count", { uid: userId });
      throw err;
    }
  }

  const route = await resolveLlmRoute(supabase, userId);
  if (!route.ok) {
    if (route.body.errorType === "user_limit") {
      return { result: waitResult(), waitUntil: typeof route.body.resetAt === "string" ? route.body.resetAt : ctx.resetAt };
    }
    // Claude credits are gone and there is no own key. The daily slot was
    // already taken by the router, so Smart Match spends no second one.
    if (route.body.errorType === "needs_keys" || route.body.errorType === "needs_openrouter_key" || route.body.errorType === "smart_match") {
      const result = await preparePerJobCv({
        ...input,
        budget: { ...ctx.budget, dailyUsed: 0, aiCredit: false, hasOwnKey: false, unlimited: false },
      });
      return { result, waitUntil: ctx.resetAt };
    }
    throw new Error(typeof route.body.error === "string" ? route.body.error : "Could not start tailoring");
  }

  const style = FORMAT_STYLES[route.reason === "unlimited" ? normalizeFormatStyle(ctx.preferences.formatStyle) : "ukji"];
  let result: PerJobCvResult;
  try {
    result = await preparePerJobCv({
    ...input,
    budget: { ...ctx.budget, dailyUsed: 0, aiCredit: true },
    runPipeline: () => tailorSectionsForAgent({
      provider: route.provider,
      apiKeyOverride: route.apiKeyOverride,
      startedAt: Date.now(),
      jd: posting.text,
      cv: ctx.masterCv,
      projectNames: ctx.projects.map((project) => project.name).filter(Boolean),
      omitRightToWork: !ctx.preferences.includeRightToWorkOnCv,
      savedLinks: ctx.preferences.projectLinks,
      cvLength: ctx.preferences.cvLength,
      retiredClaims: ctx.retiredClaims,
      projectCards: ctx.preferences.projectCards,
      poolSettings: ctx.preferences.projectPoolSettings,
      profile: ctx.profile,
      eligibility: ctx.eligibility,
      claims: ctx.claims,
      style,
    }),
  });
  } catch (err) {
    await route.refund();
    throw err;
  }
  if (result.source === "smart" && route.reason !== "unlimited") {
    // The model run failed and Smart Match wrote the CV instead. Give the
    // Claude credit back, then count the free CV against today's limit.
    await route.refund();
    await incrementDaily(supabase, userId);
  }
  return { result, waitUntil: ctx.resetAt };
}

/**
 * Read the posting, run the fit gate again now that there is text, and when
 * the job is strong (or the user has tapped a stretch) write its CV.
 * `force` is that tap: a stretch is tailored; a hard skip still is not.
 */
export async function tailorQueuedJob(
  supabase: Supabase,
  userId: string,
  job: QueueJob,
  ctx: TailorContext,
  force = false,
  feedJob?: Posting,
): Promise<void> {
  if (!ctx.masterCv.trim()) {
    await logEvent(supabase, userId, job.id, "warn", "cv_skipped", "Save your main CV on My CV before a tailored CV can be made.", {});
    return;
  }

  const posting = feedJob
    ? { company: feedJob.company, role: feedJob.title, text: feedJob.description }
    : await readPosting(userId, job.job_url);
  if (!posting) {
    await logEvent(supabase, userId, job.id, "warn", "cv_skipped", "Couldn't read that posting, so no tailored CV was attached.", {});
    return;
  }

  const company = posting.company || job.company || "";
  const role = posting.role || job.role || "";
  const gate = runFitGate({ jobText: posting.text, ats: job.ats, existingApps: ctx.existingApps });
  await logEvent(
    supabase,
    userId,
    job.id,
    "info",
    "fit_gate",
    gate.verdict + (gate.reasons[0] ? `: ${gate.reasons[0]}` : ""),
    gate,
  );

  if (gate.verdict === "skip") {
    await setJob(supabase, userId, job.id, { status: "cancelled", ...(company ? { company } : {}), ...(role ? { role } : {}) });
    return;
  }
  if (gate.verdict === "stretch" && !force) {
    await setJob(supabase, userId, job.id, { status: "needs_review", ...(company ? { company } : {}), ...(role ? { role } : {}) });
    return;
  }

  const { result, waitUntil } = await produce(supabase, userId, ctx, { ...posting, company: company || posting.company, role: role || posting.role });
  await writeOutcome(supabase, userId, job, company || "Company", role || "Role", result, waitUntil);
}

export async function tailorNewJobs(supabase: Supabase, userId: string, jobs: QueueJob[], feed?: Posting[]): Promise<void> {
  // A feed row stays off the worker queue until the CV passes the same checks as a pasted link.
  const queued = jobs.filter(job => feed
    ? job.status === "needs_review" && feed.some(item => item.url === job.job_url)
    : job.status === "queued");
  if (queued.length === 0) return;
  const ctx = await loadContext(supabase, userId, !!feed);
  for (const job of queued) {
    try {
      await tailorQueuedJob(supabase, userId, job, ctx, false, feed?.find(item => item.url === job.job_url));
    } catch (err) {
      console.error("agent tailor failed:", err instanceof Error ? err.message : "unknown");
    }
  }
}

/** The user tapped a held job: accept a flagged CV, or tailor a stretch / a wait whose day has turned. */
export async function confirmHeldJob(supabase: Supabase, userId: string, job: QueueJob): Promise<void> {
  const { data: events } = await supabase
    .from("apply_events")
    .select("step, data")
    .eq("user_id", userId)
    .eq("job_id", job.id)
    .order("ts", { ascending: false })
    .limit(40);
  const kind = holdKind(events ?? []);
  if (kind === "needs_check") {
    await setJob(supabase, userId, job.id, { status: "queued" });
    await logEvent(supabase, userId, job.id, "info", "cv_accepted", "Queued after your check", {});
    return;
  }
  const ctx = await loadContext(supabase, userId);
  await tailorQueuedJob(supabase, userId, job, ctx, kind === "stretch");
}

/** Jobs held for tomorrow's free CVs, released once that time has passed. */
export async function releaseExpiredCvWaits(supabase: Supabase, userId: string): Promise<void> {
  const { data: jobs } = await supabase
    .from("apply_jobs")
    .select("id, job_url, ats, status, company, role")
    .eq("user_id", userId)
    .eq("status", "needs_review")
    .limit(50);
  if (!jobs || jobs.length === 0) return;
  const { data: events } = await supabase
    .from("apply_events")
    .select("job_id, step, data, ts")
    .eq("user_id", userId)
    .eq("step", "cv_wait")
    .order("ts", { ascending: false })
    .limit(200);
  const now = Date.now();
  const seen = new Set<string>();
  const due: QueueJob[] = [];
  for (const event of events ?? []) {
    const jobId = event.job_id as string;
    if (seen.has(jobId)) continue;
    seen.add(jobId);
    const waitUntil = event.data && typeof event.data === "object" ? (event.data as { waitUntil?: unknown }).waitUntil : null;
    if (typeof waitUntil !== "string" || new Date(waitUntil).getTime() > now) continue;
    const job = jobs.find((row) => row.id === jobId);
    if (job) due.push(job as QueueJob);
  }
  if (due.length === 0) return;
  const ctx = await loadContext(supabase, userId);
  for (const job of due.slice(0, DAILY_TAILOR_LIMIT)) {
    try {
      await tailorQueuedJob(supabase, userId, job, ctx, false);
    } catch (err) {
      console.error("agent tailor release failed:", err instanceof Error ? err.message : "unknown");
    }
  }
}
