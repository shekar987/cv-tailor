// Source-code checks for the simplified nav (JH-14, 8 Dec 2026).
// AppHeader uses usePathname, useRouter and createClient, so static-markup
// rendering is not practical; readFileSync checks follow the pattern in
// tests/authForm.test.ts.
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

const src = readFileSync(
  new URL("../src/components/ui/AppHeader.tsx", import.meta.url),
  "utf8"
);

describe("AppHeader nav (JH-14)", () => {
  it("NAV_PRIMARY has exactly Today, Tailor, Applications, Interviews, My CV in that order", () => {
    const m = /const NAV_PRIMARY\s*=\s*\[([\s\S]*?)\];/.exec(src);
    assert.ok(m, "NAV_PRIMARY not found in source");
    const labels = [...m[1].matchAll(/label:\s*["']([^"']+)["']/g)].map((x) => x[1]);
    assert.deepEqual(labels, ["Today", "Tailor", "Applications", "Interviews", "My CV"]);
  });

  it("NAV_MORE has To do, Schedule, Auto-apply", () => {
    const m = /const NAV_MORE\s*=\s*\[([\s\S]*?)\];/.exec(src);
    assert.ok(m, "NAV_MORE not found in source");
    const labels = [...m[1].matchAll(/label:\s*["']([^"']+)["']/g)].map((x) => x[1]);
    assert.deepEqual(labels, ["To do", "Schedule", "Auto-apply"]);
  });

  it("Settings link has the sliders icon (desktop visible)", () => {
    assert.match(src, /name="sliders"/, 'sliders icon not found in source');
    assert.match(src, /href="\/settings"/, "Settings href not found");
  });

  it("More dropdown button has aria-expanded driven by moreOpen", () => {
    assert.match(src, /aria-expanded=\{moreOpen\}/, "aria-expanded={moreOpen} not found");
  });

  it("More dropdown button has aria-haspopup", () => {
    assert.match(src, /aria-haspopup/, "aria-haspopup not found on More button");
  });

  it("active route uses aria-current driven by isCurrent(", () => {
    assert.match(src, /aria-current=\{isCurrent\(/, "aria-current driven by isCurrent not found");
  });
});
