// Honesty checks for the home page source (JH-23, 12 Dec 2026).
// No invented numbers, no percentages, no real company names, no "3x" claims.
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { withServerOnly } from './support/serverOnly.mjs';

const src = readFileSync(
  new URL('../src/app/(home)/page.tsx', import.meta.url),
  'utf8'
);

// Real company names that must never appear on the landing page.
const REAL_COMPANY_DENYLIST = [
  'google', 'amazon', 'microsoft', 'apple', 'meta', 'netflix',
  'spotify', 'stripe', 'monzo', 'revolut', 'wise', 'klarna',
  'airbnb', 'uber', 'deliveroo', 'shopify', 'atlassian',
];

describe('homeHonesty (JH-23)', () => {
  it('no "%" character appears in the page source', () => {
    // Allow %2F etc. in the signup URL only (URL-encoded slash).
    // Strip the signup URL constant before checking for literal %.
    const withoutSignup = src.replace(/\/auth\/signup[^"']*/g, '');
    assert.ok(
      !withoutSignup.includes('%'),
      'Found "%" in the home page — no percentage claims allowed'
    );
  });

  it('no "3x" or "Nx" performance multiplier claims appear', () => {
    assert.ok(
      !/\b\d+x\b/.test(src),
      'Found an Nx multiplier claim — remove it'
    );
  });

  it('no real company names appear in the page source', () => {
    // Use a pattern that refuses a match preceded by a letter or hyphen
    // so CSS class names like "jh-meta" do not trigger "meta".
    for (const name of REAL_COMPANY_DENYLIST) {
      const pattern = new RegExp(`(?<![a-z-])${name}(?![a-z])`, 'i');
      assert.ok(
        !pattern.test(src),
        `Found real company name "${name}" in home page`
      );
    }
  });

  it('shows no example numbers, and says before sign-up what the site cannot do yet', () => {
    assert.doesNotMatch(src, /Example numbers|jh-count/);
    const notYet = src.slice(src.indexOf('Not yet'));
    assert.match(notYet, /needs Chrome on a computer\. You add our extension by hand/);
    assert.match(notYet, /Workday and some other forms you fill yourself/);
    assert.match(notYet, /Most jobs in the list are software jobs/);
  });

  it('starts with the CV: one main button, a link that works before the page has loaded', () => {
    assert.equal([...src.matchAll(/jh-btn--primary/g)].length, 1);
    // The CV and the jobs come before the account (JH-118).
    assert.match(src, /<a href=\{signedIn \? "\/jobs" : "\/try"\} className="jh-btn jh-btn--primary hp-cta">/);
    assert.match(src, /no account needed/);
    assert.match(src, /<details className="hp-paste">\s*<summary>Or paste a job<\/summary>/);
    assert.match(src, /Nothing goes to an employer before you press\./);
  });

  it('no user-count or interview-rate claims appear', () => {
    // Disallow phrases like "X users", "X interviews", "X% faster"
    assert.ok(
      !/ \d+ users\b/i.test(src),
      'Found a user count claim — remove it'
    );
    assert.ok(
      !/ \d+% /.test(src),
      'Found a percentage claim — remove it'
    );
  });
});

// ── /how-we-check (JH-89) ───────────────────────────────────────────────────
// The page is rendered, not read as source: the register's date comes from the data file.
async function methodPage() {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { default: Page } = await withServerOnly(() => import('../src/app/how-we-check/page.tsx'));
  const html = renderToStaticMarkup(createElement(Page));
  const article = html.slice(html.indexOf('<article'), html.indexOf('</article>'));
  const text = article.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').trim();
  return { html, text };
}

describe('how we check (JH-89)', () => {
  it('says plainly why there is no match percentage', async () => {
    const { text } = await methodPage();
    assert.ok(text.includes("We do not give a match percentage. Employers' systems do not share one, so any number would be ours, not theirs."));
    assert.doesNotMatch(text, /%|per cent|\b\d+x\b/i);
  });

  it('says company research gives a verdict in words with its reasons, as our own reading (JH-98)', async () => {
    const { text } = await methodPage();
    const last = text.slice(text.indexOf('Company research'));
    assert.match(last, /verdict in words/);
    assert.match(last, /reasons/);
    assert.match(last, /our own reading/);
    assert.doesNotMatch(last, /\d|scor/i);
  });

  it('covers the seven checks, each with what it reads, cannot tell and never does', async () => {
    const { html, text } = await methodPage();
    const checks = [...html.matchAll(/<h2>([^<]+)<\/h2>/g)].map((m) => m[1]);
    assert.deepEqual(checks, ['Eligibility conditions', 'Sponsor register', 'Pay and visas', 'The application form', 'Claims in your CV and letter', 'Wording you ruled out', 'Search terms']);
    for (const label of ['Reads:', 'Cannot tell:', 'Never:']) {
      assert.equal(text.split(label).length - 1, checks.length, label);
    }
  });

  it('gives the pay a visa usually needs with its date and GOV.UK links, and promises nothing (JH-142)', async () => {
    const pay = await import('../src/lib/visaSalary.ts');
    const { html, text } = await methodPage();
    const item = text.slice(text.indexOf('Pay and visas'), text.indexOf('The application form'));
    assert.match(item, /£41,700 ?, for some people £33,400 \(GOV\.UK, 28 December 2026\)/);
    assert.match(item, /unstated pay, or the job's going rate/);
    assert.match(item, /Never: says you will or will not get a visa\./);
    for (const url of [pay.VISA_PAY_URL, pay.VISA_PAY_LESS_URL]) assert.ok(html.includes(`href="${url}"`), url);
  });

  it("gives the register's own date, from the file the check reads", async () => {
    const { gunzipSync } = await import('node:zlib');
    const file = readFileSync(new URL('../data/sponsors.json.gz', import.meta.url));
    const { date } = JSON.parse(gunzipSync(file).toString('utf8')) as { date: string };
    const shown = new Date(date).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' });
    const { text } = await methodPage();
    assert.ok(text.includes(shown), `expected the register date ${shown}`);
  });

  it('is short, names no other product and quotes no outside research', async () => {
    const { text } = await methodPage();
    assert.ok(text.split(' ').length < 400, `${text.split(' ').length} words`);
    assert.doesNotMatch(text, /teal|jobscan|simplify|careerset|jobright|huntr|rezi|kickresume|enhancv|lazyapply|sonara|loopcv/i);
    assert.doesNotMatch(text, /research shows|studies|survey|on average|\bATS\b/i);
    for (const name of REAL_COMPANY_DENYLIST) assert.doesNotMatch(text, new RegExp(`\\b${name}\\b`, 'i'));
  });

  it('is public, in the sitemap and open to crawlers', async () => {
    const { default: sitemap } = await import('../src/app/sitemap.ts');
    const { default: robots } = await import('../src/app/robots.ts');
    assert.ok(sitemap().some((entry) => entry.url === 'https://www.jobhuntz.app/how-we-check'));
    const rules = robots().rules as { allow: string[]; disallow: string[] };
    assert.ok(rules.allow.includes('/how-we-check'));
    assert.ok(!rules.disallow.some((path) => '/how-we-check'.startsWith(path)));
    const proxy = readFileSync(new URL('../src/lib/supabase/proxy.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(proxy, /how-we-check/);
  });
});

// Each promise on the page, held against the code that keeps it.
describe('how we check: the promises hold in the code (JH-89)', () => {
  it('an answer not given is left for the user, never a pass or a fail', async () => {
    const { compareGates, detectGates, EMPTY_ELIGIBILITY } = await import('../src/lib/knockouts.ts');
    const gates = detectGates('You must hold active SC clearance. A 2:1 degree is required. You must have at least 3 years of experience.');
    assert.ok(gates.length >= 2);
    for (const { verdict } of compareGates(gates, EMPTY_ELIGIBILITY)) assert.equal(verdict, 'unknown');
  });

  it('a number the main CV does not show holds the download; one it shows does not', async () => {
    const { checkClaims } = await import('../src/lib/claims.ts');
    const { claimsDownloadHeld } = await import('../src/lib/claimsHold.ts');
    const registry = { version: 1 as const, skills: [{ name: 'Python', level: 'production' as const, confirmed: true }], confirmedAt: '2026-12-01', seededFrom: null };
    const main = 'Cut API response times by 25% with Python.';
    const held = (text: string) => claimsDownloadHeld(checkClaims([{ where: 'cv', text }], registry, [main]), false);
    assert.equal(held('Cut API response times by 60% with Python.'), true);
    assert.equal(held('Cut API response times by 25% with Python.'), false);
  });

  it('a tool the advert names and the main CV does not show holds the download', async () => {
    const { checkClaims } = await import('../src/lib/claims.ts');
    const registry = { version: 1 as const, skills: [{ name: 'Python', level: 'production' as const, confirmed: true }], confirmedAt: '2026-12-01', seededFrom: null };
    const check = checkClaims([{ where: 'cv', text: 'Built Kafka pipelines in Python.' }], registry, ['Built pipelines in Python.'], [{ term: 'Kafka', status: 'gap' }]);
    assert.equal(check.blocking, true);
  });

  it('a phrase on the list is found as written, not in other words', async () => {
    const { findRetired } = await import('../src/lib/retiredClaims.ts');
    const rules = [{ phrase: 'exactly once', replacement: null }];
    assert.deepEqual(findRetired('Built exactly-once delivery.', rules), ['exactly once']);
    assert.deepEqual(findRetired('Built delivery without repeats.', rules), []);
  });

  it('Java is not JavaScript', async () => {
    const { matchAtsKeywords } = await import('../src/lib/atsMatch.ts');
    assert.equal(matchAtsKeywords('Built sites in JavaScript.', ['Java']).matched, 0);
  });
});
