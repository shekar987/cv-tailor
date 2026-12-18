import assert from "node:assert/strict";
import test from "node:test";
import { anchor } from "../src/lib/tailorSupport.ts";
import { seedClaimsFromCv } from "../src/lib/claims.ts";

// Six ways people lay out a job, under headings we know, do not know or lack.
const jobs: [string, string][] = [
  ["Backend Engineer, Acme Ltd, London\nJan 2022 – Mar 2024", "Backend Engineer | Acme Ltd | Jan 2022 – Mar 2024"],
  ["Acme Ltd\nBackend Engineer\t2022 – 2024", "**Backend Engineer | Acme Ltd | 2022 – 2024**"],
  ["Acme Ltd, London\nWarehouse Operative, 2022 – 2024", "Warehouse Operative | Acme Ltd | 2022 – 2024"],
  ["Warehouse Operative\nAcme Ltd\n2022 – 2024", "Warehouse Operative | Acme Ltd | 2022 – 2024"],
  ["Acme Ltd — Technician (2022 to 2024)", "Technician | Acme Ltd | 2022 – 2024"],
  ["Technician at Acme\nMar 22 - Apr 24", "Technician | Acme | Mar 22 – Apr 24"],
];
const headings = ["WORK EXPERIENCE\n", "Industry Experience\n", "Relevant Employment\n", "Where I worked\n", "MY CAREER SO FAR\n", ""];
const before = [
  "SUMMARY\nBackend engineer.\nSKILLS\nPython\n",
  "SUMMARY\nBackend engineer.\nEDUCATION\nMSc CS, UEL, 2025 – 2026\n- Learning Kubernetes\n",
  "SKILLS: Python, Java\nCurrently learning: Kubernetes\n",
];
const terms = ["Python", "SQL", "React", "Kubernetes"];

for (const [source, header] of jobs) for (const heading of headings) for (const [i, start] of before.entries()) {
  test("job is read: " + JSON.stringify([source, heading, i]), () => {
    const cv = start + heading + source + "\n- Built 12 REST APIs in Python.\n- Tuned SQL queries.\n- Mentored juniors.\nPROJECTS\nJobhuntz\n- Built a Next.js app.";
    const out = anchor(cv, seedClaimsFromCv(cv), terms, ["Jobhuntz"], {
      summary: "Backend engineer with Python. Expert in Kubernetes.", skills: "Python",
      experience: header + "\n• Built 12 REST APIs in Python.\n• Tuned SQL queries.\n• Used Kubernetes.\n• Mentored juniors.",
      projects: { "0": ["Built a Next.js app."] }, coverLetter: "",
    });
    for (const kept of ["REST APIs in Python", "Tuned SQL", "Mentored juniors"]) assert.ok(out.experience.includes(kept), kept);
    assert.match(out.summary, /Python/);
    assert.doesNotMatch(JSON.stringify(out), /Kubernetes/);
  });
}
