import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { sponsorNames } from "./sponsorNames.mjs";
import { createSponsorMatcher } from "./sponsorMatch.ts";
import type { Eligibility } from "./knockouts";

let register: { date: string; match: ReturnType<typeof createSponsorMatcher> } | undefined;

// Lazy, once per server process. Throws when the file is missing: each caller decides.
function loadRegister() {
  if (!register) {
    const file = readFileSync(join(process.cwd(), "data/sponsors.json.gz"));
    const {date, names} = JSON.parse(gunzipSync(file).toString("utf8"));
    register = {
      date: new Date(date).toLocaleDateString("en-GB", {dateStyle:"long", timeZone:"UTC"}),
      match: createSponsorMatcher(names),
    };
  }
  return register;
}

/** The day of our copy ("23 December 2026"), for /how-we-check. Null without the file. */
export function registerDate(): string | null {
  try {
    return loadRegister().date;
  } catch {
    return null;
  }
}

export function advertSponsorNote(company: string, status: Eligibility["rightToWork"]["status"]) {
  if (!company.trim() && (status === "needs_sponsorship" || status === "time_limited"))
    return "The employer is not named. We cannot check the sponsor register.";
  return sponsorNote(company, status);
}

// A missing file must never block a fit check.
export function sponsorNote(company: string, status: Eligibility["rightToWork"]["status"]) {
  if (status !== "needs_sponsorship" && status !== "time_limited") return null;
  return registerNote(company);
}

// Also used to filter the public jobs list regardless of the viewer’s visa status.
export function registerNote(company: string) {
  if (!sponsorNames(company).length) return null;
  try {
    const { date, match } = loadRegister();
    const found = match(company);
    // jobsBoard.ts reads the first words. A missing name proves nothing, so the note says so.
    if (!found) return "Not found on the UK sponsor register under this name. It may be listed under another legal name.";
    return "On the UK sponsor register" + (found.legalName ? " as " + found.legalName : "") + " (checked " + date + ")";
  } catch {
    console.warn("Sponsor register unavailable");
    return null;
  }
}
