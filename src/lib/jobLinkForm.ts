// Which form system an application went through, read from the job link's host only.
// lib/agent/ats detectAts is not reused: its answer is what apply_jobs.ats stores.
//
// applications has no link column. The link is the queued job's (apply_jobs.job_url),
// else one in the row's notes, where the extension and the sweeps write it.

export const OWN_SITE = "Employer's own site";
const MAX_LINK = 2000;

// [form, exact hosts, domains that count with anything in front of them]
const FORMS: [string, string[], string[]][] = [
  ["Greenhouse", [], ["greenhouse.io"]],
  ["Lever", ["jobs.lever.co", "jobs.eu.lever.co"], []],
  ["Ashby", ["jobs.ashbyhq.com"], []],
  ["Workable", [], ["workable.com"]],
  ["Workday", [], ["myworkdayjobs.com", "myworkdaysite.com"]],
  ["SmartRecruiters", [], ["smartrecruiters.com"]],
  ["Teamtailor", [], ["teamtailor.com"]],
  ["Pinpoint", [], ["pinpointhq.com"]],
  ["LinkedIn", ["lnkd.in"], ["linkedin.com"]],
  ["Indeed", [], ["indeed.com", "indeed.co.uk"]],
];

// Job sites and form systems with no row of their own. Calling these the
// employer's own site would be false, so linksForm says "not known".
const OTHER_JOB_SITES = [
  "reed.co.uk", "totaljobs.com", "cv-library.co.uk", "glassdoor.com", "glassdoor.co.uk", "adzuna.co.uk",
  "welcometothejungle.com", "otta.com", "monster.co.uk", "jobs.ac.uk", "gradcracker.com", "brightnetwork.co.uk",
  "bamboohr.com", "gem.com", "icims.com", "recruitee.com", "personio.com", "personio.de", "breezy.hr",
  "jobvite.com", "taleo.net", "oraclecloud.com", "successfactors.com", "successfactors.eu", "applytojob.com",
  "cwjobs.co.uk", "milkround.com", "targetjobs.co.uk", "prospects.ac.uk", "jobserve.com", "technojobs.co.uk", "ziprecruiter.com", "ziprecruiter.co.uk",
  "jooble.org", "talent.com", "wellfound.com", "ycombinator.com", "workinstartups.com", "hackajob.com", "cord.co", "dice.com", "efinancialcareers.co.uk",
  "guardian.com", "theguardian.com", "service.gov.uk", "jobs.nhs.uk", "trac.jobs", "tal.net", "beapplied.com", "rippling.com", "hibob.com", "join.com",
  "eightfold.ai", "avature.net", "adp.com", "ultipro.com", "zohorecruit.com", "zohorecruit.eu", "jazz.co", "ashbyhq.com", "lever.co",
  // A saved file, a form, a search page or a short link says nothing about the job's site.
  "google.com", "google.co.uk", "forms.gle", "goo.gl", "office.com", "sharepoint.com", "dropbox.com", "github.com", "notion.site", "notion.so",
  "bit.ly", "t.co", "tinyurl.com", "x.com", "twitter.com", "facebook.com", "instagram.com", "youtube.com",
];

const within = (host: string, domain: string) => host === domain || host.endsWith("." + domain);

function readLink(link: unknown): URL | null {
  if (typeof link !== "string") return null;
  let text = link.trim();
  if (!text || text.length > MAX_LINK || /\s/.test(text)) return null;
  // A saved link may have lost its "https://".
  if (!/^https?:\/\//i.test(text)) {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}(?:[/?#]|$)/i.test(text)) return null;
    text = "https://" + text;
  }
  try {
    const url = new URL(text);
    return /^[a-z0-9.-]+\.[a-z][a-z0-9-]+\.?$/.test(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

const hostOf = (url: URL) => (url.hostname.endsWith(".") ? url.hostname.slice(0, -1) : url.hostname);

/** The form a job link belongs to, "Employer's own site" for any other host, null without a usable link. */
export function linkForm(link: unknown): string | null {
  const url = readLink(link);
  if (!url) return null;
  const host = hostOf(url);
  return FORMS.find(([, hosts, domains]) => hosts.includes(host) || domains.some((d) => within(host, d)))?.[0] ?? OWN_SITE;
}

/** One form for these links, or null when there is none or they disagree. */
function linksForm(links: string[]): string | null {
  const forms = new Set<string>();
  const ownHosts = new Set<string>();
  let otherSite = false;
  for (const link of links) {
    const form = linkForm(link);
    if (!form) continue;
    if (form !== OWN_SITE) { forms.add(form); continue; }
    const host = hostOf(readLink(link)!);
    if (OTHER_JOB_SITES.some((site) => within(host, site))) otherSite = true;
    else ownHosts.add(host);
  }
  // Found on LinkedIn or Indeed, sent through the form system.
  if (forms.size > 1) { forms.delete("LinkedIn"); forms.delete("Indeed"); }
  if (forms.size) return forms.size === 1 ? [...forms][0] : null;
  return !otherSite && ownHosts.size === 1 ? OWN_SITE : null;
}

// "27 Dec 2026 12:01 ", what append_note puts in front of a line (lib/notesWrite).
const STAMP = /^\d{1,2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2} /;
const TRAILING = ".,;:!?";

/** Links in notes that can be the job's. Any other address in a sentence may be a news page or a profile. */
function noteLinks(notes: string): string[] {
  const links: string[] = [];
  for (const raw of notes.split(/\r?\n/)) {
    const line = raw.trim().replace(STAMP, "").trim();
    for (const match of line.matchAll(/https?:\/\/[^\s<>"'()[\]]+/gi)) {
      let link = match[0];
      while (TRAILING.includes(link[link.length - 1])) link = link.slice(0, -1);
      const form = linkForm(link);
      if (form === OWN_SITE && line !== match[0]) continue;
      // linkedin.com/in/... is a person, not a job.
      if (form === "LinkedIn" && !/^https?:\/\/[^/]+\/jobs\//i.test(link)) continue;
      links.push(link);
    }
  }
  return links;
}

/** The form for one tracker row: its queued job's link when there is one, else its notes. */
export function applicationForm(queued: string[] | undefined, notes: unknown): string | null {
  if (queued?.some((link) => linkForm(link))) return linksForm(queued);
  return typeof notes === "string" ? linksForm(noteLinks(notes)) : null;
}
