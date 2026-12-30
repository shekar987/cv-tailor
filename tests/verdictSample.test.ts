import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  SAMPLE_CARDS,
  isScanCard,
  type VerdictCard,
} from "../src/lib/landing/verdictSample.ts";

// Company names that exist as real companies and must not appear.
const REAL_COMPANY_DENYLIST = [
  "google", "amazon", "microsoft", "apple", "meta", "netflix",
  "spotify", "stripe", "monzo", "revolut", "wise", "klarna",
  "airbnb", "uber", "deliveroo", "shopify", "atlassian",
];

const VALID_VERDICTS = new Set(["APPLY", "STRETCH", "SKIP"]);

describe("verdictSample", () => {
  const verdictCards = SAMPLE_CARDS.filter(
    (c): c is VerdictCard => !isScanCard(c)
  );

  it("every APPLY card has at least one evidence line", () => {
    for (const c of verdictCards) {
      if (c.verdict === "APPLY") {
        assert.ok(
          c.evidence && c.evidence.length >= 1,
          `${c.id} is APPLY but has no evidence`
        );
      }
    }
  });

  it("every SKIP card has a reason", () => {
    for (const c of verdictCards) {
      if (c.verdict === "SKIP") {
        assert.ok(c.reason.length > 0, `${c.id} is SKIP but reason is empty`);
      }
    }
  });

  it("every verdict is one of APPLY | STRETCH | SKIP", () => {
    for (const c of verdictCards) {
      assert.ok(VALID_VERDICTS.has(c.verdict), `${c.id} has unknown verdict "${c.verdict}"`);
    }
  });

  it("no real company names appear in cards", () => {
    for (const c of SAMPLE_CARDS) {
      const name = c.company.toLowerCase();
      for (const banned of REAL_COMPANY_DENYLIST) {
        assert.ok(
          !name.includes(banned),
          `${c.id}: company "${c.company}" matches denylist entry "${banned}"`
        );
      }
    }
  });

  it('no "%" appears anywhere in the data', () => {
    const json = JSON.stringify(SAMPLE_CARDS);
    assert.ok(!json.includes("%"), 'Found "%" in SAMPLE_CARDS');
  });

  it("there is exactly one scanning card", () => {
    const scanning = SAMPLE_CARDS.filter(isScanCard);
    assert.equal(scanning.length, 1, "Expected exactly 1 scanning card");
  });
});

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import VerdictBoard from "../src/app/(home)/VerdictBoard.tsx";

it("every completed example shows its reason without opening the stamp", () => {
  const text = renderToStaticMarkup(createElement(VerdictBoard)).replace(/<[^>]*>/g, " ");
  for (const card of SAMPLE_CARDS) if (!isScanCard(card)) assert.ok(text.includes(card.reason), card.id);
});

it("all examples have a verdict and reason from first paint, with no perpetual loading label", () => {
  const html = renderToStaticMarkup(createElement(VerdictBoard));
  assert.equal(html.match(/class="vb-reason"/g)?.length, SAMPLE_CARDS.length);
  assert.equal(html.match(/>(FITS|SKIP|STRETCH)</g)?.length, SAMPLE_CARDS.length);
  assert.doesNotMatch(html, /Checking your CV|Reading .*…/);
});

it("shows a mix of jobs and keeps the stamp separate from the evidence button",()=>{
  assert.equal(SAMPLE_CARDS.filter(c=>/engineer/i.test(c.title)).length,2);
  for(const kind of [/customer service/i,/marketing/i]) assert.ok(SAMPLE_CARDS.some(c=>kind.test(c.title)));
  const html=renderToStaticMarkup(createElement(VerdictBoard));
  assert.doesNotMatch(html,/<button[^>]+jh-stamp/);
  assert.match(html,/Show CV evidence/);
});

it("the design sample shows FITS as a plain label",async()=>{
  const {readFileSync}=await import("node:fs");
  assert.match(readFileSync("src/app/design/page.tsx","utf8"),/<span className="jh-stamp jh-stamp--apply">FITS<\/span>/);
});
