import { checkTailorHistory } from "./test-tailor-history.mjs";
// Offline only. From a CV file to a list of jobs and on to Apply with a made-up person, at
// phone and desktop width, counting every click. Real pages; the database and routes are stand-ins.
//   npm run test:start [-- screenshots folder]
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { build } from "esbuild";
import { Document, Packer, Paragraph } from "docx";
import { jsPDF } from "jspdf";

const read = (p) => readFileSync(p, "utf8");
const page = (name, path) => build({
  bundle: true, write: false, platform: "browser", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `import {createRoot} from 'react-dom/client';import Page from '${path}';import SkipLink from './src/components/ui/SkipLink';createRoot(document.getElementById('app')).render(<><SkipLink/><Page/></>);` },
  plugins: [{ name: "offline", setup(b) {
    b.onResolve({ filter: /^(next\/(link|navigation)|@\/lib\/supabase\/client|@\/lib\/cvStore|\.\/registerNotes)$/ }, (a) => ({ path: a.path, namespace: "mock" }));
    b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: `
      const db=()=>JSON.parse(localStorage.db||"{}"), put=(change)=>{localStorage.db=JSON.stringify({...db(),...change});return true};
      const router={replace:(url)=>location.assign(url),push:(url)=>location.assign(url)};
      export const useRouter=()=>router,usePathname=()=>location.pathname,useSearchParams=()=>new URLSearchParams(location.search);
      export default "a";
      export const lookupRegisterNotes=async()=>({});
      const session={user:{id:"alex",get email(){return localStorage.me||"alex.green@example.test"}}};
      const channel={on:()=>channel,subscribe:()=>channel,unsubscribe(){}};
      export const createClient=()=>({channel:()=>channel,removeChannel(){},auth:{getSession:async()=>({data:{session:localStorage.signedOut?null:session}}),signUp:async({options})=>{localStorage.mailed=options.emailRedirectTo;return {data:{session:null},error:null}},getUser:async()=>({data:{user:session.user}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}});
      export const readMasterCV=async()=>({data:db().cv?{text:db().cv}:null,readFailed:!!db().down}), importFromLocalStorageIfNeeded=async()=>null, getProfile=async()=>db().profile??null, readProfile=async()=>({data:db().profile??null,readFailed:!!db().profileDown});
      export const getUserSettings=async()=>({eligibility:db().eligibility??null,claims:null,preferences:db().preferences??null,readFailed:false,missingTable:false});
      export const saveMasterCV=async(text)=>{put({cv:text});return {text}}, saveProfile=async(profile)=>!db().stuck&&put({profile}), clearMasterCV=async()=>{const {cv,...rest}=db();localStorage.db=JSON.stringify(rest)}, saveClaims=async()=>({ok:true});
      export const saveEligibility=async(eligibility)=>({ok:put({eligibility})}), savePreferences=async(patch)=>({ok:put({preferences:{...db().preferences,...patch}})});
    ` }));
  } }],
}).then((out) => out.outputFiles[0].text);
const scripts = Object.fromEntries(await Promise.all([["start", "./src/app/start/page"], ["try", "./src/app/try/page"], ["check", "./src/app/check/page"], ["signup", "./src/app/auth/signup/page"], ["jobs", "./src/app/jobs/Jobs"], ["agent", "./src/app/agent/page"]].map(async ([name, path]) => [name, await page(name, path)])));
const css = (files) => files.map(read).join("\n");
const startHtml = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css(["src/app/globals.css", "src/app/design.css", "src/app/paperPage.css"])}:root{--font-geist-sans:system-ui}[data-look]{--jh-font-body:Inter,system-ui,sans-serif;--jh-font-stamp:Impact,sans-serif}</style><div data-look="verdict" class="paperPage" id="app"></div><script src="/start.js"></script>`;
const jobsHtml = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css(["src/app/globals.css", "src/app/design.css", "src/app/today/today.css", "src/app/jobs/jobs.css"])}:root{--font-geist-sans:system-ui}[data-look]{--jh-font-body:Inter,system-ui,sans-serif;--jh-font-stamp:Impact,sans-serif}</style><div data-look="verdict" class="td-root"><main class="td-main jobs" id="app"></main></div><script src="/jobs.js"></script>`;

const agentHtml = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css(["src/app/globals.css", "src/app/design.css", "src/app/paperPage.css", "src/app/agent/agent.css"])}:root{--font-geist-sans:system-ui}[data-look]{--jh-font-body:Inter,system-ui,sans-serif;--jh-font-stamp:Impact,sans-serif}</style><div data-look="verdict" class="paperPage" id="app"></div><script src="/agent.js"></script>`;

const CV = `Alex Green
London | alex.green@example.test | 07700 900123

PROFILE
MSc Computer Science student. I like building web products and testing them well.

SKILLS
Languages: Python, JavaScript, TypeScript, SQL
Frameworks: React, Node.js, Flask

PROJECTS
Ride Share | React, Node.js | 2026
• Built a ride booking web app.

EXPERIENCE
Sales Assistant, Corner Shop, London, Oct 2025 - Present
• Serve customers in a busy store.`;
const LETTER = "Dear hiring team,\n\nI built a ride booking web app with React and Node.js.\n\nAlex Green";
const PLAIN = CV.replace(/MSc Computer[^\n]+/, "I am friendly and reliable.").replace(/SKILLS[\s\S]*?EXPERIENCE/, "EXPERIENCE");
const profile = { name: "Alex Green", email: "alex.green@example.test", phone: "07700 900123", location: "London",
  projects: [{ name: "Ride Share", tech: "React, Node.js", originalBullets: ["Built a ride booking web app."] }],
  education: [{ degree: "MSc Computer Science", institution: "", dates: "2025 - 2027", note: "" }], certifications: [] };
const companies = ["Oakline", "Elm Studio", "Birch Labs", "Cedar Health", "Larch", "Maple Pay"];
const rows = companies.map((company, i) => ({ title: i % 2 ? "Full Stack Engineer" : "Software Engineer", company, location: "London",
  url: `https://jobs.ashbyhq.com/example-${i}/1`, board: "ashby", stamp: "Apply", reason: `The role and ${8 - i} skills match your CV.`, sponsor: "On the UK sponsor register", age: `Posted ${i + 2} days ago` }));

const lib = (path) => build({ entryPoints: [path], bundle: true, write: false, format: "esm", platform: "node" })
  .then((out) => import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].contents).toString("base64")));
const { savedChoices } = await lib("src/lib/targetRole.ts");
// The answer about one job is the real one. Only the network is left out.
const { checkAdvert } = await lib("src/lib/advertRules.ts");
const { linkIn, visitorCheck } = await lib("src/lib/agent/visitorCheck.ts");
const choices = (targetRoles) => savedChoices({ targetRoles });
const store = process.env.PLAYWRIGHT_BROWSERS_PATH;
const local = store && existsSync(store) && readdirSync(store).map((d) => join(store, d, "chrome-linux64/chrome")).find(existsSync);
const browser = await chromium.launch({ ...(local ? { executablePath: local } : {}), args: ["--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND"] });
const shots = process.argv[2] && resolve(process.argv[2]);
if (shots) mkdirSync(shots, { recursive: true });

/** state.queue: what is on Apply. device: another browser than Chrome on a computer. */
async function visit(width, height, cv, matching, device = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, ...device });
  const tab = await context.newPage();
  tab.setDefaultTimeout(15000);
  const state = { clicks: 0, applied: null };
  tab.on("pageerror", (e) => { throw e; });
  // For every tab of this browser: the link in a sign-up email opens a new one.
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url()), path = url.pathname;
    const json = (data) => route.fulfill({ json: data });
    if (url.hostname !== "jobhuntz.app") return route.fulfill({ contentType: "text/html", body: "<h1>The form of an employer</h1>" });
    if (path === "/start") return route.fulfill({ contentType: "text/html", body: startHtml });
    if (path === "/check") return route.fulfill({ contentType: "text/html", body: startHtml.replace("/start.js", "/check.js") });
    if (path === "/api/check") {
      const body = route.request().postDataJSON();
      assert.deepEqual(Object.keys(body), ["job"]);
      state.publicChecks = (state.publicChecks ?? 0) + 1;
      state.publicJob = body.job;
      await state.checkDelay;
      return json(checkAdvert({ text: body.job }));
    }
    if (path === "/try") return route.fulfill({ contentType: "text/html", body: startHtml.replace("/start.js", "/try.js") });
    if (path === "/auth/signup") return route.fulfill({ contentType: "text/html", body: startHtml.replace("/start.js", "/signup.js") });
    if (path === "/api/try") {
      state.tried = route.request().postDataJSON();
      const [status, answer] = state.answers?.shift() ?? [200, { total: rows.length, kind: "win", jobs: rows.slice(0, 3) }];
      return route.fulfill({ status, json: answer });
    }
    if (path === "/api/try/check") {
      const { visitor, job } = state.checked = route.request().postDataJSON();
      state.asked = (state.asked ?? 0) + 1;
      await state.hold;
      if (state.offline) return route.abort();
      return route.fulfill(linkIn(job) ? { status: 422, json: { error: "We cannot read that site. Paste the job text instead." } } : { json: visitorCheck(visitor, { text: job }) });
    }
    if (path === "/jobs") return route.fulfill({ contentType: "text/html", body: jobsHtml });
    if (/^\/(start|try|check|signup|jobs|agent)\.js$/.test(path)) return route.fulfill({ contentType: "application/javascript", body: scripts[path.slice(1, -3)] });
    if (path === "/api/parse-cv") return json({ text: cv, characters: cv.length });
    if (path === "/api/extract-profile") return json({ profile, skills: [] });
    if (path === "/api/jobs" && state.pages) {
      state.offsets.push(Number(url.searchParams.get("offset")));
      return json({remaining:5,total:2,...state.pages.shift()});
    }
    if (path === "/api/jobs") {
      const saved = await route.request().frame().evaluate(() => JSON.parse(localStorage.db || "{}").preferences?.targetRoles ?? []);
      const found = matching(saved, url.searchParams);
      const order = await route.request().frame().evaluate(() => JSON.parse(localStorage.db || "{}").preferences?.jobOrder ?? "near");
      return json({ town:"London",order,rows: found, total: found.length, roles: choices(saved), remaining: 5, oneClick: !!state.queue });
    }
    if (path === "/api/agent/jobs" && url.searchParams.has("rules")) return json({ lines: [], missing: [], saved: [] });
    if (path === "/api/agent/jobs" && route.request().method() === "GET") return json(state.queue
      ? { jobs: state.queue, controls: { paused: false, blocked: false, cap: 10, sent: 0, oneClick: true, notices: false } } : { jobs: [], events: [] });
    if (path === "/api/agent/extension") {
      state.kept = route.request().postDataJSON();
      if (state.kept.action === "by_hand") return json({ ok: true });
      state.queue = state.queue.map((job) => job.id === state.kept.jobId ? { ...job, status: "submitted", stopped: null, sent_on: "4 Nov" } : job);
      return json({ ok: true });
    }
    if (path === "/api/agent/cv") return route.fulfill({ contentType: "text/plain; charset=utf-8", body: LETTER });
    if (path === "/api/agent/devices") return json({ devices: [] });
    if (path === "/api/agent/jobs") {
      state.applied = route.request().postDataJSON();
      // Pasted on Apply: a site we cannot fill.
      if (typeof state.applied.urls === "string") return json({ queuedCount: 0, duplicates: [], rejected: [{ url: state.applied.urls, reason: "We cannot fill forms on this site yet." }] });
      return json({ queuedCount: state.applied.urls?.length });
    }
    if (path === "/agent") return route.fulfill({ contentType: "text/html", body: agentHtml });
    return path.startsWith("/api/") ? json({}) : route.fulfill({ status: 404, body: "" });
  });
  await tab.goto("https://jobhuntz.app/start?setup=1");
  const click = async (target) => { state.clicks++; await target.click(); };
  const shot = (name) => shots && tab.screenshot({ path: join(shots, `${name}-${width}.png`) });
  // Nothing to the side, and the window behind the page is paper too: at its corners, and past its end on a phone.
  const narrow = async () => {
    const [fits, behind] = await tab.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, getComputedStyle(document.documentElement).backgroundColor]);
    assert.ok(fits, "sideways scroll at " + tab.viewportSize().width);
    assert.equal(behind, "rgb(242, 239, 232)", "dark behind " + tab.url());
  };
  // The one main button can be seen and pressed without scrolling, and nothing lies over it.
  const inReach = async (name) => assert.ok(await tab.getByRole("button", { name, exact: true }).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }), `"${name}" is out of reach at ${tab.viewportSize().width}`);
  // With the keyboard only: the first stop is the way past the menu, and the next one is in the page itself.
  const skip = async () => {
    await tab.keyboard.press("Tab");
    assert.ok(await tab.getByRole("link", { name: "Skip to the content" }).evaluate((el) => el === document.activeElement && el.getBoundingClientRect().top >= 0), "the first stop is not the way to the content");
    await tab.keyboard.press("Enter"); await tab.keyboard.press("Tab");
    assert.ok(await tab.evaluate(() => document.activeElement.closest("#content") && !document.activeElement.closest("header")), "the content was not reached");
  };
  // Down the page with the Tab key: nothing that it reaches lies under a bar that stays on the screen.
  const tabDown = async (times) => {
    for (let i = 0; i < times; i++) {
      await tab.keyboard.press("Tab");
      assert.equal(await tab.evaluate(() => {
        const el = document.activeElement, r = el.getBoundingClientRect();
        return el === document.body || el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) ? "" : el.ariaLabel || el.textContent;
      }), "", "covered at " + tab.viewportSize().width);
    }
  };
  // Every link in the header can be seen and pressed: a narrow page once cut half of them off.
  const header = async () => {
    const [seen, hidden] = await tab.evaluate(() => {
      const all = [...document.querySelectorAll(".appHeader a, .appHeader button")].filter((el) => el.checkVisibility());
      const name = (el) => el.textContent.trim() || el.ariaLabel;
      return [all.length, all.filter((el) => { const r = el.getBoundingClientRect(); return !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }).map(name)];
    });
    assert.ok(seen >= 2, "no header at " + tab.viewportSize().width);
    assert.deepEqual(hidden, [], "cut off in the header at " + tab.viewportSize().width);
  };
  // Seen before scrolling, without the menu, the names of jobs and what was sent already. The rule for every screen: under 40.
  const words = () => tab.evaluate(() => {
    const walk = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT), range = document.createRange();
    let count = 0;
    while (walk.nextNode()) {
      const text = walk.currentNode, box = (range.selectNodeContents(text), range.getBoundingClientRect());
      if (text.parentElement.checkVisibility() && !text.parentElement.closest(".srOnly, header, .ad-job > a, [data-sent-job]") && box.width > 1 && box.top < innerHeight)
        count += text.textContent.split(/\s+/).filter((word) => /\w/.test(word)).length;
    }
    return count;
  });
  return { tab, state, click, shot, narrow, inReach, header, skip, tabDown, words, close: () => context.close() };
}
// Real files. On /try they are opened by the page itself, in this browser.
const pdf = new jsPDF();
CV.split("\n").forEach((line, i) => pdf.setFontSize(10).text(line, 15, 15 + i * 6));
const files = {
  "Alex_Green_CV.pdf": Buffer.from(pdf.output("arraybuffer")),
  "Alex_Green_CV.docx": await Packer.toBuffer(new Document({ sections: [{ children: CV.split("\n").map((line) =>
    line.startsWith("• ") ? new Paragraph({ text: line.slice(2), bullet: { level: 0 } }) : new Paragraph(line)) }] })),
};
const upload = (tab) => tab.locator("input[type=file]").setInputFiles({ name: "Alex_Green_CV.pdf", mimeType: "application/pdf", buffer: Buffer.from("x") });

try {
  // JH-176: a shared link waits for a tap. Only the chosen advert follows the CV in this tab.
  for (const [width, height] of [[375, 740], [1280, 860]]) {
    const v = await visit(width, height, "", () => rows);
    const { tab } = v;
    const link = "https://job-boards.greenhouse.io/oakline/jobs/4012345";
    const box = tab.getByRole("textbox");
    const press = name => tab.getByRole("button", { name, exact: true }).press("Enter");
    await tab.goto("https://jobhuntz.app/check?job=" + encodeURIComponent(link));
    await tab.waitForFunction(url => document.querySelector("textarea")?.value === url, link);
    assert.equal(v.state.publicJob, undefined);
    await tab.goto("https://jobhuntz.app/check?job=javascript:alert(1)");
    assert.equal(await box.inputValue(), "");
    await v.narrow(); await v.shot("check-empty");
    await tab.getByText("See what it says about visas, clearance, years of experience and degrees.").waitFor();
    const pending = Promise.withResolvers();
    v.state.checkDelay = pending.promise;
    await tab.getByRole("button", {name:"Show me an example"}).evaluate(button => {
      button.click();
      button.click();
    });
    const example = await box.inputValue();
    pending.resolve();
    assert.ok(example.includes("Oakline") && example.length >= 200);
    await tab.getByText("2 RULES", {exact:true}).waitFor();
    assert.equal(v.state.publicChecks, 1);
    assert.equal(v.state.publicJob, example);
    await tab.getByRole("heading",{name:"Nice to have"}).waitFor();
    await v.narrow(); await v.shot("check-example");
    await tab.evaluate(() => Object.defineProperty(navigator,"share",{value:({text})=>window.shared=text}));
    await press("Share");
    const shared = await tab.evaluate(()=>window.shared);
    assert.match(shared,/Oakline/);
    assert.ok(!shared.includes(example.split("\n")[2]) && shared.endsWith("https://www.jobhuntz.app/check"));
    await press("Check another");
    await box.fill("Software Engineer\n" + "We help small shops keep track of orders and stock. ".repeat(5));
    await press("Check this job");
    await tab.getByText("NO RULES FOUND",{exact:true}).waitFor();
    await tab.getByText("No visa, clearance or experience rule in this advert. The form can still ask.", {exact:true}).waitFor();
    const neutral = await tab.locator(".tryStamp").evaluate(el => getComputedStyle(el).color);
    await v.narrow(); await v.shot("check-none");
    await press("Check another");
    await box.fill("Junior Web Developer at Fernhollow Studio, Bristol. A degree is preferred. Applications close on 12 May 2025. " + "We make tools for shops. ".repeat(6));
    await press("Check this job");
    await tab.getByRole("heading", {name:"Junior Web Developer"}).waitFor();
    await tab.getByText("NO RULES FOUND",{exact:true}).waitFor();
    assert.equal(await tab.locator(".tryStamp").evaluate(el => getComputedStyle(el).color),neutral);
    await tab.getByText("Closes",{exact:true}).waitFor();
    await tab.getByText("This date has passed.",{exact:true}).waitFor();
    await tab.getByRole("heading",{name:"Nice to have"}).waitFor();
    await v.narrow(); await v.shot("check-wishes");
    await press("Check another");
    await box.fill("Software Engineer\nYou must have 3 years of experience with <b>Python</b>.\n" + "Build services. ".repeat(12));
    await press("Check this job");
    await tab.getByText("<b>Python</b>",{exact:false}).waitFor();
    assert.notEqual(await tab.locator(".tryStamp").evaluate(el => getComputedStyle(el).color),neutral);
    await press("Check another");
    await box.fill(example);
    await press("Check this job");
    await tab.getByRole("link",{name:"See if my CV fits"}).click();
    await press("Paste CV text instead");
    await tab.getByLabel("CV text").fill(CV);
    await press("Continue"); await press("2");
    await tab.getByRole("button", { name: /I need sponsorship/ }).click();
    await tab.getByRole("button", { name: "Check another job" }).waitFor();
    assert.equal(v.state.checked.job, example);
    assert.equal(v.state.asked, 1);
    assert.equal(v.state.tried, undefined);
    // A reload keeps the one job. "Check another job" keeps the screen, and the list lets go of it.
    await tab.reload();
    await tab.getByRole("button", { name: "Check another job" }).waitFor();
    assert.equal(v.state.checked.job, example);
    await press("Check another job");
    await tab.reload();
    await tab.getByRole("heading", { name: "Check a job", exact: true }).waitFor();
    await press("See jobs for me");
    await tab.waitForFunction(() => !sessionStorage.getItem("jh.check.job"));
    await v.close();
  }
  for (const change of [{town:"Leeds"},{order:"remote"}]) {
    const v=await visit(375,740,CV,()=>[]);
    const initial={town:"London",order:"near"};
    const changed={...initial,...change};
    v.state.pages=[
      {...initial,rows:[rows[0]]},
      {...changed,rows:[rows[0]]},
      {...changed,rows:[rows[1]]},
      {...changed,rows:[rows[0]]},
    ];
    v.state.offsets=[];
    await v.tab.goto("https://jobhuntz.app/jobs?tab=all");
    const more=v.tab.getByRole("button",{name:"Show more"});
    await v.tab.getByRole("checkbox",{name:/Select Software Engineer at Oakline/}).check();
    await more.click();
    await v.tab.locator(".jobs-list li").filter({hasText:rows[1].company}).waitFor({timeout:5000});
    assert.equal(await v.tab.locator(".jobs-list input:checked").count(),0);
    await more.click();
    await v.tab.locator(".jobs-list li").nth(1).waitFor();
    assert.deepEqual(v.state.offsets,[0,1,0,1]);
    assert.ok(await v.tab.getByRole("checkbox",{name:/Select Software Engineer at Oakline/}).isChecked(),"a returning row keeps its tick");
    assert.equal(await v.tab.locator(".jobs-list li").count(),2);
    await v.close();
  }
  for (const [width, height] of [[375, 740], [1280, 860]]) {
    console.log(`${width}px`);
    const v = await visit(width, height, CV, (saved) => saved.length ? rows : []);
    await v.tab.getByRole("heading", { name: "Add your CV" }).waitFor();
    await v.shot("1-add"); await v.narrow(); await v.header(); await v.skip();
    v.state.clicks++; // choosing the file
    await upload(v.tab);
    await v.tab.getByRole("heading", { name: "Two taps, then your jobs" }).waitFor();
    await v.tab.getByText("Software engineer", { exact: true }).waitFor();
    await v.shot("2-tap"); await v.narrow();
    await v.click(v.tab.getByRole("button", { name: "None yet" }));
    await v.click(v.tab.getByRole("button", { name: /Time-limited visa/ }));
    await v.tab.waitForURL(/\/jobs\?welcome=1/);
    const pick = v.tab.getByRole("button", { name: "Select the top 5" });
    await pick.waitFor();
    assert.equal(v.state.clicks, 3);
    assert.equal(await v.tab.locator("input:checked").count(), 0);
    assert.ok(await v.tab.getByRole("button", { name: "Select jobs" }).isDisabled());
    await v.click(pick);
    await v.tab.getByRole("button", { name: "Prepare 5 applications" }).waitFor();
    await v.tab.getByText("Near London first.").waitFor();
    await v.tab.getByRole("button",{name:"Remote",exact:true}).press("Enter");
    await v.tab.getByText("Remote first.").waitFor();
    assert.equal(await v.tab.locator("input:checked").count(),5,"sorting keeps explicit choices");
    const saved = await v.tab.evaluate(() => JSON.parse(localStorage.db));
    assert.equal(saved.preferences.jobOrder,"remote");
    assert.deepEqual(saved.preferences.targetRoles, ["Software Engineer"]);
    assert.equal(saved.eligibility.rightToWork.status, "time_limited");
    assert.equal(saved.eligibility.yearsExperience, 0);
    assert.ok(saved.profile.detailsConfirmedAt);
    await v.tab.getByText("We left out 1 thing we could not find in your CV.").waitFor();
    await v.shot("3-jobs"); await v.narrow(); await v.tabDown(24);
    // This is Chrome on a computer, however narrow its window is.
    assert.equal(await v.tab.getByText("needs Chrome").count(), 0);
    // While another job is chosen, the button for these jobs waits: one main button at a time.
    await v.tab.getByRole("button", { name: "Change" }).click();
    await v.inReach("Show me these jobs");
    // "Change" is gone now: the keyboard goes on at the first choice, and back to "Change" after "Cancel".
    assert.ok(await v.tab.evaluate(() => document.activeElement.matches(".jobs-pick input")), "the keyboard lost its place");
    assert.equal(await v.tab.getByRole("button", { name: "Prepare 5 applications" }).isVisible(), false);
    await v.shot("17-change-with-jobs");
    await v.tab.getByRole("button", { name: "More kinds of jobs" }).click();
    await v.inReach("Show me these jobs");
    await v.shot("18-more-kinds"); await v.narrow();
    await v.tab.getByRole("button", { name: "Cancel" }).click();
    assert.equal(await v.tab.evaluate(() => document.activeElement.textContent), "Change");
    await v.click(v.tab.getByRole("button", { name: "Prepare 5 applications" }));
    await v.tab.waitForURL(/\/agent\?run=1/);
    assert.equal(v.state.applied.urls.length, 5);
    assert.equal(v.state.clicks, 5);
    await v.tab.getByRole("heading", { name: "Apply", exact: true }).waitFor();
    await v.shot("7-apply"); await v.narrow(); await v.header();
    // The whole menu, Apply too, still fits on a small laptop and on a tablet.
    if (width > 640) for (const less of [1024, 768, 641]) {
      await v.tab.setViewportSize({ width: less, height });
      await v.tab.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Apply", exact: true }).waitFor();
      await v.narrow(); await v.header();
    }
    console.log("  CV to 5 jobs ready to check: " + v.state.clicks + " clicks");
    await v.close();

    // A CV that does not say which job: that is asked too, and nothing else.
    const u = await visit(width, height, PLAIN, () => []);
    await upload(u.tab);
    await u.tab.getByText("Which job do you want?").waitFor();
    assert.equal(await u.tab.locator("#start-email").count(), 0);
    // Answered in the "wrong" order, there is still a way on.
    await u.click(u.tab.getByRole("button", { name: /Permanent right to work/ }));
    await u.click(u.tab.getByRole("button", { name: "2", exact: true }));
    await u.tab.getByText("Choose the job you want.").waitFor();
    await u.shot("4-which-job"); await u.narrow();
    await u.click(u.tab.getByText("Marketing", { exact: true }));
    await u.click(u.tab.getByRole("button", { name: "Show my jobs" }));
    // No match is never the end: there is a next step, and the job can be changed here.
    const all = u.tab.getByRole("link", { name: "See all UK marketing jobs" });
    await all.waitFor();
    await u.shot("5-none"); await u.narrow();
    assert.match(await all.getAttribute("href"), /tab=all&q=marketing$/);
    // Change, think again, and nothing is lost. One main button at a time here too.
    await u.click(u.tab.getByRole("button", { name: "Change" }));
    await u.inReach("Show me these jobs");
    assert.equal(await all.isVisible(), false);
    await u.click(u.tab.getByText("Data analyst", { exact: true }));
    await u.click(u.tab.getByRole("button", { name: "Cancel" }));
    assert.equal(await all.isVisible(), true);
    await u.tab.getByText("Looking for: Marketing").waitFor();
    await u.click(u.tab.getByRole("button", { name: "Change" }));
    await u.click(u.tab.getByText("Software engineer", { exact: true }));
    // A filter typed half way does not close the choice, and a typed job needs no Add button.
    await u.tab.getByRole("searchbox", { name: "Place" }).fill("Leeds");
    await u.tab.waitForURL(/place=Leeds/);
    assert.ok(await u.tab.getByLabel("Software engineer", { exact: true }).isChecked());
    await u.tab.getByRole("button", { name: "More kinds of jobs" }).click();
    await u.tab.getByLabel("Another job title").fill("QA");
    await u.shot("6-change"); await u.narrow();
    await u.click(u.tab.getByRole("button", { name: "Show me these jobs" }));
    // "QA" is no advert's title. It is saved as the choice it stands for (JH-119).
    await u.tab.getByText("Looking for: Marketing, Software engineer, QA or test engineer").waitFor();
    const kept = await u.tab.evaluate(() => JSON.parse(localStorage.db));
    for (const title of ["Software Engineer", "QA Engineer", "Test Engineer"]) assert.ok(kept.preferences.targetRoles.includes(title), "not saved: " + title);
    assert.ok(!kept.preferences.targetRoles.includes("QA"));
    assert.equal(kept.eligibility.yearsExperience, 2);
    // Someone who comes back with both answers saved can change both. Nothing leaves before the button.
    await u.tab.evaluate(() => { const db = JSON.parse(localStorage.db); delete db.profile.detailsConfirmedAt; localStorage.db = JSON.stringify(db); });
    await u.tab.goto("https://jobhuntz.app/start?setup=1");
    await u.click(u.tab.getByRole("button", { name: "4", exact: true }));
    await u.click(u.tab.getByRole("button", { name: /I need sponsorship/ }));
    await u.click(u.tab.getByRole("button", { name: "Show my jobs" }));
    await u.tab.waitForURL(/\/jobs\?welcome=1/);
    const changed = await u.tab.evaluate(() => JSON.parse(localStorage.db).eligibility);
    assert.deepEqual([changed.yearsExperience, changed.rightToWork.status], [4, "needs_sponsorship"]);
    // JH-140: only AI is chosen, and no AI job fits today. There is a list to look at, and another job to choose.
    await u.tab.evaluate(() => { const db = JSON.parse(localStorage.db); db.preferences.targetRoles = ["Machine Learning Engineer", "AI Engineer"]; localStorage.db = JSON.stringify(db); });
    await u.tab.goto("https://jobhuntz.app/jobs");
    await u.tab.getByText("Looking for: AI or machine learning engineer").waitFor();
    await u.tab.getByText("Nothing new that passes every check for you today.").waitFor();
    assert.match(await u.tab.getByRole("link", { name: "See all UK machine learning jobs" }).getAttribute("href"), /tab=all&q=machine%20learning$/);
    await u.shot("22-ai-none"); await u.narrow();
    await u.tab.getByRole("button", { name: "Change" }).click();
    assert.ok(await u.tab.getByLabel("AI or machine learning engineer", { exact: true }).isChecked());
    await u.close();
  }
  // JH-118: no account. From a file to jobs, to an account, to the same jobs, with nothing asked twice.
  const kept = (tab) => tab.evaluate(() => JSON.parse(sessionStorage.getItem("jh.visitor")));
  const account = (tab) => tab.evaluate(() => JSON.parse(localStorage.db || "{}"));
  const tryAgain = async (tab) => {
    await tab.getByRole("button", { name: "Paste CV text instead" }).click();
    await tab.getByLabel("CV text").fill(CV);
    await tab.getByRole("button", { name: "Continue", exact: true }).click();
    await tab.getByRole("button", { name: "None yet" }).click();
    await tab.getByRole("button", { name: /Time-limited visa/ }).click();
    await tab.getByRole("heading", { name: "6 jobs you can win" }).waitFor();
  };
  for (const [width, height, name] of [[375, 740, "Alex_Green_CV.pdf"], [1280, 860, "Alex_Green_CV.docx"]]) {
    const v = await visit(width, height, "", () => rows);
    const sent = [];
    v.tab.on("request", (request) => { if (request.method() !== "GET") sent.push(new URL(request.url()).pathname); });
    await v.tab.goto("https://jobhuntz.app/try");
    await v.tab.getByRole("heading", { name: "Add your CV" }).waitFor();
    await v.shot("8-try"); await v.narrow(); await v.skip();
    v.state.clicks++; // choosing the file
    await v.tab.locator("input[type=file]").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from("x") });
    await v.tab.getByText("Upload a PDF, Word (.docx) or .txt file.").waitFor();
    await v.tab.locator("input[type=file]").setInputFiles({ name, mimeType: "application/octet-stream", buffer: files[name] });
    await v.tab.getByRole("heading", { name: "Two taps, then your jobs" }).waitFor();
    await v.tab.getByText("Software engineer", { exact: true }).waitFor();
    assert.deepEqual(sent, [], "the file leaves the browser");
    assert.equal(await v.tab.locator("#start-email").count(), 0);
    await v.shot("9-try-taps"); await v.narrow();
    await v.click(v.tab.getByRole("button", { name: "None yet" }));
    await v.click(v.tab.getByRole("button", { name: /Time-limited visa/ }));
    await v.tab.getByRole("heading", { name: "6 jobs you can win" }).waitFor();
    assert.equal(v.state.clicks, 3);
    assert.deepEqual(sent, ["/api/try"]);
    assert.deepEqual([v.state.tried.roles, v.state.tried.years, v.state.tried.status], [["software"], "0", "time_limited"]);
    for (const line of ["Alex Green", "SKILLS", "• Built a ride booking web app.", "Sales Assistant, Corner Shop, London, Oct 2025 - Present"]) assert.ok(v.state.tried.cv.split("\n").includes(line), name + " lost: " + line);
    assert.equal(await v.tab.locator(".tryList li").count(), 3);
    assert.equal(await v.tab.getByRole("status").first().textContent(), "6 jobs you can win");
    await v.shot("10-try-jobs"); await v.narrow();
    // Look at the sign-up page and come back, or reload: the jobs are still there, and are not asked for again.
    await v.tab.reload();
    await v.tab.getByRole("heading", { name: "6 jobs you can win" }).waitFor();
    assert.deepEqual(sent, ["/api/try"]);
    await v.tab.getByRole("button",{name:"Remote",exact:true}).press("Enter");
    await v.tab.getByText("Remote first.").waitFor();
    await v.tab.reload();
    await v.tab.getByText("Remote first.").waitFor();
    assert.equal(await v.tab.evaluate(()=>sessionStorage.getItem("jh.try.order")),"remote");
    await v.narrow();
    // Only the links on this page carry the CV to an account: they hold an id that nobody else has.
    const { id } = await kept(v.tab);
    assert.match(id, /^[a-z0-9]{32}$/);
    const way = "/start?setup=1&from=" + id;
    assert.equal(await v.tab.getByRole("link", { name: "Create a free account to apply" }).getAttribute("href"), "/auth/signup?next=" + encodeURIComponent(way));
    assert.equal(await v.tab.getByRole("link", { name: "Sign in" }).getAttribute("href"), "/auth/login?next=" + encodeURIComponent(way));
    // On the phone they sign up with an email address. The link opens a new tab, and the first one is gone by then.
    let opened = v.tab;
    if (width === 375) {
      await v.tab.evaluate(() => { localStorage.signedOut = "1"; });
      await v.tab.goto("https://jobhuntz.app" + "/auth/signup?next=" + encodeURIComponent(way));
      await v.tab.getByText("Free, no card. Your CV and your jobs come with you.").waitFor();
      await v.tab.getByLabel("Email").fill("alex.green@example.test");
      await v.tab.locator("#password").fill("made-up password");
      await v.tab.locator("form button[type=submit]").click();
      await v.tab.getByText("Open it in this browser, and your CV comes with you.").waitFor();
      await v.shot("15-inbox"); await v.narrow();
      const mailed = await v.tab.evaluate(() => { localStorage.removeItem("signedOut"); return localStorage.mailed; });
      assert.equal(new URL(mailed).searchParams.get("next"), way);
      assert.ok(!/Alex|SKILLS/.test(await v.tab.evaluate(() => JSON.stringify(localStorage))), "the CV can be read in the browser's storage");
      opened = await v.tab.context().newPage();
      await v.tab.close();
    }
    await opened.goto("https://jobhuntz.app" + way);
    await opened.getByRole("heading", { name: "Is this right?" }).waitFor();
    const card = await opened.locator(".startContactLine").innerText();
    for (const said of ["Alex Green", "alex.green@example.test", "07700 900123", "London", "Software engineer", "no full year in this job yet", "Time-limited visa"]) assert.ok(card.includes(said), "not shown before it is confirmed: " + said);
    assert.deepEqual(await account(opened), {}, "saved before it was seen");
    if (shots) await opened.screenshot({ path: join(shots, `12-right-${width}.png`) });
    await v.click(opened.getByRole("button", { name: "Show my jobs" }));
    await opened.waitForURL(/\/jobs\?welcome=1/);
    const made = await account(opened);
    assert.equal(made.cv, v.state.tried.cv);
    assert.deepEqual(made.preferences.targetRoles, ["Software Engineer"]);
    assert.deepEqual([made.eligibility.yearsExperience, made.eligibility.rightToWork.status], [0, "time_limited"]);
    assert.ok(made.profile.detailsConfirmedAt);
    assert.equal(await kept(opened), null, "a copy stays in the tab");
    assert.equal(await opened.evaluate(() => localStorage.getItem("jh.visitor.locked")), null, "a copy stays in the browser");
    assert.equal(v.state.clicks, 4);
    console.log("  " + width + "px, no account: file to jobs in 3 clicks, and one more after sign-up");
    await v.close();

    // JH-119: a job outside software. The guess is shown, and every other kind is one press away.
    const h = await visit(width, height, "", () => rows);
    await h.tab.goto("https://jobhuntz.app/try");
    await h.tab.getByRole("button", { name: "Paste CV text instead" }).click();
    await h.tab.getByLabel("CV text").fill(CV.replace(/MSc Computer[^\n]+/, "MSc Human Resource Management student.").replace(/SKILLS[\s\S]*?EXPERIENCE/, "EXPERIENCE"));
    await h.tab.getByRole("button", { name: "Continue", exact: true }).click();
    await h.tab.locator(".startContactLine").getByText("HR", { exact: true }).waitFor();
    await h.tab.getByRole("button", { name: "Change" }).click();
    const choices = h.tab.locator(".rolePick [data-role]");
    assert.equal(await choices.count(), 8);
    assert.equal(await choices.first().getAttribute("data-role"), "hr");
    assert.ok(await h.tab.getByLabel("HR", { exact: true }).isChecked());
    await h.shot("19-hr"); await h.narrow();
    // By keyboard: the button goes, and the next stop is the first new choice.
    await h.tab.getByRole("button", { name: "More kinds of jobs" }).press("Enter");
    assert.equal(await choices.count(), 17);
    assert.equal(await h.tab.evaluate(() => document.activeElement.closest("[data-role]")?.dataset.role), await choices.nth(8).getAttribute("data-role"));
    await h.tab.keyboard.press("Space");
    assert.ok(await choices.nth(8).locator("input").isChecked());
    await choices.nth(8).click();
    await h.tab.getByText("Customer support", { exact: true }).click();
    // Typed and added, a short word ticks the choice it stands for. Three is the most.
    await h.tab.getByLabel("Another job title").fill("sdr");
    await h.tab.getByRole("button", { name: "Add", exact: true }).click();
    assert.ok(await h.tab.getByLabel("Sales", { exact: true }).isChecked());
    await h.tab.getByText("Three is the most.").waitFor();
    assert.ok(await h.tab.getByLabel("Finance", { exact: true }).isDisabled());
    await h.shot("20-three"); await h.narrow();
    await h.tab.getByRole("button", { name: "None yet" }).click();
    await h.tab.getByRole("button", { name: /Time-limited visa/ }).click();
    await h.tab.getByRole("heading", { name: "6 jobs you can win" }).waitFor();
    assert.deepEqual(h.state.tried.roles, ["hr", "customer-support", "sales"]);
    // With everything answered, a change of job at the top has its button in reach.
    await h.tab.getByRole("button", { name: "Change my answers" }).click();
    await h.tab.getByRole("button", { name: "Change", exact: true }).click();
    await h.tab.getByText("Customer support", { exact: true }).click();
    await h.tab.evaluate(() => scrollTo(0, 0));
    await h.inReach("Show my jobs");
    await h.shot("21-in-reach");
    await h.tab.getByRole("button", { name: "Show my jobs" }).click();
    await h.tab.getByRole("heading", { name: "6 jobs you can win" }).waitFor();
    assert.deepEqual(h.state.tried.roles, ["hr", "sales"]);
    await h.close();

    // Errors and second thoughts. An account that has a CV keeps it, and nobody gets another person's.
    const u = await visit(width, height, "", () => rows);
    u.state.answers = [[503, { error: "We could not load jobs. Please try again." }], [200, { total: 0, kind: "closest", jobs: [{ ...rows[0], reason: "The advert asks for 5 years and you have 1." }] }]];
    await u.tab.goto("https://jobhuntz.app/try");
    await u.click(u.tab.getByRole("button", { name: "Paste CV text instead" }));
    await u.tab.getByLabel("CV text").fill(PLAIN);
    await u.click(u.tab.getByRole("button", { name: "Continue", exact: true }));
    await u.tab.getByText("Which job do you want?").waitFor();
    await u.click(u.tab.getByText("Product manager", { exact: true }));
    await u.click(u.tab.getByRole("button", { name: "1", exact: true }));
    await u.click(u.tab.getByRole("button", { name: /Permanent right to work/ }));
    await u.tab.getByRole("alert").getByText("We could not load jobs.").waitFor();
    // Not a dead end: an account can be made without the list.
    await u.tab.getByRole("link", { name: "Create a free account" }).waitFor();
    await u.shot("13-try-failed"); await u.narrow();
    await u.click(u.tab.getByRole("button", { name: "Try again" }));
    await u.tab.getByRole("heading", { name: "No match in our list today" }).waitFor();
    assert.equal(await u.tab.locator(".tryStamp").count(), 0);
    await u.shot("11-try-none"); await u.narrow();
    await u.click(u.tab.getByRole("button", { name: "Change my answers" }));
    await u.tab.getByRole("heading", { name: "Two taps, then your jobs" }).waitFor();
    await u.click(u.tab.getByRole("button", { name: "Show my jobs" }));
    await u.tab.getByRole("heading", { name: "6 jobs you can win" }).waitFor();
    const mine = (await kept(u.tab)).id;
    // Someone else on this computer opens their own link, or the plain page: this CV is not offered to them.
    const other = await u.tab.context().newPage();
    for (const link of ["/start?setup=1&from=" + "a".repeat(32), "/start?setup=1"]) {
      await other.goto("https://jobhuntz.app" + link);
      await other.getByRole("heading", { name: "Add your CV" }).waitFor();
      assert.deepEqual(await account(other), {});
    }
    // The database does not answer: nothing is written, and the page says so.
    for (const broken of [{ down: true }, { profileDown: true }]) {
      await other.evaluate((db) => { localStorage.db = JSON.stringify(db); }, broken);
      await other.goto("https://jobhuntz.app/start?setup=1&from=" + mine);
      await other.getByRole("heading", { name: "We could not open your account" }).waitFor();
      assert.deepEqual(await account(other), broken);
    }
    if (shots) await other.screenshot({ path: join(shots, `14-not-read-${width}.png`) });
    // While they look at it, another tab saves a newer CV: that one stays.
    await other.evaluate(() => { localStorage.db = JSON.stringify({ preferences: { targetRoles: ["Data Analyst"] } }); });
    await other.getByRole("button", { name: "Load it again" }).click();
    await other.getByRole("heading", { name: "Is this right?" }).waitFor();
    await other.evaluate(() => { localStorage.db = JSON.stringify({ cv: "A newer CV" }); });
    await other.getByRole("button", { name: "Show my jobs" }).click();
    await other.getByText("This account has a CV already, so we kept that one.").waitFor();
    assert.equal((await account(other)).cv, "A newer CV");
    // They see that it is the wrong CV, after a save that stopped half way: nothing of it stays, and their own job choice does.
    await u.tab.reload(); // the first tab has forgotten the CV too
    await tryAgain(u.tab);
    await other.evaluate(() => { localStorage.db = JSON.stringify({ stuck: true, preferences: { targetRoles: ["Data Analyst"] } }); });
    await other.goto("https://jobhuntz.app/start?setup=1&from=" + (await kept(u.tab)).id);
    await other.getByRole("heading", { name: "Is this right?" }).waitFor();
    assert.match(await other.locator(".startContactLine").innerText(), /Data analyst/);
    await other.getByRole("button", { name: "Show my jobs" }).click();
    await other.getByText("Couldn't save your details.").waitFor();
    await other.getByRole("button", { name: "Use another CV" }).click();
    await other.getByRole("heading", { name: "Add your CV" }).waitFor();
    assert.deepEqual(await account(other), { stuck: true, preferences: { targetRoles: ["Data Analyst"] } });
    assert.deepEqual([await kept(other), await kept(u.tab)], [null, null], "the wrong CV stays in a tab");
    await other.close();
    // An account that was set up long ago keeps its CV, and says so on the jobs page.
    await u.click(u.tab.getByRole("button", { name: "Use another CV" }));
    await tryAgain(u.tab);
    const old = { cv: "The CV already in this account", profile: { ...profile, detailsConfirmedAt: "2026-12-01T00:00:00Z" }, eligibility: { yearsExperience: 1, rightToWork: { status: "full" } }, preferences: { targetRoles: ["Software Engineer"] } };
    await u.tab.evaluate((db) => { localStorage.db = JSON.stringify(db); }, old);
    await u.tab.goto("https://jobhuntz.app/start?setup=1&from=" + (await kept(u.tab)).id);
    await u.tab.waitForURL(/\/jobs\?welcome=1&kept=1/);
    await u.tab.getByText("This account has a CV already, so we kept that one.").waitFor();
    assert.deepEqual(await account(u.tab), old);
    assert.equal(await kept(u.tab), null);
    await u.shot("16-kept-old"); await u.narrow();
    await u.close();
  }
  // JH-128: no extension can run on a phone, or in Firefox and Safari. The user sends the form, with our CV and letter.
  // "Apply in one click" is on in this account, for Chrome at home.
  const SAFARI = "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1";
  const PHONE = { userAgent: `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) ${SAFARI} Mobile/15E148 Safari/604.1`, hasTouch: true, isMobile: true };
  const MAC = { userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI} Safari/605.1.15` };
  const waits = (id, company, more = {}) => ({ id, company, role: "Software Engineer", ats: "lever", job_url: `https://jobs.lever.co/${id}/1`, status: "queued", mode: "dry_run", attempts: 0,
    created_at: new Date().toISOString(), tailored_cv: { stored: true, source: "smart", cvFileName: "Alex_Green_Oakline_CV.pdf", letterFileName: "Alex_Green_Oakline_Letter.pdf" }, ...more });
  for (const [width, height, device, line] of [
    [375, 667, PHONE, "On a phone you send each form yourself. Your CV and letter are ready for it."],
    [1280, 860, MAC, "We fill forms only in Chrome or Edge."],
  ]) {
    const v = await visit(width, height, CV, () => rows, device);
    await v.tab.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: "https://jobhuntz.app" });
    v.state.queue = [waits("oakline", "Oakline")];
    await v.tab.goto("https://jobhuntz.app/agent");
    await v.tab.getByRole("link", { name: "Open the form" }).waitFor();
    assert.ok(await v.words() < 40, "words before scrolling: " + await v.words());
    v.state.queue = [waits("oakline", "Oakline"), waits("cedar", "Cedar Health", { status: "processing", stopped: "sending" }),
      waits("birch", "Birch Labs", { status: "needs_review", cv_hold: { kind: "needs_check", message: null, flaggedLines: ["Cut query time for the claims service"], waitUntil: null } }),
      waits("larch", "Larch", { tailored_cv: { stored: false, old: true, source: "smart", cvFileName: "old.pdf", letterFileName: null } })];
    const words = () => v.tab.locator("body").innerText();
    const chrome = /one click|Connect|Setup|add Jobhuntz to Chrome|needs Chrome/i;
    await v.tab.goto("https://jobhuntz.app/jobs");
    const prepare = v.tab.getByRole("button", { name: "Prepare 5 applications" });
    const pick = v.tab.getByRole("button", { name: "Select the top 5" });
    await pick.click();
    await v.tab.getByRole("button", { name: "Clear", exact: true }).click();
    assert.equal(await v.tab.locator("input:checked").count(), 0);
    await pick.click();
    await prepare.waitFor();
    await v.tab.getByText("You send each form yourself.").waitFor();
    assert.doesNotMatch(await words(), chrome);
    await v.shot("17-jobs-by-hand"); await v.narrow();
    await prepare.click();
    await v.tab.waitForURL(/\/agent\?run=1/);
    assert.equal(v.state.applied.oneClick, false, "a press here is not a press to send");
    await v.tab.getByText(line, { exact: true }).waitFor();
    assert.doesNotMatch(await words(), chrome);
    await v.shot("18-apply-by-hand"); await v.narrow(); await v.header();
    // Two taps from a ready job to its form with the files, and a third to say it is sent.
    const card = v.tab.locator("article", { hasText: "Oakline" });
    const [form] = await Promise.all([v.tab.waitForEvent("popup"), card.getByRole("link", { name: "Open the form" }).click()]);
    await form.waitForURL("https://jobs.lever.co/oakline/1/apply");
    assert.deepEqual(v.state.kept, { action: "by_hand", jobId: "oakline" });
    await form.close();
    const [saved] = await Promise.all([v.tab.waitForEvent("download"), card.getByRole("link", { name: "Download CV" }).click()]);
    // The browser fetches a download past our stand-ins, so only its name and address are checked.
    assert.deepEqual([saved.suggestedFilename(), saved.url()], ["Alex_Green_Oakline_CV.pdf", "https://jobhuntz.app/api/agent/cv?job=oakline&doc=cv"]);
    await card.getByRole("button", { name: "Copy letter" }).click();
    await card.getByRole("button", { name: "Letter copied" }).waitFor();
    assert.equal(await v.tab.evaluate(() => navigator.clipboard.readText()), LETTER);
    // A CV that waits for a check, or is not complete, is not a file to send.
    for (const [company, button] of [["Birch Labs", "Use this CV (1 to tick)"], ["Larch", "Make a new CV"]]) {
      const held = v.tab.locator("article", { hasText: company });
      await held.getByRole("button", { name: button }).waitFor();
      assert.equal(await held.getByText(/Download CV|Copy letter|I applied/).count(), 0, company);
    }
    await card.getByRole("button", { name: "I applied" }).click();
    await v.tab.locator("[data-agent-group=sent]").getByText("Oakline").waitFor();
    assert.deepEqual(v.state.kept, { action: "sent", jobId: "oakline" });
    assert.equal(await v.tab.getByText("Download CV").count(), 0);
    // Chrome at home stopped while it sent one: the email comes first, and its owner can say that it arrived.
    const cedar = v.tab.locator("article", { hasText: "Cedar Health" });
    v.state.applied = null;
    await cedar.getByRole("button", { name: "Retry" }).click();
    await v.tab.getByText("Check your email before retrying").waitFor();
    await v.tab.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal(v.state.applied, null, "nothing starts again without the check");
    await cedar.locator("summary").click();
    await cedar.getByRole("button", { name: "It was sent" }).click();
    await v.tab.locator("[data-agent-group=sent] article", { hasText: "Cedar Health" }).getByText("Sent on 4 Nov.").waitFor();
    assert.deepEqual(v.state.kept, { action: "sent", jobId: "cedar" });
    // A link we cannot use: the reason is on its own line, and a long link stays inside the page.
    await v.tab.getByLabel("Paste a job link").fill("https://careers.example.com/vacancies/" + "graduate-software-engineer-".repeat(8) + "2026?source=newsletter");
    await v.tab.getByRole("button", { name: "Prepare" }).click();
    const refused = v.tab.locator("[data-refused] li");
    await refused.waitFor();
    const [from, why, page] = await refused.evaluate((li) => [...li.children, li.closest("section")].map((el) => { const { left, right, top, bottom } = el.getBoundingClientRect(); return { left, right, top, bottom }; }));
    assert.ok(why.top >= from.bottom && from.right <= page.right + 1 && why.left === from.left, JSON.stringify([from, why, page]));
    await v.shot("19-applied"); await v.narrow();
    await v.close();
  }
  // JH-154: Chrome without a connection offers manual forms first and optional setup.
  for (const [width, height] of [[375, 740], [1280, 900]]) {
    const v = await visit(width, height, CV, () => rows);
    v.state.queue = [waits("oakline", "Oakline"), waits("birch", "Birch Labs")];
    await v.tab.goto("https://jobhuntz.app/agent?run=1");
    await v.tab.getByText("Checking Chrome…").waitFor();
    await v.tab.getByText(/Software Engineer · Oakline/).first().waitFor();
    assert.equal(await v.tab.getByText(/Open the form|Add Jobhuntz to Chrome|Apply now|Apply to all|Fill the form/).count(), 0);
    assert.equal(v.state.kept, undefined);
    assert.equal(v.state.applied, null);
    assert.equal(new URL(v.tab.url()).search, "?run=1");
    await v.tab.getByRole("link", { name: "Open the form" }).first().waitFor();
    assert.equal(await v.tab.getByText("Apply in one click is on.").count(), 0);
    assert.equal(await v.tab.getByRole("button", { name: "Switch off" }).count(), 0);
    assert.ok(await v.words() < 40, "words before scrolling: " + await v.words());
    await v.shot("20-chrome-first"); await v.narrow();
    // Setup covers the page: the keyboard goes round inside it, and Escape gives it back to the button.
    const setup = v.tab.getByRole("button", { name: "Add Jobhuntz to Chrome.", exact: true }).first(), drawer = v.tab.locator("[data-setup-drawer]");
    const at = () => v.tab.evaluate(() => (document.activeElement.closest("[data-setup-drawer]") ? "in Setup: " : "outside: ") + document.activeElement.textContent.trim());
    await setup.press("Enter"); await drawer.waitFor();
    assert.equal(await at(), "in Setup: Close");
    await v.tab.keyboard.press("Shift+Tab"); assert.match(await at(), /^in Setup: (?!Close)/);
    await v.tab.keyboard.press("Tab"); assert.equal(await at(), "in Setup: Close");
    await v.tab.keyboard.press("Escape"); await drawer.waitFor({ state: "detached" });
    assert.equal(await at(), "outside: Add Jobhuntz to Chrome.");
    await v.tab.getByRole("button", { name: "I applied" }).first().click();
    await v.tab.getByRole("button", { name: "Close", exact: true }).click();
    await v.tab.reload();
    await v.tab.getByRole("link", { name: "Open the form" }).first().waitFor();
    assert.equal(await setup.count(), 0);
    await v.close();
  }
  // JH-150: no match in the list, so they check a job they found themselves. With the keyboard only.
  const about = "\n\nAbout us\n" + "We are a friendly team in London with a garden on the roof and lunch together on Fridays. ".repeat(17);
  const softwareAd = "Software Engineer\nOakline · London, UK\n\nWhat you will do\n- Build services in Python and SQL\n- Ship React and TypeScript screens" + about;
  const nurseAd = "Staff Nurse\nCity Hospital · London\n\nWhat you need\n- Patient care and wound care on a busy ward" + about;
  for (const [width, height] of [[375, 740], [1280, 860]]) {
    const v = await visit(width, height, "", () => rows);
    const { tab } = v, box = tab.getByLabel("Paste a job link or the job text"), press = (key) => tab.keyboard.press(key);
    const focused = () => tab.evaluate(() => document.activeElement.textContent.trim() || document.activeElement.id);
    const tabTo = async (name) => { for (let i = 0; i < 15 && await focused() !== name; i++) await press("Tab"); assert.equal(await focused(), name, "not reached with Tab at " + width); };
    const ask = async (text) => { await box.fill(text); await press("Tab"); assert.equal(await focused(), "Check this job"); await press("Enter"); };
    v.state.answers = [[200, { total: 0, kind: "closest", jobs: [{ ...rows[0], reason: "The advert asks for 5 years and you have 1." }] }]];
    await tab.goto("https://jobhuntz.app/try");
    await tab.getByRole("button", { name: "Paste CV text instead" }).click();
    await tab.getByLabel("CV text").fill(CV);
    await tab.getByRole("button", { name: "Continue", exact: true }).click();
    await tab.getByRole("button", { name: "2", exact: true }).click();
    await tab.getByRole("button", { name: /I need sponsorship/ }).click();
    await tab.getByRole("heading", { name: "No match in our list today" }).waitFor();
    assert.ok((await box.boundingBox()).y < (await tab.locator(".tryList").boundingBox()).y, "the box comes before the closest jobs");
    assert.ok((await tab.getByRole("button", { name: "Check this job" }).boundingBox()).y < height, "the button is on the first screen");
    await v.shot("17-check-empty"); await v.narrow();
    // Nothing pasted, or a site we do not read: it says what to do, and what they typed stays.
    await tabTo("Check this job"); await press("Enter");
    await tab.getByRole("alert").getByText("Paste a job link or the job text first.").waitFor();
    assert.equal(await focused(), "try-job");
    assert.equal(v.state.checked, undefined, "an empty box is not sent");
    await ask("https://www.example.com/jobs/staff-nurse");
    await tab.getByRole("alert").getByText("We cannot read that site. Paste the job text instead.").waitFor();
    assert.equal(await box.inputValue(), "https://www.example.com/jobs/staff-nurse");
    assert.equal(await tab.evaluate(() => document.activeElement.id), "try-job");
    await v.shot("18-check-refused"); await v.narrow();
    v.state.offline = true;
    await ask(softwareAd);
    await tab.getByRole("alert").getByText("We could not check that job. Check your connection and try again.").waitFor();
    v.state.offline = false;
    for (const [name, text, title, line] of [
      ["19-check-stop", softwareAd.replace(about, "\n- Visa sponsorship is not available for this role" + about), "This advert rules you out", "You need a visa sponsor, and the advert says “Visa sponsorship is not available for this role”."],
      ["20-check-open", nurseAd, "We found nothing that rules you out", "We could not match it to your CV. Compare the requirements yourself before you apply."],
      ["21-check-question", softwareAd.replace(about, "\n- You must be fluent in German" + about), "Check this first", "The advert asks for German. Do you speak it?"],
      ["22-check-fits", softwareAd, "This job looks right for your CV", "The advert does not say if they sponsor visas. Ask them before you apply."],
    ]) {
      await ask(text);
      await tab.getByRole("heading", { name: title }).waitFor();
      await tab.locator(".tryJobs").getByText(line).waitFor();
      assert.ok((await tab.getByRole("status").first().textContent()).includes(line), "not read out: " + line);
      assert.ok(await tab.evaluate(() => document.activeElement.matches("main") && scrollY === 0), "the answer starts at the top");
      const fits = name.endsWith("fits");
      assert.equal(await tab.locator(".tryStamp").count(), fits ? 1 : 0);
      assert.equal(await tab.locator(".cta:not(.secondary)").innerText(), fits ? "Create a free account to apply" : "Check another job");
      assert.equal(await tab.getByRole("link", { name: /Create a free account/ }).getAttribute("href"), "/auth/signup?next=" + encodeURIComponent("/start?setup=1&from=" + (await kept(tab)).id));
      await v.shot(name); await v.narrow();
      await tabTo("Check another job"); await press("Enter");
      await box.waitFor();
      assert.deepEqual([await focused(), await box.inputValue()], ["try-job", ""]);
    }
    // Script and markup in an advert are only words on the page.
    await ask(softwareAd.replace("Software Engineer\n", "Software Engineer <img src=x onerror=window.hit=1>\n").replace(about, "\n- You must be a <script>window.hit=1</script> wizard" + about));
    await tab.getByRole("heading", { name: "Check this first" }).waitFor();
    assert.equal(await tab.evaluate(() => (window.hit ?? 0) + document.querySelectorAll(".tryJobs img, .tryJobs script").length), 0);
    await tabTo("Check another job"); await press("Enter");
    // Two presses ask once. Leaving while it waits stops it: the late answer moves nothing.
    let go; v.state.hold = new Promise((done) => { go = done; }); v.state.asked = 0;
    await ask(softwareAd); await press("Enter"); await press("Enter");
    await tab.getByRole("button", { name: "Checking…" }).waitFor();
    assert.equal(v.state.asked, 1);
    assert.equal(await box.inputValue(), softwareAd, "the text stays while it is checked");
    await tab.getByRole("button", { name: "Change my answers" }).click();
    await tab.getByRole("button", { name: "2", exact: true }).focus();
    go(); v.state.hold = undefined;
    await tab.waitForTimeout(300);
    assert.equal(await focused(), "2", "a late answer took the keyboard away");
    v.state.answers = [[200, { total: 0, kind: "closest", jobs: [] }]];
    await tab.getByRole("button", { name: "Show my jobs" }).click();
    await box.waitFor();
    // To the sign-up page and back: the box is there again, and the CV with it.
    await ask(softwareAd);
    await tab.getByRole("heading", { name: "This job looks right for your CV" }).waitFor();
    await tab.getByRole("link", { name: /Create a free account/ }).click();
    await tab.waitForURL(/signup/);
    await tab.goBack();
    await box.waitFor();
    assert.equal(await box.inputValue(), "");
    assert.deepEqual([v.state.checked.visitor.cv, v.state.checked.visitor.status, v.state.checked.job], [CV, "needs_sponsorship", softwareAd]);
    // The job they pasted stays nowhere in the browser. Their CV still comes along to an account.
    assert.ok(!/Oakline · London, UK|City Hospital/.test(await tab.evaluate(() => JSON.stringify(sessionStorage) + JSON.stringify(localStorage))), "the pasted job is kept");
    assert.equal((await kept(tab)).visitor.cv, CV);
    console.log("  " + width + "px, no match: a job from somewhere else is checked with the keyboard only");
    await v.close();
  }
  await checkTailorHistory(browser);
  console.log("PASS");
} finally { await browser.close(); }
