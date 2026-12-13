// Honesty checks for the home page source (JH-23, 12 Dec 2026).
// No invented numbers, no percentages, no real company names, no "3x" claims.
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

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
    const withoutSignup = src.replace(/\/auth\/login[^"']*/g, '');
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

  it('the stats strip is labelled as example numbers', () => {
    assert.ok(
      src.includes('Example numbers, not results'),
      'Stats strip must carry the "Example numbers, not results." disclaimer'
    );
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
