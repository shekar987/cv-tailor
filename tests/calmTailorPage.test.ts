import { tailorSource } from "./support/tailorSource.ts";
// JH-16: the tailor page stays calm. Research is folded and names its cost,
// the mini-game waits for a click, passed checks share one disclosure, and
// PDF and Word are two buttons.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import DownloadButton from "../src/app/DownloadButton.tsx";
import TailorProgressCard, {
  ChecksPassed,
  PLAY_GAME_LABEL,
  RESEARCH_LABEL,
  ResearchDisclosure,
  tailorSteps,
} from "../src/app/app/CalmTailor.tsx";

const page = tailorSource().replace(/\r\n/g, "\n");
// `<CvPreviewHandle` is the ref type; the element is `<CvPreview` then a newline.
const cvAt = (src: string) => src.indexOf("<CvPreview\n");

function folded(src: string): string {
  const start = src.indexOf("<ChecksPassed>");
  const end = src.indexOf("</ChecksPassed>");
  assert.ok(start >= 0 && end > start, "ChecksPassed block missing");
  return src.slice(start, end);
}

test("company research is collapsed by default and names the cost", () => {
  assert.equal(RESEARCH_LABEL, "Optional: research this company (uses 1 tailored CV)");
  const html = renderToStaticMarkup(createElement(ResearchDisclosure, null, "the form"));
  assert.match(html, /<details[^>]*data-company-research/);
  assert.doesNotMatch(html, /<details[^>]*\sopen[\s=>]/);
  assert.match(html, /Optional: research this company \(uses 1 tailored CV\)/);
  assert.match(html, /the form/);
  assert.match(page, /<ResearchDisclosure>/);
  assert.doesNotMatch(page, /<ResearchDisclosure[^>]*\sopen/);
  assert.doesNotMatch(page, /Company research \(optional\)/);
  const jd = page.indexOf('id="jd"');
  const cv = cvAt(page);
  const research = page.indexOf("<ResearchDisclosure>");
  assert.ok(jd >= 0 && cv > jd, "the CV follows the job box");
  assert.ok(research > jd && page.includes("tailor-more"), "research stays optional");
});

test("the game stays closed until Play a mini-game while you wait", () => {
  const html = renderToStaticMarkup(
    createElement(TailorProgressCard, {
      researchCompany: null,
      startedAt: Date.now(),
      elapsed: 4,
      onPlayGame: () => {},
    })
  );
  assert.match(html, new RegExp(PLAY_GAME_LABEL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.equal(PLAY_GAME_LABEL, "Play a mini-game while you wait");
  for (const step of tailorSteps(null)) assert.match(html, new RegExp(step.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(html, /data-play-game/);
  assert.match(html, /data-tailor-progress/);
  assert.doesNotMatch(html, /role="dialog"/);
  assert.doesNotMatch(html, /gamePopup/);

  const withCompany = renderToStaticMarkup(
    createElement(TailorProgressCard, {
      researchCompany: "Acme",
      startedAt: Date.now(),
      elapsed: 1,
      onPlayGame: () => {},
    })
  );
  assert.match(withCompany, /Using your research for Acme/);
  assert.doesNotMatch(withCompany, /Researching the company/);

  const noGame = renderToStaticMarkup(
    createElement(TailorProgressCard, { researchCompany: null, startedAt: Date.now(), elapsed: 0 })
  );
  assert.doesNotMatch(noGame, /data-play-game/);

  const tailor = page.slice(page.indexOf("async function executeTailor"), page.indexOf("async function runFullTailor"));
  assert.match(tailor, /open:\s*false/);
  assert.doesNotMatch(tailor, /open:\s*true/);
  assert.match(page, /function playGame\(\)/);
  assert.equal((page.match(/open:\s*true/g) ?? []).length, 1);
  assert.match(page, /gameRun\?\.open && \(/);
  assert.match(page, /onPlayGame=\{gameRun\?\.status === "running" \? playGame : undefined\}/);
});

test("passed checks share one collapsed block; blocking notices stay outside it", () => {
  const html = renderToStaticMarkup(
    createElement(
      "div",
      null,
      createElement("div", { className: "limitNotice", role: "alert", "data-claim-check": "blocking" }, "Claims check"),
      createElement("div", { className: "limitNotice", role: "alert", "data-stale-jd": "" }, "The job description changed"),
      createElement(
        ChecksPassed,
        null,
        createElement("div", { "data-format-fixes": "" }, "Formatting rules applied"),
        createElement("div", { "data-support-check": "" }, "Checked against your main CV"),
        createElement("div", { "data-page-fit": "1-fits" }, "Fitted to one page")
      )
    )
  );
  const details = /<details[\s\S]*<\/details>/.exec(html)?.[0] ?? "";
  assert.match(details, /<details[^>]*data-checks-passed/);
  assert.doesNotMatch(details, /<details[^>]*\sopen[\s=>]/);
  assert.match(details, /Checks passed \(details\)/);
  assert.match(details, /data-format-fixes/);
  assert.match(details, /Formatting rules applied/);
  assert.match(details, /data-support-check/);
  assert.match(details, /Checked against your main CV/);
  assert.match(details, /data-page-fit/);
  assert.doesNotMatch(details, /data-claim-check/);
  assert.doesNotMatch(details, /data-stale-jd/);
  assert.match(html, /data-claim-check="blocking"/);
  assert.match(html, /data-stale-jd/);
  assert.equal(renderToStaticMarkup(createElement(ChecksPassed, null, false, null)), "");

  const fold = folded(page);
  for (const marker of ["data-format-fixes", "data-support-check", "data-page-fit", "Formatting rules applied", "Checked against your main CV"]) {
    assert.ok(fold.includes(marker), `${marker} belongs in Checks passed`);
  }
  for (const marker of ["data-stale-jd", "data-contact-block", "The fact check did not run", "data-quality-check"]) {
    assert.ok(!fold.includes(marker), `${marker} must stay visible, outside the disclosure`);
    assert.ok(page.includes(marker), `${marker} is still on the page`);
  }
  assert.ok(!page.includes("data-claim-check"), "the claims card no longer blocks the download");
  assert.ok(!page.includes("data-fix-claims"), "there is no Fix it step");
  const cv = cvAt(page);
  const checks = page.indexOf("<ChecksPassed>");
  const stale = page.indexOf("data-stale-jd");
  assert.ok(stale < cv && cv < checks, "blocking notices and then the CV come before the folded checks");
});

test("Download PDF is the primary button and Download Word sits beside it", () => {
  const html = renderToStaticMarkup(
    createElement(DownloadButton, { onPdf: () => {}, onWord: () => {}, primary: true, label: "Download CV" })
  );
  assert.match(html, /data-download="pdf"[^>]*>Download PDF</);
  assert.match(html, /data-download="word"[^>]*>Download Word</);
  assert.match(html, /dlBtn--primary/);
  assert.match(html, /aria-label="Download CV as PDF"/);
  assert.match(html, /aria-label="Download CV as Word"/);
  assert.doesNotMatch(html, /dlMenu|dlCaret|PDF document|aria-expanded|▾/);

  const letter = renderToStaticMarkup(
    createElement(DownloadButton, { onPdf: () => {}, onWord: () => {}, label: "Download letter" })
  );
  assert.doesNotMatch(letter, /dlBtn--primary/);
  assert.match(letter, />Download PDF</);
  assert.match(letter, />Download Word</);

  const busy = renderToStaticMarkup(
    createElement(DownloadButton, { onPdf: () => {}, onWord: () => {}, busy: true, primary: true })
  );
  assert.match(busy, /Generating…/);
  assert.doesNotMatch(busy, />Download PDF</);
});
