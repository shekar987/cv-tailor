// Offline only. From a CV file to a list of jobs and on to Apply with a made-up person, at
// phone and desktop width, counting every click. Real pages; the database and routes are stand-ins.
//   npm run test:start [-- screenshots folder]
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { build } from "esbuild";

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
      const session={user:{id:"alex"}};
      const channel={on:()=>channel,subscribe:()=>channel,unsubscribe(){}};
      export const createClient=()=>({channel:()=>channel,removeChannel(){},auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user:session.user}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}});
      export const getMasterCV=async()=>db().cv?{text:db().cv}:null, importFromLocalStorageIfNeeded=async()=>null, getProfile=async()=>db().profile??null;
      export const getUserSettings=async()=>({eligibility:db().eligibility??null,claims:null,preferences:db().preferences??null,readFailed:false,missingTable:false});
      export const saveMasterCV=async(text)=>{put({cv:text});return {text}}, saveProfile=async(profile)=>put({profile}), saveClaims=async()=>({ok:true});
      export const saveEligibility=async(eligibility)=>({ok:put({eligibility})}), savePreferences=async(patch)=>({ok:put({preferences:{...db().preferences,...patch}})});
    ` }));
  } }],
}).then((out) => out.outputFiles[0].text);
const scripts = Object.fromEntries(await Promise.all([["start", "./src/app/start/page"], ["jobs", "./src/app/jobs/Jobs"], ["agent", "./src/app/agent/page"]].map(async ([name, path]) => [name, await page(name, path)])));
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
  url: `https://jobs.ashbyhq.com/example-${i}/1`, board: "ashby", stamp: "Apply", reason: `The role and ${8 - i} skills match your CV.`, sponsor: "On the UK sponsor register", age: `Posted ${i + 1} days ago` }));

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
  await tab.route("**/*", async (route) => {
    const url = new URL(route.request().url()), path = url.pathname;
    const json = (data) => route.fulfill({ json: data });
    if (path === "/start") return route.fulfill({ contentType: "text/html", body: startHtml });
    if (path === "/jobs") return route.fulfill({ contentType: "text/html", body: jobsHtml });
    if (/^\/(start|jobs|agent)\.js$/.test(path)) return route.fulfill({ contentType: "application/javascript", body: scripts[path.slice(1, -3)] });
    if (path === "/api/parse-cv") return json({ text: cv, characters: cv.length });
    if (path === "/api/extract-profile") return json({ profile, skills: [] });
    if (path === "/api/jobs") {
      const saved = await tab.evaluate(() => JSON.parse(localStorage.db || "{}").preferences?.targetRoles ?? []);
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
  console.log("PASS");
} finally { await browser.close(); }
