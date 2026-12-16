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
  assert.doesNotMatch(html, /disabled/);
  assert.doesNotMatch(html, /Fix it/);
  assert.doesNotMatch(html, /things to fix before you can download/);
});
