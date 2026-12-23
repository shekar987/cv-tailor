// Run with node scripts/refresh-sponsor-register.mjs. Requires curl.
// Contains public sector information licensed under the Open Government Licence v3.0.
import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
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

function download(url) {
  const bytes = execFileSync("curl", ["--proto", "=https", "-fsSL", "--max-time", "90", url], { maxBuffer: 64 * 1024 * 1024 });
  return new TextDecoder("utf8", { fatal: true }).decode(bytes);
}

if (import.meta.main) {
  const {url,date} = findRegister(download(publication));
  const names = csvNames(download(url));
  if (names.length < 50000) throw new Error("Unexpectedly short register, keeping previous file");
  const bytes = gzipSync(JSON.stringify({date,names}), {level:9});
  const dir = new URL("../data/", import.meta.url);
  mkdirSync(dir, {recursive:true});
  const tmp = new URL("sponsors.tmp", dir);
  writeFileSync(tmp, bytes);
  renameSync(tmp, new URL("sponsors.json.gz", dir));
  console.log(date, names.length, "names,", bytes.length, "bytes");
}
