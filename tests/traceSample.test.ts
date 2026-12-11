// The home-page trace example is fictional: every link hits a real line,
// there is exactly one miss, and no real person or company name appears.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { properNounRuns } from "../src/lib/properNouns.ts";
import {
  cvLineNumber,
  linkForRequirement,
  traceSample,
  traceSampleText,
} from "../src/lib/landing/traceSample.ts";

const DENYLIST = [
  "Soma Shekar",
  "Shekar",
  "Keesari",
  "Priya Nair",
  "Alex Tester",
  "Jordan Reyes",
  "Northwind",
  "Google",
  "Amazon",
  "Microsoft",
  "Meta",
  "Apple",
  "Netflix",
  "Monzo",
  "Revolut",
  "Deliveroo",
  "PwC",
  "Deloitte",
  "KPMG",
  "BBC",
  "Barclays",
  "HSBC",
  "Tesco",
  "Sainsbury",
  "Thales",
  "Shopify",
  "Stripe",
  "University of Bristol",
  "University of Leeds",
];

const COMPANY_SUFFIX =
  /\b(Labs|Systems|Group|Commerce|Analytics|Partners|Recruitment|University|Technologies|Ltd|Limited|Inc|Bank|Energy|Robotics|Digital|Capital|Defence|Defense|Payments|Mobile|Agency|Platforms)\b/;

function walk(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, acc);
    else if (/\.(txt|json|md)$/.test(name)) acc.push(path);
  }
  return acc;
}

function fixtureNames(): string[] {
  const found = new Set<string>();
  const files = [...walk("fixtures"), ...walk("tests/fixtures")];
  assert.ok(files.length > 0, "expected fixture files");
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/^About (.+)$/gm)) {
      const name = match[1].trim();
      if (name) found.add(name);
    }
    for (const match of text.matchAll(/"employer"\s*:\s*"([^"]+)"/g)) {
      found.add(match[1]);
    }
    for (const run of properNounRuns(text)) {
      const words = run.split(/\s+/);
      const person = /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(run);
      if (COMPANY_SUFFIX.test(run) || (person && words.length === 2)) found.add(run);
    }
  }
  return [...found];
}

function mentions(haystack: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^A-Za-z0-9])${escaped}(?:[^A-Za-z0-9]|$)`, "i").test(haystack);
}

describe("traceSample", () => {
  it("has 5 requirement lines, 4 CV lines, and links that point at real lines", () => {
    assert.equal(traceSample.requirements.length, 5);
    assert.equal(traceSample.cvLines.length, 4);
    assert.ok(traceSample.links.length >= 1);
    for (const link of traceSample.links) {
      assert.ok(traceSample.requirements[link.requirement], `requirement ${link.requirement}`);
      assert.ok(traceSample.cvLines[link.cvLine], `cv line ${link.cvLine}`);
      assert.equal(linkForRequirement(link.requirement), link);
      assert.equal(cvLineNumber(link.cvLine), link.cvLine + 1);
    }
  });

  it("has exactly one miss, and that requirement is not linked", () => {
    const linked = new Set(traceSample.links.map((link) => link.requirement));
    const misses = traceSample.requirements
      .map((_, index) => index)
      .filter((index) => !linked.has(index));
    assert.deepEqual(misses, [traceSample.miss]);
    assert.equal(misses.length, 1);
    assert.equal(linkForRequirement(traceSample.miss), undefined);
  });

  it("uses no real company or person name from the denylist or the fixtures", () => {
    const text = traceSampleText();
    assert.match(text, /Example/);
    const banned = [...DENYLIST, ...fixtureNames()];
    const hits = banned.filter((name) => mentions(text, name));
    assert.deepEqual(hits, []);
  });
});
