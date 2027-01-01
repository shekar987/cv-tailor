import { parseJobUrl, postingPageUrl } from "./importJob/parse.ts";
import type { PublicCheck } from "./advertRules.ts";

const CHECK_JOB = "jh.check.job";
const KEPT_FOR = 30 * 60_000;
type TabStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const tab = (store?: TabStore) => store ?? window.sessionStorage;

/** The advert someone takes from /check to /try, in this tab only. Empty text: they still look at one job, and wrote none yet. */
export function carryJob(job: string, store?: TabStore, now = Date.now()) {
  try { tab(store).setItem(CHECK_JOB, JSON.stringify({ job, at: now })); } catch { /* The next page still opens. */ }
}
export function dropJob(store?: TabStore) {
  try { tab(store).removeItem(CHECK_JOB); } catch { /* Nothing was kept. */ }
}
/** Null when nothing was carried, or longer than half an hour ago. */
export function carriedJob(store?: TabStore, now = Date.now()): string | null {
  try {
    const { job, at } = JSON.parse(tab(store).getItem(CHECK_JOB) ?? "null") ?? {};
    if (typeof job === "string" && typeof at === "number" && now - at >= 0 && now - at < KEPT_FOR) return job;
  } catch { return null; }
  dropJob(store);
  return null;
}

/** A board link made again from the board and the job number, without anything else that stood in the address. */
function plainLink(raw: string) {
  const link = boardLink(raw), ref = link ? parseJobUrl(link) : null;
  const plain = ref?.board || ref?.source === "linkedin" ? boardLink(postingPageUrl(ref!)) : "";
  return plain;
}

export function boardLink(raw: string | null) {
  const link = raw?.trim();
  return link && link.length <= 2048 && !/\s/.test(link) && parseJobUrl(link) ? link : "";
}

export function shareText(result: PublicCheck, job: string) {
  const link = plainLink(job);
  const page = "https://www.jobhuntz.app/check" + (link ? "?job=" + encodeURIComponent(link) : "");
  // Even a board's title can contain a link. Never pass one through as metadata.
  const names = [result.title, result.company].filter(s => s && !/[:/@<>\r\n]|\w\.\w/.test(s));
  return [...names, ...result.rows.map(row => row.label), page].filter(Boolean).join("\n");
}
