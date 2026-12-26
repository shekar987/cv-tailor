/** Raised when the site and the extension must change together. Older extensions are asked to update. */
export const PROTOCOL = 3;

export const boards = {
  "jobs.lever.co": "lever",
  "jobs.eu.lever.co": "lever",
  "jobs.ashbyhq.com": "ashby",
  "apply.workable.com": "workable",
  "boards.greenhouse.io": "greenhouse",
  "job-boards.greenhouse.io": "greenhouse",
} as const;

export function boardOf(raw: string) {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.port || u.username || u.password || !Object.hasOwn(boards, u.hostname))
      return null;
    return boards[u.hostname as keyof typeof boards];
  } catch {
    return null;
  }
}

function advert(raw: string) {
  const board = boardOf(raw);
  if (!board) return null;
  const url = new URL(raw);
  const [first, second, third] = url.pathname.split("/").filter(Boolean);
  if (first === "j") return { board, employer: undefined, id: second ?? null };
  if (first === "embed") return { board, employer: url.searchParams.get("for")?.toLowerCase(), id: url.searchParams.get("token") };
  return { board, employer: first?.toLowerCase(), id: (board === "greenhouse" || board === "workable" ? third : second) ?? null };
}
/** The same vacancy. A redirect to another employer, or another job there, never counts.
 *  A thank-you page may leave the job number out, but it may not name a different one. */
export function sameJob(a: string, b: string) {
  const one = advert(a), two = advert(b);
  if (!one || !two || one.board !== two.board) return false;
  const sameId = !!one.id && one.id === two.id;
  if (!one.employer || !two.employer) return sameId; // Some links leave the employer out.
  return one.employer === two.employer && (sameId || !one.id || !two.id);
}

/** Open the application itself, leaving source and referral query parameters intact. */
export function formUrl(raw: string) {
  const provider = boardOf(raw);
  if (!provider) return null;
  const url = new URL(raw);
  const path = url.pathname.replace(/\/+$/, "");
  if (provider === "lever" && /^\/[^/]+\/[^/]+$/.test(path)) url.pathname = path + "/apply";
  if (provider === "ashby" && /^\/[^/]+\/[^/]+$/.test(path)) url.pathname = path + "/application";
  if (provider === "workable" && /^\/[^/]+\/j\/[^/]+$/.test(path)) url.pathname = path + "/apply/";
  return url.href;
}

type Candidate = { appliedBefore?: {date:string}; applicationFlags?: {referralPending:boolean}; job_url: string; status: string; tailored_cv?: { stored: boolean } | null };
export function readyJobs<T extends Candidate>(jobs: T[]) {
  return jobs.filter((j) => !j.appliedBefore && !j.applicationFlags?.referralPending && j.status === "queued" && j.tailored_cv?.stored && boardOf(j.job_url)).slice(0, 10);
}
export function confirmation(url: string, text: string) {
  if (!boardOf(url)) return null;
  const said = /\b(?:thank(?:s| you) for (?:applying|your application)|(?:your )?application (?:has been |was )?(?:successfully )?(?:received|submitted|sent)|we(?:'ve| have) received your application)\b/i;
  const line = text
    .split(/\n/)
    .map((s) => s.trim())
    .find(
      (s) => said.test(s) && !/\b(?:not|failed|unable|error|if|when|once|unsuccessful)\b/i.test(s),
    );
  const path = new URL(url).pathname;
  const proofText =
    line?.slice(Math.max(0, line.search(said) - 100)).slice(0, 500) ||
    (/\/(?:confirmation|application[-_]submitted|thanks|thank[-_]?you|success)\/?$/i.test(path) ? path : null);
  return proofText ? { proofUrl: url, proofText } : null;
}
import type { ApplyStatus } from "../../../extension/src/lib/types.ts";
export function queueState(result: ApplyStatus, url: string) {
  switch (result.status) {
    case "needs_you":
    case "check_needed":
      return "needs_human";
    case "filled_dry_run":
      return "dry_run_done";
    case "skipped":
      return "failed";
    case "submitted":
      return result.proofUrl &&
        typeof result.proofText === "string" &&
        result.proofText.trim() &&
        sameJob(result.proofUrl, url) &&
        confirmation(result.proofUrl, result.proofText)
        ? "submitted"
        : null;
    default:
      return null;
  }
}
export function formFrame(frames: { frameId: number; result: number }[]) {
  return frames.filter((f) => f.result > 0).sort((a, b) => b.result - a.result)[0]?.frameId;
}
export function validPdf(bytes: Uint8Array, mime: string) {
  return (
    /^application\/pdf(?:;|$)/i.test(mime) &&
    bytes.length > 10 &&
    new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-" &&
    new TextDecoder().decode(bytes.slice(-1024)).includes("%%EOF")
  );
}
export function allowedSite(origin: string) {
  return origin === "https://jobhuntz.app" || origin === "https://www.jobhuntz.app";
}
