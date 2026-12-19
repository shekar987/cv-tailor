// The tailored CV can be downloaded on first render. No Fix it step.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import assert from "node:assert/strict";
import CvPreview from "../src/app/CvPreview.tsx";

test("download is enabled on first render and there is no Fix it button", () => {
  const html = renderToStaticMarkup(
    createElement(CvPreview, {
      data: {
        summary: "Backend engineer shipping Python services.",
        skills: "Technical Tools: Python | FastAPI",
        experience: "Engineer | Acme | 2024\n• Built Python services.",
        projects: { "0": ["Built a small API in FastAPI."] },
      },
      fileBaseName: "CV",
      downloadsDisabled: false,
      appliedLabel: "I applied. Save to Applications",
    })
  );
  assert.match(html, /aria-label="Download CV as PDF"/);
  const preview = html.indexOf('class="cvDoc"');
  assert.ok(preview > html.indexOf("Download CV as PDF"));
  assert.ok(html.indexOf("data-applied") > preview);
  assert.doesNotMatch(html, /disabled/);
  assert.doesNotMatch(html, /Fix it/);
  assert.doesNotMatch(html, /things to fix before you can download/);
  assert.doesNotMatch(html, /data-claims-left-out/);

  const listed = renderToStaticMarkup(
    createElement(CvPreview, {
      data: {
        summary: "Backend engineer shipping Python services.",
        skills: "Technical Tools: Python",
        experience: "Engineer | Acme | 2024\n• Built Python services.",
        projects: {},
      },
      downloadsDisabled: false,
      claimsLeftOut: [
        { item: "40%", reason: "This figure is not in your CV", cvLine: "Cut review time by caching repeated queries." },
        { item: "Kubernetes", reason: "Your CV does not show this", cvLine: null },
      ],
    })
  );
  assert.match(listed, /CV ready\. 2 unsupported claims left out\./);
  assert.match(listed, /popover="auto"/);
  assert.match(listed, /popoverTarget="claims-left-out"/);
  assert.match(listed, /40%/);
  assert.match(listed, /This figure is not in your CV/);
  assert.match(listed, /Cut review time by caching repeated queries\./);
  assert.match(listed, /No line in your CV mentions this/);
  assert.doesNotMatch(listed, /add it/i);
  assert.match(listed, /aria-label="Download CV as PDF"/);
  assert.doesNotMatch(listed, /disabled/);
});

test("CV preview never duplicates Form answers, even for older preview props", () => {
  for (const legacy of [{ rightToWorkForForms: "Visa wording" }, { rightToWorkUnset: true }]) {
    const html = renderToStaticMarkup(createElement(CvPreview, { data: {}, ...legacy }));
    assert.doesNotMatch(html, /data-rtw-forms|data-rtw-copy|Visa wording/);
  }
});
