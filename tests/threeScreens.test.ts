import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import JobFields from "../src/app/app/JobFields.tsx";
import type { TailorView } from "../src/app/app/useTailor";
const view = { usage: { claudeLimit: 3, claudeUsed: 1, dailyLimit: 3, dailyUsed: 0 }, changeJobDescription: () => {}, jobDescription: "", masterCvText: "Alex" } as unknown as TailorView;

test("Which job has one input, one action and the free balance", () => {
  const html = renderToStaticMarkup(createElement(JobFields, { view }));
  assert.match(html, /Which job\?/);
  assert.match(html, /Make my CV/);
  assert.match(html, /2 free CVs left/);
  assert.equal(html.match(/<(?:input|textarea)\b/g)?.length, 1);
  assert.equal(html.match(/<button/g)?.length, 1);
  assert.doesNotMatch(html, /pre-check|provider|application forms|research|keyword|game/i);
});
