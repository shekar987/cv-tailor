// The smiling Split Verdict mark (JH-24, 13 Dec 2026).
import { readFileSync, existsSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import LogoMark from "../src/components/ui/LogoMark.tsx";

const FAVICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><g transform="rotate(-8 16 16)"><clipPath id="u"><path d="M3 3 Q11 21 29 29 V3Z"/></clipPath><clipPath id="l"><path d="M3 3 Q11 21 29 29 H3Z"/></clipPath><rect x="3" y="3" width="26" height="26" rx="5" fill="#E8552B" clip-path="url(#u)"/><rect x="5" y="5" width="22" height="22" rx="3.5" fill="none" stroke="#15130F" stroke-width="4" clip-path="url(#l)"/><path d="M2.4 2 Q11 21.5 30 30" fill="none" stroke="#F2EFE8" stroke-width="4"/></g></svg>';

function pngSize(buf: Buffer): [number, number] {
  assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "png magic");
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

describe("logo mark (JH-24)", () => {
  it("renders the SVG with aria-label Jobhuntz", () => {
    const html = renderToStaticMarkup(createElement(LogoMark));
    assert.match(html, /<svg\b[^>]*\baria-label="Jobhuntz"/);
    assert.match(html, /viewBox="0 0 32 32"/);
    assert.match(html, /fill="#E8552B"/);
    assert.match(html, /rotate\(45 15\.2 11\.8\)/);
    assert.match(html, /rotate\(45 20\.2 16\.8\)/);
  });

  it("gives each inlined mark its own clip-path ids", () => {
    const html = renderToStaticMarkup(
      createElement("div", null, createElement(LogoMark), createElement(LogoMark)),
    );
    const ids = [...html.matchAll(/<clipPath id="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(ids.length, 4);
    assert.equal(new Set(ids).size, 4);
    for (const id of ids) {
      assert.match(html, new RegExp(`url\\(#${id}\\)`));
    }
  });

  it("variant dark draws the outline in paper and keeps the eyes in ink", () => {
    const light = renderToStaticMarkup(createElement(LogoMark));
    const dark = renderToStaticMarkup(createElement(LogoMark, { variant: "dark" }));
    assert.match(light, /stroke="#15130F"/);
    assert.match(dark, /stroke="#F2EFE8"/);
    assert.doesNotMatch(dark, /stroke="#15130F"/);
    assert.match(dark, /fill="#15130F"/);
  });

  it("the 16px drawing drops the eyes and uses the favicon strokes", () => {
    const html = renderToStaticMarkup(createElement(LogoMark, { size: 16 }));
    assert.doesNotMatch(html, /rotate\(45/);
    assert.match(html, /stroke-width="4"/);
    assert.match(html, /x="5"/);
  });

  it("favicon files exist, and the svg favicon is the eyeless mark", () => {
    for (const file of ["src/app/icon.svg", "src/app/favicon.ico", "src/app/apple-icon.png", "src/app/icon.png"]) {
      assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), file);
    }
    const svg = readFileSync(new URL("../src/app/icon.svg", import.meta.url), "utf8").trim();
    assert.equal(svg, FAVICON_SVG);
    assert.doesNotMatch(svg, /rotate\(45/);

    const ico = readFileSync(new URL("../src/app/favicon.ico", import.meta.url));
    assert.equal(ico.readUInt16LE(0), 0);
    assert.equal(ico.readUInt16LE(2), 1);
    assert.ok(ico.readUInt16LE(4) >= 2);

    assert.deepEqual(pngSize(readFileSync(new URL("../src/app/icon.png", import.meta.url))), [512, 512]);
    assert.deepEqual(pngSize(readFileSync(new URL("../src/app/apple-icon.png", import.meta.url))), [180, 180]);
  });

  it("the old J text mark is gone from the header", () => {
    const home = readFileSync(new URL("../src/app/(home)/page.tsx", import.meta.url), "utf8");
    const header = home.slice(home.indexOf("<header"), home.indexOf("</header>"));
    assert.ok(header.includes("<header"), "home header");
    assert.doesNotMatch(header, />\s*J\s*</);
    assert.match(header, /<LogoMark\b/);

    const wordmark = readFileSync(new URL("../src/components/ui/Wordmark.tsx", import.meta.url), "utf8");
    assert.match(wordmark, /<LogoMark\b/);
    assert.doesNotMatch(wordmark, /icon\.png/);
    assert.doesNotMatch(wordmark, />\s*J\s*</);

    const appHeader = readFileSync(new URL("../src/components/ui/AppHeader.tsx", import.meta.url), "utf8");
    assert.doesNotMatch(appHeader, />\s*J\s*</);
  });
});
