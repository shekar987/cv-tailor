// JH-118: what someone gives before they have an account, and how it reaches the account.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { asVisitor, fetchVisitor, forgetVisitor, forgetVisitors, keepVisitor, keptVisitor, lockedCopy, lockVisitor, offerVisitor, signInLink, signUpLink, visitorId, visitorSaved, type Visitor } from "../src/lib/visitor.ts";
import { safeNextPath } from "../src/lib/safeNext.ts";
import { startDestination } from "../src/lib/startRouting.ts";
import { MAX_CV_CHARS } from "../src/lib/limits.ts";
import StartView, { EMPTY_START_FIELDS } from "../src/app/start/StartView.tsx";
import TryJobs, { said, type Check, type Found } from "../src/app/try/TryJobs.tsx";

const visitor: Visitor = { cv: "Alex Green\nSKILLS\nPython, SQL, React", roles: ["software"], years: "0", status: "time_limited" };
const ME = "alex.green@example.test";
const store = () => {
  const held = new Map<string, string>();
  return { held, getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value), removeItem: (key: string) => void held.delete(key) };
};
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();

test("what they gave is kept for two hours under one id, with the jobs that were found", () => {
  const tab = store();
  const id = keepVisitor(visitor, undefined, undefined, tab, 1_000);
  assert.match(id, /^[a-z0-9]{32}$/);
  assert.deepEqual(keptVisitor(undefined, tab, 1_000 + 7_199_000), { id, visitor });
  // Changed answers and found jobs stay under the id that the sign-up link has already.
  const jobs = { total: 0, kind: "closest" as const, jobs: [] };
  assert.equal(keepVisitor({ ...visitor, years: "2" }, jobs, id, tab, 1_000), id);
  assert.deepEqual(keptVisitor(id, tab, 1_000), { id, visitor: { ...visitor, years: "2" }, found: jobs });
  assert.equal(keptVisitor("another0another0another0another0", tab, 1_000), null, "a link gets only what is its own");
  assert.equal(tab.held.size, 1);
  assert.equal(keptVisitor(id, tab, 1_000 + 7_200_000), null);
  assert.equal(tab.held.size, 0);
  keepVisitor(visitor, undefined, id, tab, 1_000);
  forgetVisitor(tab);
  assert.equal(keptVisitor(undefined, tab, 1_000), null);
});

test("only a whole and plausible answer is believed, wherever it comes from", () => {
  assert.deepEqual(asVisitor({ ...visitor, extra: 1 }), visitor);
  assert.deepEqual(asVisitor({ ...visitor, roles: ["own:Florist"] })?.roles, ["own:Florist"]);
  for (const wrong of [null, "cv", [], {}, { ...visitor, cv: " " }, { ...visitor, cv: "x".repeat(MAX_CV_CHARS + 1) }, { ...visitor, roles: [] },
    { ...visitor, roles: ["software", "ai", "product", "cloud"] }, { ...visitor, roles: [5] }, { ...visitor, roles: ["no such job"] }, { ...visitor, roles: ["own:" + "x".repeat(100)] },
    { ...visitor, years: "12" }, { ...visitor, years: 0 }, { ...visitor, status: "unknown" }, { ...visitor, status: undefined }]) {
    assert.equal(asVisitor(wrong), null, JSON.stringify(wrong)?.slice(0, 80));
  }
  const tab = store();
  for (const wrong of ["{broken", "{}", "null", JSON.stringify({ at: Date.now(), id: "short", visitor }), JSON.stringify({ at: Date.now() + 9e6, id: "a".repeat(32), visitor })]) {
    tab.setItem("jh.visitor", wrong);
    assert.equal(keptVisitor(undefined, tab), null, wrong.slice(0, 40));
  }
  const blocked = { getItem() { throw Error("blocked"); }, setItem() { throw Error("blocked"); }, removeItem() { throw Error("blocked"); } };
  assert.doesNotThrow(() => { keepVisitor(visitor, undefined, undefined, blocked); forgetVisitor(blocked); });
  assert.equal(keptVisitor(undefined, blocked), null);
});

// One channel between the tabs of one browser: what one says, all the others hear.
function browser(count: number) {
  type End = { onmessage: ((event: MessageEvent) => void) | null; closed: boolean; postMessage: (data: unknown) => void; close: () => void };
  const ends = Array.from({ length: count }, (): End => ({ onmessage: null, closed: false, postMessage: () => {}, close() { this.closed = true; } }));
  for (const end of ends) end.postMessage = (data) => queueMicrotask(() => { for (const other of ends) if (other !== end && !other.closed) other.onmessage?.({ data } as MessageEvent); });
  return ends;
}

test("the tab opened by the email link gets the CV from the tab that waits, and keeps it for a reload", async () => {
  const first = store(), second = store();
  const id = keepVisitor(visitor, undefined, undefined, first);
  const [waiting, opened, last] = browser(3);
  const stop = offerVisitor(waiting, first);
  assert.deepEqual(await fetchVisitor(id, ME, opened, second, 50), visitor);
  assert.equal(opened.closed, true);
  assert.deepEqual(keptVisitor(id, second)?.visitor, visitor);
  // Saved to the account: neither tab has a copy any more.
  visitorSaved(id, last, second);
  await new Promise((later) => setTimeout(later, 5));
  assert.equal(keptVisitor(id, first), null);
  assert.equal(keptVisitor(id, second), null);
  stop();
  assert.equal(waiting.closed, true);
  // Nobody answers, or the answer makes no sense: they add the CV again, as before.
  assert.equal(await fetchVisitor(id, ME, browser(1)[0], store(), 5), null);
  assert.equal(await fetchVisitor(id, ME, null, store()), null);
  const [strange, asking] = browser(2);
  strange.onmessage = () => { strange.postMessage({ say: "here", id, visitor: { cv: "x" } }); strange.postMessage("x"); strange.postMessage(null); };
  assert.equal(await fetchVisitor(id, ME, asking, store(), 5), null);
});

test("the link in the email opens the copy this browser keeps, and nobody else can read it", async () => {
  const first = store(), box = store(), long = { ...visitor, cv: "Alex Green\nZażółć £40,000 " + "x".repeat(MAX_CV_CHARS - 40) };
  const id = keepVisitor(long, undefined, undefined, first);
  assert.equal(await lockVisitor("another0another0another0another0", ME, first, box), false, "only what this tab holds");
  assert.equal(await lockVisitor(id, ME, first, box), true);
  const kept = [...box.held.values()].join("");
  assert.ok(box.held.size === 1 && !/Alex|time_limited|xxxx/.test(kept) && !kept.includes(id), "neither the CV nor its key can be read there");
  // The first tab is asleep or closed. The link opens a new one, with no tab to ask.
  const opened = store();
  assert.deepEqual(await fetchVisitor(id, " Alex.Green@example.test", null, opened, 5, box), long);
  assert.deepEqual(keptVisitor(id, opened)?.visitor, long, "and a reload finds it");
  // The link is still in the browser's history. In somebody else's account it opens nothing.
  assert.equal(await fetchVisitor(id, "ben@example.test", null, store(), 5, box), null);
  assert.equal(await fetchVisitor(id, "", null, store(), 5, box), null);
  // Nor when they sign in on the very page she left open, or ask it from another tab.
  assert.equal(await fetchVisitor(id, "ben@example.test", null, first, 5, box), null);
  const [left, bens, hers] = browser(3);
  offerVisitor(left, first, box);
  assert.equal(await fetchVisitor(id, "ben@example.test", bens, store(), 20, store()), null);
  assert.deepEqual(await fetchVisitor(id, ME, hers, store(), 20, store()), long);
  // Another person's link, on the same computer.
  assert.equal(await fetchVisitor(keepVisitor(visitor, undefined, undefined, store()), ME, null, store(), 5, box), null);
  // Saved, signed out or "use another CV": it goes. So does one that nobody came for.
  visitorSaved(id, null, opened, box);
  assert.equal(box.held.size, 0);
  for (const after of [() => forgetVisitor(first, box), () => assert.equal(lockedCopy(box, Date.now() + 7_200_001), null)]) {
    keepVisitor(long, undefined, id, first);
    await lockVisitor(id, ME, first, box);
    assert.ok(lockedCopy(box));
    after();
    assert.equal(box.held.size, 0);
  }
  box.setItem("jh.visitor.locked", "{broken");
  assert.equal(await fetchVisitor(id, ME, null, store(), 5, box), null);
});

test("two people on one computer never get each other's CV", async () => {
  const anna = store(), ben = store(), opened = store();
  const annas = keepVisitor(visitor, undefined, undefined, anna);
  const bens = keepVisitor({ ...visitor, cv: "Ben Example" }, undefined, undefined, ben);
  const [one, two, three, four] = browser(4);
  offerVisitor(one, anna);
  offerVisitor(two, ben);
  assert.equal((await fetchVisitor(bens, "ben@example.test", three, opened, 50))?.cv, "Ben Example");
  visitorSaved(bens, four, opened);
  await new Promise((later) => setTimeout(later, 5));
  assert.equal(keptVisitor(bens, ben), null);
  assert.deepEqual(keptVisitor(annas, anna)?.visitor, visitor, "Anna's is still there for Anna");
  // Ben closed his first tab: his link finds nothing, and never hers.
  const [hers, his] = browser(2);
  offerVisitor(hers, anna);
  assert.equal(await fetchVisitor(bens, "ben@example.test", his, store(), 20), null);
});

test("the way from the jobs to an account and back to the jobs", () => {
  const id = "a1b2c3d4".repeat(4);
  for (const link of [signUpLink(id), signInLink(id)]) {
    const next = new URL(link, "https://www.jobhuntz.app").searchParams.get("next");
    assert.equal(next, `/start?setup=1&from=${id}`);
    assert.equal(safeNextPath(next), next, "sign-in keeps the whole address");
    assert.equal(visitorId(next!.slice(next!.indexOf("?"))), id);
  }
  assert.equal(signInLink(), "/auth/login?next=%2Fjobs");
  // Anyone who signs in some other way never gets what a visitor left in this browser.
  for (const search of ["?setup=1", "?setup=1&from=", "?from=try", "?from=" + "x".repeat(41), "?from=" + encodeURIComponent("<script>aaaaaaaaaaaa")]) assert.equal(visitorId(search), null);
  assert.equal(startDestination(true, "/start", `?setup=1&from=${id}`), null);
  assert.equal(startDestination(true, "/try", ""), "/jobs");
  assert.equal(startDestination(false, "/try", ""), null);
});

test("signing out and deleting the account leave nothing of a visitor in any tab", async () => {
  const here = store(), there = store(), box = store();
  keepVisitor(visitor, undefined, undefined, there);
  const [one, two] = browser(2);
  offerVisitor(two, there, box);
  forgetVisitors(one, here, box);
  await new Promise((later) => setTimeout(later, 5));
  assert.equal(there.held.size, 0);
  for (const file of ["src/components/ui/AppHeader.tsx", "src/app/settings/page.tsx"]) {
    const source = readFileSync(new URL("../" + file, import.meta.url), "utf8");
    assert.match(source, /forgetVisitors\(\);\s+const supabase = createClient\(\);\s+await supabase\.auth\.signOut/, file);
  }
});

const view = (props: object) => text(renderToStaticMarkup(createElement(StartView, { step: 1, fields: EMPTY_START_FIELDS, rightToWork: "unknown", yearChip: null, ...props } as never)));

test("without an account nothing personal is asked, and they are told the file stays with them", () => {
  const add = view({ visitor: true });
  assert.match(add, /Add your CV See UK jobs you can win\. No account needed for that\./);
  assert.match(add, /Your file stays on this device\. Its text goes to our server once, to find jobs, and is not kept\./);
  const taps = view({ visitor: true, step: 2, roles: ["software"] });
  assert.match(taps, /Two taps, then your jobs Software engineer/);
  assert.doesNotMatch(taps, /Email|Phone|LinkedIn/);
  assert.match(view({ visitor: true, step: 2, roles: ["software"], yearChip: "0", rightToWork: "full" }), /Show my jobs/);
  // With an account the contact details still matter.
  assert.match(view({ step: 2, roles: ["software"] }), /Email/);
  assert.match(view({ carried: true, reading: true }), /Reading your CV Your CV and your answers came with you\./);
  assert.match(view({ carried: true, error: "Couldn't save your CV." }), /^Add your CV/, "when saving failed it says so, and the way on is there");
});

test("after signing up: one look at what we read, one press, and everything can still be changed", () => {
  const fields = { ...EMPTY_START_FIELDS, name: "Alex Green", email: "alex.green@example.test", phone: "07700 900123" };
  const seen = view({ carried: true, step: 2, roles: ["software"], yearChip: "0", rightToWork: "time_limited", fields, onStartAgain() {} });
  assert.match(seen, /^Is this right\? From your CV and your answers\. Check it, then see your jobs\. Alex Green alex\.green@example\.test · 07700 900123 Software engineer · no full year in this job yet · Time-limited visa/);
  assert.match(seen, /Change Show my jobs Use another CV$/);
  assert.doesNotMatch(seen, /How many full years/);
  // No email on the CV: it is asked for, with the other answers still filled in.
  const missing = renderToStaticMarkup(createElement(StartView, { step: 2, carried: true, roles: ["software"], yearChip: "1", rightToWork: "full", fields: { ...fields, email: "" } } as never));
  assert.match(text(missing), /Two taps, then your jobs/);
  assert.match(missing, /id="start-email"/);
  assert.equal(missing.match(/aria-pressed="true"/g)?.length, 2);
  // Nor is an empty name passed over: one press would have confirmed it.
  const nameless = view({ step: 2, carried: true, roles: ["software"], yearChip: "1", rightToWork: "full", fields: { ...fields, name: " " }, onStartAgain() {} });
  assert.match(nameless, /Two taps, then your jobs .*Name Email Phone/);
  assert.match(nameless, /Show my jobs Use another CV$/);
  assert.match(view({ step: 1, carried: true, reading: true }), /^Reading your CV Your CV and your answers came with you\./);
});

const job = { title: "Software Engineer", company: "Oakline", location: "London", url: "https://jobs.ashbyhq.com/oakline/1", age: "Posted 3 days ago", reason: "The role and 5 skills match your CV.", sponsor: null };
const page = (found: Found, check: Check = { state: "empty" }) => renderToStaticMarkup(createElement(TryJobs, { found, check, signUp: "/auth/signup?next=here", onRetry() {}, onChange() {}, onRestart() {}, onCheck() {}, onAnother() {} }));

test("the jobs come with their reason, and one button keeps them", () => {
  const html = page({ state: "found", kind: "win", total: 12, jobs: [job, { ...job, url: job.url + "2" }, { ...job, url: job.url + "3", sponsor: "On the UK sponsor register (checked 24 December 2026)" }] });
  const seen = text(html);
  assert.match(seen, /^12 jobs you can win Here are three\. Each one passed our checks against your CV and your answers\./);
  assert.match(seen, /FITS Software Engineer Oakline · London Posted 3 days ago The role and 5 skills match your CV\./);
  assert.match(seen, /Create a free account to apply No card\. Your CV and answers come with you\. Then we write a CV and letter for each job you choose\./);
  assert.match(seen, /Open Government Licence/);
  assert.equal(html.match(/class="cta/g)?.length, 1, "one main button");
  assert.ok(html.includes('href="/auth/signup?next=here"'));
  assert.equal(said({ state: "found", kind: "win", total: 12, jobs: [job, job] }), "12 jobs you can win");
  assert.match(text(page({ state: "found", kind: "win", total: 1, jobs: [job] })), /^1 job you can win It passed our checks/);
});

test("no match is said plainly, and the next step is a job they found themselves", () => {
  const closest = page({ state: "found", kind: "closest", total: 0, jobs: [{ ...job, reason: "The advert asks for 5 years and you have 1." }] });
  const near = text(closest);
  assert.match(near, /^No match in our list today Our list is mostly tech employers for now\. Found a job somewhere else\? Check it against your CV\. Paste a job link or the job text Check this job Free\. No account\./);
  assert.match(near, /Free\. No account\. The closest in our list Software Engineer Oakline .* The advert asks for 5 years and you have 1\./, "the closest jobs come after the box");
  assert.doesNotMatch(near, /you can win| FITS |to apply/);
  assert.match(text(page({ state: "found", kind: "later", total: 0, jobs: [job] })), /^No match in our list today .*Free\. No account\. In our list: internships and older adverts Software Engineer/);
  const none = page({ state: "found", kind: "closest", total: 0, jobs: [] });
  assert.doesNotMatch(none, /<ul|<h2/);
  for (const html of [closest, none]) {
    // One box with its label, one main button, and the account as a quiet link.
    assert.equal(html.match(/<textarea/g)?.length, 1);
    assert.match(html, /<label[^>]* for="try-job">/);
    assert.equal(html.match(/class="cta/g)?.length, 1);
    assert.match(html, /<button class="cta" type="submit"[^>]*>Check this job</);
    assert.match(html, /<a href="\/auth\/signup\?next=here">Create a free account<\/a>/);
  }
  // Someone with jobs to win sees no box.
  assert.doesNotMatch(page({ state: "found", kind: "win", total: 1, jobs: [job] }), /<textarea|Check this job/);
  assert.match(text(page({ state: "failed", message: "That is a lot of tries." })), /That did not work That is a lot of tries\. Try again Create a free account/);
  assert.equal(said({ state: "found", kind: "closest", total: 0, jobs: [] }), "No match in our list today");
});

test("the answer about one job: the reason, then another job, and the account only for one that fits", () => {
  const none: Found = { state: "found", kind: "closest", total: 0, jobs: [job] };
  const answers = {
    stop: { state: "checked", answer: "stop", title: "This advert rules you out", line: "You need a visa sponsor, and the advert says “No sponsorship”.", checks: [], job: "Staff Nurse" },
    fits: { state: "checked", answer: "fits", title: "This job looks right for your CV", line: "The role and 5 skills match your CV, and we found nothing that rules you out. Read the whole advert before you apply.", checks: ["The advert does not say if they sponsor visas. Ask them before you apply."], job: "Staff Nurse" },
    open: { state: "checked", answer: "open", title: "Check this first", line: "The role and 5 skills match your CV.", checks: ["The advert asks for German. Do you speak it?"], job: "Staff Nurse" },
  } satisfies Record<string, Check>;
  for (const [answer, check] of Object.entries(answers)) {
    const html = page(none, check), seen = text(html), fits = answer === "fits";
    assert.equal(/class="tryStamp"/.test(html), fits, answer);
    assert.ok(seen.includes(`${check.title} Staff Nurse`), answer);
    for (const line of [check.line, ...check.checks]) assert.ok(seen.includes(line), line);
    assert.equal(html.match(/class="cta"/g)?.length, 1, "one main button");
    assert.match(html, fits ? /<a class="cta"[^>]*href="\/auth\/signup\?next=here"[^>]*>Create a free account to apply</ : /<button class="cta" type="button">Check another job</);
    assert.equal(html.match(/>Check another job</g)?.length, 1);
    assert.equal(html.match(/>Create a free account/g)?.length, 1);
    assert.doesNotMatch(html, /<textarea/);
    const read = said(none, check);
    assert.ok(read.startsWith(check.title + ". "), read);
    for (const line of [check.line, ...check.checks]) assert.ok(read.includes(line), "read out: " + line);
  }
  const open = text(page(none, answers.open));
  assert.ok(open.indexOf("Do you speak it?") < open.indexOf("The role and 5 skills"), "the question comes first");
  // While it is checked the text stays in the box, and a refused link says what to do.
  assert.match(page(none, { state: "checking" }), /<textarea.*aria-disabled="true"[^>]*>Checking…</);
  assert.equal(said(none, { state: "checking" }), "Checking this job");
  const refused = page(none, { state: "empty", error: "We cannot read that site. Paste the job text instead." });
  assert.match(refused, /<textarea[^>]*aria-invalid="true"[^>]*aria-describedby="try-job-error"/);
  assert.match(refused, /<p[^>]*id="try-job-error"[^>]*role="alert"[^>]*>We cannot read that site\. Paste the job text instead\.</);
});

test("the page for visitors sends no file, and the privacy page says what is sent", () => {
  const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
  const page = read("src/app/try/page.tsx");
  assert.match(page, /<CvUpload read=\{readCvHere\}/);
  assert.doesNotMatch(page, /parse-cv|extract-profile|localStorage/);
  // The same code reads the file in a browser, where Node's Buffer does not exist.
  assert.doesNotMatch(read("src/lib/parseCv.ts").replace(/^\s*\/\/.*$/gm, ""), /\bBuffer\b|node:/);
  const privacy = text(read("src/app/privacy/page.tsx"));
  assert.match(privacy, /The file is read in your browser and is not sent to us\./);
  assert.match(privacy, /they are not stored or logged/);
  // JH-150: a job they check goes to the server too, and a link to its job site.
  assert.match(privacy, /If you check a job you found somewhere else, .*the text or link you paste goes to our server with them/);
  assert.match(privacy, /For a link we ask the job site for that advert/);
});

test("the whole logo shows on every page with the paper look", () => {
  const css = readFileSync(new URL("../src/app/design.css", import.meta.url), "utf8");
  assert.match(css, /\[data-look="verdict"\] \.wordmarkMark rect\[stroke\] \{ stroke: var\(--jh-ink\); \}/);
});

test("place is an order, with no town guessed and one pressed choice",async()=>{
  const {PlaceChoices}=await import("../src/app/PlaceChoices.tsx");
  const render=(town:string|null)=>renderToStaticMarkup(createElement(PlaceChoices,{town,order:"near",choose() {}}));
  assert.match(render("Manchester"),/Near Manchester first\./);
  assert.equal(render("Manchester").match(/aria-pressed="true"/g)?.length,1);
  assert.doesNotMatch(render(null),/Near /);
  assert.match(render(null),/aria-pressed="true"[^>]*>Anywhere in the UK/);
});
