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

const SIGNUP_URL = '/auth/signup?next=%2Fstart';

describe('landingLinks (JH-12 / JH-23)', () => {
  it('the signup URL constant is defined with the correct value', () => {
    assert.ok(
      src.includes(SIGNUP_URL),
      `Expected the page to define the signup URL "${SIGNUP_URL}"`
    );
  });

  it('the header and the main button lead to the CV first; a pasted job leads to an account (JH-118)', () => {
    assert.match(src, /<LandingNav signedIn=\{signedIn\} signup="\/try" \/>/);
    assert.match(src, /href=\{signedIn \? "\/jobs" : "\/try"\}/);
    assert.match(src, /window\.location\.href = signedIn \? "\/app\?welcome=1" : SIGNUP_URL/);
  });

  it('no link points directly to /app', () => {
    // href="/app" or href='/app' — a plain /app link on the landing is the bug
    assert.ok(
      !src.includes('href="/app"') && !src.includes("href='/app'"),
      'Found href="/app" on the landing page — change to signup URL'
    );
  });
});

it("the landing header has only the actions for the current session", async () => {
  const {createElement} = await import("react");
  const {renderToStaticMarkup} = await import("react-dom/server");
  const {default: Nav} = await import("../src/app/(home)/LandingNav.tsx");
  const render = (signedIn:boolean) => renderToStaticMarkup(createElement(Nav,{signedIn,signup:SIGNUP_URL}));
  assert.match(render(false), /Sign in.*Start free/);
  assert.doesNotMatch(render(false), /Open Jobhuntz/);
  assert.match(render(true), /href="\/today"[^>]*>Open Jobhuntz/);
  assert.equal(render(true).match(/<a /g)?.length,1);
});

it("signed-in start redirects before rendering, with an explicit route for adding a CV", async () => {
  const {startDestination} = await import("../src/lib/startRouting.ts");
  assert.equal(startDestination(true,"/start",""),"/today");
  assert.equal(startDestination(false,"/start",""),null);
  assert.equal(startDestination(true,"/start","?setup=1"),null);
  assert.equal(startDestination(true,"/today",""),null);
});

it("welcome never reads a prior result, ordinary reloads still restore it", async () => {
  const {initialWorkspace} = await import("../src/lib/startRouting.ts");
  let reads = 0;
  const read = () => { reads++; return "previous"; };
  assert.equal(initialWorkspace("?welcome=1",read),null);
  assert.equal(reads,0);
  assert.equal(initialWorkspace("",read),"previous");
});

it("the home footer links to how we check", () => {
  const footer = src.slice(src.indexOf("<footer"), src.indexOf("</footer>"));
  assert.match(footer, /<Link href="\/how-we-check">How we check<\/Link>/);
});
