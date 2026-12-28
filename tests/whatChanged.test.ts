// JH-87: the result page shows what changed in the CV, and a left-out bullet
// can be put back. Counts come from bulletChanges; nothing is invented.
// Names, companies and bullets here are made up.
import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import mammoth from "mammoth";
import { diffAgainstMaster, diffProjects, parseMasterExperience } from "../src/lib/bulletIds.ts";
import {
  whatChangedCounts,
  whatChangedLine,
  whatChangedGroups,
  headersMatchNote,
  putBackBullet,
  undoPutBack,
  pageLimitNote,
  type WhatChangedSource,
} from "../src/lib/whatChanged.ts";
import WhatChanged from "../src/app/app/WhatChanged.tsx";
import { buildCvPdf } from "../src/lib/buildCvPdf.ts";
import { buildCvDocx } from "../src/lib/buildCvDocx.ts";
import { extractPdfText } from "../src/lib/pdfTextCheck.ts";
import type { TailorView } from "../src/app/app/useTailor.tsx";

const HEADER_LINE = /^[^•\-*\s].*\|.*\|/;
const BULLET_LINE = /^\s*[-•*]\s+/;
// Preview downloads send @@JOB@@ headers. Pipe headers from the tailor are
// split the same way the preview does, so Word and PDF print the role line.
function experienceForDownload(experience: string): string {
  return experience
    .split("\n")
    .map((line) => {
      const t = line.trim();
      if (!t || t.startsWith("@@JOB@@") || BULLET_LINE.test(t) || !HEADER_LINE.test(t)) return line;
      const parts = t.split("|").map((p) => p.trim());
      for (let j = parts.length - 1; j >= 0; j--) {
        if (/\b(19|20)\d{2}\b/.test(parts[j])) {
          return `@@JOB@@${parts.slice(0, j).join(" | ")}@@${parts[j]}`;
        }
      }
      return line;
    })
    .join("\n");
}

const master = `ALEX TESTER
Software Engineer

EXPERIENCE
Software Engineer | Northgate Systems | Jul 2023 – Sep 2024
- Built APIs for the billing service used by 3,000 customers.
- Cut frontend load time by 20% with code splitting.
- Wrote 90+ Jest tests covering the checkout flow.

Software Engineer | Hartwell Labs | Jan 2022 – Jun 2023
- Built APIs for the reporting service used by 12 analysts.
- Analysed 11 industry platforms from verified user reviews.
- Deployed the staging site on Vercel.

PROJECTS
Jobhuntz | 2026
- Built a CV tool with a real PDF text layer.
- Wrote 90+ tests.
`;

const tailoredExperience = [
  "Software Engineer | Northgate Systems | Jul 2023 – Sep 2024",
  "• Built APIs for the billing service used by 3,000 customers.",
  "• Cut front-end load time by 20% with code splitting.",
  "",
  "Software Engineer | Hartwell Labs | Jan 2022 – Jun 2023",
  "• Built APIs for the reporting service used by 12 analysts.",
  "• Analysed 11 industry platforms from verified user reviews.",
].join("\n");

const tailoredProjects = {
  "0": ["Built a CV tool with a real PDF text layer."],
};

const projectMeta = [
  { name: "Jobhuntz | 2026", originalBullets: ["Built a CV tool with a real PDF text layer.", "Wrote 90+ tests."] },
];

function sourceFromMaster(): WhatChangedSource {
  const roles = parseMasterExperience(master);
  return {
    experience: diffAgainstMaster(tailoredExperience, roles),
    projects: diffProjects(tailoredProjects, projectMeta),
    headers: { locked: [], unmatched: [], droppedEmpty: [] },
  };
}

const squash = (s: string) => s.replace(/\s+/g, "").toLowerCase();

test("counts add experience and projects: kept, reworded, left out", () => {
  const src = sourceFromMaster();
  const counts = whatChangedCounts(src);
  assert.ok(counts);
  // Northgate: 2 kept-or-reworded of 3 (Jest tests left out); Hartwell: 2 of 3
  // (Vercel left out); Jobhuntz: 1 of 2 (tests left out).
  // Cut frontend → front-end is one reworded bullet.
  assert.equal(counts.kept, 4);
  assert.equal(counts.reworded, 1);
  assert.equal(counts.leftOut, 3);
  assert.equal(whatChangedLine(src), "Kept 4, reworded 1, left out 3. See what changed");
});

test("no line when there is no bulletChanges data", () => {
  assert.equal(whatChangedCounts(null), null);
  assert.equal(whatChangedCounts(undefined), null);
  assert.equal(whatChangedLine(null), null);
  assert.equal(whatChangedLine({ experience: null, projects: [] }), null);
  assert.equal(whatChangedGroups(null), null);
});

test("groups are Left out, then Reworded, then Kept", () => {
  const groups = whatChangedGroups(sourceFromMaster());
  assert.ok(groups);
  assert.deepEqual(groups.map((g) => g.id), ["leftOut", "reworded", "kept"]);
  assert.deepEqual(groups.map((g) => g.title), ["Left out", "Reworded", "Kept"]);
  assert.equal(groups[0].items.length, 3);
  assert.ok(groups[0].items.every((i) => i.kind === "leftOut" && i.text));
  assert.equal(groups[1].items.length, 1);
  const reworded = groups[1].items[0];
  assert.equal(reworded.kind, "reworded");
  if (reworded.kind === "reworded") {
    assert.match(reworded.oldWords, /frontend/);
    assert.match(reworded.newWords, /front-end/);
  }
  assert.ok(groups[2].items.length >= 3);
});

test("put back lands in the right role when two roles share a bullet start", () => {
  const src = sourceFromMaster();
  const groups = whatChangedGroups(src)!;
  const hartwellDrop = groups[0].items.find((i) => i.kind === "leftOut" && /Vercel/.test(i.text));
  assert.ok(hartwellDrop && hartwellDrop.kind === "leftOut");
  const next = putBackBullet(
    { experience: tailoredExperience, projects: { ...tailoredProjects } },
    hartwellDrop,
  );
  const lines = next.experience.split("\n").map((l) => l.trim()).filter(Boolean);
  const hartwellAt = lines.findIndex((l) => l.includes("Hartwell Labs"));
  const northgateAt = lines.findIndex((l) => l.includes("Northgate Systems"));
  const vercelAt = lines.findIndex((l) => l.includes("Deployed the staging site on Vercel."));
  assert.ok(hartwellAt >= 0 && vercelAt > hartwellAt, "the restored line sits under Hartwell Labs");
  assert.ok(vercelAt > northgateAt);
  const northgateBlock = lines.slice(northgateAt, hartwellAt).join("\n");
  assert.doesNotMatch(northgateBlock, /Vercel/, "must not land under the other role that also starts with Built APIs");
  assert.match(lines[lines.length - 1], /Vercel/);
  // Exact main-CV text, not a rewrite.
  assert.ok(next.experience.includes("Deployed the staging site on Vercel."));
});

test("undo removes the restored line and leaves the rest", () => {
  const src = sourceFromMaster();
  const item = whatChangedGroups(src)![0].items.find((i) => i.kind === "leftOut" && /Jest/.test(i.text));
  assert.ok(item && item.kind === "leftOut");
  const put = putBackBullet({ experience: tailoredExperience, projects: { ...tailoredProjects } }, item);
  assert.match(put.experience, /Wrote 90\+ Jest tests covering the checkout flow/);
  const undone = undoPutBack(put, item);
  assert.equal(undone.experience, tailoredExperience);
  assert.deepEqual(undone.projects, tailoredProjects);
});

test("a project bullet is put back on its own project", () => {
  const src = sourceFromMaster();
  const item = whatChangedGroups(src)![0].items.find((i) => i.kind === "leftOut" && /Wrote 90\+ tests/.test(i.text));
  assert.ok(item && item.kind === "leftOut");
  assert.equal(item.where, "project");
  const next = putBackBullet({ experience: tailoredExperience, projects: { ...tailoredProjects } }, item);
  assert.deepEqual(next.projects["0"], [
    "Built a CV tool with a real PDF text layer.",
    "Wrote 90+ tests.",
  ]);
  assert.equal(next.experience, tailoredExperience);
  const undone = undoPutBack(next, item);
  assert.deepEqual(undone.projects["0"], ["Built a CV tool with a real PDF text layer."]);
});

test("the restored line is in the Word and PDF text", async () => {
  const src = sourceFromMaster();
  const item = whatChangedGroups(src)![0].items.find((i) => i.kind === "leftOut" && /Jest/.test(i.text));
  assert.ok(item && item.kind === "leftOut");
  const restored = putBackBullet({ experience: tailoredExperience, projects: { ...tailoredProjects } }, item);
  const payload = {
    summary: "Software engineer with two years building APIs and React interfaces.",
    skills: "Technical Tools: TypeScript | React | Jest",
    experience: experienceForDownload(restored.experience),
    projects: restored.projects,
    projectsMeta: projectMeta,
    profile: {
      name: "Alex Tester",
      tagline: "Software Engineer",
      location: "London, UK",
      phone: "+44 7700 900123",
      email: "alex.tester@example.com",
      education: [{ degree: "BSc Computer Science", dates: "2019 – 2022", institution: "University of Testing", note: "" }],
      certifications: [],
      projects: projectMeta,
      rightToWork: [],
    },
    targetPages: 2,
  };
  const pdf = await extractPdfText(buildCvPdf(payload));
  const docx = (await mammoth.extractRawText({ buffer: Buffer.from(await buildCvDocx(payload)) })).value;
  const want = "Wrote 90+ Jest tests covering the checkout flow.";
  assert.ok(squash(pdf).includes(squash(want)), `PDF missing restored line: ${pdf}`);
  assert.ok(squash(docx).includes(squash(want)), `DOCX missing restored line: ${docx}`);
});

test("dates, titles and employers line only when the check ran and corrected something", () => {
  assert.equal(headersMatchNote(undefined), null);
  assert.equal(headersMatchNote(null), null);
  assert.equal(headersMatchNote({ locked: [], unmatched: [], droppedEmpty: [] }), null);
  assert.equal(
    headersMatchNote({ locked: [{ output: "Engineer | Acme | 2020", master: "Software Engineer | Acme | Jan 2020 – Present" }], unmatched: [], droppedEmpty: [] }),
    "Dates, titles and employers match your main CV",
  );
});

test("page limit note is one line and never asks to drop another bullet", () => {
  assert.equal(pageLimitNote({ overBudget: false, fitsOnePage: true, pages: 1 }, 2), null);
  assert.equal(pageLimitNote({ overBudget: false, fitsOnePage: true, pages: 1.8 }, 1), "This CV is now longer than one page.");
  assert.equal(pageLimitNote({ overBudget: true, fitsOnePage: false, pages: 2.4 }, 2), "This CV is now longer than the two-page limit.");
  assert.doesNotMatch(pageLimitNote({ overBudget: true, fitsOnePage: false, pages: 2.4 }, 2) ?? "", /remove|drop|cut/i);
});

test("the result line and groups render; no data draws nothing; old box wording is gone", () => {
  const src = sourceFromMaster();
  const view = {
    result: { bulletChanges: { protocol: true, experience: src.experience, projects: src.projects, headers: src.headers } },
    previewRef: { current: null },
    onePageTarget: 2,
    displayProfile: { name: "Alex Tester" },
    editedSections: () => ({ summary: "", skills: "", experience: tailoredExperience, projects: tailoredProjects, coverLetter: "" }),
    recheckLatest: async () => {},
  } as unknown as TailorView;
  const html = renderToStaticMarkup(createElement(WhatChanged, { view }));
  assert.match(html, /Kept 4, reworded 1, left out 3\. See what changed/);
  assert.match(html, /data-what-changed/);
  const opened = renderToStaticMarkup(createElement(WhatChanged, { view, defaultOpen: true }));
  const left = opened.indexOf('data-group="leftOut"');
  const reworded = opened.indexOf('data-group="reworded"');
  const kept = opened.indexOf('data-group="kept"');
  assert.ok(left >= 0 && reworded > left && kept > reworded, `order was left=${left} reworded=${reworded} kept=${kept}`);
  assert.match(opened, /Left out/);
  assert.match(opened, /Reworded/);
  assert.match(opened, /Put it back/);
  assert.match(opened, /data-group="leftOut"/);
  assert.doesNotMatch(html, /Changes from your main CV/);
  assert.doesNotMatch(html, /Every experience bullet is one from your main CV/);

  const empty = renderToStaticMarkup(createElement(WhatChanged, {
    view: { ...view, result: { bulletChanges: undefined } } as unknown as TailorView,
  }));
  assert.equal(empty, "");
});

test("ProjectTools no longer holds the closed Changes from your main CV box", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../src/app/app/ProjectTools.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /Changes from your main CV/);
  assert.doesNotMatch(src, /data-bullet-changes/);
});

test("a line that is not in the main CV is shown first, never hidden", () => {
  const roles = parseMasterExperience(master);
  const experience = diffAgainstMaster(`${tailoredExperience}\n• Led a team of forty people across nine countries.`, roles);
  const src: WhatChangedSource = { experience, projects: [], headers: null };
  assert.equal(whatChangedCounts(src)?.notYours, 1);
  assert.match(whatChangedLine(src) ?? "", /, 1 not in your main CV\. See what changed$/);
  const groups = whatChangedGroups(src) ?? [];
  assert.equal(groups[0].title, "Not in your main CV");
  assert.match(JSON.stringify(groups[0].items), /forty people/);
  assert.deepEqual((whatChangedGroups(sourceFromMaster()) ?? []).map((g) => g.id), ["leftOut", "reworded", "kept"]);
});

// JH-127: React keeps the old one when two neighbours share a key, so each new CV left one more copy of the line.
test("a finished CV says what changed once, also after another CV is made on the same page", async () => {
  const { default: Document } = await import("../src/app/app/Document.tsx");
  const src = sourceFromMaster();
  const view = (previewKey: number) => ({ previewKey, previewRef: { current: null }, onePageTarget: 2, displayProfile: { name: "Alex Tester" }, cvData: { summary: "", skills: "", experience: tailoredExperience, projects: tailoredProjects },
    result: { bulletChanges: { protocol: true, ...src } } }) as unknown as TailorView;
  const keys = (n: number) => (Document({ view: view(n) })!.props.children as { key?: string | null }[]).flatMap(child => child?.key ?? []);
  assert.equal(keys(1).length, 2, "what changed, and the CV itself");
  assert.equal(new Set([...keys(1), ...keys(2)]).size, 4, "no key twice, and a new CV draws both again");
  assert.equal(renderToStaticMarkup(createElement(Document, { view: view(1) })).match(/See what changed/g)?.length, 1);
});
