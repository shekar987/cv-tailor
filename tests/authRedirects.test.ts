import { test } from "node:test";
import assert from "node:assert/strict";
import { authRedirects } from "../src/lib/authRedirects.ts";
import "next/dist/server/node-environment-baseline.js";
import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server.js";
import nextConfig from "../next.config.ts";

test("signup aliases redirect to /auth/login?mode=signup, permanent: false", () => {
  for (const src of ["/signup", "/sign-up", "/register"]) {
    const r = authRedirects.find((x) => x.source === src);
    assert.ok(r, `missing redirect for ${src}`);
    assert.equal(r!.destination, "/auth/login?mode=signup");
    assert.equal(r!.permanent, false);
  }
});

test("signin aliases redirect to /auth/login, permanent: false", () => {
  for (const src of ["/login", "/sign-in", "/signin"]) {
    const r = authRedirects.find((x) => x.source === src);
    assert.ok(r, `missing redirect for ${src}`);
    assert.equal(r!.destination, "/auth/login");
    assert.equal(r!.permanent, false);
  }
});

test("all redirects are non-permanent", () => {
  for (const r of authRedirects) {
    assert.equal(r.permanent, false, `${r.source} must be permanent: false`);
  }
});

test("production Vercel hosts preserve paths and queries but serve cron requests directly", async (t) => {
  const previous = process.env.VERCEL_ENV;
  process.env.VERCEL_ENV = "production";
  t.after(() => {
    if (previous === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previous;
  });

  const host = "oak-studio.vercel.app";
  const query = "?source=oak&page=2";
  const request = (path: string) => unstable_getResponseFromNextConfig({
    nextConfig, headers: { host }, url: `https://${host}${path}${query}`,
  });

  for (const path of ["/", "/today", "/applications/abc/interview", "/api/applications", "/api/cronx"]) {
    const response = await request(path);
    assert.equal(response.status, 308, path);
    assert.equal(response.headers.get("location"), `https://www.jobhuntz.app${path}${query}`, path);
  }
  for (const path of ["/api/cron/job-feed/1", "/api/cron/job-feed/2"]) {
    const response = await request(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("location"), null, path);
  }
});
