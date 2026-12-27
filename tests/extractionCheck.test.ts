// Unit tests for the extraction shortfall check (Brief 3, Bug C). node:test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { expectedCounts, extractionFlags, mergeProfileEdits, restoreProjectQualifiers } from "../src/lib/extractionCheck.ts";

const CV = `JANE DOE
Backend Engineer

EXPERIENCE
Backend Engineer | Acme | 2022 – Present
- Built things.

PROJECTS
Widget Tracker | 2024
Tech: Go, PostgreSQL
- Tracks widgets for 2k users.
RideX
Tech: React, Firebase
Live: https://ridex.example
- Ride hailing.
Ledger Sync | 2023
- Syncs ledgers.
Portfolio Site
- Static site.

EDUCATION
MSc Computer Science | University of Hartwell
2025 – 2027
BSc Computer Science
Osmania University, 2018 – 2022

CERTIFICATIONS
- AWS Certified Solutions Architect – Associate
- Oracle Certified Java Programmer

RIGHT TO WORK
UK: full right to work`;

test("expectedCounts reads entry-shaped lines under the three headings", () => {
  assert.deepEqual(expectedCounts(CV), { projects: 4, education: 2, certifications: 2 });
  assert.deepEqual(expectedCounts("JANE\nEXPERIENCE\n- x"), { projects: null, education: null, certifications: null });
  assert.deepEqual(expectedCounts("Projects:\nAlpha\n- did\nBeta\n- did"), { projects: 2, education: null, certifications: null });
  // A bare stack line under a title is the project's tech, not a second
  // project (this false positive showed a red "2 listed, 1 extracted"
  // warning on Customize for a correctly extracted CV).
  assert.deepEqual(expectedCounts("PROJECTS\nWidget Tracker | 2024\nGo, PostgreSQL, Docker\n- Tracks widgets.\nRideX\nReact Native, Firebase, Google Maps API\n- Ride hailing."), { projects: 2, education: null, certifications: null });
  // A title that happens to contain a comma is still a title.
  assert.deepEqual(expectedCounts("PROJECTS\nFern: Full-Stack App (live: fern.example) 2026\nNext.js 15, TypeScript, Supabase (Postgres, Auth, RLS), Vercel\n• One of 9 projects delivered on time\nOak: Booking Platform\nReact, Firebase, Stripe | Live: oak.example\n• Shipped it"), { projects: 2, education: null, certifications: null });
  assert.deepEqual(expectedCounts("PROJECTS\nAlpha, the Widget Tracker | 2024\n- did\nBeta\n- did"), { projects: 2, education: null, certifications: null });
});

test("extractionFlags names the shortfall (the audited case: 4 listed, 2 extracted)", () => {
  assert.deepEqual(extractionFlags(CV, { projects: 2, education: 2, certifications: 2 }), [{ section: "projects", label: "Projects", expected: 4, got: 2 }]);
  assert.deepEqual(extractionFlags(CV, { projects: 4, education: 2, certifications: 1 }), []); // certifications tolerate one wrapped line
  assert.deepEqual(extractionFlags(CV, { projects: 4, education: 1, certifications: 2 }), [{ section: "education", label: "Education", expected: 2, got: 1 }]);
  assert.deepEqual(extractionFlags("no headings here", { projects: 0, education: 0, certifications: 0 }), []);
});

test("mergeProfileEdits keeps the user's current contact fields over a fresh extraction", () => {
  const current = { name: "Jane Doe (edited)", tagline: "", email: "jane@example.com", projects: [{ name: "old" }] };
  const fresh = { name: "JANE DOE", tagline: "Backend Engineer", email: "", projects: [{ name: "new" }] };
  assert.deepEqual(mergeProfileEdits(current, fresh), { name: "Jane Doe (edited)", tagline: "Backend Engineer", email: "jane@example.com", projects: [{ name: "new" }] });
  assert.equal(mergeProfileEdits(null, fresh), fresh);
});

// ── restoreProjectQualifiers (30 Sep audit) ──────────────────────────────────

const QCV = `JANE DOE

EXPERIENCE
Backend Engineer | Acme | 2022 – Present
- Built things.

PROJECTS
AssetGuard+ (personal portfolio project modelled on a real-world brief) — Next.js, Supabase
- Built a gap-analysis dashboard.
Widget Tracker (React, Node.js) | 2024
- Tracks widgets.
RideX (a ride-hailing demo built for a university module)
- Ride hailing.
`;

test("restoreProjectQualifiers: the CV line's bracketed qualifier comes back; a stack list or a bracket already there does not", () => {
  const r = restoreProjectQualifiers(QCV, ["AssetGuard+", "Widget Tracker", "RideX | 2025", "AssetGuard+ (personal portfolio project modelled on a real-world brief)", "Unknown Project"]);
  assert.deepEqual(r.names, [
    "AssetGuard+ (personal portfolio project modelled on a real-world brief)",
    "Widget Tracker",
    "RideX (a ride-hailing demo built for a university module) | 2025",
    "AssetGuard+ (personal portfolio project modelled on a real-world brief)",
    "Unknown Project",
  ]);
  assert.deepEqual(r.restored, [
    { from: "AssetGuard+", to: "AssetGuard+ (personal portfolio project modelled on a real-world brief)" },
    { from: "RideX | 2025", to: "RideX (a ride-hailing demo built for a university module) | 2025" },
  ]);
  // No Projects heading (a project pool): every line is read.
  assert.equal(restoreProjectQualifiers("Ledgerly (a billing side project for freelancers)\n- Built a billing pipeline.", ["Ledgerly"]).names[0], "Ledgerly (a billing side project for freelancers)");
  assert.deepEqual(restoreProjectQualifiers("", ["RideX"]).names, ["RideX"]);
});

import { savedEducation } from "../src/lib/cvChecks.ts";
import { readFileSync } from "node:fs";

test("both My CV summaries keep the saved degree and note without inferring a class", () => {
  const entry = { degree: "BEng (Hons)  Computing", institution: "Uni", dates: "2024", note: "First Class Honours" };
  assert.equal(savedEducation([entry]), "BEng (Hons)  Computing — First Class Honours — Uni — 2024");
  assert.equal(savedEducation([{ ...entry, note: "" }]), "BEng (Hons)  Computing — Uni — 2024");
  assert.equal(savedEducation([{ ...entry, degree: "MSc — 2:1", note: "with Distinction" }]), "MSc — 2:1 — with Distinction — Uni — 2024");
  const page = readFileSync(new URL("../src/app/customize/page.tsx", import.meta.url), "utf8");
  assert.equal(page.match(/savedEducation\(profile.education\)/g)?.length, 2);
});

test("reading the same CV again cannot invent or lose a saved class", () => {
  const education = [{ degree: "BA (Hons)", note: "", institution: "London", dates: "2023" },
    { degree: "BSc", note: "First Class", institution: "Leeds", dates: "2020" }];
  const fresh = { education: [{ ...education[1], note: "" }, { ...education[0], degree: "BA First Class" },
    { degree: "MA", note: "", institution: "York", dates: "2024" }] };
  assert.deepEqual(mergeProfileEdits({ education }, fresh).education, [education[1], education[0], fresh.education[2]]);
  assert.deepEqual(mergeProfileEdits({ education: [] }, fresh), fresh);
  assert.deepEqual(mergeProfileEdits({ education }, { education: [] }).education, education);
  assert.deepEqual(mergeProfileEdits({ education }, { education: [...education, education[0]] }).education, education);
});
