// One job a visitor found somewhere else, checked against their CV before they have an account
// (JH-150). `job` is the text of the advert or a link to it. Nothing is stored or logged.
//
// SECURITY: this route is open to anyone, so it never fetches the address it is given. A link is
// read only as far as the board and the job number in it (lib/importJob/parse), and the request
// goes to that board's own fixed address. fetchPage refuses every other host, on each redirect too.
import { NextRequest } from "next/server";
import { declaresMoreThan, readJsonBody, invalidBody } from "@/lib/routeAuth";
import { linkIn, visitorCheck, MIN_ADVERT_CHARS, type Advert } from "@/lib/agent/visitorCheck";
import { fetchPage } from "@/lib/fetchPage";
import { fetchJobFromUrl, type JobFetcher } from "@/lib/importJob/fetchJob";
import { isImportFetchHost, parseJobUrl } from "@/lib/importJob/parse";
import { MAX_ADVERT_CHARS } from "@/lib/limits";
import { asVisitor } from "@/lib/visitor";
import { fromElsewhere, reply, tooMany } from "@/lib/visitorRoute";

export const runtime = "nodejs";
export const maxDuration = 30;

// 20,000 characters of CV and as many of advert, at worst six bytes each once written as JSON.
const MAX_BODY = 250_000;
const FAILED = "We could not check that job. Please try again.";
const NOT_READ = "We cannot read that site. Paste the job text instead.";
const NOT_NOW = "We could not read that job just now. Paste the job text instead.";

// Any refused or broken fetch is null, without a line in the log: the link says which job they want.
const fetcher: JobFetcher = async (url, { maxBytes, followRedirects }) => {
  try {
    const page = await fetchPage(url, { timeoutMs: 8_000, maxBytes, followRedirects, allowHost: isImportFetchHost });
    return { status: page.status, body: page.body, url: page.url };
  } catch {
    return null;
  }
};

export async function POST(req: NextRequest) {
  if (fromElsewhere(req)) return reply({ error: FAILED }, 403);
  if (declaresMoreThan(req, MAX_BODY)) return reply({ error: "That text is too long. Paste only the job." }, 413);
  const body = await readJsonBody(req);
  const visitor = asVisitor(body?.visitor);
  if (!body || !visitor || typeof body.job !== "string") return invalidBody();
  const given = body.job.trim();
  if (!given) return reply({ error: "Paste a job link or the job text first." }, 400);
  if (given.length > MAX_ADVERT_CHARS) return reply({ error: "That text is too long. Paste only the job." }, 413);
  const link = linkIn(given);
  if (link ? !parseJobUrl(link) : given.length < MIN_ADVERT_CHARS) {
    return reply({ error: link ? NOT_READ : "That is too short to check. Paste the whole advert, or its link." }, 422);
  }
  const busy = await tooMany(req, "try-check", "make a free account");
  if (busy) return busy;

  try {
    let advert: Advert = { text: given };
    if (link) {
      const found = await fetchJobFromUrl(link, fetcher);
      if (!found.ok) return reply({ error: found.errorType === "not_found" ? "There is no job at that link. It may have closed." : NOT_NOW }, 422);
      advert = { company: found.job.company, title: found.job.title, location: found.job.location, text: found.job.description };
    }
    return reply(visitorCheck(visitor, advert));
  } catch (error) {
    console.error("Check without an account failed:", error instanceof Error ? error.name : "unknown");
    return reply({ error: FAILED }, 503);
  }
}
