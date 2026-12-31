import { parseJobUrl } from "./importJob/parse.ts";
import type { PublicCheck } from "./advertRules.ts";

export const CHECK_JOB = "jh.check.job";

export function boardLink(raw: string | null) {
  const link = raw?.trim();
  return link && link.length <= 2048 && !/\s/.test(link) && parseJobUrl(link) ? link : "";
}

export function shareText(result: PublicCheck, job: string) {
  const link = boardLink(job);
  const page = "https://www.jobhuntz.app/check" + (link ? "?job=" + encodeURIComponent(link) : "");
  // Even a board's title can contain a link. Never pass one through as metadata.
  const names = [result.title, result.company].filter(s => s && !/[:/@<>\r\n]|\w\.\w/.test(s));
  return [...names, ...result.rows.map(row => row.label), page].filter(Boolean).join("\n");
}
