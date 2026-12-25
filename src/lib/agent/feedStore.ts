import type { RouteSupabase } from "../routeAuth";
import { normaliseJobUrl } from "./ats.ts";
import { employers } from "./employers.ts";
import { readBoard, type Board, type Posting } from "./feed.ts";
import { savedRoles } from "./feedEvidence.ts";
import { feedVerdict, ukOnly } from "./feedMatch.ts";

const table = "public_job_feed";

// For a trusted scheduler only. No client credentials or public write endpoint.
export function feedBoards(part: string) {
  const middle = Math.ceil(employers.length / 2);
  if (part === "1") return employers.slice(0, middle);
  if (part === "2") return employers.slice(middle);
  return [];
}

// Each group shares a ten-second window for reads and writes, then pauses for one second.
export async function refreshFeed(server: RouteSupabase, boards: readonly Board[], get = fetch,
  wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))) {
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
        for (let i = 0; i < rows.length; i += 50) {
          await server.from(table).upsert(rows.slice(i, i + 50), { onConflict: "board,slug,external_id" })
            .abortSignal(signal).throwOnError();
        }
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

type Rated = Posting & ReturnType<ReturnType<typeof feedVerdict>>;
export type Feed = { apply: Rated[]; skipped: Rated[]; message?: string };

export async function availableFeed(db: RouteSupabase, userId: string, limit: number) {
  return (await readFeed(db, userId, limit)).apply;
}

export async function readFeed(db: RouteSupabase, userId: string, limit: number): Promise<Feed> {
  const ranked: Rated[] = [];
  const apply: Rated[] = [], skipped: Rated[] = [];
  const hidden = {apply: [], skipped: []};
  const now = Date.now();
  const fresh = new Date(now - 36 * 3600000).toISOString();
  const page = (offset: number) => db.from(table)
    .select("url,board,slug,company,title,location,description,posted_at,first_seen_at,external_id")
    .gte("refreshed_at", fresh).order("posted_at", { ascending: false, nullsFirst: false })
    .order("url").order("board").order("slug").order("external_id")
    .range(offset, offset + 49).throwOnError();
  try {
    let rows = (await page(0)).data as Posting[];
    if (!rows.length) return hidden;
    if (limit <= 0) return {apply, skipped, message: "You’ve used today’s free application allowance."};
    const [settings, apps, master, profile] = await Promise.all([
      db.from("user_settings").select("eligibility,variants,preferences").eq("user_id",userId).maybeSingle().throwOnError(),
      db.from("applications").select("company_name,date_applied").eq("user_id",userId)
        .gte("date_applied",new Date(now - 91 * 86400000).toISOString().slice(0,10)).throwOnError(),
      db.from("master_cvs").select("text").eq("user_id",userId).maybeSingle().throwOnError(),
      db.from("cv_profiles").select("data").eq("user_id",userId).maybeSingle().throwOnError(),
    ]);
    if (!master.data?.text?.trim()) return {apply, skipped, message: "We need your CV to match jobs to your skills."};
    const targets = savedRoles(settings.data?.variants, profile.data?.data?.tagline, settings.data?.preferences?.targetRoles);
    const past = apps.data.map(a => ({ company: a.company_name, date_applied: a.date_applied }));
    const decide = feedVerdict(master.data.text, targets, settings.data?.eligibility, past, now);
    const seen = new Set<string>();
    for (let offset = 0; rows.length; offset += 50) {
      for (const row of rows) {
        const url = normaliseJobUrl(row.url);
        if (seen.has(url)) continue;
        seen.add(url);
        const decision = decide(row);
        if (decision.verdict === "Apply") ranked.push({...row, ...decision});
        else if (skipped.length < 3) skipped.push({...row, ...decision});
      }
      if (rows.length < 50) break;
      rows = (await page(offset + 50)).data as Posting[];
    }
    const posted = (job: Posting) => Date.parse(job.posted_at ?? job.first_seen_at ?? "");
    ranked.sort((a, b) => b.score - a.score || posted(b) - posted(a) || a.url.localeCompare(b.url));

    // Only query the user's queue for candidates that can still reach the top of the feed.
    for (let offset = 0; offset < ranked.length; offset += 50) {
      const batch = ranked.slice(offset, offset + 50);
      const { data: queued } = await db.from("apply_jobs").select("job_url_norm").eq("user_id", userId)
        .in("job_url_norm", batch.map(row => normaliseJobUrl(row.url))).throwOnError();
      const existing = new Set(queued.map(row => row.job_url_norm));
      for (const job of batch) {
        if (!existing.has(normaliseJobUrl(job.url))) apply.push(job);
        if (apply.length >= Math.min(limit, 10)) return {apply, skipped};
      }
    }
    if (apply.length) return {apply, skipped};
    const message = ranked.length ? "Your matching jobs are already in the queue."
      : "No new UK jobs match your CV and preferences today.";
    return { apply, skipped, message };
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
