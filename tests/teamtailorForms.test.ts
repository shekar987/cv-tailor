// JH-93: Teamtailor form filling. The four fixtures are sanitised copies of
// public apply forms. Nothing here fetches, fills or sends a real form.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { chromium, type Page } from "playwright";

const forms = [1, 2, 3, 4].map((n) => ({
  n,
  host: `example${n}.teamtailor.com`,
  html: readFileSync(`tests/fixtures/teamtailor/form-${n}.html`, "utf8"),
}));

const jobUrl = (n: number) => `https://example${n}.teamtailor.com/jobs/1000${n}-software-engineer`;

test("only company.teamtailor.com hosts are Teamtailor, never a lookalike or a reserved name", async () => {
  const { boardOf, formUrl, sameJob } = await import("../src/lib/agent/oneClick.ts");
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
});

test("Teamtailor is named beside the other boards, and own-domain Teamtailor stays unsupported", async () => {
  const { detectAts, ATS_LABELS } = await import("../src/lib/agent/ats.ts");
  assert.equal(detectAts(jobUrl(1)), "teamtailor");
  assert.equal(ATS_LABELS.teamtailor, "Teamtailor");
  assert.equal(detectAts("https://careers.example.com/jobs/10001"), "other");
  const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
  assert.ok(manifest.host_permissions.includes("https://*.teamtailor.com/*"));
  assert.match(readFileSync("extension/store-listing.md", "utf8"), /Teamtailor/);
  assert.match(readFileSync("src/app/agent/page.tsx", "utf8"), /Teamtailor/);
  assert.match(readFileSync("extension/src/background.ts", "utf8"), /own web address|own domain|not supported yet/i);
});

test("Sent only on Teamtailor's own confirmation; otherwise check this one yourself", async () => {
  const { confirmation, queueState } = await import("../src/lib/agent/oneClick.ts");
  const url = jobUrl(1);
  assert.equal(confirmation(url, "Submitted"), null);
  assert.equal(confirmation(url + "/applications/new", "Thanks for applying"), null, "the open form is not proof");
  assert.ok(confirmation(url, "Thanks for applying"));
  assert.equal(confirmation("https://example1.teamtailor.com.attacker.example/thanks", "Thanks for applying"), null);
  assert.equal(
    queueState({ jobId: "1", status: "submitted", proofText: "Thanks for applying", proofUrl: url }, url),
    "submitted",
  );
  assert.equal(
    queueState({ jobId: "1", status: "submitted", proofText: "Submitted", proofUrl: url }, url),
    null,
  );
});

test("the four saved forms share one Teamtailor layout", () => {
  for (const { n, html, host } of forms) {
    assert.match(html, /id="job-application-form"/);
    assert.match(html, /id="candidate_first_name"/);
    assert.match(html, /id="candidate_last_name"/);
    assert.match(html, /id="candidate_email"/);
    assert.match(html, /id="candidate_phone"/);
    assert.match(html, /id="upload_resume_field"/);
    assert.match(html, /data-controller="forms--inputs--upload"/);
    assert.doesNotMatch(html, /<input[^>]*type="file"/);
    assert.match(html, /id="candidate_job_applications_attributes_0_cover_letter"/);
    assert.match(html, /id="candidate_consent_given"/);
    assert.match(html, /name="city"/);
    assert.match(html, /name="verify_token"/);
    assert.match(html, /name="ctoken"/);
    assert.match(html, /name="authenticity_token"/);
    assert.match(html, new RegExp(`https://${host}/applications`));
    assert.doesNotMatch(html, /<iframe/i);
    void n;
  }
  assert.match(forms[0].html, /name="candidate\[answers_attributes\]\[0\]\[choice\]"/);
  assert.match(forms[1].html, /qualifyingAnswers/);
  assert.match(forms[2].html, /menuitemcheckbox/);
  assert.match(forms[0].html, /data-question-show-if-uuid/);
});

async function bundledBoard() {
  const out = await build({
    entryPoints: ["extension/src/content-board.ts"],
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
  });
  return out.outputFiles[0].text;
}

const pdf = Buffer.from("%PDF-1.7\nfixture\n%%EOF").toString("base64");
const applyJob = {
  jobId: "tt",
  userId: "alex",
  jobUrl: jobUrl(1),
  uk: true,
  facts: { rightToWork: { status: "time_limited", countries: ["UK"], permissionEnds: "2028-01" },
    availability: { status: "now", from: null }, canWorkFullTime: "yes", salaryExpectation: "£35,000" },
  answers: {},
  decisions: [],
  profile: { firstName: "Alex", lastName: "Green", email: "alex@example.test", phone: "+447700900123", location: "London, UK", linkedin: "https://example.test/in/alex" },
  cvName: "Alex_Green_CV.pdf",
  letterName: "Alex_Green_Letter.pdf",
  coverLetterText: "Dear team",
  cvLines: ["Built APIs in Python."],
  files: { cv: pdf, letter: pdf },
};

async function fillForm(page: Page, html: string, n: number) {
  await page.setContent(`<style>.hidden,[hidden]{display:none!important}[data-controller="common--modal"]{display:block!important}input,textarea,select,button{width:16px;height:16px}label{display:inline-block;min-width:8px;min-height:8px}input[type=text],input[type=email],input[type=tel],input[type=number],textarea{width:240px;height:24px}</style>${html}`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    const listeners: Array<(msg: unknown, sender: unknown, send: (value: unknown) => void) => unknown> = [];
    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        id: "jh-test",
        sendMessage: async () => {},
        onMessage: { addListener: (fn: (typeof listeners)[0]) => { listeners.push(fn); } },
      },
    };
    (globalThis as unknown as { __jhListeners: typeof listeners }).__jhListeners = listeners;
  });
  await page.addScriptTag({ content: await bundledBoard() });
  return page.evaluate(async (job) => {
    const listeners = (globalThis as unknown as { __jhListeners: Array<(msg: unknown, sender: unknown, send: (value: unknown) => void) => unknown> }).__jhListeners;
    return await new Promise((resolve) => {
      listeners[0]({ type: "JH_FILL", job }, { id: "jh-test" }, resolve);
    });
  }, { ...applyJob, jobUrl: jobUrl(n) });
}

test("the four saved forms: personal fields filled, consent left alone, unknown questions passed on", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const { n, html } of forms) {
      const page = await browser.newPage();
      const result = await fillForm(page, html, n) as { review?: { asks: { label: string }[]; consents: { label: string }[]; filled: { label: string; value: string }[]; blocks: string[] }; problem?: string };
      assert.ok(result.review, result.problem ?? `form ${n} produced no review`);
      const review = result.review!;
      const filled = Object.fromEntries(review.filled.map((row) => [row.label, row.value]));
      assert.equal(await page.locator("#candidate_first_name").inputValue(), "Alex", `form ${n} first name`);
      assert.equal(await page.locator("#candidate_last_name").inputValue(), "Green", `form ${n} last name`);
      assert.equal(await page.locator("#candidate_email").inputValue(), "alex@example.test", `form ${n} email`);
      assert.equal(await page.locator("#candidate_phone").inputValue(), "+447700900123", `form ${n} phone`);
      assert.equal(await page.locator("#candidate_job_applications_attributes_0_cover_letter").inputValue(), "Dear team", `form ${n} letter`);
      assert.equal(await page.locator("#candidate_consent_given").isChecked(), false, `form ${n} consent left alone`);
      assert.equal(await page.locator("#candidate_consent_given_future_jobs").isChecked(), false, `form ${n} future-jobs consent left alone`);
      if (n === 4) assert.equal(await page.locator("#candidate_consent_given_sms").isChecked(), false, "SMS consent left alone");
      assert.equal(await page.locator("#city").inputValue(), "true", `form ${n} honeypot left alone`);
      assert.equal(await page.locator("#verify_token").inputValue(), "SANITISED_VERIFY_TOKEN");
      assert.equal(await page.locator("[name=authenticity_token]").inputValue(), "SANITISED_AUTHENTICITY_TOKEN");
      assert.equal(await page.locator("#candidate_linkedin_url").inputValue(), "");
      assert.ok(review.consents.some((c) => /privacy/i.test(c.label)), `form ${n} privacy is the user's`);
      assert.ok(review.blocks.some((b) => /Upload CV|CV/i.test(b)), `form ${n} CV passed to the user when it cannot be attached`);
      assert.ok(!review.filled.some((row) => /Upload CV/i.test(row.label) && row.value), `form ${n} never pretends the CV was attached`);
      if (n !== 3) {
        assert.equal(await page.locator("#candidate_location").inputValue(), "", `form ${n} address left for the user`);
        assert.ok(review.asks.some((a) => /address/i.test(a.label)), `form ${n} address asked`);
      }
      if (n === 1) {
        assert.ok(review.asks.some((a) => /currently employed/i.test(a.label)));
        assert.ok(review.asks.some((a) => /hybrid/i.test(a.label)));
        assert.equal(await page.locator("#candidate_answers_attributes_5_text").inputValue(), "");
        assert.equal(await page.locator("#candidate_answers_attributes_6_text").inputValue(), "");
      }
      if (n === 2 || n === 3) {
        const qualifying = n === 2 ? /right to work in the UK/i : /permission to work permanently/i;
        assert.ok(review.asks.some((a) => qualifying.test(a.label)), `form ${n} qualifying question passed to the user`);
        assert.equal(await page.locator("[data-careersite--form-target=qualifyingAnswers] input[type=radio]:checked").count(), 0);
      }
      if (n === 3) {
        assert.ok(review.asks.some((a) => /salary expectations/i.test(a.label)), "the salary list is asked");
        assert.equal(await page.locator("input[name='candidate[answers_attributes][3][choices][]']:checked").count(), 0);
      }
      if (n === 4) {
        assert.ok(review.asks.some((a) => /disability confident/i.test(a.label)));
        assert.ok(review.asks.some((a) => /interview adjustments/i.test(a.label)));
      }
      void filled;
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
