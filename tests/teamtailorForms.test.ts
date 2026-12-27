// JH-93: Teamtailor form filling. The four fixtures are sanitised copies of
// public apply forms. Nothing here fetches, fills or sends a real form.
// Browser filling of these fixtures lives in npm run test:extension.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const forms = [1, 2, 3, 4].map((n) => ({
  n,
  host: `example${n}.teamtailor.com`,
  html: readFileSync(`tests/fixtures/teamtailor/form-${n}.html`, "utf8"),
}));

const jobUrl = (n: number) => `https://example${n}.teamtailor.com/jobs/1000${n}-software-engineer`;

test("only company.teamtailor.com hosts are Teamtailor, never a lookalike or a reserved name", async () => {
  const { boardOf, formUrl, sameJob, readyJobs } = await import("../src/lib/agent/oneClick.ts");
  assert.equal(boardOf(jobUrl(1)), "teamtailor");
  assert.equal(boardOf("https://example1.teamtailor.com/en/jobs/10001-software-engineer"), "teamtailor");
  assert.equal(boardOf("https://example1.teamtailor.com/jobs/10001-software-engineer/applications/new"), "teamtailor");
  for (const bad of [
    "https://www.teamtailor.com/jobs/1",
    "https://app.teamtailor.com/jobs/1",
    "https://api.teamtailor.com/jobs/1",
    "https://support.teamtailor.com/jobs/1",
    "https://docs.teamtailor.com/jobs/1",
    "https://status.teamtailor.com/jobs/1",
    "https://a.b.teamtailor.com/jobs/1",
    "https://example1.teamtailor.com.attacker.example/jobs/1",
    "https://teamtailor.com/jobs/1",
    "https://careers.example.com/jobs/1",
    "http://example1.teamtailor.com/jobs/1",
  ]) assert.equal(boardOf(bad), null, bad);
  const form = jobUrl(1) + "/applications/new?source=referral";
  assert.equal(formUrl(jobUrl(1) + "?source=referral"), form);
  assert.equal(formUrl(form), form);
  assert.ok(sameJob(jobUrl(1), form));
  assert.ok(!sameJob(jobUrl(1), jobUrl(2)));
  // Stored ats may be "other" because apply_jobs still checks the original names.
  // Filling keys off the URL, not that column.
  assert.equal(readyJobs([{ job_url: jobUrl(1), status: "queued", tailored_cv: { stored: true } }]).length, 1);
});

test("Teamtailor is named beside the other boards, and own-domain Teamtailor stays unsupported", async () => {
  const { detectAts, ATS_LABELS, atsForQueue } = await import("../src/lib/agent/ats.ts");
  assert.equal(detectAts(jobUrl(1)), "teamtailor");
  assert.equal(ATS_LABELS.teamtailor, "Teamtailor");
  assert.equal(atsForQueue("teamtailor"), "other");
  assert.equal(detectAts("https://careers.example.com/jobs/10001"), "other");
  const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
  assert.ok(manifest.host_permissions.includes("https://*.teamtailor.com/*"));
  assert.match(readFileSync("extension/store-listing.md", "utf8"), /Teamtailor/);
  assert.match(readFileSync("src/app/agent/page.tsx", "utf8"), /Teamtailor/);
  assert.match(readFileSync("extension/src/background.ts", "utf8"), /own web address|own domain|not supported yet/i);
  assert.match(readFileSync("src/app/api/agent/extension/route.ts", "utf8"), /boardOf\(job\.job_url\)/);
});

test("Sent only on Teamtailor's own thanks wording; a path alone is never proof", async () => {
  const { confirmation, queueState } = await import("../src/lib/agent/oneClick.ts");
  const url = jobUrl(1);
  const form = url + "/applications/new";
  assert.equal(confirmation(url, "Submitted"), null);
  assert.equal(confirmation(form, "Submitted"), null);
  // The form posts into the same Turbo frame, so the tab may stay on /applications/new.
  assert.ok(confirmation(form, "Thanks for applying"));
  assert.ok(confirmation(url, "Thanks for applying"));
  assert.equal(confirmation(form, ""), null, "a path alone is not proof");
  assert.equal(confirmation("https://example1.teamtailor.com.attacker.example/thanks", "Thanks for applying"), null);
  assert.equal(
    queueState({ jobId: "1", status: "submitted", proofText: "Thanks for applying", proofUrl: form }, url),
    "submitted",
  );
  assert.equal(
    queueState({ jobId: "1", status: "submitted", proofText: "Submitted", proofUrl: url }, url),
    null,
  );
});

test("the four saved forms share one Teamtailor layout and the question types the filler must handle", () => {
  for (const { n, html, host } of forms) {
    assert.match(html, /id="job-application-form"/);
    assert.match(html, /data-turbo-frame="application_form"/);
    assert.match(html, /id="candidate_first_name"/);
    assert.match(html, /id="candidate_last_name"/);
    assert.match(html, /id="candidate_email"/);
    assert.match(html, /id="candidate_phone"/);
    assert.match(html, /id="upload_resume_field"/);
    assert.match(html, /data-forms--inputs--upload-target="trigger"/);
    assert.match(html, /for="candidate_resume_remote_url"/);
    assert.match(html, /for="candidate_file_remote_url"/);
    assert.doesNotMatch(html, /<input[^>]*type="file"/);
    assert.match(html, /id="candidate_job_applications_attributes_0_cover_letter"/);
    assert.match(html, /id="candidate_consent_given"/);
    assert.match(html, /name="city"/);
    assert.match(html, /name="verify_token"/);
    assert.match(html, /name="ctoken"/);
    assert.match(html, /name="authenticity_token"/);
    assert.match(html, /<textarea/);
    assert.match(html, /type="radio"/);
    assert.match(html, new RegExp(`https://${host}/applications`));
    assert.doesNotMatch(html, /<iframe/i);
    void n;
  }
  assert.match(forms[0].html, /name="candidate\[answers_attributes\]\[0\]\[choice\]"/);
  assert.match(forms[0].html, /Are you currently employed/);
  assert.match(forms[1].html, /qualifyingAnswers/);
  assert.match(forms[2].html, /menuitemcheckbox/);
  assert.match(forms[2].html, /choices/);
  assert.match(forms[0].html, /data-question-show-if-uuid/);
  assert.match(forms[3].html, /Interview Adjustments/);
});
