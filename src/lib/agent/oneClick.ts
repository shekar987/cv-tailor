export const boards = {
  "boards.greenhouse.io": "greenhouse",
  "job-boards.greenhouse.io": "greenhouse",
} as const;

export function boardOf(raw: string) {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.port || u.username || u.password || !Object.hasOwn(boards,u.hostname)) return null;
    return boards[u.hostname as keyof typeof boards];
  } catch { return null; }
}

type Candidate = { job_url: string; status: string; tailored_cv?: { stored: boolean } | null };
export function readyJobs<T extends Candidate>(jobs: T[]) {
  return jobs.filter(j => j.status === "queued" && j.tailored_cv?.stored && boardOf(j.job_url)).slice(0,10);
}
