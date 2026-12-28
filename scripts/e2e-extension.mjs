// Offline only. The browser cannot resolve external hosts. Serves the production
// page component, the built extension and saved board forms with a fictional account.
//   npm run build:ext && node scripts/e2e-extension.mjs [screenshots folder]
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import JSZip from "jszip";
import { build } from "esbuild";

const read = (p) => readFileSync(p, "utf8");
const archive = await JSZip.loadAsync(readFileSync("public/jobhuntz-extension.zip"));
const ext = mkdtempSync(join(tmpdir(), "jh-boards-"));
for (const [name, file] of Object.entries(archive.files)) {
  if (file.dir) continue;
  mkdirSync(dirname(join(ext, name)), { recursive: true });
  writeFileSync(join(ext, name), await file.async("nodebuffer"));
}
const pageBuild = await build({
  bundle: true, write: false, platform: "browser", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import {createRoot} from 'react-dom/client';
    import AgentPage from './src/app/agent/page';
    createRoot(document.getElementById('app')).render(<AgentPage/>);` },
  plugins: [{ name: "offline", setup(b) {
    b.onResolve({ filter: /^(next\/(link|navigation)|@\/lib\/supabase\/client)$/ }, (a) => ({ path: a.path, namespace: "mock" }));
    // A server action in the app: the page only ever sees its answer.
    b.onResolve({ filter: /registerNotes$/ }, () => ({ path: "registerNotes", namespace: "action" }));
    b.onLoad({ filter: /.*/, namespace: "action" }, () => ({ contents: "export const lookupRegisterNotes = async (names) => Object.fromEntries(names.map(name => [name, 'On the UK sponsor register (checked 23 December 2026)']));" }));
    b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: `
      export const useRouter=()=>({}),usePathname=()=>'/agent';
      export default "a";
      export const createClient=()=>({auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:null}})}});` }));
  } }],
});
const css = ["src/app/globals.css", "src/app/design.css", "src/app/paperPage.css", "src/app/agent/agent.css"].map(read).join("\n");
const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}
  :root{--font-geist-sans:system-ui}</style><div data-look="verdict" class="paperPage" id="app"></div><script src="/page.js"></script>`;

// Use Playwright's own browser, or the only full Chromium on this computer.
const store = process.env.PLAYWRIGHT_BROWSERS_PATH;
const local = store && existsSync(store) && readdirSync(store).map((d) => join(store, d, "chrome-linux64/chrome")).find(existsSync);
const browser = await chromium.launchPersistentContext("", {
  ...(local ? { executablePath: local } : { channel: "chromium" }),
  headless: true,
  args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext, "--host-resolver-rules=MAP * ~NOTFOUND"],
});
const site = "https://jobhuntz.app";
const shots = process.argv[2] && process.argv[2]!=="--store" && resolve(process.argv[2]);
const live = process.env.LIVE_FORMS; // a folder with other builds of the same forms
const forms = Object.fromEntries(["greenhouse", "ashby", "lever"].map((b) => [b, read(join(live || "tests/fixtures", b + "-live.html"))]));
const teamtailorForms = Object.fromEntries([1, 2, 3, 4].map((n) => [n, read("tests/fixtures/teamtailor/form-" + n + ".html")]));
const dropzone = `<script>
  for (const area of document.querySelectorAll("[data-controller='forms--inputs--upload']")) {
    const label = area.querySelector("label");
    const trigger = area.querySelector("[data-forms--inputs--upload-target=trigger]");
    if (!label || !trigger || area.querySelector("input[type=file]")) continue;
    const input = document.createElement("input");
    input.type = "file";
    input.id = label.getAttribute("for");
    input.hidden = true;
    trigger.append(input);
    input.addEventListener("change", () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const preview = area.querySelector("[data-forms--inputs--upload-target=previewsContainer]");
      if (preview) preview.textContent = file.name;
      if (area.id === "upload_resume_field") {
        let remote = document.querySelector("input[name='candidate[resume_remote_url]']");
        if (!remote) {
          remote = document.createElement("input");
          remote.type = "hidden";
          remote.name = "candidate[resume_remote_url]";
          area.append(remote);
        }
        remote.value = "https://example.test/" + file.name;
      }
    });
  }
</script>`;
const page = browser.pages()[0];
page.setDefaultTimeout(60000);
page.on("pageerror", (e) => console.error("page", e.message));

const job = (id, board, host, path, company, role) => ({ id, ats: board, board, company, role, job_url: `https://${host}${path}`,
  status: "queued", mode: "dry_run", attempts: 0, created_at: new Date().toISOString(), tailored_cv: { cvFileName: "Alex_Green_" + company + "_CV.pdf", stored: true } });
let policy = { oneClick: false, notices: false };
let jobs = [], devices = [], decisions = {}, answers = {}, clicks = {}, extra = "", sent = [], confirmed = null;
const facts = { rightToWork: { status: "time_limited", countries: ["UK"], permissionEnds: "2028-01" },
  availability: { status: "now", from: null }, canWorkFullTime: "yes", salaryExpectation: "£35,000" };
const { remember } = await bundled("extension/src/lib/questions.ts");
const { decisionsFor } = await bundled("extension/src/lib/formReview.ts");
const { oneClickStops, clickCounts, applyRules } = await bundled("src/lib/agent/oneClickSend.ts");
const { teamtailorQuestions } = await bundled("src/lib/importJob/sources.ts");
const { formAsks } = await bundled("src/lib/agent/askFirst.ts");
async function bundled(path) {
  const out = await build({ entryPoints: [path], bundle: true, write: false, format: "esm", platform: "node" });
  return import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].contents).toString("base64"));
}

await browser.route("**/*", async (route) => {
  const req = route.request(), u = new URL(req.url()), path = u.pathname;
  if (u.protocol === "chrome-extension:") return route.continue();
  const json = (data, status = 200) => route.fulfill({ status, json: data });
  if (u.origin === site) {
    if (path === "/agent") return route.fulfill({ contentType: "text/html", body: html });
    if (path === "/page.js") return route.fulfill({ contentType: "application/javascript", body: pageBuild.outputFiles[0].text });
    if (path === "/api/agent/devices") {
      if (req.method() === "POST") {
        devices = [{ id: "device1", name: "Chrome", created_at: new Date().toISOString(), revoked: false }];
        return json({ deviceId: "device1", token: "fictional", userId: "alex" });
      }
      return json({ devices });
    }
    if (path === "/api/agent/cv" && u.searchParams.get("text")==="1")
      return route.fulfill({contentType:"text/plain",body:`Dear hiring team,\n\nI build accessible tools for developers. I would love to bring that experience to ${storeShots?'Oakline':'Elm Studio'}.\n\nAlex Green`});
    if (path === "/api/agent/jobs") {
      if (u.searchParams.has("feed")) return json({ feed: [] });
      if (req.method() === "PATCH") {
        const patch = req.postDataJSON();
        if (patch.action === "cancel") jobs.find((j) => j.id === patch.id).status = "cancelled";
        if (patch.action === "retry") {
          const row = jobs.find((j) => j.id === patch.id);
          if (row.stopped === "sending" && patch.checked !== true) return json({ error: "Check your email before retrying" }, 409);
          Object.assign(row, { status: "queued", stopped: null, claimed_at: null });
        }
        if (patch.action === "controls" && typeof patch.oneClick === "boolean") {
          if (patch.oneClick) assert.equal(patch.read, true);
          policy = { oneClick: patch.oneClick, notices: patch.notices === true };
        }
        if (patch.action === "confirm") { confirmed = patch.right; Object.assign(jobs.find((j) => j.id === patch.id), { status: "queued", cv_hold: null }); }
        return json({});
      }
      if (u.searchParams.has("rules")) return json({ ...applyRules({ name: "Alex Green", email: "alex@example.test", phone: "+447700900123", location: "London, UK" }, facts),
        saved: Object.entries(answers).map(([key, value]) => ({ key, value })) });
      // The same rule as the real route: why a filled form waits for the user.
      return json({ jobs: jobs.map((j) => ({ ...j, ask_first: j.asks && j.status === "queued" && !decisions[j.id] ? { asks: j.asks, written: [] } : null, one_click_stop: policy.oneClick && j.status === "dry_run_done" ? oneClickStops(j.extension.review, policy)[0] ?? null : null })),
        controls: { paused: false, blocked: false, cap: 10, sent: 0, ...policy } });
    }
    if (path === "/api/agent/extension") {
      const body = req.postDataJSON(), row = jobs.find((j) => j.id === body.jobId);
      if (!row) return json({ error: "Job closed." }, 409);
      switch (body.action) {
        case "sent": row.status = "submitted"; return json({ ok: true });
        case "one_click": assert.ok(policy.oneClick); row.one_click_at = new Date().toISOString(); return json({ ok: true });
        case "prepare":
          if (body.oneClick) {
            assert.ok(policy.oneClick && clickCounts(row.one_click_at), "a send needs the switch and a click");
            assert.deepEqual(oneClickStops(row.extension.review, policy), [], "the page asked to send a form the server would stop");
          }
          if (body.send) { assert.equal(row.status, "dry_run_done"); assert.deepEqual(body.review, row.extension.review); sent.push(row.id); }
          return json({ jobId: row.id, userId: "alex", jobUrl: row.job_url, uk: true, facts, answers, decisions: decisions[row.id] ?? [],
            profile: { firstName: "Alex", lastName: "Green", email: "alex@example.test", phone: "+447700900123", location: "London, UK", linkedin: "https://example.test/in/alex" },
            cvName: row.tailored_cv.cvFileName, letterName: "Alex_Green_Letter.pdf", coverLetterText: "Dear team", cvLines: ["Built APIs in Python."],
            ...(body.send ? { send: true, consents: row.extension.review.consents, approved: row.extension.review.filled } : {}) });
        case "answers": {
          // Before its form is opened, a job has the questions read with the advert.
          const asks = row.status === "queued" ? row.asks : row.extension.review.asks;
          const own = decisionsFor(asks, body.answers);
          assert.ok(own, "only offered answers are saved");
          decisions[row.id] = own;
          for (const item of own.flatMap((a) => {
            const ask = asks.find((item) => item.label === a.question);
            return remember(a.question, a.value, ask?.long, true, !!ask?.options) ?? [];
          })) answers[item.key] = item.value;
          return json({ ok: true });
        }
        case "claim":
          assert.equal(body.v, 3);
          if (body.send) assert.ok(sent.includes(row.id));
          row.status = "processing";
          return json({ ok: true, url: row.job_url });
        case "active": return json({ ok: true });
        case "file": return route.fulfill({ contentType: "application/pdf", body: "%PDF-1.7\nfixture\n%%EOF" });
        case "report":
          console.log(" ", row.id, body.result.status, (body.result.questions ?? []).join(" | "));
          row.extension = body.result;
          row.status = { needs_you: "needs_human", check_needed: "needs_human", filled_dry_run: "dry_run_done", submitted: "submitted" }[body.result.status];
          return json({ ok: true });
      }
    }
  }
  const row = jobs.find((j) => new URL(j.job_url).hostname === u.hostname && u.pathname.startsWith(new URL(j.job_url).pathname)) ??
    jobs.find((j) => new URL(j.job_url).hostname === u.hostname);
  if (row && path === "/click") {
    (clicks[row.id] ??= []).push(req.postDataJSON());
    return json({});
  }
  if (row && live && path.endsWith(".js")) return route.fulfill({ contentType: "application/javascript", body: read(join(live, path)) });
  if (row?.board === "pinpoint" && req.method() === "POST") {
    (clicks[row.id] ??= []).push(path);
    return route.fulfill({ contentType: "text/html", body: "<h1>Thank you for applying!</h1>" });
  }
  if (row?.board === "workday") return route.fulfill({contentType:"text/html",body:"<input>"});
  if (row?.board === "pinpoint") {
    const html = '<style>.file-field__input {opacity:0}</style>' + read("tests/fixtures/pinpoint/form-" + row.id.slice(2) + ".html")
      .replace("<form ", '<form action="' + new URL(row.job_url).pathname + '/applications" ')
      .replace("</form>", '<input type="hidden" name="trap" value="keep"><label>Email<input name="honeypot"></label></form>');
    return route.fulfill({ contentType: "text/html", body: html });
  }
  if (row && row.board === "teamtailor") {
    const n = Number((/example(\d)/.exec(row.job_url) || [])[1] || 1);
    const liveDrop = row.id === "tt-cv" ? dropzone : "";
    return route.fulfill({ contentType: "text/html", body: teamtailorForms[n] + liveDrop + extra });
  }
  if (row?.id === "moved" && path === "/larch/jobs/77") return route.fulfill({ status: 302, headers: { location: "https://careers.larch.example/jobs?gh_jid=77" } });
  if (row) return route.fulfill({ contentType: "text/html", body: forms[row.board] + extra });
  if (u.hostname === "careers.larch.example") return route.fulfill({ contentType: "text/html", body: "<h1>Larch careers</h1>" });
  return route.abort();
});

const three = () => [
  job("gh", "greenhouse", "job-boards.greenhouse.io", "/oakline/jobs/1", "Oakline", "Software Engineer"),
  job("ash", "ashby", "jobs.ashbyhq.com", "/fernhill/10063310", "Fernhill", "Full-Stack Developer"),
  job("lev", "lever", "jobs.lever.co", "/tidewell/0881a6eb", "Tidewell", "Junior Engineer"),
];
// Capture only the offline fictional run. Keep the original walkthrough screenshots available.
const storeShots = process.argv.includes("--store");
const assets = resolve("extension/store/images");
async function storeImage(name, target=page) {
  const spec = {
    "3-ready": ["01-review","Check before you send","Review your answers, CV and the notices for each application.","[data-ready-job]"],
    "panel-answers": ["02-answers","Keep answers beside the form","Copy saved details and open your documents without leaving the application.","main"],
    "5-stuck": ["03-finish","Finish the parts only you can do","Open the form to handle a sign-in or security check yourself.","[data-agent-group=finish]"],
    "6-one-click-setup": ["04-settings","Choose how to send","Review each form by default. Switch on one-click applications only when you’re ready.","[data-one-click-setup]"],
    "4-sent": ["05-sent","See what went through","Find confirmed applications together in your tracker.","[data-agent-group=sent]"],
  }[name];
  if (!spec) return;
  if (live) throw Error("Store images require offline practice forms");
  mkdirSync(assets,{recursive:true});
  const [file,heading,copy,selector]=spec;
  const area=target.locator(selector).first();
  await area.waitFor();
  await target.waitForTimeout(450);
  const screen=await area.screenshot({animations:"disabled"});
  const canvas=await browser.newPage();
  try {
    await canvas.setViewportSize({width:1280,height:800});
    const icon=readFileSync("extension/icons/icon-128.png").toString("base64");
    await canvas.setContent(`<!doctype html><style>
      *{box-sizing:border-box}body{margin:0;background:#15130f;color:#f2efe8;font:24px/1.4 system-ui;overflow:hidden}
      header,footer{position:absolute;left:62px;display:flex;align-items:center;gap:16px}
      header{top:62px;font-size:32px;font-weight:750;letter-spacing:-1.5px}
      header img{width:58px}footer{bottom:66px;font:18px monospace;letter-spacing:2px}
      footer i{width:36px;height:5px;background:#534e46}footer i.on{background:#f56336}
      article{position:absolute;top:50%;transform:translateY(-50%);left:62px;width:436px}
      h1{font-size:62px;line-height:1.04;letter-spacing:-3px;margin:0 0 30px;font-weight:800;text-wrap:balance}
      p{margin:0;color:#dfd9d0;max-width:390px;text-wrap:pretty}
      aside{position:absolute;left:535px;top:0;width:745px;height:800px;display:grid;place-items:center;background:#e8552b}
      figure{margin:0;position:relative;background:#f2efe8;padding:26px;border-radius:12px;max-height:710px;overflow:hidden;box-shadow:0 12px 0 #15130f}
      figure img{display:block;width:${target===page?610:400}px}
      figure img.panel{max-height:658px;object-fit:cover;object-position:top}
      </style><header><img src="data:image/png;base64,${icon}">Jobhuntz</header>
      <article><h1>${heading}</h1><p>${copy}</p></article>
      <footer>${file.slice(0,2)} ${[1,2,3,4,5].map(n=>'<i class="'+(n===Number(file.slice(0,2))?'on':'')+'"></i>').join("")}</footer>
      <aside><figure><img class="${target===page?"":"panel"}" src="data:image/png;base64,${screen.toString("base64")}"></figure></aside>`);
    await canvas.screenshot({path:join(assets,file+".png")});
    if (name==="3-ready") {
      await canvas.setViewportSize({width:440,height:280});
      await canvas.setContent(`<style>body{margin:0;background:#15130f;display:grid;place-items:center;height:100vh}
        div{width:143px;height:176px;background:#f2efe8;box-shadow:9px 10px 0 #e8552b;transform:rotate(-9deg);border-radius:12px;display:grid;place-items:center}
        img{width:112px;transform:rotate(9deg)}body:before,body:after{content:"";position:absolute;width:72px;height:5px;background:#e8552b;box-shadow:0 15px #e8552b,0 -15px #e8552b;left:28px;transform:rotate(-9deg)}
        body:after{left:auto;right:24px}</style><div><img src="data:image/png;base64,${icon}"></div>`);
      await canvas.screenshot({path:join(assets,"tile.png")});
    }
  } finally {await canvas.close();}
}
async function shot(name) {
  if (storeShots) return storeImage(name);
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(shots, name + "-" + width + ".png"), fullPage: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "page overflow");
  }
}
const settled = () => page.waitForFunction(() => !document.querySelector(".ad-busy"), null, { timeout: 150000 });
// Send stays off until every chosen job's answers have been opened.
const send = async (name) => {
  await page.locator("[data-ready-job]").first().waitFor();
  const shut = page.locator("[data-ready-job] .ad-links details:not([open]) > summary");
  while (await shut.count()) await shut.first().click();
  await page.getByRole("button", { name }).click();
};
const byId = (id) => jobs.find((j) => j.id === id);
const closeForms = async () => { for (const tab of browser.pages()) if (tab !== page) await tab.close(); };

try {
  const worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent("serviceworker", { timeout: 15000 }));

  console.log("1. Two presses send three applications");
  jobs = three();
  await page.goto(site + "/agent?run=1", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Connect Chrome", exact: true }).waitFor();
  await shot("1-connect");
  await page.getByRole("button", { name: "Connect Chrome", exact: true }).click();
  await page.locator(".ad-busy li").first().waitFor();
  await settled();
  // Everything we already know is filled. Only what we cannot know is asked, once.
  await page.locator("[data-answer-once]").waitFor();
  const asked = await page.locator(".ad-question legend").allInnerTexts();
  console.log("  asked:", asked);
  assert.deepEqual(new Set(asked), new Set(["How did you hear about these jobs?", "Which of our offices would you prefer to work from?",
    "I identify my gender as", "Why do you want to work at Fernhill?", "Which languages do you use?"]));
  assert.deepEqual(clicks, {});
  await shot("2-questions");
  const box = (legend) => page.locator(".ad-question", { hasText: legend });
  const pick = (legend, option) => box(legend).getByLabel(option, { exact: true }).check();
  await pick("hear about these jobs", "LinkedIn");
  await pick("Which of our offices", "London");
  await pick("gender", "I don't wish to answer");
  await pick("languages", "Python");
  await pick("languages", "TypeScript");
  await box("Why do you want").locator("textarea").fill("I want to build tools people use every day.");
  await page.getByRole("button", { name: "Save and finish the forms" }).click();
  await page.locator(".ad-busy li").first().waitFor();
  await settled();
  assert.equal(await page.locator("[data-ready-job]").count(), 3, JSON.stringify(jobs.map((j) => [j.id, j.extension])));
  assert.deepEqual(clicks, {}, "nothing is sent before Send");
  const consents = (id) => byId(id).extension.review.consents;
  assert.deepEqual([consents("gh"), consents("ash"), consents("lev")], [[{ label: "I have read the Candidate Privacy Notice", value: "I acknowledge" }],
    [{ label: "Data Consent", value: "Yes, I consent to Fernhill storing my data" }], []]);
  const visa = byId("gh").extension.review.filled.find((f) => /sponsorship/.test(f.label));
  assert.deepEqual([visa.value, visa.check], ["Yes", true]);
  assert.ok(!JSON.stringify(byId("gh").extension).includes("wish to answer"), "equality answers are not copied back");
  await shot("3-ready");
  assert.ok(await page.getByRole("button", { name: "Send all 3" }).isDisabled(), "Send waits until the answers are opened");
  await send("Send all 3");
  await page.locator(".ad-busy li").first().waitFor();
  await settled();
  assert.deepEqual(jobs.map((j) => j.status), ["submitted", "submitted", "submitted"]);
  assert.deepEqual(Object.values(clicks).map((c) => c.length), [1, 1, 1]);
  await page.getByText("3 applications sent and saved in your tracker.").waitFor();
  const [gh] = clicks.gh, [ash] = clicks.ash, lev = clicks.lev[0];
  console.log("  sent:", JSON.stringify({ gh, ash, lev }));
  if (!live) {
    assert.deepEqual(gh, { country: "United Kingdom +44", "candidate-location": "London, England, United Kingdom", question_1: "Yes", question_2: "Yes",
      question_3: ["London"], question_5: "I acknowledge", 4001: "I don't wish to answer" });
    assert.equal(ash._systemfield_name, "Alex Green");
    assert.equal(ash.a3, "Yes");
    assert.equal(ash.a5, "35000");
    assert.equal(ash.a7, "", "an unrelated question is left alone");
    assert.equal(ash.a6, "LinkedIn");
    assert.equal(ash._systemfield_data_consent_ack, "Yes, I consent to Fernhill storing my data");
    const field = (name) => lev.filter(([k]) => k === name).map(([, v]) => v);
    assert.deepEqual(field("cards[1][field2]"), ["Python", "TypeScript"]);
    assert.deepEqual(field("resume"), ["Alex_Green_Tidewell_CV.pdf"]);
    assert.deepEqual(field("comments"), ["Dear team"]);
    assert.deepEqual(field("consent[marketing]"), [], "marketing is never ticked");
  }
  await shot("4-sent");

  console.log("2. Next time nothing about the user is asked again");
  await closeForms();
  clicks = {}; decisions = {}; sent = [];
  jobs = [job("lev2", "lever", "jobs.lever.co", "/tidewell/second", "Tidewell", "Backend Developer")];
  await page.goto(site + "/agent?run=1", { waitUntil: "domcontentloaded" });
  await page.locator(".ad-busy li").first().waitFor();
  await settled();
  assert.equal(await page.locator("[data-ready-job]").count(), 1, JSON.stringify(byId("lev2").extension));

  console.log("3. A closed tab is filled again and asked about, never sent blind");
  await closeForms();
  await send("Send application");
  await page.getByText("This form’s tab was closed or reloaded", { exact: false }).waitFor();
  await settled();
  assert.deepEqual(clicks, {});

  console.log("4. No confirmation: check your email, never 'not sent'");
  // The board also moves the form to another address, which must not matter. A
  // "thank you" above the open form is not proof either.
  await browser.pages().find((tab) => tab !== page).evaluate(() => {
    window.stay = true;
    history.replaceState(null, "", location.pathname + "?moved=1");
    document.body.prepend("Thank you for applying to Tidewell. Please complete every field below.");
  });
  await send("Send application");
  await page.locator(".ad-busy li").first().waitFor();
  await settled();
  assert.equal(byId("lev2").extension.status, "check_needed");
  assert.equal(clicks.lev2.length, 1);
  await page.getByText("Check your email before trying again", { exact: false }).waitFor();

  assert.equal(await page.locator("[data-ext-update]").count(), 0, "the newest extension is not told to update");
  console.log("5. Practice only never sends");
  extra = ""; clicks = {}; sent = [];
  await closeForms();
  await worker.evaluate(() => chrome.storage.local.set({ jh_practice: true }));
  await page.getByText("Practice only is on: forms are filled, nothing is sent.", { exact: false }).waitFor();
  jobs = [job("lev3", "lever", "jobs.lever.co", "/tidewell/third", "Tidewell", "Platform Engineer")];
  await page.goto(site + "/agent?run=1", { waitUntil: "domcontentloaded" });
  await send("Send application");
  await page.locator(".ad-busy li").first().waitFor();
  await settled();
  assert.equal(byId("lev3").status, "dry_run_done");
  assert.deepEqual(clicks, {});
  await worker.evaluate(() => chrome.storage.local.set({ jh_practice: false }));
  await page.locator("[data-chrome-line]").getByText("Chrome is connected.", { exact: true }).waitFor();

  console.log("6. A form changed after the review goes back to the user");
  const open = browser.pages().find((tab) => tab !== page);
  for (const change of [
    () => { document.forms[0].action = "https://elsewhere.invalid/collect"; },
    () => { document.querySelector("[name=phone]").value = "000"; },
    () => { document.querySelector("[name=postingId]").value = "2"; },
  ]) {
    await open.evaluate(change);
    await send("Send application");
    await page.getByText("This form changed since you checked it", { exact: false }).waitFor();
    await settled();
    assert.equal(byId("lev3").status, "dry_run_done");
    assert.deepEqual(clicks, {});
  }

  await open.reload();
  await send("Send application");
  await page.getByText("closed or reloaded", { exact: false }).waitFor();
  await settled();
  assert.deepEqual(clicks, {});

  console.log("7. Sent by hand in the form's tab: counted once, and an old undeliverable report blocks nothing");
  await worker.evaluate(() => chrome.storage.local.set({ "pending:alex:ghost": { jobId: "ghost", status: "filled_dry_run" } }));
  await open.locator("button[type=submit]").click();
  await open.getByText("Application submitted!").waitFor();
  await send("Send application");
  await page.getByText("1 application sent and saved in your tracker.").waitFor();
  assert.equal(byId("lev3").status, "submitted");
  assert.equal(clicks.lev3.length, 1);
  clicks = {};

  console.log("8. A visible security check is left to the user");
  extra = '<div class="h-captcha" style="width:300px;height:80px">I am human</div>';
  await closeForms();
  jobs = [job("lev4", "lever", "jobs.lever.co", "/tidewell/fourth", "Tidewell", "Data Engineer")];
  await page.goto(site + "/agent?run=1", { waitUntil: "domcontentloaded" });
  await page.locator("[data-stuck-job]").waitFor();
  await page.getByText("Complete the security check", { exact: false }).waitFor();
  await shot("5-stuck");
  assert.deepEqual(clicks, {});

  console.log("9. Teamtailor fills the known fields and leaves consent, the CV and unknown questions to the user");
  extra = ""; clicks = {}; decisions = {};
  await closeForms();
  jobs = [1, 2, 3, 4].map((n) => job("tt" + n, "teamtailor", "example" + n + ".teamtailor.com", "/jobs/1000" + n + "-software-engineer", "Example Employer " + n, "Software Engineer"));
  await page.goto(site + "/agent?run=1", { waitUntil: "domcontentloaded" });
  await page.locator("[data-stuck-job], [data-answer-once]").first().waitFor();
  await settled();
  for (const n of [1, 2, 3, 4]) {
    const row = byId("tt" + n);
    assert.equal(row.status, "needs_human", JSON.stringify(row.extension));
    assert.ok((row.extension.review?.blocks ?? []).some((b) => /Upload CV|CV/.test(b)), JSON.stringify(row.extension));
    assert.ok((row.extension.review?.consents ?? []).some((c) => /privacy/i.test(c.label)), JSON.stringify(row.extension));
    const tab = browser.pages().find((item) => item !== page && item.url().includes("example" + n + ".teamtailor.com"));
    assert.ok(tab, "form " + n + " opened");
    assert.equal(await tab.locator("#candidate_first_name").inputValue(), "Alex");
    assert.equal(await tab.locator("#candidate_email").inputValue(), "alex@example.test");
    assert.equal(await tab.locator("#candidate_phone").inputValue(), "+447700900123");
    assert.equal(await tab.locator("#candidate_job_applications_attributes_0_cover_letter").inputValue(), "Dear team");
    assert.equal(await tab.locator("#candidate_consent_given").isChecked(), false);
    if (n !== 3) {
      assert.equal(await tab.locator("#candidate_location").inputValue(), "");
      assert.ok((row.extension.review?.blocks ?? []).some((b) => /address/i.test(b)), JSON.stringify(row.extension));
      assert.ok(!(row.extension.review?.asks ?? []).some((a) => /^address$/i.test(a.label)), JSON.stringify(row.extension));
    }
  }
  // What we read from the form page is, word for word, what the extension finds on the open form.
  for (const n of [1, 2, 3, 4]) {
    const { asks, filled, blank } = byId("tt" + n).extension.review;
    const seen = new Set([...asks, ...filled].map((item) => item.label).concat(blank));
    const missed = formAsks(teamtailorQuestions(teamtailorForms[n])).filter((ask) => !seen.has(ask.label));
    assert.deepEqual(missed, [], "form " + n);
  }
  assert.ok(byId("tt1").extension.review.asks.some((a) => /currently employed/i.test(a.label)));
  assert.ok(byId("tt2").extension.review.asks.some((a) => /right to work in the UK/i.test(a.label)));
  assert.ok(byId("tt3").extension.review.asks.some((a) => /salary expectations/i.test(a.label)));
  assert.ok(byId("tt4").extension.review.asks.some((a) => /interview adjustments/i.test(a.label)));
  assert.deepEqual(clicks, {});

  console.log("10. A saved decision fills Teamtailor yes/no, list and long answers");
  await closeForms();
  decisions = {};
  jobs = [
    job("tt-yes", "teamtailor", "example1.teamtailor.com", "/jobs/10001-software-engineer", "Example Employer 1", "Software Engineer"),
    job("tt-list", "teamtailor", "example3.teamtailor.com", "/jobs/10003-software-engineer", "Example Employer 3", "Software Engineer"),
  ];
  decisions["tt-yes"] = [
    { question: "Are you currently employed by Example Employer 1?", value: "No" },
    { question: "Please provide details of your right-to-work status in the UK.", value: "Graduate visa" },
    { question: "Address", value: "10 Downing Street" },
  ];
  decisions["tt-list"] = [{ question: "What are your salary expectations? If you are looking for a part time position, please choose the full time equivalent.", value: "35,000 - 40,000" }];
  await page.goto(site + "/agent?run=1", { waitUntil: "domcontentloaded" });
  await page.locator("[data-stuck-job], [data-answer-once], [data-ready-job]").first().waitFor();
  await settled();
  const yesTab = browser.pages().find((item) => item !== page && item.url().includes("example1.teamtailor.com"));
  const listTab = browser.pages().find((item) => item !== page && item.url().includes("example3.teamtailor.com"));
  assert.equal(await yesTab.locator("input[name='candidate[answers_attributes][0][choice]']:checked").count(), 1);
  assert.equal(await yesTab.locator("#candidate_answers_attributes_3_text").inputValue(), "Graduate visa");
  assert.equal(await yesTab.locator("#candidate_location").inputValue(), "", "an address decision is not typed into the autocomplete");
  assert.ok((byId("tt-yes").extension.review?.blocks ?? []).some((b) => /address/i.test(b)));
  assert.ok(!(byId("tt-yes").extension.review?.asks ?? []).some((a) => /^address$/i.test(a.label)));
  assert.equal(await listTab.locator("input[name='candidate[answers_attributes][3][choices][]']:checked").count(), 1);

  console.log("11. A live Teamtailor CV input receives the CV, not the additional-files input");
  await closeForms();
  decisions = {};
  jobs = [job("tt-cv", "teamtailor", "example1.teamtailor.com", "/jobs/10001-software-engineer", "Example Employer 1", "Software Engineer")];
  await page.goto(site + "/agent?run=1", { waitUntil: "domcontentloaded" });
  await page.locator("[data-stuck-job], [data-answer-once]").first().waitFor();
  await settled();
  const cvTab = browser.pages().find((item) => item !== page && item.url().includes("example1.teamtailor.com"));
  assert.equal(await cvTab.locator("#candidate_resume_remote_url").evaluate((el) => el.files[0] && el.files[0].name), "Alex_Green_Example Employer 1_CV.pdf");
  assert.equal(await cvTab.locator("#candidate_file_remote_url").evaluate((el) => el.files.length), 0);
  assert.ok(!(byId("tt-cv").extension.review?.blocks ?? []).some((b) => /Upload CV/.test(b)), JSON.stringify(byId("tt-cv").extension));

  console.log("11b. Four Pinpoint forms keep questions, consent and hidden fields for the user");
  await closeForms();
  extra = ""; clicks = {}; decisions = {};
  jobs = [1,2,3,4].map(n=>job("pp"+n,"pinpoint","example"+n+".pinpointhq.com",
    "/en/postings/00000000-0000-4000-8000-00000000000"+n,"Example Employer "+n,"Software Engineer"));
  await page.goto(site+"/agent?run=1",{waitUntil:"domcontentloaded"});
  await page.locator("[data-stuck-job]").first().waitFor();
  await settled();
  for (const n of [1,2,3,4]) {
    const tab=browser.pages().find(p=>p.url().includes("example"+n+".pinpointhq.com"));
    assert.ok(tab?.url().endsWith("/applications/new"));
    assert.equal(await tab.locator("#application_form_application_first_name").inputValue(),"Alex");
    assert.equal(await tab.locator("#application_form_application_email").inputValue(),"alex@example.test");
    assert.equal(await tab.locator("#application_form_application_phone").inputValue(),"+447700900123");
    assert.equal(await tab.locator("input[type=file]").evaluate(el=>el.files[0]?.name),byId("pp"+n).tailored_cv.cvFileName);
    assert.equal(await tab.locator("#application_process_information").isChecked(),false);
    assert.equal(await tab.locator("[name=trap]").inputValue(),"keep");
    assert.equal(await tab.locator("[name=honeypot]").inputValue(),"");
    // A select starts with its first option selected. Compare with a pristine copy of the same form.
    const unchanged = await tab.evaluate(html => {
      const controls = (doc) => [...doc.querySelectorAll("#application-fieldset-questions, #diversity-and-inclusion-form")]
        .flatMap(section => [...section.querySelectorAll("input,textarea,select")].map(el=>[el.name,el.value,el.checked,el.selectedIndex]));
      return JSON.stringify(controls(document)) === JSON.stringify(controls(new DOMParser().parseFromString(html,"text/html")));
    }, read("tests/fixtures/pinpoint/form-"+n+".html"));
    assert.ok(unchanged,"employer and diversity answers remain unchanged");
    assert.equal(byId("pp"+n).status,"needs_human");
  }
  assert.deepEqual(clicks,{});

  console.log("11c. The user finishes a Pinpoint form in its tab: it still waits for Send, then goes once");
  const mine = browser.pages().find((p) => p.url().includes("example2.pinpointhq.com"));
  await mine.evaluate(() => {
    // Stands for the user's own answers: every other required question is done, and consent is ticked.
    for (const el of document.querySelectorAll("#application-fieldset-questions [required], #diversity-and-inclusion-form [required]")) el.required = false;
    for (const el of document.querySelectorAll("#application-form [required]")) if (el.type !== "file" && !el.value && el.type !== "checkbox") el.required = false;
    document.querySelector("#application_process_information").click();
  });
  policy = { oneClick: true, notices: true };
  jobs = jobs.filter((j) => j.id === "pp2");
  await page.goto(site+"/agent",{waitUntil:"domcontentloaded"});
  await page.locator("[data-stuck-job] .ad-rest > summary").click(); // Opening the form is the one button. The rest is behind "More".
  await page.getByRole("button", { name: "Check it again" }).click();
  await page.locator("[data-ready-job]").waitFor();
  await settled();
  assert.deepEqual(clicks, {}, "one click never sends a form whose questions we have not read");
  await page.getByText("this one waits for your Send", { exact: false }).waitFor();
  await send("Send application");
  await page.locator(".ad-busy li").first().waitFor();
  await settled();
  assert.equal(byId("pp2").status, "submitted", JSON.stringify(byId("pp2").extension));
  assert.deepEqual(clicks.pp2, ["/en/postings/00000000-0000-4000-8000-000000000002/applications"]);
  policy = { oneClick: false, notices: false };

  console.log("12. One click: off at the start, on only after reading the answers");
  await closeForms();
  extra = ""; clicks = {}; decisions = {}; sent = []; answers = {};
  jobs = [];
  await page.goto(site + "/agent", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Setup", exact: true }).click();
  await page.getByText("What we tell employers").waitFor();
  assert.ok(await page.getByRole("button", { name: "Switch on one-click apply" }).isDisabled(), "not before the answers are read");
  await shot("6-one-click-setup");
  await page.getByLabel("I have read these answers and they are true.").check();
  await page.getByLabel("Accept an employer’s privacy notice", { exact: false }).check();
  await page.getByRole("button", { name: "Switch on one-click apply" }).click();
  await page.locator("[data-one-click-on]").waitFor();
  await page.getByRole("button", { name: "Close", exact: true }).click();

  console.log("13. Opening the page never sends. One press sends a clean form, once");
  answers = { "@heard": "LinkedIn", "which languages do you use?": "Python" };
  jobs = [job("one", "lever", "jobs.lever.co", "/tidewell/one", "Tidewell", "Junior Engineer"),
    job("two", "lever", "jobs.lever.co", "/tidewell/two", "Tidewell", "Data Engineer"),
    job("gh1", "greenhouse", "job-boards.greenhouse.io", "/oakline/jobs/1", "Oakline", "Software Engineer")];
  await page.goto(site + "/agent?run=1", { waitUntil: "domcontentloaded" });
  await page.locator(".ad-busy li").first().waitFor();
  await settled();
  assert.deepEqual([clicks, sent], [{}, []], "no recorded press, nothing sent");
  await closeForms();
  for (const row of jobs) Object.assign(row, { status: "queued", extension: null });
  await page.goto(site + "/agent", { waitUntil: "domcontentloaded" });
  await shot("7-one-click-ready");
  await page.getByRole("button", { name: "Apply to all 2" }).click();
  await page.locator(".ad-busy li").first().waitFor();
  await settled();
  assert.equal(byId("one").status, "submitted", JSON.stringify(byId("one").extension));
  assert.equal(clicks.one.length, 1);
  assert.equal(byId("two").status, "queued", "one job at each employer in a run");
  assert.equal(clicks.two, undefined);
  await page.getByText("Left for later, one job at each employer", { exact: false }).waitFor();
  // Oakline asks which office and an equality question: ask once, then carry on and send.
  assert.equal(byId("gh1").status, "needs_human", JSON.stringify(byId("gh1").extension));
  assert.equal(clicks.gh1, undefined);
  await shot("8-one-click-result");
  const office = byId("gh1").extension.review.asks.find((ask) => /offices/.test(ask.label));
  await box("Which of our offices").getByLabel("London", { exact: true }).check();
  await box("gender").getByLabel("I don't wish to answer", { exact: true }).check();
  await page.getByRole("button", { name: "Save and send" }).click();
  await page.locator(".ad-busy li").first().waitFor();
  await settled();
  assert.equal(byId("gh1").status, "submitted", JSON.stringify(byId("gh1").extension));
  assert.equal(clicks.gh1.length, 1);

  console.log("13b. A question we know already is asked above Apply. One press then goes all the way");
  await closeForms();
  clicks = {}; sent = [];
  jobs = [{ ...job("gh2", "greenhouse", "job-boards.greenhouse.io", "/elmfield/jobs/2", "Elmfield", "Backend Engineer"), asks: [office], one_click_at: new Date().toISOString() }];
  await page.goto(site + "/agent?run=1", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "1 question before you apply" }).waitFor();
  await page.waitForTimeout(1500);
  assert.equal(byId("gh2").status, "queued", "its form is not opened while the question waits");
  assert.ok(await page.getByRole("button", { name: "Save and apply" }).isDisabled());
  await box("Which of our offices").getByLabel("London", { exact: true }).check();
  await shot("8b-asked-first");
  await page.getByRole("button", { name: "Save and apply" }).click();
  await page.locator(".ad-busy li").first().waitFor();
  await settled();
  assert.equal(byId("gh2").status, "submitted", JSON.stringify(byId("gh2").extension));
  assert.equal(clicks.gh2.length, 1);
  assert.ok(!Object.keys(answers).some((key) => /offices/.test(key)), "an office is one employer's question");

  console.log("13c. The connection is lost while the page is open: one press connects again and carries on");
  await closeForms();
  clicks = {}; sent = [];
  jobs = [job("lost", "lever", "jobs.lever.co", "/tidewell/lost", "Tidewell", "Junior Engineer")];
  await page.goto(site + "/agent", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Apply now" }).waitFor();
  await page.waitForFunction(() => !document.querySelector("[data-check-job] .ad-main")?.disabled);
  await worker.evaluate(() => chrome.storage.local.remove("jh_credential"));
  await page.getByRole("button", { name: "Apply now" }).click();
  await page.locator(".ad-busy li").first().waitFor();
  await settled();
  assert.equal(byId("lost").status, "submitted", JSON.stringify(byId("lost").extension));
  assert.equal(clicks.lost.length, 1);

  console.log("13d. A run that stopped: where nothing was sent one press goes on, where it may have been the email comes first");
  await closeForms();
  clicks = {}; sent = [];
  const stopped = (id, company, how) => ({ ...job(id, "lever", "jobs.lever.co", "/" + company.toLowerCase() + "/" + id, company, "Junior Engineer"),
    status: "processing", claimed_at: new Date(Date.now() - 45 * 60000).toISOString(), heartbeat_at: null, stopped: how });
  jobs = [stopped("quiet", "Tidewell", "filling"), stopped("maybe", "Larch", "sending")];
  await page.goto(site + "/agent", { waitUntil: "domcontentloaded" });
  const card = (company) => page.locator(".ad-job", { hasText: company });
  await card("Tidewell").getByText("We sent nothing.", { exact: false }).waitFor();
  await page.waitForFunction(() => !document.querySelector("[data-check-job] .ad-main")?.disabled);
  await shot("8c-stopped");
  assert.deepEqual([byId("quiet").status, byId("maybe").status, clicks], ["processing", "processing", {}], "opening the page starts nothing again");
  await card("Larch").getByRole("button", { name: "Retry" }).click();
  await page.getByText("Check your email before retrying").waitFor();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(byId("maybe").status, "processing", "without the check it stays as it is");
  await card("Larch").getByRole("button", { name: "Retry" }).click();
  await page.getByRole("button", { name: "I checked, retry" }).click();
  await card("Larch").getByRole("button", { name: "Apply now" }).waitFor();
  await card("Tidewell").getByRole("button", { name: "Apply now" }).click();
  await page.locator(".ad-busy li").first().waitFor();
  await settled();
  assert.deepEqual([byId("quiet").status, clicks.quiet?.length], ["submitted", 1], JSON.stringify(byId("quiet").extension));
  assert.deepEqual([byId("maybe").status, clicks.maybe], ["queued", undefined], "trying again waits for its own press");

  console.log("13e. Chrome ends the extension in the middle of a form: connecting again brings the job back");
  await closeForms();
  clicks = {}; sent = [];
  jobs = [job("cut", "lever", "jobs.lever.co", "/tidewell/cut", "Tidewell", "Junior Engineer")];
  await page.goto(site + "/agent", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("[data-check-job] .ad-main")?.disabled === false);
  await page.getByRole("button", { name: "Apply now" }).click();
  await browser.waitForEvent("page");
  const debug = await browser.newCDPSession(page);
  const { targetInfos } = await debug.send("Target.getTargets");
  await debug.send("Target.closeTarget", { targetId: targetInfos.find((t) => t.type === "service_worker" && t.url.startsWith("chrome-extension://")).targetId });
  await page.getByText("Chrome stopped answering.", { exact: false }).waitFor();
  assert.equal(byId("cut").status, "processing", "the site has heard nothing");
  await page.getByRole("button", { name: "Connect Chrome", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector("[data-connect-first]"));
  assert.deepEqual([byId("cut").status, byId("cut").extension.status, clicks], ["needs_human", "needs_you", {}], JSON.stringify(byId("cut")));

  console.log("14. A legal question or a declaration waits for the user, and practice still sends nothing");
  await closeForms();
  clicks = {}; sent = [];
  extra = `<script>document.forms[0].querySelector("button[type=submit]").insertAdjacentHTML("beforebegin",
    '<div class="application-question"><label><div class="application-label">Do you have any unspent criminal convictions?</div><input name="crime" value="No"></label></div>')</script>`;
  jobs = [job("law", "lever", "jobs.lever.co", "/tidewell/law", "Tidewell", "Junior Engineer")];
  await page.goto(site + "/agent", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Apply now" }).click();
  await page.locator("[data-one-click-stop]").waitFor();
  await settled();
  assert.match(await page.locator("[data-one-click-stop]").innerText(), /Not sent yet\. This form has a legal question/);
  assert.deepEqual([clicks, sent], [{}, []]);
  await shot("9-one-click-stop");
  await closeForms();
  extra = "";
  await worker.evaluate(() => chrome.storage.local.set({ jh_practice: true }));
  jobs = [job("prac", "lever", "jobs.lever.co", "/tidewell/prac", "Tidewell", "Junior Engineer")];
  await page.goto(site + "/agent", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Apply now" }).click();
  await page.locator(".ad-busy li").first().waitFor();
  await settled();
  assert.deepEqual(clicks, {});
  assert.equal(byId("prac").status, "dry_run_done");
  await worker.evaluate(() => chrome.storage.local.set({ jh_practice: false }));

  console.log("14b. A form that fills itself in: the user's own details win, and anything else we did not write waits");
  await closeForms();
  clicks = {}; sent = [];
  extra = `<script>document.querySelector("[name=name]").value = "Curriculum Vitae"; document.querySelector("[name=email]").value = "referee@example.test";
    document.forms[0].querySelector("button[type=submit]").insertAdjacentHTML("beforebegin",
    '<div class="application-question"><label><div class="application-label">Preferred team</div><select name="team"><option>Sales</option><option>Platform</option></select></label></div>')</script>`;
  jobs = [job("guess", "lever", "jobs.lever.co", "/tidewell/guess", "Tidewell", "Junior Engineer")];
  await page.goto(site + "/agent", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Apply now" }).click();
  await page.locator("[data-one-click-stop]").waitFor();
  await settled();
  assert.match(await page.locator("[data-one-click-stop]").innerText(), /did not write: “Preferred team: Sales”/);
  // A searched list keeps the right answer it already holds.
  const own = Object.fromEntries(byId("guess").extension.review.filled.map((f) => [f.label, f]));
  assert.deepEqual([own["Full name"].value, own["Full name"].found, own.Email.value, own.Email.found], ["Alex Green", undefined, "alex@example.test", undefined], JSON.stringify(own));
  assert.deepEqual([clicks, sent], [{}, []]);
  extra = "";

  console.log("15. A held CV says why, can be read, and is used only after every line is ticked");
  await closeForms();
  jobs = [{ ...job("held", "lever", "jobs.lever.co", "/tidewell/held", "Tidewell", "Junior Engineer"), status: "needs_review",
    cv_hold: { kind: "needs_check", message: "Needs your check", flaggedLines: ["Reduced query time by 30% for the claims service", "Improved response time by 1000 ms"], waitUntil: null } },
    { ...job("none", "lever", "jobs.lever.co", "/larch/none", "Larch", "Data Engineer"), tailored_cv: null, created_at: new Date(Date.now() - 600000).toISOString() },
    { ...job("old", "lever", "jobs.lever.co", "/fernhill/old", "Fernhill", "Backend Developer"), tailored_cv: { cvFileName: "a.pdf", letterFileName: "b.pdf", stored: false, old: true } }];
  await page.goto(site + "/agent", { waitUntil: "domcontentloaded" });
  const held = page.locator('[data-held-cv="held"]');
  await held.waitFor();
  assert.ok(await held.getByRole("button", { name: "Use this CV (2 to tick)" }).isDisabled());
  await page.locator('[data-held-cv="old"]').getByText("not complete", { exact: false }).waitFor();
  await page.locator('[data-held-cv="none"]').getByRole("button", { name: "Make a new CV" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Apply now" }).count(), 0, "an old CV cannot be sent");
  await shot("10-held-cv");
  for (const tick of await held.getByRole("checkbox").all()) await tick.check();
  await held.getByRole("button", { name: "Use this CV", exact: true }).click();
  await page.getByRole("button", { name: "Apply now" }).waitFor();
  assert.equal(confirmed.length, 2);

  console.log("16. An employer that sends its Greenhouse link to its own site: the embedded form is used");
  await closeForms();
  clicks = {}; sent = [];
  policy = { oneClick: false, notices: false };
  jobs = [job("moved", "greenhouse", "job-boards.greenhouse.io", "/larch/jobs/77", "Larch", "Software Engineer")];
  await page.goto(site + "/agent?run=1", { waitUntil: "domcontentloaded" });
  await page.locator(".ad-busy li").first().waitFor();
  await settled();
  const larch = browser.pages().find((tab) => tab !== page);
  assert.equal(larch.url(), "https://job-boards.greenhouse.io/embed/job_app?for=larch&token=77");
  assert.equal(await larch.locator("#first_name").inputValue(), "Alex");
  assert.deepEqual(clicks, {});
  console.log("17. Answers appear only beside the form and disappear when it closes");
  await closeForms();
  answers = { "notice period":"Four weeks", "empty answer":"  " };
  jobs = [{...job("manual","workday","example.myworkdayjobs.com","/careers/job/engineer",storeShots?"Oakline":"Elm Studio","Software Engineer"),
    tailored_cv:{stored:true,cvFileName:"CV.pdf",letterFileName:"Letter.pdf"}}];
  await page.goto(site+"/agent",{waitUntil:"domcontentloaded"});
  const panel = await browser.newPage();
  await panel.setViewportSize({width:320,height:860});
  await panel.goto(new URL("panel.html",worker.url()).href);
  await panel.getByRole("heading",{name:"Your answers"}).waitFor();
  const capture = async name => {
    assert.ok(await panel.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if (shots) await panel.screenshot({path:join(shots,name+".png"),fullPage:true});
  };
  await capture("panel-empty");
  await page.bringToFront();
  await page.getByRole("button",{name:"Open the form",exact:true}).first().click();
  await panel.getByText("Four weeks").waitFor({timeout:15000});
  // On a busy computer the panel can be ready before we are told of the new tab.
  const isForm = p => p!==panel && p!==page;
  const form = browser.pages().find(isForm) ?? await browser.waitForEvent("page",{predicate:isForm,timeout:15000});
  await form.waitForURL("https://example.myworkdayjobs.com/careers/job/engineer");
  assert.equal(await form.locator("input").inputValue(),"");
  assert.equal(await panel.getByText("empty answer").count(),0);
  assert.equal(await panel.getByText("£35,000").count(),1);
  assert.match(await panel.innerText("body"),/2028/);
  assert.match(await panel.innerText("body"),/immediately/);
  assert.equal(await panel.getByRole("link",{name:"Read CV"}).getAttribute("href"),site+"/api/agent/cv?job=manual");
  assert.equal(await panel.getByRole("link",{name:"Read letter"}).getAttribute("href"),site+"/api/agent/cv?job=manual&doc=letter");
  await capture("panel-answers");
  if (storeShots) await storeImage("panel-answers",panel);
  await panel.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async value=>{window.copied=value;}}}));
  await panel.getByRole("button",{name:"Copy Letter",exact:true}).press("Enter");
  assert.match(await panel.evaluate(()=>window.copied),/^Dear hiring team/);
  await page.bringToFront();
  await panel.getByRole("heading",{name:"Your answers"}).waitFor();
  await page.getByRole("button",{name:"Open the form",exact:true}).first().click();
  await panel.getByText("Four weeks").waitFor();
  assert.equal(browser.pages().filter(p=>p.url().includes("myworkdayjobs.com")).length,1);
  await form.close();
  await panel.waitForFunction(async()=>!Object.keys(await chrome.storage.session.get(null)).some(k=>k.startsWith("panel:")));
  await panel.getByRole("heading",{name:"Your answers"}).waitFor();
  assert.equal(await panel.evaluate(async()=>Object.keys(await chrome.storage.session.get("tab:manual")).length),0);
  assert.equal(await panel.evaluate(async()=>JSON.stringify(await chrome.storage.local.get(null)).includes("Four weeks")),false);
  console.log("PASS");
} catch (error) {
  console.error(JSON.stringify(jobs.map((j) => ({ id: j.id, status: j.status, extension: j.extension })), null, 1).slice(0, 6000));
  console.error((await page.locator("body").innerText().catch(() => "")).slice(0, 900));
  throw error;
} finally {
  await browser.close();
  rmSync(ext, { recursive: true, force: true });
}
