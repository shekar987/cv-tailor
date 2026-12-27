import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { sponsorNames } from "./sponsorNames.mjs";
import type { Eligibility } from "./knockouts";

let register: { date: string; names: Set<string> } | undefined;

// Lazy, once per server process. Throws when the file is missing: each caller decides.
function loadRegister() {
  if (!register) {
    const file = readFileSync(join(process.cwd(), "data/sponsors.json.gz"));
    const {date, names} = JSON.parse(gunzipSync(file).toString("utf8"));
    register = {
      date: new Date(date).toLocaleDateString("en-GB", {dateStyle:"long", timeZone:"UTC"}),
      names: new Set<string>(names),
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

// A missing file must never block a fit check.
export function sponsorNote(company: string, status: Eligibility["rightToWork"]["status"]) {
  if (status !== "needs_sponsorship" && status !== "time_limited") return null;
  return registerNote(company);
}

// Also used to filter the public jobs list regardless of the viewer’s visa status.
export function registerNote(company: string) {
  const keys: string[] = sponsorNames(company);
  if (!keys.length) return null;
  try {
    const current = loadRegister();
    return keys.some(key => current.names.has(key))
      ? "On the UK sponsor register (checked " + current.date + ")"
      : "Not found on the UK sponsor register. Check the company's legal name.";
  } catch {
    console.warn("Sponsor register unavailable");
    return null;
  }
}
