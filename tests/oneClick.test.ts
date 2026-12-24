import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const site = "https://jobhuntz.app";
const url = "https://boards.greenhouse.io/demo/jobs/1";
const job = { job_url: url, status: "queued", tailored_cv: { stored: true } };
test("only queued supported jobs with AA-4 files are ready, limited to ten", async () => {
  const { readyJobs } = await import("../src/lib/agent/oneClick.ts");
  assert.deepEqual(
    readyJobs([
      { ...job, status: "submitted" },
      { ...job, tailored_cv: null },
      { ...job, job_url: "https://linkedin.com/jobs/1" },
    ]),
    [],
  );
  assert.equal(readyJobs(Array(13).fill(job)).length, 10);
});

test("only new board evidence after a click is proof", async () => {
  const { confirmation } = await import("../src/lib/agent/oneClick.ts");
  assert.equal(confirmation(url, "Submitted"), null);
  assert.equal(confirmation(url, "Your application was not submitted"), null);
  assert.equal(confirmation(url, "Thank you for applying!")?.proofUrl, url);
  assert.ok(confirmation(url + "/confirmation", ""));
});

test("tracker requires proof from the same board", async () => {
  const { queueState } = await import("../src/lib/agent/oneClick.ts");
  assert.equal(queueState({ jobId: "1", status: "filled_dry_run" }, url), "dry_run_done");
  assert.equal(queueState({ jobId: "1", status: "submitted", proofText: "Submitted", proofUrl: url }, url), null);
  assert.equal(
    queueState({ jobId: "1", status: "submitted", proofText: "Thank you for applying", proofUrl: site }, url),
    null,
  );
  assert.equal(
    queueState({ jobId: "1", status: "submitted", proofText: "Thank you for applying", proofUrl: url }, url),
    "submitted",
  );
});

test("only an explicit boolean in extension storage enables submit", async () => {
  const { submitEnabled } = await import("../extension/src/lib/storage.ts");
  for (const value of [undefined, false, "true", true])
    assert.equal(await submitEnabled(async () => ({ jh_submit_real: value })), value === true);
});

test("declarations are manual and choice matching never guesses", async () => {
  const { manual, choice } = await import("../extension/src/lib/questions.ts");
  assert.ok(manual("I certify that this is true"));
  assert.ok(manual("Consent to privacy policy"));
  assert.equal(choice(["No", "Yes"], " yes "), 1);
  assert.equal(choice(["No", "Yes"], "Maybe"), -1);
});

test("sensitive answers require explicit approval or a diversity default", async () => {
  const { answer } = await import("../extension/src/lib/questions.ts");
  assert.equal(answer("Gender", {}), null);
  assert.equal(answer("Gender", { "@diversity": "Prefer not to say" }), "Prefer not to say");
  assert.equal(answer("Expected salary", { "expected salary": "45000" }), "45000");
  assert.equal(answer("Expected salary", {}), null);
  assert.equal(answer("I agree to terms", { "i agree to terms": "Yes" }), null);
});

test("pick one form frame, never a shell or a second frame", async () => {
  const { formFrame } = await import("../src/lib/agent/oneClick.ts");
  assert.equal(
    formFrame([
      { frameId: 0, result: 0 },
      { frameId: 4, result: 3 },
      { frameId: 6, result: 2 },
    ]),
    4,
  );
  assert.equal(formFrame([{ frameId: 0, result: 0 }]), undefined);
});

test("empty, HTML and wrong MIME downloads cannot be uploaded", async () => {
  const { validPdf } = await import("../src/lib/agent/oneClick.ts");
  const pdf = new TextEncoder().encode("%PDF-1.7\nbody\n%%EOF");
  assert.equal(validPdf(pdf, "application/pdf"), true);
  assert.equal(validPdf(pdf, "text/html"), false);
  assert.equal(validPdf(new Uint8Array(), "application/pdf"), false);
  assert.equal(validPdf(new TextEncoder().encode("<html>"), "application/pdf"), false);
});

test("a partial or expired credential never pairs", async () => {
  const { paired } = await import("../extension/src/lib/storage.ts");
  const cred = { token: "token", deviceId: "dev", userId: "user", expiresAt: Date.now() + 60000 };
  assert.ok(paired(cred));
  assert.ok(!paired({ ...cred, deviceId: "" }));
  assert.ok(!paired({ ...cred, expiresAt: 0 }));
});

test("production origins match exactly", async () => {
  const { allowedSite } = await import("../src/lib/agent/oneClick.ts");
  assert.ok(allowedSite(site) && allowedSite("https://www.jobhuntz.app"));
  for (const other of [site + ".evil.com", site + ":8000", "http://localhost:3000"])
    assert.ok(!allowedSite(other));
  assert.doesNotMatch(readFileSync("extension/manifest.json", "utf8"), /localhost|127\.0\.0\.1/);
});

test("draft claims reject invented numbers and tools", async () => {
  const { safeDraft } = await import("../src/lib/agent/draftCheck.ts");
  assert.ok(!safeDraft("I saved 85% using Kubernetes.", "Built APIs in Python.", []));
  assert.ok(!safeDraft("I used Kubernetes.", "Built APIs in Python.", []));
  assert.ok(safeDraft("I built APIs in Python.", "Built APIs in Python.", []));
});

test("smile icons have actual pixel dimensions and artwork", () => {
  for (const size of [16, 48, 128]) {
    const png = readFileSync("extension/icons/icon-" + size + ".png");
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
    assert.ok(png.length > 150);
  }
});

test("production build packages the download and the install guide links it", () => {
  assert.match(JSON.parse(readFileSync("package.json", "utf8")).scripts.prebuild, /build:ext/);
  assert.match(readFileSync("src/app/agent/page.tsx", "utf8"), /jobhuntz-extension.zip/);
  assert.match(readFileSync("scripts/build-extension.mjs", "utf8"), /jobhuntz-extension.zip/);
});

const platforms = { lever: "jobs.lever.co", ashby: "jobs.ashbyhq.com", workable: "apply.workable.com" };
for (const [provider, host] of Object.entries(platforms)) {
  test(provider + " is opt-in, has a saved form and uses the same proof gate", async () => {
    const { boardOf, readyJobs, queueState } = await import("../src/lib/agent/oneClick.ts");
    const job_url = "https://" + host + "/fictional/job";
    assert.equal(boardOf(job_url), provider);
    assert.equal(boardOf("https://" + host + ".invalid/apply"), null);
    assert.equal(readyJobs([{ ...job, job_url }]).length, 1);
    assert.equal(
      queueState(
        { jobId: "1", status: "submitted", proofText: "Thank you for applying!", proofUrl: url },
        job_url,
      ),
      null,
    );
    const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
    assert.ok(manifest.optional_host_permissions.includes("https://" + host + "/*"));
    assert.match(readFileSync("tests/fixtures/" + provider + "-form.html", "utf8"), /<form/);
  });
}

test("listing links open the application once and preserve referral parameters", async () => {
  const { formUrl } = await import("../src/lib/agent/oneClick.ts");
  for (const [provider, host] of Object.entries(platforms)) {
    const base = "https://" + host + (provider === "workable" ? "/north/j/123" : "/north/123");
    const end = provider === "workable" ? "/apply/" : provider === "lever" ? "/apply" : "/application";
    const form = base + end + "?source=referral";
    assert.equal(formUrl(base + "?source=referral"), form);
    assert.equal(formUrl(form), form);
  }
  assert.equal(formUrl("https://company.myworkdayjobs.com/test"), null);
});

test("one ready queue, prominent answers and PC controls under More and Advanced", () => {
  const page = readFileSync("src/app/agent/page.tsx", "utf8");
  assert.match(page, /Applies only where you can win/);
  assert.equal(page.match(/Apply to all ready/g)?.length, 1);
  assert.match(page, /<summary>More<\/summary>[\s\S]*<summary>Advanced<\/summary>[\s\S]*data-devices/);
  assert.match(page, /agentQuestions/);
  assert.ok(page.indexOf("data-queue-table") < page.indexOf("data-queue-form"));
});

test("form review keeps exact open questions separate from choices and ignores answered fields", async () => {
  const { reviewFields } = await import("../extension/src/lib/formReview.ts");
  const text = { label:"Why do you want to join us?", type:"textarea", empty:true };
  const programme = { label:"Which programme?", type:"select-one", empty:true };
  const consent = { label:"I accept the privacy policy", type:"checkbox", empty:true };
  const answered = {label:"What did you study?",type:"text",empty:false};
  const fields = [text, programme, consent, answered];
  assert.deepEqual(reviewFields(fields), {open:[text.label],choices:[programme.label,consent.label], optionalChoices:[programme.label,consent.label]});
  assert.deepEqual(reviewFields([{...text,empty:false},programme,consent]), {open:[],choices:[programme.label,consent.label], optionalChoices:[programme.label,consent.label]});
  assert.equal(reviewFields([]), null);
  assert.equal(reviewFields([{...text,label:"Unnamed field"}]), null);
});

test("even saved answers cannot tick consent or select a role or programme", async () => {
  const { answer } = await import("../extension/src/lib/questions.ts");
  for (const label of ["Which programme?", "Preferred role", "Choose a position", "Privacy consent"]) {
    assert.equal(answer(label, {[label.toLowerCase()]:"Yes"}), null);
  }
});

test("only offered text questions can receive an answer or a deliberate skip", async () => {
  const { decisionsFor } = await import("../extension/src/lib/formReview.ts");
  const open = ["Why us?", "Tell us more"];
  assert.deepEqual(decisionsFor(open, [" A short walk away ", null]), [
    {question:"Why us?",value:"A short walk away"}, {question:"Tell us more",value:null},
  ]);
  assert.equal(decisionsFor(open, ["", null]), null);
  assert.equal(decisionsFor(open, ["Yes", null, "Extra"]), null);
});

test("review renders exact text, a retained skip and a separate manual group without a submit control", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: FormReview } = await import("../src/app/agent/FormReview.tsx");
  const question = "What attracts you to this role?";
  const html = renderToStaticMarkup(createElement(FormReview, {
    review: { open: [question], skipped:[question], choices:["Which programme?", "Privacy consent"] },
  }));
  assert.ok(html.includes("Questions only you can answer") && html.includes(question));
  assert.match(html, /<input[^>]*(?:checked=""[^>]*value="skip"|value="skip"[^>]*checked="")/);
  assert.match(html, /Choices and consent.*Which programme\?.*Privacy consent/);
  assert.doesNotMatch(html, /type="submit"|All filled/i);
  const { manual } = await import("../extension/src/lib/questions.ts");
  assert.equal(manual(question), false);
});

test("review saves only the signed-in user's current text questions against this job", async () => {
  const { mock } = await import("node:test");
  const { NextRequest } = await import("next/server.js");
  const open = ["Why us?", "Any comments?"];
  let review = {open,choices:["Consent"],optionalChoices:[] as string[]};
  const saved: unknown[] = [];
  const db = { from(table: string) {
    const filter: Record<string,string> = {};
    return {
      select() { return this; }, order() { return this; }, limit() { return this; },
      eq(key: string, value: string) { filter[key] = value; return this; },
      maybeSingle() {
        assert.equal(filter.user_id, "viewer");
        if (table === "apply_jobs") {
          assert.equal(filter.id, "job");
          return {data:{job_url:url,status:"needs_human"}};
        }
        assert.equal(filter.job_id, "job");
        if (filter.step === "tailored_cv") return {data:{data:{cvPath:"file",cvFileName:"test.pdf"}}};
        if (filter.step === "extension") return {data:{data:{status:"needs_you",review}}};
        assert.equal(filter.step, "form_review");
        return {throwOnError:()=>({data:saved.at(-1) ?? null})};
      },
      insert(row: unknown) {
        assert.equal(table, "apply_events");
        return {throwOnError:()=>saved.push(row)};
      },
    };
  }};
  const auth = mock.module(new URL("../src/lib/routeAuth.ts", import.meta.url).href, {namedExports:{
    signedIn: async () => ({userId:"viewer",supabase:db}),
    unauthorized: () => new Response(null,{status:401}),
    readJsonBody: (request:Request) => request.json(),
    invalidBody: () => new Response(null,{status:400}),
  }});
  try {
    const { POST } = await import("../src/app/api/agent/extension/route.ts");
    const post = (questions:string[]) => POST(new NextRequest(site+"/api/agent/extension", {
      method:"POST", body:JSON.stringify({action:"review",jobId:"job",questions,values:["Close to home",null]}),
    }));
    assert.equal((await post(["Consent","Any comments?"])).status,400);
    assert.equal((await post(open)).status,200);
    assert.deepEqual(saved,[{job_id:"job",user_id:"viewer",step:"form_review",message:"Form choices saved",
      data:{decisions:[{question:open[0],value:"Close to home"},{question:open[1],value:null}]}}]);
    review = {open:[],choices:["Marketing","Privacy"],optionalChoices:["Marketing"]};
    const check = (seenChoices:string[]) => POST(new NextRequest(site+"/api/agent/extension", {
      method:"POST", body:JSON.stringify({action:"review",jobId:"job",questions:[],values:[],seenChoices}),
    }));
    for (const label of ["Unknown", "Privacy", "marketing"]) assert.equal((await check([label])).status,400);
    assert.equal(saved.length,1);
    assert.equal((await check(["Marketing"])).status,200);
    assert.deepEqual(saved[1],{job_id:"job",user_id:"viewer",step:"form_review",message:"Form choices saved",
      data:{decisions:[{question:open[0],value:"Close to home"},{question:open[1],value:null}],seenChoices:["Marketing"]}});
    review = {open:[],choices:["Preferred role"],optionalChoices:["Preferred role"]};
    assert.equal((await check(["Marketing"])).status,400);
    assert.equal((await check(["Preferred role"])).status,200);
    assert.deepEqual(saved[2],{job_id:"job",user_id:"viewer",step:"form_review",message:"Form choices saved",
      data:{decisions:[{question:open[0],value:"Close to home"},{question:open[1],value:null}],
        seenChoices:["Marketing","Preferred role"]}});
  } finally { auth.restore(); }
});

test("optional plain fields, dropdowns and diversity questions do not block a form", async () => {
  const { reviewFields } = await import("../extension/src/lib/formReview.ts");
  const fields = ["Website", "Preferred name", "Middle name", "Twitter", "Current company"]
    .map(label => ({ label, type:"text", empty:true }));
  fields.push({ label:"Where did you hear about us?", type:"select-one", empty:true },
    { label:"How did you hear about this role?", type:"select-one", empty:true },
    { label:"Current position", type:"select-one", empty:true },
    { label:"What is your gender?", type:"textarea", empty:true });
  assert.deepEqual(reviewFields(fields), { open:[], choices:[] });
  const required = reviewFields(fields.map(f => ({...f,required:true})))!;
  assert.equal(required.open.length + required.choices.length, fields.length);
});

test("optional text questions stop once, required questions cannot be skipped", async () => {
  const { reviewFields } = await import("../extension/src/lib/formReview.ts");
  const labels = ["Why us?", "Further details", "A reference?", "Why here", "What interests you",
    "How you work", "Describe your work", "Tell us more", "Explain your choice"];
  const fields = labels.map((label,i) => ({ label, type:i < 2 ? "textarea" : "text", empty:true }));
  assert.deepEqual(reviewFields(fields)?.open, labels);
  const skips = labels.map(question => ({question, value:null}));
  assert.deepEqual(reviewFields(fields, skips), {open:[], choices:[]});
  assert.deepEqual(reviewFields([{...fields[0],required:true}], skips)?.open, ["Why us?"]);
  const manual = ["Privacy consent", "I consent to processing diversity data", "Which programme?", "Preferred role"].map(label =>
    ({label,type:"select-one",empty:true}));
  assert.deepEqual(reviewFields(manual, manual.map(f=>({question:f.label,value:null})))?.choices,
    manual.map(f=>f.label));
});

test("review explains the extension's real submission setting", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: FormReview } = await import("../src/app/agent/FormReview.tsx");
  const html = renderToStaticMarkup(createElement(FormReview, {review:{open:["Why us?"],choices:[]}}));
  assert.ok(html.includes("Nothing is sent unless Submit for real is on in the extension"));
  assert.ok(!html.includes("Nothing will be sent to the employer"));
});

test("optional choices are shown once per exact label and required choices always win", async () => {
  const { reviewFields } = await import("../extension/src/lib/formReview.ts");
  const marketing = {label:"I agree to receive marketing emails",type:"checkbox",empty:true};
  const privacy = {label:"Privacy consent",type:"checkbox",required:true,empty:true};
  const role = {label:"Preferred role",type:"select-one",empty:true};
  const fields = [marketing,privacy,role];
  assert.deepEqual(reviewFields(fields)?.optionalChoices,[marketing.label,role.label]);
  const seen = [marketing.label,role.label];
  assert.deepEqual(reviewFields(fields,[],seen)?.choices,[privacy.label]);
  assert.deepEqual(reviewFields([marketing,role],[],seen)?.choices,[]);
  assert.deepEqual(reviewFields([{...role,label:"Preferred roles"}],[],seen)?.choices,["Preferred roles"]);
  assert.deepEqual(reviewFields([{...marketing,required:true}],[],seen)?.choices,[marketing.label]);
  assert.deepEqual(reviewFields([privacy,{...privacy,required:false}])?.optionalChoices ?? [],[]);
  assert.deepEqual(reviewFields([{...privacy,empty:false},{...privacy,required:false}])?.optionalChoices,[privacy.label]);
});

test("the review marks only optional choices", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: FormReview } = await import("../src/app/agent/FormReview.tsx");
  const html = renderToStaticMarkup(createElement(FormReview, {
    review:{open:[],choices:["Marketing","Privacy"],optionalChoices:["Marketing"]},
  }));
  assert.match(html, /Marketing \(optional\)<\/li>/);
  assert.match(html, /Privacy<\/li>/);
});
