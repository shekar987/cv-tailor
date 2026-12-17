import { postingPageUrl } from "../importJob/parse.ts";
import { fromGreenhouse, fromLever, fromAshby } from "../importJob/sources.ts";

export type Board = { source: "greenhouse" | "lever" | "ashby"; slug: string; company: string };
export type Posting = {
  board: Board["source"]; slug: string; company: string; url: string;
  title: string; description: string; location: string; posted_at: string | null;
};

// https://docs.greenhouse.io/job-board.html
// https://github.com/lever/postings-api
// https://developers.ashbyhq.com/docs/public-job-posting-api
export function boardUrl({ source, slug }: Board) {
  if (!/^[a-z0-9][a-z0-9.-]*$/i.test(slug)) throw Error("Invalid board");
  switch (source) {
    case "greenhouse": return "https://boards-api.greenhouse.io/v1/boards/" + slug + "/jobs?content=true";
    case "lever": return "https://api.lever.co/v0/postings/" + slug + "?mode=json";
    case "ashby": return "https://api.ashbyhq.com/posting-api/job-board/" + slug;
  }
}

function asDate(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const date = new Date(value);
  return Number.isFinite(+date) ? date.toISOString() : null;
}

export function parseBoard(board: Board, payload: unknown): Posting[] {
  const { source, slug, company } = board;
  const rows = source === "lever" ? payload : (payload as { jobs?: unknown })?.jobs;
  if (!Array.isArray(rows)) throw Error("Invalid job list");
  const result: Posting[] = [];
  for (const row of rows) {
    if (!row || !row.id || !/^[a-z0-9_-]+$/i.test(String(row.id))) continue;
    if (source === "ashby" && row.isListed === false) continue;
    const ref = { source, board: slug, id: String(row.id).toLowerCase() };
    const parsed = source === "greenhouse" ? fromGreenhouse(ref, row)
      : source === "lever" ? fromLever(ref, row) : fromAshby(ref, { jobs: [row] });
    if (!parsed?.title || !parsed.location) continue;
    // Use the board's hosted form, never an arbitrary employer redirect.
    const url = postingPageUrl(ref);
    const published = source === "greenhouse" ? row.first_published
      : source === "lever" ? row.createdAt : row.publishedAt;
    const { title, description, location } = parsed;
    result.push({ title, company, board: source, slug, location, description, url, posted_at: asDate(published) });
  }
  return result;
}

export async function readBoard(board: Board, get = fetch) {
  const response = await get(boardUrl(board), {
    method: "GET", headers: { Accept: "application/json" }, redirect: "error",
    signal: AbortSignal.timeout(12000), cache: "no-store",
  });
  if (!response.ok) throw Error("Board unavailable: " + response.status);
  return parseBoard(board, await response.json());
}
