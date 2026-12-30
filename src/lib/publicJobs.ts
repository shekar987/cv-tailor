import "server-only";
// The public list of graduate and junior jobs at licensed sponsors (JH-130). It reads one table, the
// list of public adverts, and nothing about any user: titles first, then the text of the adverts that
// are left, so that a refresh stays small (the free plan has 5 GB of traffic a month).
import { unstable_cache } from "next/cache";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { asksForMore, isEarly, isPlacement, kindOf, placesIn, TITLE_WORDS, whatItSays, type PublicJob } from "./publicJobRules.ts";
import { registerNote } from "./sponsorRegister.ts";

export type PublicList = {
  jobs: PublicJob[];
  /** The London day the adverts were last seen on the employers' own boards. Null without a list. */
  checked: string | null;
};
type Title = { url: string; company: string; title: string; location: string; posted_at: string | null; refreshed_at: string };

const TABLE = "public_job_feed";
const HOUR = 3_600_000, DAY = 24 * HOUR;
const PAGE = 500, BATCH = 50, MOST = 250;

const londonDay = (time: number | string) => new Date(time).toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const plain = (text: string) => text.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, "").replace(/\s+/g, " ").trim();

/** Every job on the page, newest first. Throws when anything could not be read: a part of a list is not a list. */
export async function readPublicJobs(server: SupabaseClient, lookup: (company: string) => string | null = registerNote, now = Date.now()): Promise<PublicList> {
  const signal = AbortSignal.timeout(20_000);
  // The same limit as the Jobs page: an advert not seen for a day and a half may be closed.
  const fresh = new Date(now - 36 * HOUR).toISOString();
  const titles: Title[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data } = await server.from(TABLE).select("url,company,title,location,posted_at,refreshed_at")
      .gte("refreshed_at", fresh).or(TITLE_WORDS.map((word) => `title.ilike.%${word}%`).join(","))
      .order("url").range(from, from + PAGE - 1).abortSignal(signal).throwOnError();
    titles.push(...(data as Title[]));
    if (data.length < PAGE) break;
  }

  const notes = new Map(titles.map(({ company }) => [company, lookup(company)]));
  if (notes.size && ![...notes.values()].some(Boolean)) throw new Error("The sponsor register could not be read");
  const posted = (row: Title) => (row.posted_at ? Date.parse(row.posted_at) : 0);
  const left = titles
    // The rest of the site calls an advert over six months old a skip, so it is not news here.
    .filter((row) => isEarly(row.title) && !(row.posted_at && posted(row) < now - 180 * DAY) && notes.get(row.company)?.startsWith("On the UK sponsor register"))
    .sort((a, b) => posted(b) - posted(a) || a.url.localeCompare(b.url)).slice(0, MOST);

  const adverts = new Map<string, string>();
  await Promise.all(Array.from({ length: Math.ceil(left.length / BATCH) }, async (_, i) => {
    const { data } = await server.from(TABLE).select("url,description").gte("refreshed_at", fresh)
      .in("url", left.slice(i * BATCH, (i + 1) * BATCH).map((row) => row.url)).abortSignal(signal).throwOnError();
    for (const row of data as { url: string; description: string }[]) adverts.set(row.url, row.description);
  }));

  const rows = new Map<string, PublicJob & { places: string[] }>();
  for (const row of left) {
    const advert = adverts.get(row.url)?.trim();
    // Closed a moment ago, or an advert without text: we cannot say what it says.
    if (!advert || asksForMore(advert, row.title)) continue;
    const says = whatItSays(advert), title = plain(row.title), places = placesIn(row.location, row.company);
    // One advert per city is one job. Two adverts that say different things are not.
    const key = [row.company, title, says].join("\n").toLowerCase();
    const same = rows.get(key);
    if (same) same.places.push(...places);
    else rows.set(key, { url: row.url, title, company: row.company, place: "", posted: row.posted_at && londonDay(row.posted_at), says, kind: kindOf(title), placement: isPlacement(title), places });
  }
  // One nightly part can fail. Then the date is that of the jobs that were seen last the longest ago.
  const shown = left.filter((row) => adverts.has(row.url)).map((row) => Date.parse(row.refreshed_at));
  return {
    jobs: [...rows.values()].map(({ places, ...job }) => ({ ...job, place: inWords([...new Set(places)]) })),
    checked: rows.size ? londonDay(Math.min(...shown)) : null,
  };
}

const inWords = (places: string[]) => (places.length > 3 ? `${places.slice(0, 2).join(", ")} and ${places.length - 2} more` : places.join(", "));

/** One read for the page and its four tabs. An empty list is never kept: a throw is not saved. */
const sharedList = async (url: string, key: string) => {
  let empty: PublicList | undefined;
  const read = unstable_cache(async () => {
    const list = await readPublicJobs(createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }));
    if (!list.checked) { empty = list; throw new Error("The list is empty"); }
    return list;
  }, ["public-jobs-list"], { revalidate: 10800 });
  try {
    const list = await read();
    // Next gives the last saved list when a new read fails. After two days without a new one it is not today's list.
    if (list.checked && Date.now() - Date.parse(list.checked) > 3 * DAY) return { jobs: [], checked: null };
    return list;
  } catch (error) {
    if (empty) return empty;
    throw error;
  }
};

/**
 * The list for the page. While the site runs, a failed read throws: Next then keeps the last good page and tries
 * again within half a minute, and a full list is never replaced by an empty one. A build has no last page and must
 * not fail because of a list, so it gets an empty one. So does a computer without keys.
 */
export async function publicJobs(): Promise<PublicList> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY;
    if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY is not set");
    return await sharedList(url, key);
  } catch (error) {
    if (process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build") throw error;
    console.warn("The public jobs page has no list:", error instanceof Error ? error.message : "unknown error");
    return { jobs: [], checked: null };
  }
}
