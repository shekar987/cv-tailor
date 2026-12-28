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
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `import {createRoot} from 'react-dom/client';import Page from '${path}';createRoot(document.getElementById('app')).render(<Page/>);` },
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
const scripts = Object.fromEntries(await Promise.all([["start", "./src/app/start/page"], ["try", "./src/app/try/page"], ["signup", "./src/app/auth/signup/page"], ["jobs", "./src/app/jobs/Jobs"], ["agent", "./src/app/agent/page"]].map(async ([name, path]) => [name, await page(name, path)])));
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
const PLAIN = CV.replace(/MSc Computer[^\n]+/, "I am friendly and reliable.").replace(/SKILLS[\s\S]*?EXPERIENCE/, "EXPERIENCE");
const profile = { name: "Alex Green", email: "alex.green@example.test", phone: "07700 900123", location: "London",
  projects: [{ name: "Ride Share", tech: "React, Node.js", originalBullets: ["Built a ride booking web app."] }],
  education: [{ degree: "MSc Computer Science", institution: "", dates: "2025 - 2027", note: "" }], certifications: [] };
const companies = ["Oakline", "Elm Studio", "Birch Labs", "Cedar Health", "Larch", "Maple Pay"];
const rows = companies.map((company, i) => ({ title: i % 2 ? "Full Stack Engineer" : "Software Engineer", company, location: "London",
  url: `https://jobs.ashbyhq.com/example-${i}/1`, board: "ashby", stamp: "Apply", reason: `The role and ${8 - i} skills match your CV.`, sponsor: "On the UK sponsor register", age: `Posted ${i + 2} days ago` }));

const { savedChoices } = await build({ entryPoints: ["src/lib/targetRole.ts"], bundle: true, write: false, format: "esm", platform: "node" })
  .then((out) => import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].contents).toString("base64")));
const choices = (targetRoles) => savedChoices({ targetRoles });
const store = process.env.PLAYWRIGHT_BROWSERS_PATH;
const local = store && existsSync(store) && readdirSync(store).map((d) => join(store, d, "chrome-linux64/chrome")).find(existsSync);
const browser = await chromium.launch({ ...(local ? { executablePath: local } : {}), args: ["--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND"] });
const shots = process.argv[2] && resolve(process.argv[2]);
if (shots) mkdirSync(shots, { recursive: true });

async function visit(width, height, cv, matching) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  const tab = await context.newPage();
  tab.setDefaultTimeout(15000);
  const state = { clicks: 0, applied: null };
  tab.on("pageerror", (e) => { throw e; });
  // For every tab of this browser: the link in a sign-up email opens a new one.
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url()), path = url.pathname;
    const json = (data) => route.fulfill({ json: data });
    if (path === "/start") return route.fulfill({ contentType: "text/html", body: startHtml });
    if (path === "/try") return route.fulfill({ contentType: "text/html", body: startHtml.replace("/start.js", "/try.js") });
    if (path === "/auth/signup") return route.fulfill({ contentType: "text/html", body: startHtml.replace("/start.js", "/signup.js") });
    if (path === "/api/try") {
      state.tried = route.request().postDataJSON();
      const [status, answer] = state.answers?.shift() ?? [200, { total: rows.length, kind: "win", jobs: rows.slice(0, 3) }];
      return route.fulfill({ status, json: answer });
    }
    if (path === "/jobs") return route.fulfill({ contentType: "text/html", body: jobsHtml });
    if (/^\/(start|try|signup|jobs|agent)\.js$/.test(path)) return route.fulfill({ contentType: "application/javascript", body: scripts[path.slice(1, -3)] });
    if (path === "/api/parse-cv") return json({ text: cv, characters: cv.length });
    if (path === "/api/extract-profile") return json({ profile, skills: [] });
    if (path === "/api/jobs") {
      const saved = await route.request().frame().evaluate(() => JSON.parse(localStorage.db || "{}").preferences?.targetRoles ?? []);
      const found = matching(saved, url.searchParams);
      return json({ rows: found, total: found.length, roles: choices(saved), remaining: 5, oneClick: false });
    }
    if (path === "/api/agent/jobs" && route.request().method() === "GET") return json({ jobs: [], events: [] });
    if (path === "/api/agent/devices") return json({ devices: [] });
    if (path === "/api/agent/jobs") { state.applied = route.request().postDataJSON(); return json({ queuedCount: state.applied.urls.length }); }
    if (path === "/agent") return route.fulfill({ contentType: "text/html", body: agentHtml });
    return path.startsWith("/api/") ? json({}) : route.fulfill({ status: 404, body: "" });
  });
  await tab.goto("https://jobhuntz.app/start?setup=1");
  const click = async (target) => { state.clicks++; await target.click(); };
  const shot = (name) => shots && tab.screenshot({ path: join(shots, `${name}-${width}.png`) });
  const narrow = async () => assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "sideways scroll at " + width);
  // Every link in the header can be seen and pressed: a narrow page once cut half of them off.
  const header = async () => {
    const [seen, hidden] = await tab.evaluate(() => {
      const all = [...document.querySelectorAll(".appHeader a, .appHeader button")].filter((el) => el.checkVisibility());
      const name = (el) => el.textContent.trim() || el.ariaLabel;
      return [all.length, all.filter((el) => { const r = el.getBoundingClientRect(); return !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }).map(name)];
    });
    assert.ok(seen >= 2, "no header at " + width);
    assert.deepEqual(hidden, [], "cut off in the header at " + width);
  };
  return { tab, state, click, shot, narrow, header, close: () => context.close() };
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
  for (const [width, height] of [[375, 740], [1280, 860]]) {
    console.log(`${width}px`);
    const v = await visit(width, height, CV, (saved) => saved.length ? rows : []);
    await v.tab.getByRole("heading", { name: "Add your CV" }).waitFor();
    await v.shot("1-add"); await v.narrow(); await v.header();
    v.state.clicks++; // choosing the file
    await upload(v.tab);
    await v.tab.getByRole("heading", { name: "Two taps, then your jobs" }).waitFor();
    await v.tab.getByText("Software engineer", { exact: true }).waitFor();
    await v.shot("2-tap"); await v.narrow();
    await v.click(v.tab.getByRole("button", { name: "None yet" }));
    await v.click(v.tab.getByRole("button", { name: /Time-limited visa/ }));
    await v.tab.waitForURL(/\/jobs\?welcome=1/);
    await v.tab.getByRole("button", { name: "Prepare 5 applications" }).waitFor();
    assert.equal(v.state.clicks, 3);
    const saved = await v.tab.evaluate(() => JSON.parse(localStorage.db));
    assert.deepEqual(saved.preferences.targetRoles, ["Software Engineer"]);
    assert.equal(saved.eligibility.rightToWork.status, "time_limited");
    assert.equal(saved.eligibility.yearsExperience, 0);
    assert.ok(saved.profile.detailsConfirmedAt);
    await v.tab.getByText("We left out 1 thing we could not find in your CV.").waitFor();
    await v.shot("3-jobs"); await v.narrow();
    await v.click(v.tab.getByRole("button", { name: "Prepare 5 applications" }));
    await v.tab.waitForURL(/\/agent\?run=1/);
    assert.equal(v.state.applied.urls.length, 5);
    assert.equal(v.state.clicks, 4);
    await v.tab.getByRole("heading", { name: "Apply", exact: true }).waitFor();
    await v.shot("7-apply"); await v.narrow(); await v.header();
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
    // Change, think again, and nothing is lost.
    await u.click(u.tab.getByRole("button", { name: "Change" }));
    await u.click(u.tab.getByText("Data analyst", { exact: true }));
    await u.click(u.tab.getByRole("button", { name: "Cancel" }));
    await u.tab.getByText("Looking for: Marketing").waitFor();
    await u.click(u.tab.getByRole("button", { name: "Change" }));
    await u.click(u.tab.getByText("Software engineer", { exact: true }));
    // A filter typed half way does not close the choice, and a typed job needs no Add button.
    await u.tab.getByRole("searchbox", { name: "Place" }).fill("Leeds");
    await u.tab.waitForURL(/place=Leeds/);
    assert.ok(await u.tab.getByLabel("Software engineer", { exact: true }).isChecked());
    await u.tab.getByLabel("Another job title").fill("QA");
    await u.shot("6-change"); await u.narrow();
    await u.click(u.tab.getByRole("button", { name: "Show me these jobs" }));
    await u.tab.getByText("Looking for: Marketing, Software engineer, QA").waitFor();
    const kept = await u.tab.evaluate(() => JSON.parse(localStorage.db));
    assert.ok(kept.preferences.targetRoles.includes("Software Engineer") && kept.preferences.targetRoles.includes("QA"));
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
    await v.shot("8-try"); await v.narrow();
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
    await u.tab.getByRole("heading", { name: "No new job passes every check today" }).waitFor();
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
  console.log("PASS");
} finally { await browser.close(); }
