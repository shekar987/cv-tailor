import type { RouteSupabase } from "../routeAuth";
import { normaliseJobUrl } from "./ats.ts";
import { employers } from "./employers.ts";
import { readBoard, type Posting } from "./feed.ts";
import { matches, ukOnly } from "./feedMatch.ts";

const table = "public_job_feed";

// For a trusted scheduler only. No client credentials or public write endpoint.
export async function refreshFeed(server: RouteSupabase) {
  const failed: string[] = [];
  let stored = 0;
  for (const board of employers) {
    const refreshed_at = new Date().toISOString();
    try {
      const rows = ukOnly(await readBoard(board)).map(row => ({ ...row, refreshed_at }));
      for (let i = 0; i < rows.length; i += 50) {
        await server.from(table).upsert(rows.slice(i, i + 50), { onConflict: "url" }).throwOnError();
      }
      // Remove closed roles only after a complete successful read of this employer.
      await server.from(table).delete().eq("board", board.source).eq("slug", board.slug)
        .lt("refreshed_at", refreshed_at).throwOnError();
      stored += rows.length;
    } catch {
      failed.push(board.slug);
    }
    await new Promise(resolve => setTimeout(resolve, 1100));
  }
  return { stored, failed };
}

export async function availableFeed(db: RouteSupabase, userId: string, limit: number) {
  const result: Posting[] = [];
  if (limit <= 0) return result;
  const now = Date.now();
  const fresh = new Date(now - 36 * 3600000).toISOString();
  const page = (offset: number) => db.from(table)
    .select("url,board,slug,company,title,location,description,posted_at")
    .gte("refreshed_at", fresh).order("posted_at", { ascending: false, nullsFirst: false }).order("url")
    .range(offset, offset + 49).throwOnError();
  try {
    let rows = (await page(0)).data as Posting[];
    if (!rows.length) return result;
    const [settings, apps] = await Promise.all([
      db.from("user_settings").select("eligibility").eq("user_id",userId).maybeSingle().throwOnError(),
      db.from("applications").select("company_name,date_applied").eq("user_id",userId)
        .gte("date_applied",new Date(now - 91 * 86400000).toISOString().slice(0,10)).throwOnError(),
    ]);
    const past = apps.data.map(a => ({ company: a.company_name, date_applied: a.date_applied }));
    const seen = new Set<string>();
    for (let offset = 0; rows.length; offset += 50) {
      const { data: queued } = await db.from("apply_jobs").select("job_url_norm").eq("user_id",userId)
        .in("job_url_norm", rows.map(r => normaliseJobUrl(r.url))).throwOnError();
      for (const job of queued) seen.add(job.job_url_norm);
      for (const row of rows) {
        const url = normaliseJobUrl(row.url);
        if (seen.has(url) || !matches(row, settings.data?.eligibility, past, now)) continue;
        seen.add(url);
        result.push(row);
        if (result.length >= Math.min(limit, 10)) return result;
      }
      if (rows.length < 50) break;
      rows = (await page(offset + 50)).data as Posting[];
    }
    return result;
  } catch (error) {
    if (["PGRST205","42P01"].includes((error as { code?: string }).code ?? "")) return [];
    throw error;
  }
}

export function selectBatch(available: Posting[], urls: string[]) {
  const selected = available.filter(item => urls.includes(item.url));
  return urls.length && selected.length === urls.length ? selected : null;
}

export function feedSlots(remaining: number, starts: number, freeCVs: number) {
  return Math.max(0, Math.min(remaining, 10 - starts, freeCVs));
}
