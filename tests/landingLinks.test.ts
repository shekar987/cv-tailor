// Source-code checks for landing "Tailor my CV" links (JH-12, 8 Dec 2026).
// All three links must point to the signup URL so a first-time visitor lands
// on Create account, not "Welcome back".
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const src = readFileSync(
  new URL('../src/app/(home)/page.tsx', import.meta.url),
  'utf8'
);

const SIGNUP_URL = '/auth/login?mode=signup&next=%2Fapp%2Fnext';

describe('landingLinks (JH-12)', () => {
  it('every "Tailor my CV" link points to the signup URL', () => {
    const signupCount = [...src.matchAll(/\/auth\/login\?mode=signup&next=%2Fapp%2Fnext/g)].length;
    assert.ok(signupCount >= 3, `Expected at least 3 signup URLs, found ${signupCount}`);
  });

  it('no "Tailor my CV" link points directly to /app', () => {
    // href="/app" or href='/app' — a plain /app link on the landing is the bug
    assert.ok(
      !src.includes('href="/app"') && !src.includes("href='/app'"),
      'Found href="/app" on the landing page — change to signup URL'
    );
  });
});
