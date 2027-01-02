// Attach a tailored CV and cover letter to one auto-apply job (AA-4).
//
// Storage uses the existing private application-cvs bucket
// (<user id>/<job id>/<file name>). The timeline (apply_events.data) records
// the paths, the writer (pipeline or Smart Match) and any lines the honesty
// gate flagged. No new table and no new column.
//
// Feed jobs use reviewed Smart Match without spending the daily CV allowance.
// Pasted links keep the usual counter and wait behaviour.

import { tailorSectionsForAgent } from "@/app/api/tailor/route";
import { checkBurstLimit } from "@/lib/apiRateLimit";
import { normalizeClaims, raiseGuesses, type ClaimsRegistry } from "@/lib/claims";
import { fetchPage, FetchPageError, UnsafeUrlError } from "@/lib/fetchPage";
import { FORMAT_STYLES } from "@/lib/formatStyles";
import { normalizeFormatStyle } from "@/lib/formatStyles/ids";
import { isImportFetchHost } from "@/lib/importJob/parse";
import { readJobFromAnyUrl, type PageFetcher } from "@/lib/importJob/readJob";
import { fetchJobFromUrl, type JobFetcher } from "@/lib/importJob/fetchJob";
import type { FormQuestion } from "@/lib/formCheck";
import { recentApplications } from "./recentApplications.ts";
import type { Posting } from "./feed";
import { formStop, postingVerdict, tapAnswers, waitsForUser } from "./postingVerdict.ts";
import { formAsks, withDrafts } from "./askFirst.ts";
import type { Ask } from "../../../extension/src/lib/formReview.ts";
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
  mustFix,
  withoutChecked,
  NEEDS_YOUR_CHECK,
  preparePerJobCv,
  WAITING_FOR_FREE_CVS,
  type PerJobCvResult,
  type TailorBudget,
} from "./perJobCv.ts";
import { jobDocument } from "./jobDocument.ts";
import { patchPreferences } from "../preferenceWrites.ts";
import { OLD_CV } from "./oneClickSend.ts";

type Supabase = Parameters<typeof resolveLlmRoute>[0];

export type QueueJob = {
  id: string;
  job_url: string;
  ats: string;
  status: string;
  company?: string | null;
  role?: string | null;
};

const READ_LIMIT = { limit: 100, windowSeconds: 3600 };

const boardFetcher: JobFetcher = async (url, { maxBytes, followRedirects }) => {
  try {
    const page = await fetchPage(url, { timeoutMs: 10_000, maxBytes, followRedirects, allowHost: isImportFetchHost });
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
  sectionOrder: unknown;
  rightLines: ReadonlySet<string>;
};

/** Lines the user has already told us are right. A bare tool or number is asked again: it can mean something else next time. */
const REMEMBER_FROM = 25, REMEMBER_MOST = 100;
const savedLines = (preferences: unknown): string[] => {
  const lines = (preferences as { agentRightLines?: unknown } | null)?.agentRightLines;
  return Array.isArray(lines) ? lines.filter((line): line is string => typeof line === "string") : [];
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

function nameFrom(profileName: string, masterCv: string): string {
  if (profileName.trim()) return profileName.trim().slice(0, 80);
  const line = masterCv.split("\n").map((l) => l.trim()).find((l) => l && !/^[A-Z\s]{4,}$/.test(l));
  return (line ?? "Candidate").slice(0, 80);
}

async function loadContext(supabase: Supabase, userId: string, freeOnly = false): Promise<TailorContext> {
  const admin = !freeOnly && await sessionIsAdmin(supabase);
  const [cvRes, profileRes, settingsRes, existingApps, profRes, ownKey] = await Promise.all([
    supabase.from("master_cvs").select("text").eq("user_id", userId).maybeSingle(),
    supabase.from("cv_profiles").select("data").eq("user_id", userId).maybeSingle(),
    supabase.from("user_settings").select("eligibility, claims, preferences").eq("user_id", userId).maybeSingle(),
    recentApplications(supabase, userId, 90),
    supabase.from("profiles").select("tailor_count, tailor_count_reset_at, claude_tailors_used, is_unlimited, section_order").eq("id", userId).maybeSingle(),
    admin
      ? loadOwnOpenRouterKey(supabase, userId)
      : Promise.resolve({ key: null as string | null, geminiOnly: false, error: null as "lookup" | "decrypt" | null }),
  ]);

  const masterCv = typeof cvRes.data?.text === "string" ? cvRes.data.text : "";
  const profile = profileRes.data?.data ? normalizeProfile(profileRes.data.data) : null;
  const settings = (settingsRes.data ?? {}) as { eligibility?: unknown; claims?: unknown; preferences?: unknown };
  const preferences = normalizePreferences(settings.preferences);
  const claims = raiseGuesses(normalizeClaims(settings.claims), masterCv);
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
    budget: freeOnly ? { ...budget, feed: true, aiCredit: false, hasOwnKey: false, unlimited: false } : budget,
    resetAt,
    existingApps,
    sectionOrder: (profRes.data as { section_order?: unknown } | null)?.section_order ?? null,
    rightLines: new Set(savedLines(settings.preferences)),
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

/** Only while the job still stands where this run found it. Writing a CV takes a minute, and in
 *  that minute the user may have accepted the old one or sent the form. False: leave it alone. */
async function setJob(
  supabase: Supabase,
  userId: string,
  jobId: string,
  from: string,
  patch: Record<string, unknown>,
): Promise<boolean> {
  const { data, error } = await supabase.from("apply_jobs").update(patch).eq("id", jobId).eq("user_id", userId).eq("status", from).select("id").maybeSingle();
  if (error) console.error("agent tailor status error:", error.message);
  return !!data;
}

async function readPosting(userId: string, url: string): Promise<{ company: string; companyFromAddress?: boolean; role: string; text: string; location?: string; questions?: FormQuestion[] } | null> {
  const burst = await checkBurstLimit(userId, "jd-from-url", READ_LIMIT);
  if (!burst.ok) return null;
  const read = await readJobFromAnyUrl(url, { board: boardFetcher, page: pageFetcher }, { form: true });
  if (!read.ok) return null;
  const text = read.job.description.trim();
  if (!text) return null;
  return {
    company: read.job.company.trim(),
    companyFromAddress: read.job.companyFromAddress,
    role: read.job.title.trim(),
    text,
    location: read.job.location,
    questions: read.job.questions,
  };
}

/** The form of a job from our own list: its advert is known, its questions are not. Never a reason to fail. */
async function readForm(url: string, board: string): Promise<FormQuestion[] | undefined> {
  if (!["greenhouse", "lever", "teamtailor"].includes(board)) return undefined;
  const read = await fetchJobFromUrl(url, boardFetcher, { form: true }).catch(() => null);
  return read?.ok ? read.job.questions : undefined;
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
  // Its own name for each run: two runs at once, or one cut off half way, never lose a file in use.
  const run = `${userId}/${jobId}/${Date.now()}-`;

  async function put(name: string, bytes: Uint8Array): Promise<string | null> {
    const path = run + name;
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

/** Files of earlier CVs, once the new one is on the timeline. A run from the last hour may still be writing. */
async function clearOldPdfs(supabase: Supabase, userId: string, jobId: string) {
  const storage = supabase.storage.from(SENT_CV_BUCKET);
  const folder = `${userId}/${jobId}`;
  const { data: files } = await storage.list(folder, { limit: 100 });
  const old = (files ?? []).filter((file) => file.name && file.id && !(Number(/^(\d{13})-/.exec(file.name)?.[1]) > Date.now() - 3600_000));
  if (old.length) await storage.remove(old.map((file) => `${folder}/${file.name}`));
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
    if (!(await setJob(supabase, userId, job.id, job.status, { status: "needs_review", ...names }))) return;
    await logEvent(supabase, userId, job.id, "warn", "cv_wait", WAITING_FOR_FREE_CVS, {
      waitUntil,
      reason: "daily_limit",
    });
    return;
  }

  // Off the queue first, so nothing can pick the job up while its files change.
  if (!(await setJob(supabase, userId, job.id, job.status, { status: "needs_review", ...names }))) return;
  const stored = await storePdfs(supabase, userId, job.id, result.files);
  if (!stored.cvPath) {
    // Not on the queue without a CV. The Apply page offers "Make a new CV".
    await logEvent(supabase, userId, job.id, "warn", "cv_skipped", "The CV could not be saved. Make a new one.", {});
    return;
  }
  const record = {
    source: result.source,
    flaggedLines: result.flaggedLines,
    cvFileName: result.files.cvName,
    letterFileName: result.files.letterName,
    cvPath: stored.cvPath,
    letterPath: stored.letterPath,
    company,
    role,
    whole: true, // Email, projects, education and certificates are on it (27 Dec 2026).
  };
  await logEvent(supabase, userId, job.id, "info", "tailored_cv", "Tailored CV attached", record);
  await clearOldPdfs(supabase, userId, job.id).catch(() => {});

  if (result.outcome === "needs_check") {
    await logEvent(supabase, userId, job.id, "warn", "honesty_hold", NEEDS_YOUR_CHECK, record);
    return;
  }
  await setJob(supabase, userId, job.id, "needs_review", { status: "queued" });
}

async function produce(
  supabase: Supabase,
  userId: string,
  ctx: TailorContext,
  posting: { company: string; companyFromAddress?: boolean; role: string; text: string; location?: string },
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
    document: jobDocument({
      profile: ctx.profile, preferences: ctx.preferences, eligibility: ctx.eligibility, masterCv: ctx.masterCv,
      role: posting.role, jdText: posting.text, workplace: posting.location, sectionOrder: ctx.sectionOrder,
    }),
  };

  if (path === "smart") {
    if (ctx.budget.feed) {
      const result = await preparePerJobCv({ ...input, budget: ctx.budget });
      return { result, waitUntil: null };
    }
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
      companyName: posting.company,
      companyFromAddress: posting.companyFromAddress,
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
 * `force` is that tap: a stretch is tailored; a hard skip still is not. "ticked" is a tick on
 * the Jobs page, which can be on a job nobody has checked yet: a language or a qualification the advert needs is still asked about.
 */
export async function tailorQueuedJob(
  supabase: Supabase,
  userId: string,
  job: QueueJob,
  ctx: TailorContext,
  force: boolean | "ticked" = false,
  feedJob?: Posting,
): Promise<void> {
  if (!ctx.masterCv.trim()) {
    await logEvent(supabase, userId, job.id, "warn", "cv_skipped", "Save your main CV on My CV before a tailored CV can be made.", {});
    return;
  }

  const posting: Awaited<ReturnType<typeof readPosting>> = feedJob
    ? { company: feedJob.company, role: feedJob.title, text: feedJob.description, location: feedJob.location }
    : await readPosting(userId, job.job_url);
  if (!posting) {
    await logEvent(supabase, userId, job.id, "warn", "cv_skipped", "Couldn't read that posting, so no tailored CV was attached.", {});
    return;
  }

  // Preserve a resolved name on a retry when the new read has only a URL slug.
  if (posting.companyFromAddress && job.company && job.company !== posting.company) {
    posting.company = job.company;
    posting.companyFromAddress = false;
  }
  const company = posting.company || job.company || "";
  const role = posting.role || job.role || "";
  let gate = postingVerdict({ title: role, company, text: posting.text, ats: job.ats, existingApps: ctx.existingApps,
    eligibility: ctx.eligibility, masterCv: ctx.masterCv });
  let asks: Ask[] = [];
  if (gate.verdict !== "skip") {
    // A form with no true answer for this user is found before a CV is made for it, not after.
    const questions = feedJob ? await readForm(job.job_url, feedJob.board) : posting.questions;
    const stop = formStop(questions, ctx.eligibility, posting.location);
    if (stop) gate = { ...gate, verdict: "skip", reasons: [stop] };
    asks = formAsks(questions);
  }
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
    await setJob(supabase, userId, job.id, job.status, { status: "cancelled", ...(company ? { company } : {}), ...(role ? { role } : {}) });
    return;
  }
  if (waitsForUser(gate, force)) {
    await setJob(supabase, userId, job.id, job.status, { status: "needs_review", ...(company ? { company } : {}), ...(role ? { role } : {}) });
    return;
  }

  const { result, waitUntil } = await produce(supabase, userId, ctx, { ...posting, company: company || posting.company, role: role || posting.role });
  // Kept with the job, so Apply can ask before the form is open. Written before the job is ready, so the two show together.
  if (asks.length) await logEvent(supabase, userId, job.id, "info", "ask_first",
    `This form has ${asks.length} required ${asks.length === 1 ? "question" : "questions"}`, { asks: withDrafts(asks, result, posting.text) });
  await writeOutcome(supabase, userId, job, result.companyName || company || "Company", role || "Role", withoutChecked(result, ctx.rightLines), waitUntil);
}

export async function tailorNewJobs(supabase: Supabase, userId: string, jobs: QueueJob[], feed?: Posting[], acceptedStretch = false): Promise<void> {
  // A feed row stays off the worker queue until the CV passes the same checks as a pasted link.
  const queued = jobs.filter(job => feed
    ? job.status === "needs_review" && feed.some(item => item.url === job.job_url)
    : job.status === "queued");
  if (queued.length === 0) return;
  const ctx = await loadContext(supabase, userId, !!feed);
  for (const job of queued) {
    try {
      await tailorQueuedJob(supabase, userId, job, ctx, acceptedStretch && "ticked", feed?.find(item => item.url === job.job_url));
    } catch (err) {
      console.error("agent tailor failed:", err instanceof Error ? err.message : "unknown");
    }
  }
}

/** The user tapped a held job: accept a CV they checked line by line, or tailor a stretch / a wait whose day has turned.
 *  Returns what is still missing, in plain words, or null. */
export async function confirmHeldJob(supabase: Supabase, userId: string, job: QueueJob, right: readonly string[] = []): Promise<string | null> {
  const { data: events } = await supabase
    .from("apply_events")
    .select("step, data")
    .eq("user_id", userId)
    .eq("job_id", job.id)
    .order("ts", { ascending: false })
    .limit(40);
  const kind = holdKind(events ?? []);
  if (kind === "needs_check") {
    const held = (events ?? []).find((event) => event.step === "honesty_hold")?.data as { flaggedLines?: unknown; whole?: unknown } | undefined;
    const lines = Array.isArray(held?.flaggedLines) ? held.flaggedLines.filter((line): line is string => typeof line === "string") : [];
    if (held?.whole !== true) return OLD_CV;
    if (lines.some(mustFix)) return "One line has to be fixed first. Make a new CV, or use your own.";
    if (!lines.every((line) => right.includes(line))) return "Tick every line that is right, or make a new CV.";
    if (!(await setJob(supabase, userId, job.id, "needs_review", { status: "queued" }))) return "This job changed. Refresh the page.";
    await logEvent(supabase, userId, job.id, "info", "cv_accepted", "You checked this CV", { right: lines });
    const { data: settings } = await supabase.from("user_settings").select("preferences").eq("user_id", userId).maybeSingle();
    const keep = lines.filter((line) => line.length >= REMEMBER_FROM && !line.endsWith("…"));
    if (keep.length) await patchPreferences(supabase, userId, {
      agentRightLines: [...new Set([...keep, ...savedLines(settings?.preferences)])].slice(0, REMEMBER_MOST),
    }).catch(() => {}); // Remembering is an extra. The CV is accepted either way.
    return null;
  }
  const ctx = await loadContext(supabase, userId);
  await tailorQueuedJob(supabase, userId, job, ctx, (kind === "stretch" || kind === "waiting") && tapAnswers(events ?? []));
  return null;
}

/** Write this job's CV again from today's main CV. The user chose the job, so a stretch is fine. */
export async function remakeCv(supabase: Supabase, userId: string, job: QueueJob): Promise<void> {
  const { data: checks } = await supabase.from("apply_events").select("step, data").eq("user_id", userId).eq("job_id", job.id)
    .eq("step", "fit_gate").order("ts", { ascending: false }).limit(1);
  await tailorQueuedJob(supabase, userId, job, await loadContext(supabase, userId), tapAnswers(checks ?? []));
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
    .in("step", ["cv_wait", "tailored_cv"])
    .order("ts", { ascending: false })
    .limit(200);
  const now = Date.now();
  const seen = new Set<string>();
  const due: QueueJob[] = [];
  for (const event of events ?? []) {
    const jobId = event.job_id as string;
    if (seen.has(jobId)) continue;
    seen.add(jobId);
    if (event.step !== "cv_wait") continue; // A CV has been written since. The wait is over.
    const waitUntil = event.data && typeof event.data === "object" ? (event.data as { waitUntil?: unknown }).waitUntil : null;
    if (typeof waitUntil !== "string" || new Date(waitUntil).getTime() > now) continue;
    const job = jobs.find((row) => row.id === jobId);
    if (job) due.push(job as QueueJob);
  }
  if (due.length === 0) return;
  const ctx = await loadContext(supabase, userId);
  for (const job of due.slice(0, DAILY_TAILOR_LIMIT)) {
    try {
      // It had passed the check, or the user had said yes to the stretch, before the day's CVs ran out.
      await tailorQueuedJob(supabase, userId, job, ctx, true);
    } catch (err) {
      console.error("agent tailor release failed:", err instanceof Error ? err.message : "unknown");
    }
  }
}
