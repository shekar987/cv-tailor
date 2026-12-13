// Source-code checks for landing sign-up links (JH-12 / JH-23).
// The landing page uses a SIGNUP_URL constant defined once; every CTA
// must reference that constant (not a bare /app link).
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const src = readFileSync(
  new URL('../src/app/(home)/page.tsx', import.meta.url),
  'utf8'
);

const SIGNUP_URL = '/auth/login?mode=signup&next=%2Fapp%2Fnext';

describe('landingLinks (JH-12 / JH-23)', () => {
  it('the signup URL constant is defined with the correct value', () => {
    assert.ok(
      src.includes(SIGNUP_URL),
      `Expected the page to define the signup URL "${SIGNUP_URL}"`
    );
  });

  it('SIGNUP_URL is referenced at least 3 times (Sign in, Start free, form submit)', () => {
    const refCount = [...src.matchAll(/SIGNUP_URL/g)].length;
    assert.ok(
      refCount >= 3,
      `Expected SIGNUP_URL to appear at least 3 times, found ${refCount}`
    );
  });

  it('no link points directly to /app', () => {
    // href="/app" or href='/app' — a plain /app link on the landing is the bug
    assert.ok(
      !src.includes('href="/app"') && !src.includes("href='/app'"),
      'Found href="/app" on the landing page — change to signup URL'
    );
  });
});
