// Softer company comparison for the read-only pre-apply check only.
// Import-free, so node:test can run it (tests/companyNearMatch).
//
// sameCompany (lib/companyRules) compares the whole name and stays the rule
// for a duplicate or a company cap. This pass only warns. It folds case,
// punctuation, whitespace, "&" / "and", a leading "the", and trailing legal
// or brand suffixes, then asks whether one name is a whole-word prefix of
// the other. "Wise" is a prefix of "Wise Owl Consulting"; that is a warning,
// not a block. "Meta" is not a prefix of "Metaphor".
//
// A website match is the registrable domain (corgi.com, corgi.co.uk). Mail
// hosts and job-board hosts are not a company: every Greenhouse posting
// shares greenhouse.io, and a Gmail address is the inbox, not the employer.

const TRAILING_SUFFIXES = new Set([
  "ltd",
  "limited",
  "llp",
  "plc",
  "inc",
  "group",
  "uk",
  "technologies",
  "labs",
  "ai",
  "com",
  "io",
]);

/** Name folded for the near pass: suffixes only come off the end, and never the last remaining word. */
export function normalizeNearCompanyName(name: string | null | undefined): string {
  const tokens = (name || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((token) => token && token !== "the");
  while (tokens.length > 1 && TRAILING_SUFFIXES.has(tokens[tokens.length - 1])) tokens.pop();
  return tokens.join(" ");
}

/**
 * True when the folded names are equal, or one is a whole-word prefix of the
 * other. Equal names that sameCompany already treats as one company are the
 * strict path's job; this still reports them so a caller can decide.
 */
export function nearCompanyNames(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizeNearCompanyName(a);
  const y = normalizeNearCompanyName(b);
  if (!x || !y) return false;
  const xWords = x.split(" ");
  const yWords = y.split(" ");
  const [shorter, longer] = xWords.length <= yWords.length ? [xWords, yWords] : [yWords, xWords];
  return shorter.every((word, index) => longer[index] === word);
}

// Two-label public suffixes we actually see on UK (and a few other) postings.
// Anything else keeps the last two labels (example.com).
const MULTI_PART_SUFFIXES = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "gov.uk",
  "me.uk",
  "net.uk",
  "ltd.uk",
  "plc.uk",
  "com.au",
  "net.au",
  "org.au",
  "co.nz",
  "org.nz",
  "co.za",
  "com.br",
  "com.mx",
  "co.jp",
  "com.sg",
  "co.in",
  "com.tr",
  "co.kr",
]);

// Registrable domains that do not identify one employer.
const SHARED_ROOTS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "yahoo.com",
  "yahoo.co.uk",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
  "live.com",
  "aol.com",
  "mail.com",
  "greenhouse.io",
  "lever.co",
  "ashbyhq.com",
  "workable.com",
  "workablemail.com",
  "smartrecruiters.com",
  "myworkdayjobs.com",
  "workday.com",
  "linkedin.com",
  "lnkd.in",
  "indeed.com",
  "bamboohr.com",
  "teamtailor.com",
  "gem.com",
  "icims.com",
  "pinpointhq.com",
  "jobvite.com",
  "recruitee.com",
  "personio.com",
  "personio.de",
  "glassdoor.com",
  "reed.co.uk",
  "totaljobs.com",
  "taleo.net",
  "successfactors.com",
]);

function hostOf(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().toLowerCase();
  if (!text || text.length > 2048) return null;
  if (!text.includes("://") && text.includes("@")) {
    const domain = text.split("@").pop()?.replace(/[>)\s].*$/, "").replace(/\.$/, "") ?? "";
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return null;
    return domain.replace(/^www\./, "");
  }
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:/.test(text) ? text : `https://${text}`;
    const url = new URL(withScheme.split(/\s/)[0]);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
    if (!host.includes(".") || !/^[a-z0-9.-]+$/.test(host)) return null;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
    return host;
  } catch {
    return null;
  }
}

function registrable(host: string): string | null {
  const labels = host.split(".").filter(Boolean);
  if (labels.length < 2) return null;
  const lastTwo = labels.slice(-2).join(".");
  if (MULTI_PART_SUFFIXES.has(lastTwo) && labels.length >= 3) return labels.slice(-3).join(".");
  return lastTwo;
}

/**
 * The registrable domain of a URL, a bare host, or an email address.
 * Null for empty text, an address we cannot read, or a shared mail / job-board host.
 */
export function companyRootDomain(value: string | null | undefined): string | null {
  const host = hostOf(value);
  if (!host) return null;
  const root = registrable(host);
  if (!root || SHARED_ROOTS.has(root)) return null;
  return root;
}
