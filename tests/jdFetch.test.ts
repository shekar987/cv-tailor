// POST /api/jd/fetch's flow (lib/importJob/fetchJob, 31 Oct 2026): a job link
// → the posting's text, with the network mocked — one test per board. The
// fixtures follow each board's public answer as read live on 31 Oct; the
// companies and postings are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchJobFromUrl, type JobFetcher, type FetchedJobPage } from "../src/lib/importJob/fetchJob.ts";
import { parseJobUrl, sourceApiUrl, isImportFetchHost, IMPORT_FETCH_HOSTS } from "../src/lib/importJob/parse.ts";

const BODY = "<p>We build payment tools for small UK businesses. You will design and ship Python services and React interfaces with a small team.</p>";

// A fetcher that answers from a table of address → page, and records what was asked.
function mock(pages: Record<string, Partial<FetchedJobPage> & { json?: unknown }>) {
  const asked: string[] = [];
  const fetcher: JobFetcher = async (url) => {
    asked.push(url);
    const p = pages[url];
    if (!p) return { status: 404, body: "Not Found", url };
    return { status: p.status ?? 200, body: p.json !== undefined ? JSON.stringify(p.json) : (p.body ?? ""), url: p.url ?? url };
  };
  return { fetcher, asked };
}

const ok = (r: Awaited<ReturnType<typeof fetchJobFromUrl>>) => {
  assert.ok(r.ok, JSON.stringify(r));
  return r.job;
};

test("Lever: the posting from api.lever.co", async () => {
  const id = "3f2c1a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c";
  const { fetcher, asked } = mock({
    [`https://api.lever.co/v0/postings/acme/${id}?mode=json`]: {
      json: { text: "Software Engineer", description: BODY, lists: [{ text: "What you'll need", content: "<li>Python</li><li>React</li>" }], categories: { location: "London" }, hostedUrl: `https://jobs.lever.co/acme/${id}` },
    },
  });
  const job = ok(await fetchJobFromUrl(`https://jobs.lever.co/acme/${id}`, fetcher));
  assert.deepEqual(asked, [`https://api.lever.co/v0/postings/acme/${id}?mode=json`]);
  assert.equal(job.title, "Software Engineer");
  assert.equal(job.company, "Acme");
  assert.match(job.description, /^Software Engineer\nAcme · London\n\nWe build payment tools/);
  assert.match(job.description, /What you'll need\n- Python\n- React/);
});

test("Ashby: the board's list, the posting found by its id", async () => {
  const id = "a1b2c3d4-e5f6-4789-abcd-ef0123456789";
  const { fetcher } = mock({
    "https://api.ashbyhq.com/posting-api/job-board/acme": {
      json: { jobs: [{ id: "00000000-0000-4000-8000-000000000000", title: "Other", descriptionHtml: BODY }, { id, title: "Backend Engineer", location: "Remote, UK", descriptionHtml: BODY, jobUrl: `https://jobs.ashbyhq.com/acme/${id}` }] },
    },
  });
  const job = ok(await fetchJobFromUrl(`https://jobs.ashbyhq.com/acme/${id}`, fetcher));
  assert.equal(job.title, "Backend Engineer");
  assert.equal(job.location, "Remote, UK");
  assert.equal(job.source, "ashby");
});

test("Greenhouse: escaped HTML content, the company's own name", async () => {
  const { fetcher } = mock({
    "https://boards-api.greenhouse.io/v1/boards/acmelabs/jobs/4012345": {
      json: { title: "Data Engineer", company_name: "Acme Labs Ltd", location: { name: "Manchester" }, content: BODY.replace(/</g, "&lt;").replace(/>/g, "&gt;"), absolute_url: "https://job-boards.greenhouse.io/acmelabs/jobs/4012345" },
    },
  });
  const job = ok(await fetchJobFromUrl("https://job-boards.greenhouse.io/acmelabs/jobs/4012345", fetcher));
  assert.equal(job.company, "Acme Labs Ltd");
  assert.match(job.description, /We build payment tools/);
  assert.doesNotMatch(job.description, /&lt;|<p>/);
});

const WORKABLE_JOB = {
  shortcode: "81B46579FE",
  title: "Machine Learning Engineer",
  remote: true,
  location: { city: "Paris", country: "France", countryCode: "FR", region: "Île-de-France" },
  description: BODY,
  requirements: "<ul><li>Python</li><li>PyTorch</li></ul>",
  benefits: "<p>Flexible hours.</p>",
};

test("Workable: description, requirements and benefits from the v2 API", async () => {
  const { fetcher, asked } = mock({ "https://apply.workable.com/api/v2/accounts/acme/jobs/81B46579FE": { json: WORKABLE_JOB } });
  const job = ok(await fetchJobFromUrl("https://apply.workable.com/acme/j/81b46579fe/", fetcher));
  assert.deepEqual(asked, ["https://apply.workable.com/api/v2/accounts/acme/jobs/81B46579FE"]);
  assert.equal(job.location, "Paris, Île-de-France, France");
  assert.match(job.description, /Requirements\n- Python\n- PyTorch/);
  assert.match(job.description, /Benefits\nFlexible hours\./);
  assert.equal(job.applyUrl, "https://apply.workable.com/acme/j/81B46579FE/");
});

test("Workable short link: followed on apply.workable.com to learn the account", async () => {
  const { fetcher, asked } = mock({
    "https://apply.workable.com/j/81B46579FE": { body: "<html>…</html>", url: "https://apply.workable.com/acme/j/81B46579FE" },
    "https://apply.workable.com/api/v2/accounts/acme/jobs/81B46579FE": { json: WORKABLE_JOB },
  });
  const job = ok(await fetchJobFromUrl("https://apply.workable.com/j/81B46579FE", fetcher));
  assert.equal(job.company, "Acme");
  assert.deepEqual(asked, ["https://apply.workable.com/j/81B46579FE", "https://apply.workable.com/api/v2/accounts/acme/jobs/81B46579FE"]);
  // Landing somewhere that names no account: said so, nothing else fetched.
  const lost = mock({ "https://apply.workable.com/j/81B46579FE": { body: "", url: "https://apply.workable.com/" } });
  const r = await fetchJobFromUrl("https://apply.workable.com/j/81B46579FE", lost.fetcher);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.errorType, "no_description");
  assert.equal(lost.asked.length, 1);
});

test("SmartRecruiters: the job ad's sections in order, the company's name", async () => {
  const { fetcher, asked } = mock({
    "https://api.smartrecruiters.com/v1/companies/AcmeLtd/postings/744000158320111": {
      json: {
        name: "Full Stack Developer",
        company: { identifier: "AcmeLtd", name: "Acme Ltd" },
        location: { city: "Leeds", country: "gb", fullLocation: "Leeds, England, United Kingdom" },
        postingUrl: "https://jobs.smartrecruiters.com/AcmeLtd/744000158320111-full-stack-developer",
        jobAd: {
          sections: {
            companyDescription: { title: "Company Description", text: "<p>Acme makes accounting software.</p>" },
            jobDescription: { title: "Job Description", text: BODY },
            qualifications: { title: "Qualifications", text: "<ul><li>TypeScript</li></ul>" },
            additionalInformation: { title: "Additional Information", text: "" },
          },
        },
      },
    },
  });
  const job = ok(await fetchJobFromUrl("https://jobs.smartrecruiters.com/AcmeLtd/744000158320111-full-stack-developer", fetcher));
  assert.deepEqual(asked, ["https://api.smartrecruiters.com/v1/companies/AcmeLtd/postings/744000158320111"]);
  assert.equal(job.company, "Acme Ltd");
  assert.equal(job.location, "Leeds, England, United Kingdom");
  assert.match(job.description, /Company Description\nAcme makes accounting software\.\n\nJob Description\nWe build payment tools/);
  assert.match(job.description, /Qualifications\n- TypeScript/);
  assert.doesNotMatch(job.description, /Additional Information/, "an empty section is left out");
});

test("BambooHR: result.jobOpening from the company's own subdomain, old links too", async () => {
  const page = {
    json: {
      result: {
        jobOpening: {
          jobOpeningName: "Junior Software Engineer",
          description: BODY,
          location: { city: "Bristol", state: "England", addressCountry: "United Kingdom" },
          jobOpeningShareUrl: "https://acme.bamboohr.com/careers/21",
        },
        formFields: {},
      },
    },
  };
  const { fetcher, asked } = mock({ "https://acme.bamboohr.com/careers/21/detail": page });
  const job = ok(await fetchJobFromUrl("https://acme.bamboohr.com/careers/21", fetcher));
  assert.deepEqual(asked, ["https://acme.bamboohr.com/careers/21/detail"]);
  assert.equal(job.title, "Junior Software Engineer");
  assert.equal(job.location, "Bristol, England, United Kingdom");
  assert.equal(job.applyUrl, "https://acme.bamboohr.com/careers/21");
  const old = ok(await fetchJobFromUrl("https://acme.bamboohr.com/jobs/view.php?id=21", fetcher));
  assert.equal(old.title, "Junior Software Engineer");
});

test("failures say what happened: unsupported, unreachable, closed, empty", async () => {
  const none = mock({});
  const unsupported = await fetchJobFromUrl("https://careers.example.com/jobs/1", none.fetcher);
  assert.equal(!unsupported.ok && unsupported.errorType, "unsupported");
  assert.match(!unsupported.ok ? unsupported.error : "", /Gem, Workable, SmartRecruiters, Teamtailor, BambooHR and LinkedIn/);
  assert.equal(none.asked.length, 0, "an unsupported link is never fetched");
  const missing = await fetchJobFromUrl("", none.fetcher);
  assert.equal(!missing.ok && missing.errorType, "missing_url");

  const unreachable = await fetchJobFromUrl("https://acme.bamboohr.com/careers/21", async () => null);
  assert.equal(!unreachable.ok && unreachable.errorType, "fetch_failed");
  const closed = await fetchJobFromUrl("https://acme.bamboohr.com/careers/21", none.fetcher);
  assert.equal(!closed.ok && closed.errorType, "not_found");
  const empty = mock({ "https://acme.bamboohr.com/careers/21/detail": { json: { result: { jobOpening: { jobOpeningName: "X", description: "<p>Hi</p>" } } } } });
  const r = await fetchJobFromUrl("https://acme.bamboohr.com/careers/21", empty.fetcher);
  assert.equal(!r.ok && r.errorType, "no_description");
});

test("the hosts: the new boards' links parse; only fixed API hosts and one-label BambooHR subdomains may be fetched", () => {
  assert.deepEqual(parseJobUrl("https://acme.workable.com/j/81B46579FE"), { source: "workable", board: "acme", id: "81B46579FE" });
  assert.deepEqual(parseJobUrl("https://jobs.smartrecruiters.com/AcmeLtd/744000158320111"), { source: "smartrecruiters", board: "AcmeLtd", id: "744000158320111" });
  assert.equal(parseJobUrl("https://jobs.smartrecruiters.com/AcmeLtd/not-a-number"), null);
  assert.equal(parseJobUrl("https://acme.bamboohr.com/careers"), null);
  assert.equal(parseJobUrl("https://evil.example.com.bamboohr.com/careers/1"), null, "a deeper name is not one company label");
  assert.equal(sourceApiUrl({ source: "bamboohr", board: "acme", id: "21" }), "https://acme.bamboohr.com/careers/21/detail");
  assert.ok(IMPORT_FETCH_HOSTS.has("apply.workable.com") && IMPORT_FETCH_HOSTS.has("api.smartrecruiters.com"));
  assert.equal(isImportFetchHost("acme.bamboohr.com"), true);
  assert.equal(isImportFetchHost("a.b.bamboohr.com"), false);
  assert.equal(isImportFetchHost("bamboohr.com.evil.com"), false);
  assert.equal(isImportFetchHost("acme.workable.com"), false, "the legacy host is parsed, never fetched");
});

// JH-86: the form's questions come with a Greenhouse posting, on the same fixed host.
const GH_LINK = "https://job-boards.greenhouse.io/acmelabs/jobs/4012345";
const GH_API = "https://boards-api.greenhouse.io/v1/boards/acmelabs/jobs/4012345";
const GH_JOB = { title: "Data Engineer", company_name: "Acme Labs Ltd", location: { name: "Leeds" }, content: BODY, absolute_url: GH_LINK };
const GH_QUESTION = { label: "Do you require visa sponsorship to work in the UK?", required: true, fields: [{ name: "question_1", type: "multi_value_single_select", values: [{ label: "Yes", value: 1 }, { label: "No", value: 0 }] }] };

test("Greenhouse with the form: one request, the questions beside the posting, nothing else from the payload", async () => {
  const { fetcher, asked } = mock({
    [`${GH_API}?questions=true`]: { json: { ...GH_JOB, questions: [GH_QUESTION], location_questions: [], compliance: [{ type: "eeoc", questions: [{ label: "Race" }] }], demographic_questions: { questions: [{ label: "Gender" }] } } },
  });
  const job = ok(await fetchJobFromUrl(GH_LINK, fetcher, { form: true }));
  assert.deepEqual(asked, [`${GH_API}?questions=true`]);
  assert.equal(isImportFetchHost(new URL(asked[0]).hostname), true);
  assert.equal(job.title, "Data Engineer");
  assert.deepEqual(job.questions, [{ label: GH_QUESTION.label, required: true, fields: [{ type: "multi_value_single_select", values: [{ label: "Yes" }, { label: "No" }] }] }]);
  assert.doesNotMatch(JSON.stringify(job), /Race|Gender/);
});

test("the form never costs the import: any failure there asks for the posting as before", async () => {
  const plain = { [GH_API]: { json: GH_JOB } };
  for (const bad of [{ status: 500 }, { status: 404 }, { body: "<html>busy</html>" }, { json: { error: "x" } }]) {
    const { fetcher, asked } = mock({ ...plain, [`${GH_API}?questions=true`]: bad });
    const job = ok(await fetchJobFromUrl(GH_LINK, fetcher, { form: true }));
    assert.equal(job.questions, undefined);
    assert.deepEqual(asked, [`${GH_API}?questions=true`, GH_API]);
  }
  const { fetcher } = mock(plain);
  const flaky: JobFetcher = async (url, o) => {
    if (url.includes("questions")) throw new Error("reset");
    return fetcher(url, o);
  };
  assert.equal(ok(await fetchJobFromUrl(GH_LINK, flaky, { form: true })).title, "Data Engineer");
  // Malformed or empty questions: the posting alone.
  for (const questions of ["x", null, [], [{ label: 4 }]]) {
    const odd = mock({ [`${GH_API}?questions=true`]: { json: { ...GH_JOB, questions } } });
    assert.equal(ok(await fetchJobFromUrl(GH_LINK, odd.fetcher, { form: true })).questions, undefined);
  }
});

test("another board, and a caller that did not ask, get no form questions", async () => {
  const id = "3f2c1a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c";
  const api = `https://api.lever.co/v0/postings/acme/${id}?mode=json`;
  const lever = mock({ [api]: { json: { text: "Engineer", description: BODY, questions: [GH_QUESTION] } } });
  assert.equal(ok(await fetchJobFromUrl(`https://jobs.lever.co/acme/${id}`, lever.fetcher, { form: true })).questions, undefined);
  assert.deepEqual(lever.asked, [api, `https://jobs.lever.co/acme/${id}/apply`], "Lever's form page is asked for, and may be missing");
  const quiet = mock({ [api]: { json: { text: "Engineer", description: BODY } } });
  ok(await fetchJobFromUrl(`https://jobs.lever.co/acme/${id}`, quiet.fetcher));
  assert.deepEqual(quiet.asked, [api]);
  const plain = mock({ [GH_API]: { json: GH_JOB } });
  ok(await fetchJobFromUrl(GH_LINK, plain.fetcher));
  assert.deepEqual(plain.asked, [GH_API]);
});

// jh-107: a real Lever form, read 27 Dec 2026, cut to its shape. Each block is JSON in a hidden field.
test("Lever with the form: its questions are read from the form page and checked like Greenhouse's", async () => {
  const { checkForm } = await import("../src/lib/formCheck.ts");
  const { formStop } = await import("../src/lib/agent/postingVerdict.ts");
  const id = "3f2c1a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c";
  const block = (fields: object[]) => `<input type="hidden" value="${JSON.stringify({ text: "Questions > one", fields }).replace(/&/g, "&amp;").replace(/"/g, "&quot;")}" name="cards[7123][baseTemplate]"/>`;
  const visa = (options: string[]) => ({ type: "multiple-choice", required: true, id: "a", text: "Could you please tell us what’s your current right to work status?", options: options.map((text) => ({ text, optionId: text.length })) });
  const real = ["I'm a UK or Irish National", "I have indefinite leave to remain or settled status", "I have a visa that gives me permanent right to work in the UK",
    "I have a visa that gives me temporary right to work in the UK, and might need sponsorship in the future", "I will need visa sponsorship to start this role"];
  const page = (options: string[]) => `<form><input type="text" name="name" required>${block([{ type: "textarea", required: true, id: "b", text: "Why us?" }, visa(options)])}` +
    `<input name="cards[9][baseTemplate]" type="hidden" value="{broken">${block([{ type: "multiple-choice", required: false, id: "c", text: "What gender do you identify as?", options: [{ text: "Woman" }] }])}</form>`;
  const read = async (options: string[]) => {
    const { fetcher, asked } = mock({ [`https://api.lever.co/v0/postings/acme/${id}?mode=json`]: { json: { text: "Engineer", description: BODY } }, [`https://jobs.lever.co/acme/${id}/apply`]: { body: page(options) } });
    const job = ok(await fetchJobFromUrl(`https://jobs.lever.co/acme/${id}`, fetcher, { form: true }));
    assert.ok(asked.every((url) => isImportFetchHost(new URL(url).hostname)));
    return job.questions!;
  };
  const questions = await read(real);
  assert.deepEqual(questions.map((q) => [q.label.slice(0, 7), q.required, q.fields[0].type, q.fields[0].values.length]), [["Why us?", true, "textarea", 0], ["Could y", true, "multi_value_single_select", 5]]);
  const { normalizeEligibility } = await import("../src/lib/knockouts.ts");
  const visaUntil = normalizeEligibility({ rightToWork: { status: "time_limited", countries: ["UK"], permissionEnds: "2029-01" } });
  const item = checkForm(questions, visaUntil).find((i) => i.topic === "your right to work")!;
  assert.deepEqual([item.state, item.yourAnswer], ["risk", real[3]], "the one true choice is named");
  assert.equal(formStop(questions, visaUntil), null);
  // Nothing on this list is true for someone whose visa ends.
  assert.match(formStop(await read(["British or Irish citizen", real[1]]), visaUntil) ?? "", /^The form asks “Could you please tell us .*” No choice on the form is true for you: your right to work has an end date\.$/);
});

test("a Greenhouse job on the employer's own page is found on Greenhouse itself", async () => {
  const { ownSiteGreenhouse, ownSiteJobId } = await import("../src/lib/importJob/parse.ts");
  const { readJobFromAnyUrl } = await import("../src/lib/importJob/readJob.ts");
  const link = "https://careers.acmelabs.example/careers/job/?gh_jid=4012345";
  const page = '<script src="https://boards.greenhouse.io/embed/job_board/js?for=acmelabs"></script><div id="grnhse_app"></div>';
  assert.equal(ownSiteGreenhouse(link, page), GH_LINK);
  assert.equal(ownSiteGreenhouse(link, '<iframe src="https://job-boards.greenhouse.io/embed/job_app?token=4012345&amp;for=acmelabs">'), GH_LINK);
  assert.equal(ownSiteGreenhouse(link, page + '<a href="https://boards.greenhouse.io/embed/job_board/js?for=other">'), null, "two employers: we cannot tell");
  assert.equal(ownSiteGreenhouse(link, "<h1>Careers</h1>"), null);
  for (const other of ["https://careers.acmelabs.example/job/1", "http://careers.acmelabs.example/?gh_jid=4012345", "https://careers.acmelabs.example/?gh_jid=x1", GH_LINK + "?gh_jid=4012345", "nonsense"]) assert.equal(ownSiteJobId(other), null, other);
  const { fetcher } = mock({ [`${GH_API}?questions=true`]: { json: { ...GH_JOB, questions: [GH_QUESTION] } } });
  const read = await readJobFromAnyUrl(link, { board: fetcher, page: async () => ({ status: 200, body: page, url: link, contentType: "text/html" }) }, { form: true });
  assert.ok(read.ok);
  assert.deepEqual([read.job.company, read.job.via, read.job.questions?.length], ["Acme Labs Ltd", "board", 1]);
});

test("Teamtailor: the employer's questions are read from the form page, below the address the short link lands on", async () => {
  const { teamtailorQuestions } = await import("../src/lib/importJob/sources.ts");
  const { formPageUrl, parseJobUrl } = await import("../src/lib/importJob/parse.ts");
  const { formAsks } = await import("../src/lib/agent/askFirst.ts");
  const { readFileSync } = await import("node:fs");
  const asks = (n: number) => formAsks(teamtailorQuestions(readFileSync(`tests/fixtures/teamtailor/form-${n}.html`, "utf8")));
  const one = asks(1);
  assert.deepEqual(one.find((ask) => /hybrid/.test(ask.label)), { label: "Would you be open to working in a hybrid arrangement? This will be a mix of working in the office and working from home.", options: ["Yes", "No"] });
  assert.ok(one.some((ask) => ask.long && /right-to-work status/.test(ask.label)) && !one.some((ask) => /Please specify|First name|referred/.test(ask.label)), "optional questions and the user's details are left out");
  assert.ok(asks(3).find((ask) => /salary/.test(ask.label))?.many, "a list with several choices");
  assert.ok(![1, 2, 3, 4].flatMap(asks).some((ask) => /disab|DBS/i.test(ask.label)), "health and criminal records stay with the form");
  const { unanswered } = await import("../src/lib/agent/askFirst.ts");
  const work = asks(2).find((ask) => /right to work in the UK/.test(ask.label));
  assert.deepEqual(work, { label: "Do you have the right to work in the UK?", options: ["Yes", "No"], own: true });
  const me = { profile: { firstName: "A", lastName: "B", email: "a@b.c", phone: "07", location: "London" }, uk: true, answers: { "do you have the right to work in the uk?": "Yes" }, decisions: [] };
  assert.equal(unanswered([work!], me).length, 1, "a question that can shut the form is the user's, even when we could guess it");
  assert.equal(unanswered([work!], { ...me, decisions: [{ question: work!.label, value: "Yes" }] }).length, 0);
  assert.deepEqual(teamtailorQuestions("<h1>Closed</h1>"), []);
  const followUp = '<div class="question" data-question-show-if-uuid="1" data-question-mandatory="true"><label for="a">Please specify</label><input type="text" name="b"></div>';
  assert.deepEqual(teamtailorQuestions(followUp), [], "a question that depends on another one is asked on the open form");
  assert.equal(teamtailorQuestions(followUp.replace(' data-question-show-if-uuid="1"', "")).length, 1);
  const ref = parseJobUrl("https://acme.teamtailor.com/jobs/1234567-engineer")!;
  assert.equal(formPageUrl(ref, "https://acme.teamtailor.com/jobs/1234567-engineer"), "https://acme.teamtailor.com/jobs/1234567-engineer/applications/new");
  for (const other of ["", "https://acme.teamtailor.com/jobs/9999999-other", "https://evil.example/jobs/1234567-engineer", "https://other.teamtailor.com/jobs/1234567-engineer"]) assert.equal(formPageUrl(ref, other), null, other);
});
