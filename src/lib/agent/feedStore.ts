import { winnable } from "./jobGroups.ts";
import { recentApplications } from "./recentApplications.ts";
import type { RouteSupabase } from "../routeAuth";
import { normaliseJobUrl } from "./ats.ts";
import { employers } from "./employers.ts";
import { readBoard, type Board, type Posting } from "./feed.ts";
import { feedEvidence, searchRoles } from "./feedEvidence.ts";
import { feedVerdict, ukOnly } from "./feedMatch.ts";
import { MAX_ACTIVE_RULES, normalizeRule } from "../companyRules.ts";
import { normalizeEligibility } from "../knockouts.ts";
import { classifySeniority, seniorityFit } from "../seniority.ts";
import { extraBoards, sourcesEnabled } from "./extraBoards.ts";
import { annotateReposts, prepareHistory } from "./feedHistory.ts";

const table = "public_job_feed";

// For a trusted scheduler only. No client credentials or public write endpoint.
// Each part is one line in vercel.json and must stay at 130 boards or fewer to end within 300 seconds.
// Boards take turns, so an employer added at the end of the list moves no other to a new hour.
const parts = ["1","2","3","4"];
export function feedBoards(part: string, boards: readonly Board[] = sourcesEnabled ? [...employers,...extraBoards] : employers) {
  const turn = parts.indexOf(part);
  return boards.filter((_, i) => i % parts.length === turn);
}

// Each group shares a ten-second window for reads and writes, then pauses for one second.
export async function refreshFeed(server: RouteSupabase, boards: readonly Board[], get = fetch,
  wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  if (!sourcesEnabled) boards = boards.filter(b=>b.source!=="teamtailor" && b.source!=="pinpoint");
  const failed: string[] = [];
  let stored = 0;
  for (let index = 0; index < boards.length; index += 5) {
    if (index) await wait(1000);
    const results = await Promise.all(boards.slice(index, index + 5).map(async board => {
      const signal = AbortSignal.timeout(10000);
      const refreshed_at = new Date().toISOString();
      try {
        // Leave first_seen_at out of the INSERT and the conflict update. Only the DB sets it.
        const rows = ukOnly(await readBoard(board, get, signal))
          .map(({ first_seen_at: _firstSeen, ...row }) => ({ ...row, refreshed_at }));
        const saveHistory = sourcesEnabled ? await prepareHistory(server,board,rows,refreshed_at,signal) : null;
        for (let i = 0; i < rows.length; i += 50) {
          await server.from(table).upsert(rows.slice(i, i + 50), { onConflict: "board,slug,external_id" })
            .abortSignal(signal).throwOnError();
        }
        await saveHistory?.();
        // Remove closed roles only after a complete successful read of this employer.
        await server.from(table).delete().eq("board", board.source).eq("slug", board.slug)
          .lt("refreshed_at", refreshed_at).abortSignal(signal).throwOnError();
        return { stored: rows.length };
      } catch {
        return { failed: board.slug };
      }
    }));
    for (const result of results) {
      if (result.failed !== undefined) failed.push(result.failed);
      else stored += result.stored;
    }
  }
  return { stored, failed };
}

type Rated = Posting & {repost?:string} & ReturnType<ReturnType<typeof feedVerdict>>;
export type Feed = { total?: number; apply: Rated[]; skipped: Rated[]; closest?: boolean; message?: string };

export async function availableFeed(db: RouteSupabase, userId: string, limit: number) {
  return (await readFeed(db, userId, limit)).apply;
}

export async function readFeed(db: RouteSupabase, userId: string, limit: number,
  board?: {matches:(row: Omit<Posting,"description">) => boolean; stretch:number; cv?:string}, countAll = false): Promise<Feed> {
  const result = await collectFeed(db,userId,limit,board,countAll);
  if (!board && sourcesEnabled) await annotateReposts(db,[...result.apply,...result.skipped]);
  return result;
}

async function collectFeed(db:RouteSupabase, userId:string, limit:number,
  board:Parameters<typeof readFeed>[3], countAll:boolean):Promise<Feed> {
  const ranked: Rated[] = [];
  const apply: Rated[] = [], skipped: Rated[] = [];
  const hidden = {apply: [], skipped: []};
  const now = Date.now();
  const fresh = new Date(now - 36 * 3600000).toISOString();
  const page = (offset: number) => lightPage(db, fresh, offset);
  try {
    let rows = (await page(0)).data as Omit<Posting,"description">[];
    if (!rows.length) return hidden;
    if (!countAll && limit <= 0) return {apply, skipped, message: "You’ve used today’s free application allowance."};
    const [settings, past, master, profile, rules] = await Promise.all([
      db.from("user_settings").select("eligibility,variants,preferences").eq("user_id",userId).maybeSingle().throwOnError(),
      recentApplications(db,userId,91,now),
      board?.cv !== undefined ? {data:{text:board.cv}} : db.from("master_cvs").select("text").eq("user_id",userId).maybeSingle().throwOnError(),
      db.from("cv_profiles").select("data").eq("user_id",userId).maybeSingle().throwOnError(),
      db.from("company_rules").select("company_name,rule_type,value,anchor_date,source_text,dismissed_at").eq("user_id",userId)
        .order("created_at",{ascending:false}).range(0,MAX_ACTIVE_RULES-1).throwOnError(),
    ]);
    if (!master.data?.text?.trim()) return {apply, skipped, message: "We need your CV to match jobs to your skills."};
    const wanted = searchRoles(settings.data?.variants, profile.data?.data?.tagline, settings.data?.preferences);
    const decide = feedVerdict(master.data.text, wanted.roles, settings.data?.eligibility, past, now,
      (rules.data ?? []).map(normalizeRule).filter(rule => rule !== null), wanted.only);
    const seen = new Set<string>();
    const screened: {job: Posting; check: ReturnType<typeof decide.screen>}[] = [];
    let guaranteedSkips = 0;
    for (let offset = 0; rows.length; offset += 500) {
      for (const row of rows) {
        if (row.board === "teamtailor" || (!sourcesEnabled && row.board === "pinpoint")) continue;
        if (board && !board.matches(row)) continue;
        const url = normaliseJobUrl(row.url);
        if (seen.has(url)) continue;
        seen.add(url);
        const job = {...row, description: ""};
        const check = decide.screen(job);
        if (board && check !== "read") continue;
        // Skills precede recent applications in the verdict. Only the first three
        // guaranteed skips could need that distinction in the visible preview.
        if (check !== "read" && ++guaranteedSkips > 3) continue;
        screened.push({job, check});
      }
      if (rows.length < 500) break;
      rows = (await page(offset + 500)).data as Omit<Posting,"description">[];
    }

    const survivors = screened.filter(item => typeof item.check === "string");
    const identity = (job: Posting) => JSON.stringify([job.board, job.slug, job.external_id, job.url]);
    const loaded = new Set<Posting>();
    const texts = new Map<string,string>();
    const unread = survivors.filter(({job}) => {
      const before = kept(feedCache.texts.get(identity(job)));
      if (before) texts.set(identity(job), before.text);
      return !before;
    });
    if (feedCache.texts.size > 10_000) feedCache.texts.clear();
    const batches = Array.from({length: Math.ceil(unread.length / 50)}, (_, i) => unread.slice(i * 50, i * 50 + 50));
    // Four at a time: a common title has over ten batches, and one after the other took seconds.
    for (let i = 0; i < batches.length; i += 4) {
      await Promise.all(batches.slice(i, i + 4).map(async batch => {
        const {data} = await db.from(table).select("board,slug,external_id,url,description")
          .gte("refreshed_at", fresh).in("url", batch.map(item => item.job.url)).throwOnError();
        for (const row of data as Posting[]) {
          texts.set(identity(row), row.description);
          if (feedCache.keepFor) feedCache.texts.set(identity(row), {at: Date.now(), text: row.description});
        }
      }));
    }
    for (const {job} of survivors) {
      const description = texts.get(identity(job));
      if (description === undefined) continue; // Removed by a concurrent refresh.
      job.description = description;
      loaded.add(job);
    }
    const candidates: Extract<Rated, {verdict:"Skip"}>[] = [];
    for (const {job, check} of screened) {
      if (typeof check === "string" && !loaded.has(job)) continue;
      const decision = decide(job, check);
      if (decision.verdict === "Apply") ranked.push({...job, ...decision});
      else {
        const item = {...job, ...decision};
        if (skipped.length < 3) skipped.push(item);
        if (check === "read" && decision.progress) candidates.push(item);
      }
    }
    const posted = (job: Posting) => Date.parse(job.posted_at ?? job.first_seen_at ?? "");
    ranked.sort((a, b) => b.score - a.score || posted(b) - posted(a) || a.url.localeCompare(b.url));

    // The agent summary counts the same unqueued jobs as the Jobs heading but still returns only a capped preview.
    let total = 0;
    let hasUnqueued = false;
    for (let offset = 0; offset < ranked.length; offset += 50) {
      const batch = ranked.slice(offset, offset + 50);
      const { data: queued } = await db.from("apply_jobs").select("job_url_norm").eq("user_id", userId)
        .in("job_url_norm", batch.map(row => normaliseJobUrl(row.url))).throwOnError();
      const existing = new Set(queued.map(row => row.job_url_norm));
      for (const job of batch) {
        if (existing.has(normaliseJobUrl(job.url))) continue;
        hasUnqueued = true;
        if (countAll && winnable(job)) total++;
        if (countAll && apply.length >= Math.min(limit, 10)) continue;
        apply.push(job);
        if (!board && !countAll && apply.length >= Math.min(limit, 10)) return {apply, skipped};
      }
    }
    if (board) {
      if (!board.stretch) return {apply, skipped: []};
      const stretch: Rated[] = [];
      candidates.sort((a,b) => b.progress - a.progress || posted(b) - posted(a));
      for (let i = 0; i < candidates.length && stretch.length < board.stretch; i += 50) {
        const batch = candidates.slice(i, i + 50);
        const {data} = await db.from("apply_jobs").select("job_url_norm").eq("user_id", userId)
          .in("job_url_norm", batch.map(row => normaliseJobUrl(row.url))).throwOnError();
        const queued = new Set(data.map(row => row.job_url_norm));
        for (const job of batch) {
          // A senior post is not a stretch for an early career. It is another job.
          if (!queued.has(normaliseJobUrl(job.url)) && !/\b(?:senior|sr|staff|principal|lead|head|director|vp|chief)\b/i.test(job.title) && decide.canSuggest(job)) stretch.push(job);
          if (stretch.length === board.stretch) break;
        }
      }
      return {apply, skipped:stretch};
    }
    if (hasUnqueued) return countAll ? {apply, skipped, total} : {apply, skipped};
    const message = ranked.length ? "Your matching jobs are already in the queue."
      : "No new UK jobs match your CV and preferences today.";
    if (ranked.length) return {apply, skipped, message};
    const closest: Rated[] = [];
    candidates.sort((a,b) => b.progress - a.progress || posted(b) - posted(a));
    for (const job of candidates) {
      if (decide.canSuggest(job)) closest.push(job);
      if (closest.length === 3) break;
    }
    return {apply, skipped: closest, closest: closest.length > 0, message};
  } catch (error) {
    if (["PGRST205","42P01"].includes((error as { code?: string }).code ?? "")) return hidden;
    throw error;
  }
}

export function selectBatch(available: (Posting & {verdict?: "Apply" | "Skip"})[], urls: string[]) {
  const selected = available.filter(item => item.verdict !== "Skip" && urls.includes(item.url));
  return urls.length && selected.length === urls.length ? selected : null;
}

export function feedSlots(remaining: number, starts: number, freeCVs: number) {
  return Math.max(0, Math.min(remaining, 10 - starts, freeCVs));
}

// The list changes four times a night and is the same for everybody, so a running server keeps what it
// has read for ten minutes. Only public adverts are kept, never anything about a user. Off in tests.
export const feedCache = {
  keepFor: process.env.NODE_ENV === "production" ? 600_000 : 0,
  pages: new Map<number, { at: number; data: unknown[] }>(),
  texts: new Map<string, { at: number; text: string }>(),
};
const kept = <T extends { at: number }>(found: T | undefined) => (found && Date.now() - found.at < feedCache.keepFor ? found : undefined);

export async function lightPage(db: RouteSupabase, fresh: string, offset: number): Promise<{ data: unknown[] }> {
  const before = kept(feedCache.pages.get(offset));
  if (before) return before;
  const { data } = await db.from(table)
    .select("url,board,slug,company,title,location,posted_at,first_seen_at,external_id")
    .gte("refreshed_at", fresh).order("posted_at", { ascending: false, nullsFirst: false })
    .order("url").order("board").order("slug").order("external_id")
    .range(offset, offset + 499).throwOnError();
  if (feedCache.keepFor) feedCache.pages.set(offset, { at: Date.now(), data });
  return { data };
}

// This is an example to check, never an Apply verdict. Rank titles before
// fetching any prose, so even a large feed costs just one description.
export async function readExample(db: RouteSupabase, userId: string) {
  try {
    const now = Date.now();
    const fresh = new Date(now - 36 * 3600000).toISOString();
    const [master,settings,profile] = await Promise.all([
      db.from("master_cvs").select("text").eq("user_id",userId).maybeSingle().throwOnError(),
      db.from("user_settings").select("eligibility,variants,preferences").eq("user_id",userId).maybeSingle().throwOnError(),
      db.from("cv_profiles").select("data").eq("user_id",userId).maybeSingle().throwOnError(),
    ]);
    if (!master.data?.text?.trim()) return null;
    const wanted = searchRoles(settings.data?.variants,profile.data?.data?.tagline,settings.data?.preferences);
    const evidence = feedEvidence(master.data.text,wanted.roles,wanted.only);
    // A first try at a job above the user's level would only earn them a Skip.
    const eligibility = normalizeEligibility(settings.data?.eligibility);
    const years = eligibility.yearsExperience ?? 0;
    const tooSenior = (title: string) =>
      seniorityFit(classifySeniority("", title), years, eligibility).fits === false;
    let best: Omit<Posting,"description"> | undefined;
    let highest = 0;
    for (let offset = 0; ; offset += 500) {
      const rows = (await lightPage(db,fresh,offset)).data as Omit<Posting,"description">[];
      for (const job of rows) {
        if (job.board === "teamtailor" || (!sourcesEnabled && job.board === "pinpoint")) continue;
        const date = job.posted_at ?? job.first_seen_at;
        if (date && Date.parse(date) < now - 180 * 86400000) continue;
        if (!ukOnly([{...job,description:""}]).length) continue;
        if (tooSenior(job.title)) continue;
        const junior = /\b(junior|graduate|entry[- ]level|trainee)\b/i.test(job.title);
        const score = evidence.hasRole(job.title)
          ? 2 + Number(junior) + evidence(job.title,job.title)
          : Number(junior);
        if (score > highest) { best = job; highest = score; }
      }
      if (rows.length < 500) break;
    }
    if (!best) return null;
    const {data} = await db.from(table).select("description").gte("refreshed_at",fresh)
      .eq("board",best.board).eq("slug",best.slug).eq("external_id",best.external_id).maybeSingle().throwOnError();
    return data?.description?.trim() ? {title:best.title,company:best.company,description:data.description} : null;
  } catch {
    return null;
  }
}
