import { test } from "node:test";
import assert from "node:assert/strict";
import { authRedirects } from "../src/lib/authRedirects.ts";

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
