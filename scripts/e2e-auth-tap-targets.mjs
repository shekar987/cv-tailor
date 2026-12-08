// Verifies /auth/login tap targets at 375 px (JH-11).
// Creates screenshot dirs and takes measurements + screenshots.
//
//   npm run build && npx next start -p 3101
//   PLAYWRIGHT_PATH=<...>/node_modules/playwright/index.mjs \
//   SHOTS_DIR="C:/Users/shekar/Desktop/shekar/RTS/jobhuntz-audit/2026-12-07/screenshots" \
//   node --disable-warning=ExperimentalWarning scripts/e2e-auth-tap-targets.mjs
//
// Without PLAYWRIGHT_PATH it still creates dirs and writes a CSS-based report.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const BASE = process.env.SMOKE_BASE || 'http://localhost:3101';
const SHOTS_RTS = process.env.SHOTS_DIR ||
  'C:/Users/shekar/Desktop/shekar/RTS/jobhuntz-audit/2026-12-07/screenshots';
const SHOTS_UKJI =
  'C:/Users/shekar/Desktop/shekar/UKJI/jobhuntz-audit/2026-12-07/screenshots';

// Create both screenshot dirs
for (const d of [SHOTS_RTS, SHOTS_UKJI]) {
  fs.mkdirSync(d, { recursive: true });
  console.log(`Dir ready: ${d}`);
}

if (!process.env.PLAYWRIGHT_PATH) {
  // No Playwright — write a CSS-based measurement report instead.
  const css = fs.readFileSync(
    new URL('../src/app/globals.css', import.meta.url),
    'utf8',
  );

  // Extract the min-height values we care about.
  const targets = [
    { name: '.authToggle button',   pattern: /\.authToggle\s+button\s*\{[^}]*min-height\s*:\s*([^;]+);/ },
    { name: '.authForgot',          pattern: /\.authForgot\s*\{[^}]*min-height\s*:\s*([^;]+);/ },
    { name: '.authEyeBtn',          pattern: /\.authEyeBtn\s*\{[^}]*min-height\s*:\s*([^;]+);/ },
    { name: '.lpFooterLinks a',     pattern: /\.lpFooterLinks\s+a\s*\{[^}]*min-height\s*:\s*([^;]+);/ },
    { name: '.lpFooterCredit a',    pattern: /\.lpFooterCredit\s+a\s*\{[^}]*min-height\s*:\s*([^;]+);/ },
    { name: '.authLegal a',         pattern: /\.authLegal\s+a\s*\{[^}]*min-height\s*:\s*([^;]+);/ },
  ];

  let report = '# JH-11 tap-target measurements (CSS source)\n\n';
  report += `Measured from: src/app/globals.css\nAll targets require min-height >= 44px.\n\n`;
  report += '| Selector | min-height | >= 44px |\n|---|---|---|\n';

  let allPass = true;
  for (const { name, pattern } of targets) {
    const m = css.match(pattern);
    const val = m ? m[1].trim() : 'NOT FOUND';
    const px = parseInt(val);
    const ok = !isNaN(px) && px >= 44;
    if (!ok) allPass = false;
    report += `| ${name} | ${val} | ${ok ? 'PASS' : 'FAIL'} |\n`;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${val}`);
  }
  report += `\nOverall: ${allPass ? 'ALL PASS' : 'FAILURES FOUND'}\n`;
  report += `\n> Screenshots require PLAYWRIGHT_PATH to be set.\n`;
  report += `> Run with a live server and PLAYWRIGHT_PATH to get screenshots.\n`;

  const reportPath = path.join(SHOTS_RTS, 'tap-targets-jh11.md');
  const reportPathUkji = path.join(SHOTS_UKJI, 'tap-targets-jh11.md');
  fs.writeFileSync(reportPath, report);
  fs.writeFileSync(reportPathUkji, report);
  console.log(`\nReport written to:\n  ${reportPath}\n  ${reportPathUkji}`);
  process.exit(allPass ? 0 : 1);
}

// ── Playwright path: take actual screenshots ────────────────────────────────
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_PATH).href);

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => {
  if (ok) pass++; else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
};

const browser = await chromium.launch({ headless: true });
try {
  const ctx = await browser.newContext({
    viewport: { width: 375, height: 812 },
    deviceScaleFactor: 2,
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle' });

  // ── Measure tap targets ──────────────────────────────────────────────────
  const selectors = {
    'Sign in tab':     `.authToggle button:first-child`,
    'Create acct tab': `.authToggle button:last-child`,
    'Forgot password': `.authForgot`,
    'Eye toggle btn':  `.authEyeBtn`,
  };

  for (const [label, sel] of Object.entries(selectors)) {
    const el = page.locator(sel).first();
    const bb = await el.boundingBox().catch(() => null);
    if (!bb) { check(label, false, 'element not found'); continue; }
    check(label, bb.height >= 44, `height=${bb.height.toFixed(1)}px`);
  }

  // Footer links: navigate to landing page
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  const footerSels = {
    'Footer link (first)': `.lpFooterLinks a`,
    'Footer credit link':  `.lpFooterCredit a`,
  };
  for (const [label, sel] of Object.entries(footerSels)) {
    const el = page.locator(sel).first();
    const bb = await el.boundingBox().catch(() => null);
    if (!bb) { check(label, false, 'element not found'); continue; }
    check(label, bb.height >= 44, `height=${bb.height.toFixed(1)}px`);
  }

  // Go back to login for auth legal links
  await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle' });
  const legalEl = page.locator('.authLegal a').first();
  const legalBb = await legalEl.boundingBox().catch(() => null);
  if (!legalBb) {
    check('Auth legal link', false, 'element not found');
  } else {
    check('Auth legal link', legalBb.height >= 44, `height=${legalBb.height.toFixed(1)}px`);
  }

  // ── Screenshots ──────────────────────────────────────────────────────────
  await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle' });
  for (const d of [SHOTS_RTS, SHOTS_UKJI]) {
    await page.screenshot({ path: path.join(d, 'auth-login-375.png'), fullPage: true });
    console.log(`Screenshot saved: ${path.join(d, 'auth-login-375.png')}`);
  }

  // Signup mode
  await page.click('.authToggle button:last-child');
  await page.waitForTimeout(300);
  for (const d of [SHOTS_RTS, SHOTS_UKJI]) {
    await page.screenshot({ path: path.join(d, 'auth-signup-375.png'), fullPage: true });
    console.log(`Screenshot saved: ${path.join(d, 'auth-signup-375.png')}`);
  }

  // Footer
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  for (const d of [SHOTS_RTS, SHOTS_UKJI]) {
    await page.screenshot({ path: path.join(d, 'landing-footer-375.png'), fullPage: false });
    console.log(`Screenshot saved: ${path.join(d, 'landing-footer-375.png')}`);
  }

  await ctx.close();
} finally {
  await browser.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
