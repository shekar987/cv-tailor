// Run by hand with node scripts/refresh-sponsor-register.mjs, and by every Vercel
// build with --build: a release then carries that day's register. In a build any
// failure keeps the committed copy and never stops the release.
// Contains public sector information licensed under the Open Government Licence v3.0.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { sponsorNames } from "../src/lib/sponsorNames.mjs";

const publication = "https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers";

export function findRegister(html) {
  const files = [...html.matchAll(/href=["'](https:\/\/assets\.publishing\.service\.gov\.uk\/media\/[^"'?#]*?worker[^"'?#]*?(\d{4}-\d\d-\d\d)\.csv)["']/gi)]
    .map(([,url,date]) => ({url,date})).sort((a,b) => b.date.localeCompare(a.date));
  if (!files.length) throw new Error("No dated worker register found on GOV.UK");
  return files[0];
}

export function csvNames(csv) {
  // Read quoted commas, doubled quotes and embedded line breaks.
  const names = new Set();
  let column = -1, quoted = false, field = "", row = [];
  for (let i = 0; i <= csv.length; i++) {
    const c = csv[i] ?? "\n";
    if (c === '"') {
      if (quoted && csv[i+1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && (c === "," || c === "\n")) {
      row.push(field.trim());
      field = "";
      if (c === ",") continue;
      if (column < 0) {
        column = row.indexOf("Organisation Name");
        if (column < 0) throw new Error("Missing Organisation Name column");
      } else {
        for (const name of sponsorNames(row[column] ?? "")) names.add(name);
      }
      row = [];
    } else field += c;
  }
  if (quoted || !names.size) throw new Error("Incomplete or empty register");
  return [...names].sort();
}

// The new list replaces the old one only when it is newer and close to complete.
export function worthKeeping(next, previous) {
  if (next.names.length < 50000) return "the register is unexpectedly short";
  if (previous && next.date <= previous.date) return "we already have this register";
  if (previous && next.names.length < previous.names.length * 0.9) return "the register lost more than a tenth of its names";
  return null;
}

async function download(url, seconds) {
  const response = await fetch(url, { signal: AbortSignal.timeout(seconds * 1000) });
  if (!response.ok || !/^https:\/\/(?:www\.gov\.uk|assets\.publishing\.service\.gov\.uk)\//.test(response.url)) throw new Error("GOV.UK answered " + response.status);
  return new TextDecoder("utf8", { fatal: true }).decode(await response.arrayBuffer());
}

async function refresh(seconds) {
  const file = new URL("../data/sponsors.json.gz", import.meta.url);
  let previous = null;
  try { previous = JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")); } catch { /* first run */ }
  const { url, date } = findRegister(await download(publication, seconds));
  if (previous && date <= previous.date) return "Sponsor register: " + previous.date + " is still the newest.";
  const next = { date, names: csvNames(await download(url, seconds)) };
  const problem = worthKeeping(next, previous);
  if (problem) throw new Error(problem);
  const bytes = gzipSync(JSON.stringify(next), { level: 9 });
  mkdirSync(new URL("./", file), { recursive: true });
  const tmp = new URL("sponsors.tmp", file);
  writeFileSync(tmp, bytes);
  renameSync(tmp, file);
  return "Sponsor register: " + date + ", " + next.names.length + " names, " + bytes.length + " bytes.";
}

if (import.meta.main) {
  const build = process.argv.includes("--build");
  // A build on somebody's computer must not change a tracked file.
  if (build && !process.env.VERCEL) console.log("Sponsor register: refreshed on Vercel only.");
  else await refresh(build ? 30 : 90).then(console.log, (error) => {
    if (!build) throw error;
    console.log("Sponsor register: kept our copy (" + (error instanceof Error ? error.message : "unknown error") + ").");
  });
}
