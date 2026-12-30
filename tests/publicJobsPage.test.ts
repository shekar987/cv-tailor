import "next/dist/server/node-environment-baseline.js";
// JH-130: the page /graduate-jobs-licensed-sponsors as a visitor and a crawler get it. All jobs are made up.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { withServerOnly } from "./support/serverOnly.mjs";
import type { PublicJob } from "../src/lib/publicJobRules.ts";

const PATH = "/graduate-jobs-licensed-sponsors";
const file = (path: string) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
let id = 0;
const job = (title: string, over: Partial<PublicJob> = {}): PublicJob => ({
  url: `https://jobs.ashbyhq.com/oakline/${++id}`, title, company: "Oakline", place: "London", posted: "2026-12-25", says: "silent", kind: "software", placement: false, ...over,
});
const jobs = [
  job("Trainee Accountant", { company: "Copperfield", kind: "business", posted: "2026-12-28" }),
  job("Graduate Software Engineer", { says: "yes", place: "London, Manchester" }),
  job("Junior Developer", { says: "no", company: "Larch" }),
  job("Junior Data Analyst", { company: "Fernhill", kind: "data", posted: "2026-12-27" }),
  job("Software Engineer Intern", { placement: true }),
  job("Data Science Placement", { placement: true, kind: "data", says: "yes", posted: null }),
  job("Associate Data Engineer", { says: "no", kind: "data", company: "Birch Labs" }),
];

let list: { jobs: PublicJob[]; checked: string | null } = { jobs, checked: "2026-12-28" };
let hurried = 0;
mock.module(new URL("../src/lib/publicJobs.ts", import.meta.url).href, { namedExports: { publicJobs: async () => list } });
mock.module("next/cache", { namedExports: { unstable_cache: (_: unknown, __: unknown, { revalidate }: { revalidate: number }) => async () => { hurried = revalidate; } } });
const { default: Page, metadata, revalidate } = await withServerOnly(() => import(`../src/app${PATH}/page.tsx`));
const { sections, inTurn } = await import(`../src/app${PATH}/JobList.tsx`);

const desktop = (html:string) => html.replace(/<span class="sjBrief">[^<]*<\/span>/g,"");
const words = (html: string) => desktop(html).replace(/<span class="srOnly">[\s\S]*?<\/span>|<p class="srOnly"[\s\S]*?<\/p>/g, " ").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").replace(/ \./g, ".").trim();
async function page(next = { jobs, checked: "2026-12-28" as string | null }) {
  list = next;
  const html = renderToStaticMarkup(await Page());
  return { html, text: words(html) };
}

test("the top says what this is in under 40 words, with one main button that goes to /try", async () => {
  const { html, text } = await page();
  assert.match(text, /UK graduate and junior jobs at licensed sponsors 3 graduate and junior jobs and 2 internships, checked 28 Dec\. 2 adverts say they can sponsor a visa\. The others do not say\./);
  assert.match(text, /A licence does not promise a visa\. Ask the employer\./);
  const phone = html.slice(0, html.indexOf('<p class="sjTitle"')).replace(/<span class="sjLong">(?:<strong>.*?<\/span>)?[^<]*<\/span><\/h2>/g, "</h2>");
  const top = words(phone.replace(/<span class="sjLong">[^<]*<\/span>/g, "").replaceAll('class="sjBrief"', 'class="shown"'));
  assert.ok(top.split(" ").length < 40, `${top.split(" ").length} words: ${top}`);
  assert.equal(html.match(/jh-btn--primary/g)?.length, 1);
  assert.match(html, /<a [^>]*class="jh-btn jh-btn--primary[^"]*"[^>]*href="\/try"[^>]*>See which jobs fit my CV<\/a>/);
  assert.equal(html.match(/<h1/g)?.length, 1);
});

test("the groups come in order: can sponsor, does not say, internships, and a closed list of the ones that will not", async () => {
  const { html, text } = await page();
  assert.deepEqual([...desktop(html).matchAll(/<h2>(.*?)<\/h2>/g)].map(([, heading]) => heading.replace(/<[^>]+>/g, "")), [
    "The advert says it can sponsor", "The advert does not say if it can sponsor",
    "Internships and placements: The advert says it can sponsor", "Internships and placements: The advert does not say if it can sponsor",
  ]);
  assert.match(html, /<details(?! open)[^>]*><summary>2 more jobs not open to people who need a visa<\/summary>/);
  const closed = html.slice(html.lastIndexOf("<details"));
  assert.match(closed, /Junior Developer/);
  assert.ok(html.indexOf("Junior Developer") > html.indexOf("<details"));
  // Every job stands under what its own advert says, and the newest is first.
  assert.match(text, /The advert says it can sponsor Graduate Software Engineer .*The advert does not say if it can sponsor Trainee Accountant .*Junior Data Analyst .*The advert says it can sponsor Data Science Placement .*The advert does not say if it can sponsor Software Engineer Intern/);
});

test("the number at the top and the \"more\" in the closed list add up to the jobs on the page", async () => {
  const { html, text } = await page();
  const counts = /(\d+) graduate and junior jobs and (\d+) internships, checked/.exec(text)!;
  const top = Number(counts[1])+Number(counts[2]), more = Number(/(\d+) more jobs not open to people/.exec(text)?.[1]);
  assert.equal(top + more, jobs.length);
  assert.equal(html.match(/class="sjRow"/g)?.length, jobs.length);
  // A screen reader hears the same number after a tab is chosen.
  assert.match(html, /role="status">5 jobs shown</);
});

test("each job is one row: title, employer, place, age and a link to the employer's own advert", async () => {
  const { html, text } = await page();
  assert.match(text, /Graduate Software Engineer Oakline · London, Manchester Posted 3 days ago See the job/);
  assert.match(text, /Trainee Accountant Copperfield · London Posted today See the job/);
  assert.match(text, /Junior Data Analyst Fernhill · London Posted 1 day ago See the job/);
  const links = [...html.matchAll(/<a [^>]*href="https:[^>]*>/g)].map(([tag]) => tag);
  assert.equal(links.length, jobs.length);
  for (const link of links) assert.match(link, /target="_blank" rel="noopener nofollow"/);
  // Out of its row, "See the job" means nothing, so the link itself names the job.
  assert.match(html, /See the job<span class="srOnly"> Trainee Accountant at Copperfield \(opens in a new tab\)<\/span>/);
  assert.doesNotMatch(text, /Posted (?:null|NaN|undefined)|Invalid/);
});

test("the tabs are links that work alone, and only kinds that have a job are offered", async () => {
  const { html } = await page();
  const nav = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"));
  assert.deepEqual([...nav.matchAll(/href="([^"]+)"([^>]*)>([^<]+)</g)].map(([, href, rest, label]) => [href, label, rest.includes('aria-current="page"')]), [
    [PATH, "All", true], [`${PATH}?kind=software`, "Software", false], [`${PATH}?kind=data`, "Data", false], [`${PATH}?kind=business`, "Business", false], [`${PATH}?kind=internships`, "Internships", false],
  ]);
  const few = await page({ jobs: jobs.filter((one) => one.kind !== "data"), checked: "2026-12-28" });
  assert.doesNotMatch(few.html, /kind=data/);
  // One kind only: nothing to choose.
  assert.doesNotMatch((await page({ jobs: [jobs[0]], checked: "2026-12-28" })).html, /<nav aria-label="Kind of job"/);
});

test("a tab shows that kind in every group and counts only what it shows", () => {
  const all = sections(jobs, "all"), data = sections(jobs, "data"), business = sections(jobs, "business");
  type Group = { placement: boolean; says: string; jobs: PublicJob[] };
  assert.deepEqual(all.groups.map((group: Group) => group.jobs.length), [1, 2, 1, 1]);
  assert.equal(all.refused.length, 2);
  assert.deepEqual(data.groups.map((group: Group) => [group.placement, group.says, group.jobs.map((one) => one.title)]), [[false, "silent", ["Junior Data Analyst"]], [true, "yes", ["Data Science Placement"]]]);
  assert.deepEqual(data.refused.map((one: PublicJob) => one.title), ["Associate Data Engineer"]);
  assert.equal(business.refused.length, 0);
});

test("one employer with many openings shows three, and the rest behind one line", async () => {
  const many = Array.from({ length: 9 }, (_, i) => job(`Graduate Associate, language ${i}`, { company: "Tidewell" }));
  const mixed = [many[0], job("Junior Tester"), ...many.slice(1), job("Junior Buyer")];
  const rows = inTurn(mixed) as { job: PublicJob; more: PublicJob[] }[];
  assert.deepEqual(rows.map((row) => [row.job.title, row.more.length]), [
    ["Graduate Associate, language 0", 0], ["Junior Tester", 0], ["Graduate Associate, language 1", 0], ["Graduate Associate, language 2", 6], ["Junior Buyer", 0],
  ]);
  assert.equal(inTurn(many.slice(0, 4)).length, 4, "four are shown: a line for one job saves nothing");
  const { text } = await page({ jobs: mixed, checked: "2026-12-28" });
  assert.match(text, /6 more jobs at Tidewell/);
  assert.match(text, /Graduate Associate, language 8/, "still on the page, for a reader and for a crawler");
});

test("without a list the page says so, offers the same button and is made again soon", async () => {
  hurried = 0;
  const { html, text } = await page({ jobs: [], checked: null });
  assert.match(text, /UK graduate and junior jobs at licensed sponsors Today's list is not ready yet\. See which jobs fit my CV/);
  assert.doesNotMatch(text, /0 jobs|checked|Employers are/);
  assert.equal(html.match(/jh-btn--primary/g)?.length, 1);
  assert.ok(hurried > 0 && hurried <= 900);
  hurried = 0;
  await page();
  assert.equal(hurried, 0, "a full list keeps its three hours");
  assert.equal(revalidate, 10800);
});

test("one job is not \"1 jobs\"", async () => {
  const { text } = await page({ jobs: [job("Junior Developer", { says: "no" })], checked: "2026-12-28" });
  assert.match(text, /0 graduate and junior jobs and 0 internships, checked 28 Dec\./);
  assert.match(text, /1 job not open to people who need a visa/);
});

test("plain words: no percentages, no promises, no urgency, no long dashes, and the licence of the register", async () => {
  for (const { text } of [await page(), await page({ jobs: [], checked: null })]) {
    assert.doesNotMatch(text, /%|per cent|\bbest\b|guarantee|hurry|don't miss|limited|\u2014|\p{Extended_Pictographic}/iu);
    assert.match(text, /Contains public sector information licensed under the Open Government Licence v3\.0\./);
  }
  assert.equal(metadata.title, "UK graduate and junior jobs at licensed sponsors");
  assert.equal(metadata.alternates.canonical, PATH);
  // A shared link leads to this list, with its own words and the site's picture.
  assert.equal(metadata.openGraph.url, PATH);
  for (const card of [metadata.openGraph, metadata.twitter]) assert.deepEqual([card.title, card.images], [metadata.title, "/opengraph-image"]);
  assert.doesNotMatch(JSON.stringify(metadata), /%|\bbest\b|guarantee|\d/i);
});

test("the page is the same for everybody: it reads no visitor, no address and no cookie", () => {
  const source = ["page.tsx", "[kind]/page.tsx", "SponsorList.tsx", "JobList.tsx", "layout.tsx"].map((name) => file(`app${PATH}/${name}`)).join("\n");
  assert.doesNotMatch(source, /cookies\(|headers\(|searchParams|useSearchParams|supabase|localStorage|sessionStorage|fetch\(|sendBeacon/);
  assert.match(source, /export const revalidate = 10800;/);
  assert.doesNotMatch(source, /application\/ld\+json|JobPosting/);
});

test("anyone and any crawler can open it, and the home page and the legal pages lead to it", async () => {
  const { default: sitemap } = await import("../src/app/sitemap.ts");
  const { default: robots } = await import("../src/app/robots.ts");
  assert.deepEqual(sitemap().find((entry) => entry.url === "https://www.jobhuntz.app" + PATH), { url: "https://www.jobhuntz.app" + PATH, changeFrequency: "daily", priority: 0.8 });
  const rules = robots().rules as { allow: string[]; disallow: string[] };
  assert.ok(rules.allow.includes(PATH));
  assert.ok(!rules.disallow.some((path) => PATH.startsWith(path)));
  assert.doesNotMatch(file("lib/supabase/proxy.ts"), /graduate-jobs/);
  const link = `<Link href="${PATH}">Jobs at licensed sponsors</Link>`;
  const home = file("app/(home)/page.tsx");
  assert.ok(home.slice(home.indexOf("<footer")).includes(link));
  assert.ok(file("app/LegalShell.tsx").includes(link));
});

test("one job, one internship, none and one explicit yes have honest wording",async()=>{
  const read = async (jobs:PublicJob[]) => (await page({jobs, checked:"2026-12-30"})).text;
  assert.match(await read([job("Junior buyer")]), /1 graduate or junior job and 0 internships, checked 30 Dec\. The advert does not say if it can sponsor a visa\./);
  assert.match(await read([job("Intern",{placement:true,says:"yes"})]), /0 graduate and junior jobs and 1 internship, checked 30 Dec\. 1 advert says it can sponsor a visa\./);
  const mixed = await read([jobs[1],jobs[2],jobs[4]]);
  assert.match(mixed,/1 graduate or junior job and 1 internship, checked 30 Dec\. 1 advert says it can sponsor a visa\. The other does not say\./);
  const many = await read([...Array.from({length:32},()=>job("Junior buyer")),jobs[1],...Array.from({length:28},()=>job("Intern",{placement:true})),jobs[2]]);
  assert.match(many,/33 graduate and junior jobs and 28 internships, checked 30 Dec\. 1 advert says it can sponsor a visa\. The others do not say\./);
});

test("internships tab and the kinds agree with the summary, including without scripts",async()=>{
  const flat = (tab:string) => sections(jobs, tab).groups.flatMap((g:{jobs:PublicJob[]})=>g.jobs) as PublicJob[];
  assert.deepEqual(flat("internships"),flat("all").filter(j=>j.placement));
  assert.equal(flat("internships").length,2);
  assert.equal(flat("all").filter(j=>!j.placement).length,3);
  assert.equal(flat("all").filter(j=>j.says==="yes").length,2);
  for(const kind of ["data","software","business"]) assert.deepEqual(flat(kind),flat("all").filter(j=>j.kind===kind));
  list={jobs,checked:"2026-12-28"};
  const {default:Tab}=await withServerOnly(()=>import(`../src/app${PATH}/[kind]/page.tsx`));
  const html=renderToStaticMarkup(await Tab({params:Promise.resolve({kind:"internships"})}));
  assert.match(html,/aria-current="page"[^>]*>Internships/);
  assert.equal(html.match(/class="sjRow"/g)?.length,2);
  assert.doesNotMatch(html,/Graduate Software Engineer|Trainee Accountant/);
});

test("an older advert stays and warns only beyond day 60",async()=>{
  const {text}=await page({jobs:[job("Junior chef",{posted:"2026-10-16"}),job("Junior driver",{posted:"2026-10-31"})],checked:"2026-12-30"});
  assert.match(text,/Posted 75 days ago, check that it is still open/);
  assert.match(text,/Posted 60 days ago See the job/);
});

test("a bookmarked internships link with no internships never shows ordinary jobs",async()=>{
  list = {jobs:[jobs[0]], checked:"2026-12-28"};
  const {default:Tab}=await withServerOnly(()=>import(`../src/app${PATH}/[kind]/page.tsx`));
  const html=renderToStaticMarkup(await Tab({params:Promise.resolve({kind:"internships"})}));
  assert.doesNotMatch(html,/class="sjRow"/);
  assert.match(html,/No internships on this list/);
  assert.match(html,/href="\/graduate-jobs-licensed-sponsors"/);
});

test("Next rewrites each public query to its static HTML without redirecting", async()=>{
  const { unstable_getResponseFromNextConfig, getRewrittenUrl } = await import("next/experimental/testing/server.js");
  const { default: nextConfig } = await import("../next.config.ts");
  for(const kind of ["internships","software","business","data"]) {
    const result=await unstable_getResponseFromNextConfig({url:"https://www.jobhuntz.app"+PATH+"?kind="+kind,nextConfig});
    assert.equal(new URL(getRewrittenUrl(result)!).pathname, PATH+"/"+kind);
  }
});
