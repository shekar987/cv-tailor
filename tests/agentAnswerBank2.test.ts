// Tests for the extension answer bank.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAnswerMap, getAnswer, hasAnswer } from "../extension/src/lib/answerBank.ts";
import type { Profile } from "../extension/src/lib/types.ts";

const fullProfile: Profile = {
  firstName: "Shekar",
  lastName: "Keesari",
  email: "shekar@example.com",
  phone: "+44 7700 900000",
  location: "London, UK",
  linkedin: "https://linkedin.com/in/shekar",
  github: "https://github.com/shekar986",
  website: "https://shekar.dev",
  noticePeriod: "2 weeks",
};

test("buildAnswerMap maps standard fields", () => {
  const map = buildAnswerMap(fullProfile);
  assert.equal(map["first_name"], "Shekar");
  assert.equal(map["last_name"], "Keesari");
  assert.equal(map["email"], "shekar@example.com");
  assert.equal(map["phone"], "+44 7700 900000");
  assert.equal(map["location"], "London, UK");
  assert.equal(map["linkedin"], "https://linkedin.com/in/shekar");
  assert.equal(map["github"], "https://github.com/shekar986");
  assert.equal(map["website"], "https://shekar.dev");
  assert.equal(map["notice_period"], "2 weeks");
});

test("portfolio falls back to website", () => {
  const map = buildAnswerMap(fullProfile);
  assert.equal(map["portfolio"], "https://shekar.dev");
});

test("getAnswer returns null for unknown key", () => {
  const map = buildAnswerMap(fullProfile);
  assert.equal(getAnswer(map, "unknown"), null);
});

test("hasAnswer true for known field", () => {
  const map = buildAnswerMap(fullProfile);
  assert.equal(hasAnswer(map, "email"), true);
});

test("hasAnswer false for resume (not in profile)", () => {
  const map = buildAnswerMap(fullProfile);
  assert.equal(hasAnswer(map, "resume"), false);
});

test("minimal profile builds map without optional fields", () => {
  const minimal: Profile = {
    firstName: "Alex",
    lastName: "Test",
    email: "alex@example.com",
    phone: "+44 7700 123456",
    location: "Manchester",
  };
  const map = buildAnswerMap(minimal);
  assert.equal(map["first_name"], "Alex");
  assert.equal(map["linkedin"], undefined);
  assert.equal(map["notice_period"], undefined);
  assert.equal(hasAnswer(map, "linkedin"), false);
});
