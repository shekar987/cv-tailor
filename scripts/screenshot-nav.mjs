/**
 * Captures the auth/login page at 375px and 1280px to verify the app renders.
 * Uses system Edge via Playwright's executablePath option (no browser download needed).
 *
 * Usage: node scripts/screenshot-nav.mjs [--out <dir>]
 */
import { chromium } from "playwright";
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve, join } from "node:path";

const outDir = (() => {
  const idx = process.argv.indexOf("--out");
  if (idx !== -1) return resolve(process.argv[idx + 1]);
  const today = new Date().toISOString().slice(0, 10);
  return resolve(`../jobhuntz-audit/${today}/screenshots`);
})();
mkdirSync(outDir, { recursive: true });

const BASE = "http://localhost:3100";
const widths = [375, 1280];

// Use system Edge if Playwright's own browser download hasn't run
const EDGE_PATH =
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";

const browser = await chromium.launch({ executablePath: EDGE_PATH });

for (const width of widths) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  await page.goto(`${BASE}/auth/login`, { waitUntil: "networkidle" });
  const filename = join(outDir, `login-${width}px.png`);
  await page.screenshot({ path: filename, fullPage: false });
  console.log("saved:", filename);
  await page.close();
}

await browser.close();
console.log("done");
