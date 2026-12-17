import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const site = "https://jobhuntz.app";
const url = "https://boards.greenhouse.io/demo/jobs/1";
const job = { job_url: url, status: "queued", tailored_cv: { stored: true } };
test("only queued supported jobs with AA-4 files are ready, limited to ten", async () => {
  const { readyJobs } = await import("../src/lib/agent/oneClick.ts");
  assert.deepEqual(readyJobs([{ ...job, status: "submitted" }, { ...job, tailored_cv: null }, { ...job, job_url: "https://linkedin.com/jobs/1" }]), []);
  assert.equal(readyJobs(Array(13).fill(job)).length, 10);
});
