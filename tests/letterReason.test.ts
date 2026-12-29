import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { letterIsComplete, withReason } from "../src/lib/letterReady.ts";

const LETTER = "Dear Fen Ferry team,\n\nI am applying for the Developer role at Fen Ferry.\n\nAt Pine Dock, I indexed booking records.\n\nThank you for considering my application.\n\nKind regards,\nAda Quill";

test("the user's own reason goes in after the opening, as they wrote it", () => {
  const said = withReason(LETTER, "  I take your 7.40 boat every day   and I want to fix its app ");
  assert.equal(said.split("\n\n")[2], "I take your 7.40 boat every day and I want to fix its app.");
  assert.equal(said.replace("\n\nI take your 7.40 boat every day and I want to fix its app.", ""), LETTER);
  assert.ok(letterIsComplete(said));
});

test("a letter read back from the page has one line per paragraph, and the reason still goes in after the opening", () => {
  const onPage = LETTER.replace(/\n+/g, "\n");
  const said = withReason(onPage, "I like boats").split("\n\n");
  assert.deepEqual(said.slice(0, 4), ["Dear Fen Ferry team,", "I am applying for the Developer role at Fen Ferry.", "I like boats.", "At Pine Dock, I indexed booking records."]);
  assert.equal(said[said.length - 1], "Ada Quill");
  assert.equal(withReason(withReason(onPage, "I like boats").replace(/\n+/g, "\n"), "I row", "I like boats.").split("\n\n")[2], "I row.");
});

test("a second reason takes the first one's place, and an empty one changes nothing", () => {
  const first = withReason(LETTER, "I like boats!");
  const second = withReason(first, "I grew up on an island", withReason("", "I like boats!"));
  assert.match(second, /I grew up on an island\./);
  assert.doesNotMatch(second, /I like boats/);
  assert.equal(withReason(LETTER, "   "), LETTER);
  assert.match(withReason("Dear team,\nI am applying.\n\nThank you.", "Boats"), /^Dear team,\nI am applying\.\n\nBoats\.\n\nThank you\.$/);
});

test("Tailor asks for it once, in the letter, and never fills it in", () => {
  const view = readFileSync("src/app/app/LetterTools.tsx", "utf8");
  assert.match(view, /Why \{employer\}\? One line in your own words\./);
  assert.match(view, /useState\(""\)/);
});

test("work is not restricted to an approved list of verbs", () => {
  const examples = [
    "At Elm Ward, I nursed 20 patients a shift.",
    "I was responsible for payroll for 80 staff.",
    "My work at Pine Dock covered month-end close and VAT returns.",
    "I served up to 200 customers a day.",
    "I am currently building REST APIs in Python.",
    "I've built REST APIs in Python.",
    "I recently shipped a payments API.",
    "As a team lead, I currently manage four people.",
    "I have 2 years of experience at Pine Dock, where I ran payroll.",
  ];
  for (const work of examples) {
    assert.ok(letterIsComplete(LETTER.replace("At Pine Dock, I indexed booking records.",work)), work);
  }
});

test("the frame, eligibility, a bare duration and a personal reason cannot supply the work", () => {
  const reason = "I grew up on an island.";
  for (const line of [
    "I have 2 years of experience at Pine Dock.", "I have two years of payroll experience.",
    "I can work in the UK.", "I currently hold a graduate visa.", "I am available immediately.",
    "I would be glad to talk any of this through.", "Thank you for your time.", reason,
  ]) {
    const letter = LETTER.replace("At Pine Dock, I indexed booking records.",line);
    assert.equal(letterIsComplete(letter,reason),false,line);
  }
});
