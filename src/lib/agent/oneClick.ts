/** Raised when the site and the extension must change together. Older extensions are asked to update. */
export const PROTOCOL = 3;
/** The extension that jobhuntz-extension.zip holds. An older one still fills forms, but cannot apply in one click. */
export const EXTENSION_VERSION = "0.5.1";
/** Set only when the public Chrome Web Store listing is live. */
export const STORE_URL: string = "";
/** Older than the newest, or too old to say. */
export const behind = (version: string | undefined) =>
  !version || version.localeCompare(EXTENSION_VERSION, "en", { numeric: true }) < 0;

/** The first extension that tells which answers are ours and names its version. Without that nothing may be sent on a click. */
export const sendsInOneClick = (version: string | undefined) => !!version && version.localeCompare("0.5.0", "en", { numeric: true }) >= 0;

import { pinpointHost, pinpointId } from "../pinpointHost.ts";

export const boards = {
  "jobs.lever.co": "lever",
  "jobs.eu.lever.co": "lever",
  "jobs.ashbyhq.com": "ashby",
  "apply.workable.com": "workable",
  "boards.greenhouse.io": "greenhouse",
  "job-boards.greenhouse.io": "greenhouse",
} as const;

// Same hosts parse.ts already accepts: one DNS label under teamtailor.com,
// never Teamtailor's own names, never a lookalike, never an employer's own domain.
const TEAMTAILOR_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.teamtailor\.com$/;
const TEAMTAILOR_RESERVED = new Set(["www", "app", "api", "support", "docs", "status"]);
export function teamtailorHost(hostname: string) {
  const host = hostname.toLowerCase();
  return TEAMTAILOR_HOST_RE.test(host) && !TEAMTAILOR_RESERVED.has(host.slice(0, -".teamtailor.com".length));
}

/** Said when a link is refused, before a CV is made for a form nobody can fill. */
export const UNSUPPORTED_SITE = "We cannot fill forms on this site yet, only Greenhouse, Lever, Ashby, Workable, Teamtailor and Pinpoint. Open the job in Tailor for a CV, then apply on the employer’s site.";

export function boardOf(raw: string) {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.port || u.username || u.password) return null;
    if (Object.hasOwn(boards, u.hostname)) return boards[u.hostname as keyof typeof boards];
    if (pinpointHost(u.hostname)) return "pinpoint";
    return teamtailorHost(u.hostname) ? "teamtailor" : null;
  } catch {
    return null;
  }
}

const TEAMTAILOR_JOB = /^(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/jobs\/(\d{1,12})(?:-[A-Za-z0-9-]*)?(?:\/applications\/new)?\/?$/i;

function advert(raw: string) {
  const board = boardOf(raw);
  if (!board) return null;
  const url = new URL(raw);
  if (board === "pinpoint") {
    const id = pinpointId(url.pathname);
    return id ? { board, employer:url.hostname, id } : null;
  }
  if (board === "teamtailor") {
    const id = TEAMTAILOR_JOB.exec(url.pathname)?.[1] ?? null;
    return { board, employer: url.hostname.toLowerCase(), id };
  }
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
  if (provider === "pinpoint") {
    const id = pinpointId(path);
    if (!id) return null;
    url.pathname = "/en/postings/"+id+"/applications/new";
  }
  if (provider === "lever" && /^\/[^/]+\/[^/]+$/.test(path)) url.pathname = path + "/apply";
  if (provider === "ashby" && /^\/[^/]+\/[^/]+$/.test(path)) url.pathname = path + "/application";
  if (provider === "workable" && /^\/[^/]+\/j\/[^/]+$/.test(path)) url.pathname = path + "/apply/";
  if (provider === "teamtailor" && TEAMTAILOR_JOB.test(path) && !/\/applications\/new$/i.test(path))
    url.pathname = path + "/applications/new";
  return url.href;
}

/** Some employers send their Greenhouse link on to their own site, which we have no permission to open.
 *  Greenhouse keeps the same form at an address made for embedding, and that one stays put. */
export function embeddedForm(raw: string) {
  const job = advert(raw);
  return job?.board === "greenhouse" && job.employer && /^\d+$/.test(job.id ?? "") && !new URL(raw).pathname.startsWith("/embed")
    ? `https://job-boards.greenhouse.io/embed/job_app?for=${encodeURIComponent(job.employer)}&token=${job.id}` : null;
}

type Candidate = { by_hand?: boolean; appliedBefore?: {date:string}; applicationFlags?: {referralPending:boolean}; job_url: string; status: string; tailored_cv?: { stored: boolean } | null };
export function readyJobs<T extends Candidate>(jobs: T[]) {
  return jobs.filter((j) => !j.by_hand && !j.appliedBefore && !j.applicationFlags?.referralPending && j.status === "queued" && j.tailored_cv?.stored && boardOf(j.job_url)).slice(0, 10);
}
export function confirmation(url: string, text: string) {
  const board = boardOf(url);
  if (!board) return null;
  if (board === "pinpoint") {
    const proofText = text.split(/\r?\n/).map(s=>s.trim()).find(s=>
      /^(?:thank(?:s| you) for (?:applying|your application)|your application (?:has been |was )?(?:successfully )?(?:submitted|received)|we(?:'ve| have) received your application)[.!]?$/i.test(s));
    return proofText && pinpointId(new URL(url).pathname) ? {proofUrl:url,proofText} : null;
  }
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
    // Teamtailor's thanks-page address was not observed, so a path alone is never proof.
    (board !== "teamtailor" && /\/(?:confirmation|application[-_]submitted|thanks|thank[-_]?you|success)\/?$/i.test(path) ? path : null);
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
