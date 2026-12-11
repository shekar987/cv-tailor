// Source-code checks for landing links (JH-12, updated JH-21).
// The remaining "Tailor my CV" action points at the signup URL so a
// first-time visitor lands on Create account, not "Welcome back".
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

const src = readFileSync(new URL("../src/app/(home)/page.tsx", import.meta.url), "utf8");
const cta = readFileSync(new URL("../src/app/(home)/HomeCta.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/app/(home)/home.css", import.meta.url), "utf8");

const SIGNUP_URL = "/auth/login?mode=signup&next=%2Fapp%2Fnext";

describe("landingLinks (JH-12)", () => {
  it("the Tailor my CV action points to the signup URL", () => {
    const signupCount = [...src.matchAll(/\/auth\/login\?mode=signup&next=%2Fapp%2Fnext/g)].length;
    assert.equal(signupCount, 1, `Expected 1 signup URL, found ${signupCount}`);
    assert.ok(src.includes(SIGNUP_URL));
    assert.match(cta, /Tailor my CV/);
  });

  it('no landing link points directly to /app', () => {
    assert.ok(
      !src.includes('href="/app"') && !src.includes("href='/app'"),
      'Found href="/app" on the landing page — change to signup URL',
    );
    assert.ok(!cta.includes('href="/app"') && !cta.includes("href='/app'"));
  });

  it("Sign in, Privacy and Terms are present, and What's free reaches pricing", () => {
    assert.match(src, /href="\/auth\/login"/);
    assert.match(src, />Sign in</);
    assert.match(src, /href="\/privacy"/);
    assert.match(src, />Privacy</);
    assert.match(src, /href="\/terms"/);
    assert.match(src, />Terms</);
    assert.match(src, /href="#pricing"/);
    assert.match(src, /What(?:&apos;|')s free/);
    assert.match(src, /id="pricing"/);
  });

  it("tap targets use the 44px token", () => {
    assert.match(css, /min-height:\s*var\(--jh-tap\)/);
    assert.match(css, /min-width:\s*var\(--jh-tap\)/);
  });
});
