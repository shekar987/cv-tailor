// Offline only. The browser cannot resolve external hosts. Serve the production
// page component, extension bundle and saved board HTML with a fictional account.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import JSZip from "jszip";
import { build } from "esbuild";

const read = (p) => readFileSync(p, "utf8");
const archive = await JSZip.loadAsync(readFileSync("public/jobhuntz-extension.zip"));
const ext = mkdtempSync(join(tmpdir(), "jh-boards-"));
for (const [name, file] of Object.entries(archive.files)) {
  if (file.dir) continue;
  const path = join(ext, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, await file.async("nodebuffer"));
}
// Pre-grant the board hosts in this temporary profile. Leave the distributed ZIP alone.
const manifest = JSON.parse(read(join(ext, "manifest.json")));
manifest.host_permissions.push(...manifest.optional_host_permissions);
delete manifest.optional_host_permissions;
writeFileSync(join(ext, "manifest.json"), JSON.stringify(manifest));
const pageBuild = await build({
  bundle: true,
  write: false,
  platform: "browser",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
    import {createRoot} from 'react-dom/client';
    import AgentPage from './src/app/agent/page';
    createRoot(document.getElementById('app')).render(<AgentPage/>);
  `,
  },
  plugins: [
    {
      name: "offline",
      setup(b) {
        b.onResolve({ filter: /^(next\/(link|navigation)|@\/lib\/supabase\/client)$/ }, (a) => ({
          path: a.path,
          namespace: "mock",
        }));
        b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
          contents: `
      export const useRouter=()=>({}),usePathname=()=>'/agent';
      export default "a";
      export const createClient=()=>({auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:null}})}});
    `,
        }));
      },
    },
  ],
});
const html =
  '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
  read("src/app/globals.css") +
  read("src/app/design.css") +
  ":root{--font-geist-sans:system-ui}" +
  '</style><div id="app"></div><script src="/page.js"></script>';
const browser = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext, "--host-resolver-rules=MAP * ~NOTFOUND"],
});
const site = "https://jobhuntz.app";
const hosts = {
  greenhouse: "boards.greenhouse.io",
  lever: "jobs.lever.co",
  ashby: "jobs.ashbyhq.com",
  workable: "apply.workable.com",
};
const shots = process.argv[2] && !process.argv[2].startsWith("--") && resolve(process.argv[2]);
const prefix = process.env.AUDIT_PREFIX || "aa9a";
let paused = false;
let feedReady = false;
const page = browser.pages()[0];
page.setDefaultTimeout(45000);
page.on("console", (m) => {
  if (m.type() === "error") console.log(m.text().slice(0, 200));
});
page.on("pageerror", (e) => console.error("page", e.message));
let decisions = [];
let seenChoices = [];
let row,
  devices = [],
  answers = {},
  mode,
  board,
  clicks = 0,
  changes = 0;
const profile = {
  firstName: "Alex",
  lastName: "Green",
  email: "alex@example.test",
  phone: "01234567890",
  location: "Leeds",
  linkedin: "https://example.test/in/alex",
  website: "https://example.test/alex",
};
const cvName = "Alex_Green_Northstar_CV.pdf";
const form = () => {
  if (mode === "unreadable") return '<form><input type="text"></form>';
  if (mode === "review") return read("tests/fixtures/open-questions.html") +
    "<script>document.forms[0].onsubmit=e=>{e.preventDefault();fetch('/click')}</script>";
  let fixture = read("tests/fixtures/" + board + "-form.html");
  if (mode === "question")
    fixture = fixture.replace(
      "</form>",
      '<label>Which city can you commute to?<input required id="commute"></label></form>',
    );
  return fixture.replace(
    "</form>",
    `
    <label>Preferred hours<select required id="hours"><option value="">Select</option><option>Full time</option></select></label>
    <fieldset><legend>Right to work in the UK?</legend><label><input name="rtw" required type="radio" value="Yes">Yes</label><label><input name="rtw" type="radio" value="No">No</label></fieldset>
    <label><input id="remote" type="checkbox" required>Remote available</label>
    <label><input id="consent" type="checkbox" ${mode === "question" ? "required" : ""} ${["proof", "uncertain"].includes(mode) ? "checked" : ""}>I consent to data processing</label>
    </form><script>
    document.addEventListener('change',e=>{if(e.target.type==='email')fetch('/change')});
    document.forms[0].onsubmit=e=>{e.preventDefault();fetch('/click');if('${mode}'==='proof')document.body.innerHTML='<h1>Thank you for applying!</h1>'};
    </script>`,
  );
};
async function screenshot(name) {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: join(shots, prefix + "-" + name + "-" + width + ".png"), fullPage: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "page overflow");
  }
}
try {
  await browser.route("**/*", async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      path = u.pathname;
    if (u.protocol === "chrome-extension:") return route.continue();
    const json = (data) => route.fulfill({ json: data });
    const content = (body) => route.fulfill({ contentType: "text/html", body });
    if (u.hostname === "preview.invalid" || u.origin === site) {
      if (path === "/agent" || path === "/install-preview") return content(html);
      if (path === "/page.js")
        return route.fulfill({ contentType: "application/javascript", body: pageBuild.outputFiles[0].text });
      if (path === "/api/agent/devices") {
        if (req.method() === "POST") {
          devices = [{ id: "device1", name: "Chrome", created_at: new Date().toISOString(), revoked: false }];
          return json({ deviceId: "device1", token: "fictional", userId: "alex" });
        }
        return json({ devices });
      }
      if (path === "/api/agent/jobs") {
        if (u.searchParams.has("feed")) return json({ feed: !feedReady ? [] : [
          { url: row.job_url, title: row.role, company: row.company, location: "London, UK" },
        ] });
        if (req.method() === "POST") {
          assert.deepEqual(req.postDataJSON(), { feed: true, urls: [row.job_url], mode: "dry_run" });
          feedReady = false;
          return json({ queued: [row] });
        }
        if (u.searchParams.has("timeline")) return json({ events: [
          { ts: "2026-12-17T08:00:00Z", step: "fit_gate", message: "Strong match" },
          { ts: "2026-12-17T08:01:00Z", step: "tailored_cv" },
          { ts: "2026-12-17T08:02:00Z", step: "extension_start" },
        ] });
        if (req.method() === "PATCH") {
          const patch = req.postDataJSON();
          if (patch.action === "retry") {
            assert.equal(patch.checked, true);
            row.status = "queued";
          } else paused = patch.paused;
        }
        return json({ jobs: row && !feedReady ? [row] : [], outcomes: { summary: "4 replies from 14 sent", holdStretch: true }, controls: { paused, blocked: paused, cap: 10, sent: 0 } });
      }
      if (path === "/api/agent/extension") {
        const body = req.postDataJSON();
        switch (body.action) {
          case "prepare":
            return json({
              jobId: row.id,
              userId: "alex",
              jobUrl: row.job_url,
              profile,
              cvName,
              letterName: "Alex_Letter.pdf",
              coverLetterText: "Dear Northstar team",
              cvLines: ["Built APIs in Python."],
              answers, decisions, seenChoices,
            });
          case "claim":
            row.status = "processing";
            return json({ ok: true, url: row.job_url });
          case "review":
            seenChoices.push(...body.seenChoices);
            decisions = body.questions.map((question, i) => ({question, value:body.values[i]}));
            return json({ ok: true });
          case "answer":
            answers[body.question.toLowerCase()] = body.value;
            return json({ ok: true });
          case "active":
            return json({ ok: true });
          case "file":
            return route.fulfill({ contentType: "application/pdf", body: "%PDF-1.7\nfixture\n%%EOF" });
          case "report":
            console.log("Report", body.result.status);
            row.extension = body.result;
            row.status = {
              needs_you: "needs_human",
              submitted: "submitted",
              filled_dry_run: "dry_run_done",
              check_needed: "needs_human",
            }[body.result.status];
            row.confirmation_url = body.result.proofUrl;
            return json({ ok: true });
        }
      }
    }
    if (u.hostname === hosts[board]) {
      if (path === "/click") {
        clicks++;
        return json({});
      }
      if (path === "/change") {
        changes++;
        return json({});
      }
      if (mode === "frame" && path !== "/embedded") return content('<iframe src="/embedded"></iframe>');
      return content(form());
    }
    return route.abort();
  });
  const worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent("serviceworker", { timeout: 12000 }));
  const popup = await browser.newPage();
  popup.on("pageerror", (e) => console.log("popup error", e.message));
  popup.on("console", (m) => console.log("popup console", m.text().slice(0, 160)));
  await popup.goto(new URL("popup.html", worker.url()).href);
  const reload = async () => {
    await page.goto(site + "/agent", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("[data-ext-connected]");
  };
  if (shots) {
    await page.goto("https://preview.invalid/install-preview", { waitUntil: "domcontentloaded" });
    await page.locator("[data-ext-not-found]").waitFor();
    await screenshot("install");
  }
  await page.goto(site + "/agent", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Connect", exact: true }).waitFor();
  await screenshot("connect");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await page.waitForSelector("[data-ext-connected]");
  await page.getByText("4 replies from 14 sent", { exact: false }).waitFor();
  await screenshot("connected");
  await worker.evaluate(async () => {
    const { jh_credential } = await chrome.storage.local.get("jh_credential");
    await chrome.storage.local.set({ jh_credential: { ...jh_credential, expiresAt: 1 }, jh_submit_real: true });
  });
  await reload();
  assert.ok(await worker.evaluate(async () => {
    const { jh_credential, jh_submit_real } = await chrome.storage.local.get(null);
    return jh_credential.expiresAt > Date.now() && jh_submit_real === false;
  }));
  // Simulate an interrupted, already claimed job across a reload.
  row = {
    id: "recovery",
    job_url: "https://boards.greenhouse.io/demo",
    status: "processing",
    ats: "greenhouse",
    attempts: 1,
    mode: "dry_run",
  };
  await worker.evaluate(() =>
    chrome.storage.local.set({
      "pending:alex:recovery": {
        jobId: "recovery",
        status: "needs_you",
        manual: true,
        questions: ["Interrupted"],
      },
    }),
  );
  await reload();
  assert.equal(row.extension?.status, "needs_you");
  await page.getByRole("button", { name: "Pause all" }).click();
  await page.getByText("Chrome applications paused").waitFor();
  await page.getByText("Timeline", { exact: true }).click();
  await page.getByText("Started filling the form").waitFor();
  await screenshot("paused");
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByRole("button", { name: "Pause all" }).waitFor();
  const hoursAgo = hours => new Date(Date.now() - hours * 3600000).toISOString();
  row = { ...row, extension: null, status: "processing", claimed_at: hoursAgo(72), heartbeat_at: hoursAgo(1) };
  await reload();
  await page.locator("[data-status=processing]").waitFor();
  const retry = page.getByRole("button", { name: "Retry", exact: true });
  assert.equal(await retry.count(), 0);
  row.heartbeat_at = hoursAgo(72);
  await reload();
  await retry.click();
  await page.getByText("Check your email before retrying", { exact: true }).waitFor();
  assert.equal(row.status, "processing");
  await page.getByRole("button", { name: "I checked, retry" }).click();
  await page.locator("[data-status=queued]").waitFor();
  const reviewOnly = process.argv.includes("--review-only");
  for (board of reviewOnly ? ["greenhouse"] : Object.keys(hosts)) {
    const cases = reviewOnly ? ["review", "unreadable"] : process.argv.includes("--screens") ? ["dry", "question"] :
      ["dry", "question", "proof", "uncertain", "frame", "review", "unreadable"];
    for (mode of cases) {
      decisions = [];
      seenChoices = [];
      clicks = changes = 0;
      answers = {
        "which programme?": "Engineering",
        "i accept the privacy policy": "Yes",
        "preferred hours": "Full time",
        "right to work in the uk?": "Yes",
        "remote available": "Yes",
        "i consent to data processing": "Yes",
      };
      row = {
        id: board + mode,
        company: "Northstar",
        role: "Junior Developer",
        ats: board,
        status: "queued",
        mode: "dry_run",
        attempts: 0,
        job_url:
          "https://" +
          hosts[board] +
          "/fictional/" +
          (board === "workable" ? "j/" : "") +
          mode +
          { greenhouse: "", lever: "/apply", ashby: "/application", workable: "/apply/" }[board],
        tailored_cv: { cvFileName: cvName, stored: true },
      };
      await popup.goto(new URL("popup.html?case=" + mode, worker.url()).href);
      // Exercise consent through the real popup.
      const real = ["proof", "uncertain"].includes(mode);
      await popup.waitForSelector("#state-connected", { timeout: 35000 });
      if ((await popup.locator("#submit-toggle").isChecked()) !== real) await popup.locator(".slider").click();
      feedReady = board === "greenhouse" && mode === "dry";
      await reload();
      if (feedReady) await page.getByText("Ready for you today", { exact: false }).waitFor();
      if (mode === "dry") await screenshot(board + "-ready");
      console.log("Filling", board, mode);
      const opened = browser.waitForEvent("page", { timeout: 15000 });
      await page.getByRole("button", { name: feedReady ? "Tailor and fill all" : "Apply", exact: true }).click();
      const tab = await opened;
      await tab.waitForLoadState("domcontentloaded");
      await tab.waitForURL((url) => url.hostname === hosts[board]);
      assert.equal(await tab.locator("form,iframe").count(), 1);
      if (mode === "unreadable") {
        await page.getByText("Check this form yourself", {exact:true}).first().waitFor();
        assert.equal(row.extension.status, "needs_you");
        assert.equal(clicks, 0);
        await tab.close();
        console.log("PASS", board, mode);
        continue;
      }
      if (mode === "review") {
        await page.setViewportSize({width:375,height:900});
        await page.getByText("Questions only you can answer").waitFor();
        await page.getByText("Choices and consent").waitFor();
        const why = "Why do you want to join us?";
        assert.deepEqual(row.extension.questions, [why, "Which programme?", "I accept the privacy policy"]);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.getByText("Which programme? (optional)", {exact:true}).waitFor();
        // A required question stays editable after an attempted skip.
        await tab.locator("#why").evaluate(box => { box.required = true; });
        await page.getByLabel("Skip", {exact:true}).check();
        const reported = browser.waitForEvent("response", res => res.url().endsWith("/api/agent/extension") &&
          res.request().postDataJSON()?.action === "report");
        await page.getByText("Save and check the form").click();
        await reported;
        await reload();
        assert.equal(await page.getByLabel("Skip", {exact:true}).isChecked(), true);
        assert.equal(await tab.locator("#why").inputValue(), "");
        assert.deepEqual(row.extension.questions, [why]);
        // A board can promote a choice to required after it was acknowledged.
        await tab.locator("#programme,#privacy").evaluateAll(boxes => boxes.forEach(box => {box.required=true;}));
        await page.getByLabel("Answer", {exact:true}).check();
        await page.getByLabel(why).fill("I enjoy building accessible tools.");
        await page.getByText("Save and check the form").click();
        await page.getByText("Check the form again").waitFor();
        assert.equal(await tab.locator("#why").inputValue(), "I enjoy building accessible tools.");
        assert.deepEqual(row.extension.questions, ["Which programme?", "I accept the privacy policy"]);
        assert.equal(await tab.locator("#programme").inputValue(), "");
        assert.equal(await tab.locator("#privacy").isChecked(), false);
        assert.equal(clicks, 0);
        await tab.close();
        console.log("PASS", board, mode);
        continue;
      }
      if (mode === "question") {
        const input = page.locator('textarea[name="answer-0"]');
        await input.waitFor();
        assert.equal(clicks, 0);
        await screenshot(board + "-question");
        await input.fill("Leeds");
        await page.getByText("Save and check the form").click();
        await input.waitFor({ state: "detached" });
      }
      if (!real) {
        const frame = mode === "frame" ? tab.frames()[1] : tab.mainFrame();
        await page.getByText("Check the form again").waitFor();
        assert.equal(await frame.locator("#consent").isChecked(), false);
        assert.equal(clicks, 0);
        if (mode === "question") await frame.locator("#consent").check();
        await page.getByText("Check the form again").click();
        await page.getByText("Filled, not sent", { exact:true }).first().waitFor();
      }
      await page.locator("[data-job-row]:not([data-status=queued]):not([data-status=processing])").waitFor();
      const expected = real ? (mode === "proof" ? "submitted" : "check_needed") : "filled_dry_run";
      assert.equal(row.extension.status, expected);
      await page
        .getByText(
          expected === "submitted"
            ? "Submitted"
            : real
              ? "We pressed Submit but saw no confirmation"
              : "Filled, not sent",
          { exact: true },
        )
        .first()
        .waitFor();
      assert.equal(clicks, real ? 1 : 0);
      assert.equal(changes, 1);
      if (mode === "proof") {
        assert.equal(row.extension.screenshot, undefined);
        assert.equal(row.extension.proofText, "Thank you for applying!");
        assert.equal(row.extension.proofUrl, row.job_url);
      } else {
        const frame = mode === "frame" ? tab.frames()[1] : tab.mainFrame();
        assert.equal(await frame.locator("input[type=email]").inputValue(), profile.email);
        if (board === "lever" || board === "ashby")
          assert.equal(await frame.locator("input").first().inputValue(), "Alex Green");
        else assert.equal(await frame.locator("input").first().inputValue(), "Alex");
        if (board !== "greenhouse")
          assert.equal(await frame.locator("textarea").first().inputValue(), "Dear Northstar team");
        assert.equal(
          await frame
            .locator("input[type=file]")
            .first()
            .evaluate((x) => x.files[0].name),
          cvName,
        );
        assert.equal(await frame.locator("#consent").isChecked(), real || mode === "question");
        assert.equal(await frame.locator("#remote").isChecked(), true);
        assert.equal(await frame.locator("#hours").inputValue(), "Full time");
        assert.equal(await frame.locator("input[name=rtw]:checked").inputValue(), "Yes");
        if (mode === "question") assert.equal(await frame.locator("#commute").inputValue(), "Leeds");
        if (mode === "dry") await screenshot(board + "-filled");
      }
      if (mode === "uncertain") {
        await page.getByRole("button", { name: "Retry", exact: true }).click();
        await page.getByText("Check your email before retrying", { exact: true }).waitFor();
        await page.getByRole("button", { name: "Cancel", exact: true }).last().click();
        assert.equal(clicks, 1);
      }
      console.log("PASS", board, mode, expected);
      await tab.close();
    }
  }
} catch (e) {
  console.error(e.message);
  console.error(
    "Scenario",
    board,
    mode,
    row?.extension?.status,
    row?.extension?.questions,
    await page
      .locator("body")
      .innerText({ timeout: 1000 })
      .then((s) => s.slice(0, 540))
      .catch(() => ""),
  );
  throw e;
} finally {
  await browser.close();
  rmSync(ext, { recursive: true, force: true });
}
