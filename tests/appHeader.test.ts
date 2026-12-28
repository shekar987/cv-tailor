// Source-code checks for the simplified nav (JH-29, 19 Dec 2026).
// AppHeader uses usePathname, useRouter and createClient, so static-markup
// rendering is not practical; readFileSync checks follow the pattern in
// tests/authForm.test.ts.
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

const src = readFileSync(
  new URL("../src/components/ui/AppHeader.tsx", import.meta.url),
  "utf8"
);

describe("AppHeader nav (JH-29)", () => {
  it("NAV_PRIMARY has exactly Today, Jobs, Tailor, Apply, Applications in that order", () => {
    const m = /const NAV_PRIMARY\s*=\s*\[([\s\S]*?)\];/.exec(src);
    assert.ok(m, "NAV_PRIMARY not found in source");
    const labels = [...m[1].matchAll(/label:\s*["']([^"']+)["']/g)].map((x) => x[1]);
    assert.deepEqual(labels, ["Today", "Jobs", "Tailor", "Apply", "Applications"]);
    assert.match(m[1], /href: "\/agent", label: "Apply"/);
  });

  it("NAV_MORE has Interviews, To do, Schedule", () => {
    const m = /const NAV_MORE\s*=\s*\[([\s\S]*?)\];/.exec(src);
    assert.ok(m, "NAV_MORE not found in source");
    const labels = [...m[1].matchAll(/label:\s*["']([^"']+)["']/g)].map((x) => x[1]);
    assert.deepEqual(labels, ["Interviews", "To do", "Schedule"]);
  });

  it("phone and desktop use the same More and account groups", () => {
    const account = /const NAV_ACCOUNT\s*=\s*\[([\s\S]*?)\];/.exec(src);
    assert.ok(account);
    assert.deepEqual([...account[1].matchAll(/label:\s*"([^"]+)"/g)].map(m => m[1]), ["My CV","Settings"]);
    assert.match(src, /NAV_ACCOUNT\.map/);
    assert.equal(src.match(/NAV_MORE\.map/g)?.length, 1);
    assert.doesNotMatch(src, /appBarDesktopOnly|appBarSettingsLink/);
    assert.ok(src.indexOf("NAV_PRIMARY.map") < src.indexOf("NAV_MORE.map"));
    assert.ok(src.indexOf("NAV_MORE.map") < src.indexOf("NAV_ACCOUNT.map"));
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

it("Today uses the same menu and keeps existing signed-in addresses", () => {
  const today = readFileSync(new URL("../src/app/today/TodayBoard.tsx",import.meta.url),"utf8");
  assert.match(today, /<AppHeader/);
  assert.match(today, /href="\/agent"/);
  for (const route of ["/today","/jobs","/app","/applications","/interviews","/customize","/settings","/app/actions","/app/next","/agent"]) {
    assert.ok(src.includes('href: "' + route + '"'));
    assert.ok(existsSync(new URL("../src/app" + route + "/page.tsx",import.meta.url)),route);
  }
});

it("Apply has one name on every page: no screen calls it Auto-apply (JH-127)", () => {
  const read = (path: string) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
  for (const path of ["components/ui/AppHeader.tsx", "app/agent/layout.tsx", "app/agent/page.tsx", "app/today/TodayBoard.tsx", "app/jobs/JobResults.tsx",
    "app/settings/page.tsx", "app/LocalSummaryCompare.tsx", "app/privacy/page.tsx", "lib/agent/jobsBoard.ts"]) assert.doesNotMatch(read(path), /auto-apply/i, path);
  assert.match(read("app/agent/layout.tsx"), /title: "Apply"/);
});
