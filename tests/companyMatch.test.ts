import { test } from "node:test";
import assert from "node:assert/strict";
import { companyNamesMatch, mayBeSameCompany, normalizeCompanyName, sameCompany } from "../src/lib/companyMatch.ts";

test("normalizeCompanyName drops noise and punctuation", () => {
  assert.equal(normalizeCompanyName("Deliveroo Ltd."), "deliveroo");
  assert.equal(normalizeCompanyName("The Guardian"), "guardian");
  assert.equal(normalizeCompanyName("Acme, Inc"), "acme");
  assert.equal(normalizeCompanyName(""), "");
  assert.equal(normalizeCompanyName(null), "");
});

test("same company, different spellings", () => {
  assert.ok(companyNamesMatch("Deliveroo", "Deliveroo Ltd"));
  assert.ok(companyNamesMatch("Acme Inc", "Acme"));
  assert.ok(companyNamesMatch("Monzo", "Monzo Bank"));
  assert.ok(companyNamesMatch("The Guardian", "Guardian News & Media"));
  assert.ok(companyNamesMatch("incident.io", "Incident.io"));
});

test("different companies never match", () => {
  assert.ok(!companyNamesMatch("Meta", "Metaphor Labs"));
  assert.ok(!companyNamesMatch("Go", "Google"));
  assert.ok(!companyNamesMatch("Unitary", "Unity Technologies"));
  assert.ok(!companyNamesMatch("", "Acme"));
  assert.ok(!companyNamesMatch("Acme", undefined));
});

test("before something is sent, one comparison that says yes is enough", () => {
  // Each of the two misses names the other one knows.
  for (const [a, b] of [["Arm Holdings", "Arm"], ["SAP UK Limited", "SAP"], ["IBM UK", "IBM"]]) assert.deepEqual([companyNamesMatch(a, b), sameCompany(a, b), mayBeSameCompany(a, b)], [false, true, true], a);
  for (const [a, b] of [["Monzo Bank", "Monzo"], ["Orbital Witness", "Orbital"]]) assert.deepEqual([companyNamesMatch(a, b), sameCompany(a, b), mayBeSameCompany(a, b)], [true, false, true], a);
  for (const [a, b] of [["Meta", "Metaphor Labs"], ["Go", "Google"], ["", "Acme"], ["UK Group", "Holdings Ltd"]]) assert.equal(mayBeSameCompany(a, b), false, a);
});
