import test from "node:test";
import assert from "node:assert/strict";
import { writtenDraft, wordLimit } from "../src/lib/agent/writtenDraft.ts";
import { withDrafts } from "../src/lib/agent/askFirst.ts";

const work = ["Improved API response times by 25% through service-layer optimisation.", "Created reusable React components for the billing team.", "20+ modules in Python"];
const projects = [["Built a booking app with React and Firestore.", "Wrote 111 tests."], ["Built an LLM pipeline that reads adverts.", "Secured user data with encryption."]];
const jobText = "We need someone for LLM work and React.";
const draft = (label: string) => writtenDraft(label, { work, projects, jobText });

test("a written answer starts from the lines the question is about, and only from those", () => {
  assert.equal(draft("Describe a time when you improved response times"), "I improved API response times by 25% through service-layer optimisation.");
  assert.match(draft("Tell us about your React experience") ?? "", /I created reusable React components for the billing team\..*I built a booking app with React/);
  assert.equal(draft("Tell us about an LLM project you’re proud of."), "I built an LLM pipeline that reads adverts. I secured user data with encryption.", "one project, not a mix");
});

test("where a CV has no answer, nothing is offered", () => {
  for (const label of ["Why do you want to work here?", "What attracted you to Oakline?", "Describe your motivation", "Tell us about your experience with Kubernetes", "What is your favourite colour?",
    "Please provide details of your right-to-work status in the UK.", "Interview Adjustments", "Describe any health conditions", "Please give details of your notice period and salary", "Describe any unspent convictions"])
    assert.equal(draft(label), null, label);
});

test("the limit in the question is kept with whole sentences", () => {
  assert.deepEqual(["Why us? (200 words)", "Tell us more. Max 100-word answer", "Up to 650 characters", "No limit"].map(wordLimit), [200, 100, 100, 150]);
  assert.equal(draft("Describe your React experience (10 words)"), "I created reusable React components for the billing team.");
});

test("a line that waits for the user's check is never offered", () => {
  const cv = { sections: { experience: "Engineer | Oak | 2022 - 2024\n• **Built** 20 services in Python.\n• Built 50 services in Python.", projects: {} }, flaggedLines: ['Not in your main CV for this job: "Built 50 services in Python."'] };
  const [long, short] = withDrafts([{ label: "Describe your Python experience", long: true }, { label: "Python experience in years?" }], cv, "Python");
  assert.equal(long.draft, "I built 20 services in Python.");
  assert.equal(short.draft, undefined);
  assert.deepEqual(withDrafts([{ label: "Describe your Python experience", long: true }], { sections: null, flaggedLines: [] }, ""), [{ label: "Describe your Python experience", long: true }]);
});
