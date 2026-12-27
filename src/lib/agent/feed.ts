import xml from "xml-js";
import { htmlToPlainText } from "../importJob/text.ts";
import { postingPageUrl } from "../importJob/parse.ts";
import { fromGreenhouse, fromLever, fromAshby } from "../importJob/sources.ts";

export type Board = { source: "greenhouse" | "lever" | "ashby" | "pinpoint" | "teamtailor"; slug: string; company: string };
export type Posting = {
  external_id: string; first_seen_at?: string;
  board: Board["source"]; slug: string; company: string; url: string;
  title: string; description: string; location: string; posted_at: string | null;
};

// https://docs.greenhouse.io/job-board.html
// https://github.com/lever/postings-api
// https://developers.ashbyhq.com/docs/public-job-posting-api
export function boardUrl({ source, slug }: Board) {
  if (!/^[a-z0-9][a-z0-9.-]*$/i.test(slug)) throw Error("Invalid board");
  if ((source === "teamtailor" || source === "pinpoint") &&
      !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug)) throw Error("Invalid employer");
  switch (source) {
    case "teamtailor": return "https://" + slug + ".teamtailor.com/jobs.rss";
    case "pinpoint": return "https://" + slug + ".pinpointhq.com/postings.json";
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
  if (source === "teamtailor" || source === "pinpoint") return extraPostings(board, payload);
  const rows = source === "lever" ? payload : (payload as { jobs?: unknown })?.jobs;
  if (!Array.isArray(rows)) throw Error("Invalid job list");
  // All three endpoints are requested without a page limit. Never prune on a
  // provider error or a response that advertises another page.
  const info = payload as Record<string, unknown>;
  for (const part of [info, info.meta, info.pagination]) {
    if (!part || typeof part !== "object") continue;
    const page = part as Record<string, unknown>;
    if (page.error || page.success === false || page.next || page.next_page || page.nextPage ||
        page.hasMore || page.has_more || (page.total != null && page.total !== rows.length)) {
      throw Error("Incomplete job list");
    }
  }
  const seen = new Set<string>();
  const result: Posting[] = [];
  let unreadable = 0;
  for (const row of rows) {
    if (!row || !["string","number"].includes(typeof row.id) || !/^[a-z0-9_-]+$/i.test(String(row.id)))
      throw Error("Missing posting identity");
    if (source === "ashby" && row.isListed === false) continue;
    const ref = { source, board: slug, id: String(row.id).toLowerCase() };
    if (seen.has(ref.id)) throw Error("Duplicate posting identity");
    seen.add(ref.id);
    const parsed = source === "greenhouse" ? fromGreenhouse(ref, row)
      : source === "lever" ? fromLever(ref, row) : fromAshby(ref, { jobs: [row] });
    // One advert with no text or place is left out. It must not hide the employer's
    // other jobs: on 27 December one empty advert hid 18 UK jobs at Point72.
    if (!parsed?.title || !parsed.location) {
      unreadable++;
      continue;
    }
    // Use the board's hosted form, never an arbitrary employer redirect.
    const url = postingPageUrl(ref);
    const published = source === "greenhouse" ? row.first_published
      : source === "lever" ? row.createdAt : row.publishedAt;
    const { title, description, location } = parsed;
    result.push({ external_id: ref.id, title, company, board: source, slug, location, description, url, posted_at: asDate(published) });
  }
  // Many unreadable adverts mean the board changed its format: keep what we stored.
  if (unreadable * 5 > rows.length) throw Error("Incomplete posting");
  return result;
}

export async function readBoard(board: Board, get = fetch, signal = AbortSignal.timeout(10000)) {
  const response = await get(boardUrl(board), {
    method: "GET", headers: { Accept: board.source === "teamtailor" ? "application/rss+xml" : "application/json" }, redirect: "error",
    signal, cache: "no-store",
  });
  if (!response.ok) throw Error("Board unavailable: " + response.status);
  if (response.status !== 200 || response.headers.has("content-range") ||
      /rel="?next/i.test(response.headers.get("link") ?? "")) throw Error("Partial job list");
  if (board.source !== "teamtailor" && board.source !== "pinpoint") return parseBoard(board, await response.json());
  if (response.redirected || (response.url && response.url !== boardUrl(board)) ||
      response.headers.get("x-next-page") || /rel\s*=\s*["']?next/i.test(response.headers.get("link") ?? "")) {
    throw Error("Unexpected board response");
  }
  const body = await boundedText(response);
  const rows = parseBoard(board, board.source === "teamtailor" ? body : JSON.parse(body));
  const total = response.headers.get("x-total-count");
  if (total !== null && Number(total) !== rows.length) throw Error("Partial board");
  return rows;
}

async function boundedText(response: Response) {
  const limit = 5_000_000;
  const reader = response.body?.getReader();
  if (!reader) throw Error("Missing feed");
  const decoder = new TextDecoder("utf-8", {fatal:true});
  let bytes = 0, body = "";
  try {
    if (Number(response.headers.get("content-length")) > limit) throw Error("Large feed");
    for (;;) {
      const {done,value} = await reader.read();
      if (done) return body + decoder.decode();
      bytes += value.length;
      if (bytes > limit) throw Error("Large feed");
      body += decoder.decode(value, {stream:true});
    }
  } finally {
    await reader.cancel();
  }
}

function required(value: unknown) {
  if (typeof value !== "string" || !value.trim()) throw Error("Incomplete posting");
  return value.trim();
}

function extraPostings(board: Board, payload: unknown): Posting[] {
  const origin = new URL(boardUrl(board)).origin;
  const rows = board.source === "teamtailor" ? teamtailor(required(payload), origin) : pinpoint(payload, origin);
  const ids = new Set<string>(), urls = new Set<string>();
  return rows.map(row => {
    if (ids.has(row.external_id) || urls.has(row.url)) throw Error("Duplicate posting");
    ids.add(row.external_id);
    urls.add(row.url);
    return {...row, board:board.source, company:board.company, slug:board.slug};
  });
}

function teamtailor(body: string, origin: string) {
  if (!body.endsWith("</rss>") || /<!DOCTYPE|<!ENTITY/i.test(body)) throw Error("Invalid RSS document");
  type Element = import("xml-js").Element;
  const children = (node: Element) => node.elements?.filter(e=>e.type==="element") ?? [];
  function one(node: Element, name: string) {
    const found = children(node).filter(e=>e.name===name);
    if (found.length !== 1) throw Error("Invalid RSS " + name);
    return found[0];
  }
  function value(node: Element, name: string) {
    return required(one(node,name).elements?.map(e=>e.text ?? e.cdata ?? "").join(""));
  }
  const doc = xml.xml2js(body,{compact:false}) as Element;
  const root = one(doc,"rss");
  const channel = one(root,"channel");
  if (children(doc).length !== 1 || children(root).length !== 1 ||
      value(channel,"link") !== origin+"/jobs" ||
      children(channel).some(e=>!["title","description","link","item"].includes(e.name ?? ""))) {
    throw Error("Unexpected RSS channel");
  }
  value(channel,"title");
  const items = children(channel).filter(e=>e.name==="item");
  // A round 100 can be the provider's RSS window. Never prune from a capped list.
  if (items.length >= 100) throw Error("Possibly capped RSS feed");
  return items.map(item=>{
    const url = value(item,"link");
    const match = /^\/jobs\/(\d+)(?:-[^/?#\\\s]+)?$/.exec(url.slice(origin.length));
    const posted_at = asDate(value(item,"pubDate"));
    if (!url.startsWith(origin+"/") || !match || !posted_at) throw Error("Invalid RSS posting");
    const places = children(one(item,"tt:locations")).map(place=>{
      if (place.name !== "tt:location") throw Error("Invalid place");
      const country = value(place,"tt:country");
      const city = one(place,"tt:city").elements?.map(e=>e.text ?? e.cdata ?? "").join("").trim() || value(place,"tt:name");
      return {country, label:city === country ? city : city+", "+country};
    });
    const uk = places.filter(p=>p.country==="United Kingdom");
    const location = required((uk.length ? uk : places).map(p=>p.label).sort().join(" / "));
    // Syndicated introductions are not evidence for a CV verdict.
    return {external_id:match[1], title:value(item,"title"), location, url, posted_at, description:""};
  });
}

function pinpoint(payload: unknown, origin: string) {
  // This endpoint returns just data. Fail closed if it starts returning paging or error metadata.
  const rows = (payload as {data?:unknown})?.data;
  if (!Array.isArray(rows) || Object.keys(payload as object).length !== 1) throw Error("Incomplete Pinpoint list");
  return rows.map(row=>{
    const url = required(row.url);
    const path = required(row.path);
    const external_id = required(row.id);
    if (!/^\d+$/.test(external_id) || url !== origin+path ||
        !/^\/en\/postings\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(path)) throw Error("Invalid Pinpoint posting");
    const sections = [required(row.description),row.key_responsibilities,row.skills_knowledge_expertise,row.benefits];
    const description = required(sections.filter(s=>s!=null && s!=="").map(s=>htmlToPlainText(required(s))).join("\n\n"));
    return {external_id, title:required(row.title), location:required(row.location?.name), description, url, posted_at:null};
  });
}
