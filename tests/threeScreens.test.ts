import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import JobFields from "../src/app/app/JobFields.tsx";
import type { TailorView } from "../src/app/app/useTailor";
const view = { usage: { claudeLimit: 3, claudeUsed: 1, dailyLimit: 3, dailyUsed: 0 }, changeJobDescription: () => {}, jobDescription: "", masterCvText: "Alex" } as unknown as TailorView;

test("Which job has one input, one action and the free balance", () => {
  const html = renderToStaticMarkup(createElement(JobFields, { view }));
  assert.match(html, /Which job\?/);
  assert.match(html, /Make my CV/);
  assert.match(html, /2 free CVs left/);
  assert.equal(html.match(/<(?:input|textarea)\b/g)?.length, 1);
  assert.equal(html.match(/<button/g)?.length, 1);
  assert.doesNotMatch(html, /pre-check|provider|application forms|research|keyword|game/i);
});

import Checking, { jobVerdict } from "../src/app/app/Checking.tsx";
const checked = { ...view, gateVerdicts: [], gateRead: "apply", jobDescription:"Python role", gateExtras: { companyHits:{jd:"Python role", hits:[]}, evidence: { items: ["Python","SQL","React","AWS","Java"].map((term,i)=>({term, evidence:i ? null : "Used Python."})) } } } as unknown as TailorView;
const checking = (v: TailorView) => renderToStaticMarkup(createElement(Checking, { receipt:jobVerdict(v), choose:()=>{}, proceed:()=>{} }));
test("check prints three requirements, evidence, and choices only for Skip", () => {
  const html = checking(checked);
  assert.match(html, /Checking the job/);
  assert.match(html, /Apply/);
  assert.match(html, /Used Python/);
  assert.match(html, /Not in your CV yet/);
  assert.match(html, /React/);
  assert.doesNotMatch(html, /AWS/);
  assert.doesNotMatch(html, /Java|Make it anyway|Download|score|game/i);
  assert.match(checking({...checked, gateRead:"long_shot"}), /Stretch/);
  const skip = checking({...checked, gateRead:"skip"});
  assert.match(skip, /Choose another job/);
  assert.match(skip, /Make it anyway/);
});

test("the existing sponsorship reason takes priority over other failures", () => {
  const reason = "This role won't sponsor a visa and your profile says you need sponsorship.";
  const gates = ["location","sponsorship"].map(category=>({gate:{category}, verdict:"hard",reason:category==="location"?"Location mismatch.":reason}));
  assert.equal(jobVerdict({...checked, gateRead:"skip", gateVerdicts:gates as TailorView["gateVerdicts"]})?.reason,reason);
});

import DownloadButton from "../src/app/DownloadButton.tsx";
import { tailorSource } from "./support/tailorSource.ts";
test("ready screen leads with a PDF download and a quiet Word choice", () => {
  const page = tailorSource();
  assert.match(page,/Your CV is ready/);
  assert.match(page,/CV and cover letter ready/);
  assert.match(page,/More for this job/);
  const html = renderToStaticMarkup(createElement(DownloadButton,{label:"Download CV",primary:true,compact:true,onPdf(){},onWord(){}}));
  assert.match(html,/>Download CV</);
  assert.match(html,/>Word</);
});

test("More contains each tool, while decisions stay above the preview", () => {
  const source = tailorSource();
  const more = source.slice(source.indexOf("More for this job"));
  for (const tool of ["Cover letter", "Form answers","Checks","What the job asks for","Company research","Cold email","Interview practice"]) {
    assert.ok(more.includes(tool), tool);
  }
  assert.ok(source.indexOf("data-fact-guard") < source.indexOf("<CvPreview\n"));
  assert.match(source,/data-honesty-warning/);
});

test("the game and recruiter visibility are nested under More", () => {
  const source = tailorSource();
  for (const marker of ["<TailorProgressCard", "Your recruiter search visibility"]) {
    const before = source.slice(0,source.indexOf(marker));
    assert.ok(before.lastIndexOf('className="tailor-more"') > before.lastIndexOf('<Checking '));
    const tags = before.match(/<\/?details\b/g) ?? [];
    assert.ok(tags.reduce((depth, tag) => depth + (tag === "<details" ? 1 : -1), 0) > 0);
  }
});

test("history keeps the editable document mounted and does not submit again", () => {
  const flow = readFileSync(new URL("../src/app/app/TailorFlow.tsx",import.meta.url),"utf8");
  const nav = readFileSync(new URL("../src/app/app/useScreens.ts",import.meta.url),"utf8");
  assert.match(nav,/popstate/);
  assert.match(nav,/prefers-reduced-motion/);
  assert.match(nav,/startViewTransition/);
  assert.match(flow,/hidden=\{flow.screen !== "ready"\}/);
  assert.doesNotMatch(flow,/key=\{flow.screen\}/);
});
import { readFileSync } from "node:fs";

test("a missing CV offers a single setup link; a missing score does not compete with Download", () => {
  const html = renderToStaticMarkup(createElement(JobFields, {view:{...view,masterCvText:""}}));
  assert.match(html,/href="\/start\?setup=1"/);
  assert.equal(html.match(/<a /g)?.length,1);
  assert.doesNotMatch(readFileSync(new URL("../src/app/app/RunWarnings.tsx",import.meta.url),"utf8"),/partialIssues.join/);
});

import { checkOutcome, unchecked, autoContinue } from "../src/app/app/Checking.tsx";

test("technical failures continue to CV without a stamp", () => {
  for (const status of [0, 503, 200]) assert.equal(checkOutcome(status, {}), "continue");
  assert.equal(autoContinue(unchecked), true);
  const html = renderToStaticMarkup(createElement(Checking,{receipt:unchecked,choose(){},proceed(){}}));
  assert.match(html,/Making your CV anyway/);
  assert.doesNotMatch(html,/data-stamp|Apply|Stretch|Skip/);
});
test("limits and invalid inputs stop", () => {
  for (const status of [400,401,413,429]) assert.equal(checkOutcome(status, {}), "stop");
  assert.equal(checkOutcome(503,{errorType:"provider_limit"}),"stop");
  assert.equal(autoContinue(jobVerdict({...checked,gateRead:"skip"})),false);
});
test("receipt uses CV evidence and belongs only to the checked text", () => {
  assert.equal(jobVerdict(checked)?.reason,"Your CV shows Python.");
  assert.equal(jobVerdict({...checked,jobDescription:"Another role"}),null);
  assert.equal(jobVerdict({...checked,gateExtras:null}),null);
});
import { localSkip } from "../src/app/app/Checking.tsx";
test("bad evidence never passes and a local Skip still asks", () => {
  const data = {result:{role_title:"Developer"},knockouts:{read:{read:"apply"}, verdicts:[]}};
  assert.equal(checkOutcome(200,data),"review");
  assert.equal(checkOutcome(200,{...data,evidence:{items:[null]}}),"continue");
  assert.equal(autoContinue(localSkip),false);
});

test("one open review counts individual items, unchecked letters and unverified lines", async () => {
  const {default: DownloadChecks} = await import("../src/app/app/DownloadChecks.tsx");
  const render = (items:string[], lines:string[], letter:boolean) => renderToStaticMarkup(createElement(
    DownloadChecks, {groups:[{items}],lines,letter}, "Keep or remove"));
  assert.equal(render([],[],false),"");
  assert.match(render([],["One"],false),/Check 1 thing before you download/);
  const html = render(["A","B"],["C"],false);
  assert.equal(html.match(/<details/g)?.length,1);
  assert.match(html,/<details[^>]*open/);
  assert.match(html,/Check 3 things before you download/);
  assert.match(html,/Keep or remove/);
  assert.match(render(["A"],[],true),/Check 2 things before you download/);
});

test("the compact toolbar links straight to the existing letter even on hold", () => {
  const html = renderToStaticMarkup(createElement(DownloadButton,{primary:true,compact:true,disabled:true,onPdf(){},onWord(){}}));
  assert.match(html,/>Word<.*href="#cover-letter".*>Cover letter</);
  assert.match(tailorSource(),/id="cover-letter"/);
});

test("register information appears only with the verdict and cannot change Apply or Skip", () => {
  const sponsorNote = "On the UK sponsor register (checked 23 December 2026)";
  assert.doesNotMatch(checking(checked), /sponsor register|Open Government Licence/);
  for (const gateRead of ["apply", "skip"] as const) {
    const input = {...checked, gateRead, gateExtras: {...checked.gateExtras!, sponsorNote}};
    assert.equal(jobVerdict(input)?.stamp, gateRead === "apply" ? "Apply" : "Skip");
    assert.ok(checking(input).includes(sponsorNote));
    assert.match(checking(input), /Contains public sector information licensed under the Open Government Licence v3.0\./);
  }
});

test("Tailor sends the same saved wording preferences it just loaded with the CV", () => {
  const source = readFileSync(new URL("../src/app/app/useTailor.tsx",import.meta.url),"utf8");
  const read = source.slice(source.indexOf("async function latestInputs"),source.indexOf("async function handlePreCheck"));
  assert.match(read,/const preferences = normalizePreferences\(settings.preferences\)/);
  assert.match(read,/setPreferences\(preferences\)/);
  assert.match(read,/return \{[^}]*preferences/);
  const run = source.slice(source.indexOf("async function executeTailor"),source.indexOf("async function applySmartMatch"));
  assert.match(run,/const \{[^}]*preferences[^}]*\} = latest;/);
  assert.match(run,/JSON.stringify\(\{[^]*\n\s*preferences,/);
});

test("both screens put real proof first, cap at three and use the verdict heading", async () => {
  const {EvidenceCard} = await import("../src/app/app/Checking.tsx");
  const items = ["SQL","Go","Python","React","Rust"].map((term,i)=>({term,evidence:i===2?"Built a Python service.":i===4?"Tested Rust.":null}));
  for (const [gateRead,heading] of [["apply","Why you can win"],["long_shot","What you have, and what is missing"],["skip","Why we would skip this"]]) {
    const v = {...checked,gateRead,gateExtras:{...checked.gateExtras,evidence:{items},sponsorNote:"Check the legal name."}} as unknown as TailorView;
    const html = checking(v);
    const receipt = jobVerdict(v)!;
    const compact = renderToStaticMarkup(createElement(EvidenceCard,{items:receipt.items,stamp:receipt.stamp,compact:true}));
    for(const card of [html,compact]) {
      assert.ok(card.includes(heading));
      assert.equal(card.match(/<li\b/g)?.length,3);
      assert.match(card,/Built a Python service\..*Tested Rust\..*SQL.*Not in your CV yet/);
      assert.doesNotMatch(card,/React|%|add this skill/i);
    }
    assert.match(html,/Check the legal name/);
  }
});
test("ready has no evidence card without items and never repeats terms in More",async()=>{
  const {EvidenceCard} = await import("../src/app/app/Checking.tsx");
  assert.equal(renderToStaticMarkup(createElement(EvidenceCard,{compact:true,stamp:"Apply"})),"");
  const flow=readFileSync(new URL("../src/app/app/TailorFlow.tsx",import.meta.url),"utf8");
  assert.match(flow,/<Document [\s\S]*<EvidenceCard [\s\S]*More for this job/);
  assert.doesNotMatch(flow.split("More for this job")[1],/evidence\?\.items|EvidenceCard/);
});

test("CV percentages stay verbatim in both cards without a Jobhuntz match score", async () => {
  const {EvidenceCard} = await import("../src/app/app/Checking.tsx");
  const evidence = "Cut deployment time by 40%";
  for (const compact of [false,true]) {
    const html = renderToStaticMarkup(createElement(EvidenceCard,{stamp:"Apply",compact,items:[{term:"Deployment",evidence}]}));
    assert.ok(html.includes(evidence));
    assert.equal(html.match(/%/g)?.length,1);
  }
});

test("the quiet example link needs a CV, empty box, no result and a live example", async()=>{
  const {ExampleLink,exampleText} = await import("../src/app/app/JobFields.tsx");
  const example={title:"Junior Writer",company:"Oak",description:"Write guides for readers."};
  const ready={...view, workspaceReady:true};
  const render=(v:TailorView,job:typeof example|null)=>renderToStaticMarkup(createElement(ExampleLink,{view:v,example:job,choose(){}}));
  assert.match(render(ready,example),/No job in mind\? Try a real one/);
  assert.equal(render(ready,null),"");
  for(const change of [{result:{}},{masterCvText:""},{jobDescription:"A role"},{workspaceReady:false}])
    assert.equal(render({...ready,...change} as TailorView,example),"");
  assert.equal(exampleText(example),"Junior Writer\nOak\n\nWrite guides for readers.");
});

test("the evidence card prefers three different CV lines over one line repeated", async () => {
  const {EvidenceCard} = await import("../src/app/app/Checking.tsx");
  const shared = "Built a platform with Python and PostgreSQL.";
  const card = (items:{term:string;evidence:string|null}[]) =>
    renderToStaticMarkup(createElement(EvidenceCard,{stamp:"Apply",items}));
  const varied = card([{term:"Python",evidence:shared},{term:"SQL",evidence:shared},
    {term:"GitHub",evidence:"Set up a pipeline."},{term:"Docker",evidence:"Shipped ten containers."}]);
  assert.match(varied,/Python.*GitHub.*Docker/);
  assert.doesNotMatch(varied,/SQL<\/strong>/);
  assert.match(card([{term:"Go",evidence:null},{term:"Python",evidence:shared},{term:"SQL",evidence:shared}]),
    /Python.*SQL.*Go/);
});

test("ready status and free retry follow completeness, including saved results", () => {
  assert.match(tailorSource(), /letterIsComplete\(result.coverLetter\)\s*\?\s*"CV and cover letter ready"\s*:\s*result\.coverLetter\?\.trim\(\)\s*\?\s*"The cover letter needs another go\."\s*:\s*"No cover letter yet"/);
  assert.match(readFileSync("src/app/app/LetterTools.tsx","utf8"), /!letterIsComplete\(result.coverLetter\)[\s\S]*Write letter free/);
});

test("Make my CV identifies the loaded CV by its UK save date only when available", () => {
  const render = (masterCvUpdatedAt?:number) => renderToStaticMarkup(createElement(JobFields,{view:{...view, masterCvUpdatedAt}}));
  assert.match(render(Date.parse("2026-06-03T23:30:00Z")), /Make my CV.*Using your CV saved on 4 Jun 2026/);
  assert.doesNotMatch(render(), /Using your CV/);
  assert.doesNotMatch(render(NaN), /Using your CV/);
});

test("setup has no step banner underneath the job box", async()=>{
  const {default:Setup} = await import("../src/app/app/Setup.tsx");
  const welcome = {...view, showWelcome:true};
  assert.doesNotMatch(renderToStaticMarkup(createElement(Setup,{view:welcome})), /Step 3 of 3|description below|data-welcome-banner/);
});

test("the advice links to how we check in a new tab, and only once there is advice", () => {
  const link = /<a [^>]*href="\/how-we-check"[^>]*>How we check<\/a>/;
  for (const gateRead of ["apply","long_shot","skip"] as const) {
    const found = link.exec(checking({...checked, gateRead}))?.[0] ?? "";
    // A check or a run may still be going, so this page stays open.
    assert.match(found, /target="_blank"/, gateRead);
    assert.match(found, /rel="noopener noreferrer"/, gateRead);
  }
  const render = (receipt: Parameters<typeof Checking>[0]["receipt"]) => renderToStaticMarkup(createElement(Checking, { receipt, choose:()=>{}, proceed:()=>{} }));
  assert.doesNotMatch(render(null), link);
  assert.doesNotMatch(render(unchecked), link);
});

// JH-98: company research answers in words. The stored total and part scores stay in the data.
const researched = (tier: "low" | "medium" | "high") => ({
  ...view,
  companyUrl: "oak.example",
  research: {
    profile: { company_name: "Oak" },
    fitScore: {
      total: 71,
      tier,
      headline: "Oak is a fair use of your time.",
      honest_gaps: "Your CV does not show Kafka.",
      components: {
        hard_skills: { score: 83, evidence: "Your CV shows Python and SQL, which Oak lists." },
        domain: { score: 34, evidence: "Your CV has no health work." },
        scale: { score: 67, evidence: "You cut deployment time by 40%." },
        product: { score: 77, evidence: "" },
      },
    },
  },
}) as unknown as TailorView;

test("company research gives a verdict in words, what fits and what is missing, with no score or bar", async () => {
  const { default: Research } = await import("../src/app/app/Research.tsx");
  for (const [tier, words] of [["low", "Low match"], ["medium", "Potential match"], ["high", "Highly positive fit"]] as const) {
    const html = renderToStaticMarkup(createElement(Research, { view: researched(tier) }));
    assert.ok(html.includes(words), words);
    assert.doesNotMatch(html, /71|83|34|67|77|\/100|out of 100|weighs|fitBar|score/i);
    assert.doesNotMatch(html, /\p{Extended_Pictographic}/u);
    const [fits, missing] = html.slice(html.indexOf("What fits")).split("What is missing");
    assert.match(fits, /Python and SQL/);
    assert.match(fits, /by 40%/, "a figure from the user's own CV stays as written");
    assert.doesNotMatch(fits, /no health work|Kafka/);
    assert.match(missing, /does not show Kafka/);
    assert.match(missing, /no health work/);
    assert.doesNotMatch(html, /Product empathy/, "a part with no evidence has nothing to say");
  }
});

test("a tool the CV really shows stays under What fits when the hard-skills part is low", async () => {
  const { default: Research } = await import("../src/app/app/Research.tsx");
  const missing = (matched_stack: string[]) => {
    const v = researched("low");
    const fit = v.research!.fitScore!;
    fit.components!.hard_skills!.score = 40;
    fit.matched_stack = matched_stack;
    return renderToStaticMarkup(createElement(Research, { view: v })).split("What is missing")[1];
  };
  assert.doesNotMatch(missing(["Python"]), /Python and SQL/);
  assert.match(missing([]), /Python and SQL/);
});

test("the pitch box repeats the research verdict in the same words, with no number", async () => {
  const { default: Pitch } = await import("../src/app/app/Pitch.tsx");
  const html = renderToStaticMarkup(createElement(Pitch, { view: { ...researched("high"), extrasLoading: "" } as TailorView }));
  assert.match(html, /highly positive fit/i);
  assert.doesNotMatch(html, /71|\/100|scored/);
  assert.doesNotMatch(html, /\p{Extended_Pictographic}/u);
});

test("New job starts a clean run above the result and outside More", () => {
  const page = tailorSource();
  const top = page.slice(page.indexOf("Your CV is ready"), page.indexOf("More for this job"));
  assert.match(top, /onClick=\{flow.choose\}>New job<\/button>/);
});

test("fact warnings share the download check and only a line that may be right can be confirmed", async () => {
  const {default: DownloadChecks} = await import("../src/app/app/DownloadChecks.tsx");
  const render = (manual:boolean) => renderToStaticMarkup(createElement(DownloadChecks, {
    groups:[],lines:[],letter:false,facts:{held:!manual,issues:[{key:"k",line:"Distinction",source:"First Class",where:"CV" as const,manual,confirm:manual}]},confirmFact:()=>{},
  }));
  assert.match(render(true),/Distinction[^]*First Class[^]*It is correct/);
  assert.doesNotMatch(render(false),/It is correct/);
  assert.match(render(false),/Check 1 thing before you download/);
});

test("a waiting question comes before the verdict and writing has its own heading",()=>{
  const question={name:"Docker",number:1,total:2,quote:"Experience with Docker",saving:false,answer(){},skip(){}};
  const show=(more:object)=>renderToStaticMarkup(createElement(Checking,{receipt:jobVerdict(checked),choose(){},proceed(){},...more}));
  const html=show({question});
  assert.match(html.replace(/\s+/g," "),/2 quick questions.*Question 1 of 2.*THE ADVERT SAYS.*Not found in your CV.*“Experience with Docker”.*Have you used Docker\?.*Used at work.*Used in a project.*Studied it.*Not yet.*Skip, make my CV.*FITS/);
  assert.match(html,/Saying no is fine\. We only write what is true\./);
  assert.doesNotMatch(html,/Checking the job|Make it anyway/);
  assert.match(show({question:{...question,total:1}}),/1 quick question</);
  assert.match(show({busy:true}),/Writing your CV/);
});

test("an unnamed application still saves its tracker row and CV snapshot",()=>{
  const source=readFileSync("src/app/app/useTailor.tsx","utf8");
  const save=source.slice(source.indexOf("async function handleApplied"),source.indexOf("function clearPolish"));
  assert.match(save,/const employer = .*\|\| "Unknown company"/);
  assert.doesNotMatch(save,/if \(!employer\)/);
  assert.match(save,/company_name: employer/);
  assert.match(save,/tailored_cv:/);
});

test("failed answers show an alert and an absent quote has no label",()=>{
  const question={name:"Go",number:1,total:1,quote:"",saving:false,error:"Could not save this skill. Try again.",async answer(){},skip(){}};
  const html=renderToStaticMarkup(createElement(Checking,{receipt:jobVerdict(checked),choose(){},proceed(){},question}));
  assert.match(html,/role="alert">Could not save this skill/);
  assert.doesNotMatch(html,/blockquote|THE ADVERT SAYS/);
});

test("finished checks that need a decision say what to do next",()=>{
  for(const receipt of [jobVerdict({...checked,gateRead:"skip"}),{...jobVerdict(checked)!,ask:true}]) {
    const html=renderToStaticMarkup(createElement(Checking,{receipt,choose(){},proceed(){}}));
    assert.doesNotMatch(html,/Checking the job/);
    assert.match(html,/Choose another job or make your CV/);
  }
});

test("history navigation shows the finished CV or the active run",()=>{
  const heading=(busy:boolean)=>renderToStaticMarkup(createElement(Checking,{receipt:jobVerdict(checked),idle:true,busy,choose(){},proceed(){}}));
  assert.match(heading(false),/Your CV is ready/);
  assert.match(heading(true),/Writing your CV/);
  assert.match(readFileSync("src/app/app/useScreens.ts","utf8"),/busy: phase === "running" \|\| loading/);
});

import { advertAsks } from "../src/lib/advertAsks.ts";
import DownloadChecks from "../src/app/app/DownloadChecks.tsx";

test("only direct application instructions, in the advert's own words", () => {
  for (const quote of [
    "Please indicate your preferred working schedule in your cover letter.",
    "When applying, please include your online portfolio link and password in the application.",
    "Along with your resume, please share one example of something you've built",
    "Please include a portfolio that shows how you approach problems",
    "Send your CV and tell us about something you worked hard for.",
    "Please apply with a CV and cover letter demonstrating how you meet the skills above.",
    "include your salary goals with your application",
    "Share links to one or two projects.",
    "Please answer this question: Why us?",
  ]) assert.deepEqual(advertAsks("• " + quote, "", ""), [{quote, state:"yours"}]);
  for (const line of [
    "Manage a diverse portfolio of accounts", "Strong publications or GitHub profile",
    "You can share concrete examples of how AI has changed the way you work.",
    "we encourage you to apply even if you don't tick every box", "Submit your application online.",
    "Please submit your application in English.", "By submitting your application you agree to our policy",
    "To opt out of AI-assisted review of your application, click below", "Email talent@example.com and tell us what would help",
    "Send us your CV", "GitHub Actions", "Agencies, please do not send CVs.",
    "Share examples with colleagues.", "Please include a GitHub link if you like.", "Include a link to opt out.",
    "Share your portfolio of client accounts.", "Submit your CV via the link below.", "Share links with the team.",
  ]) assert.deepEqual(advertAsks(line,"",""), [],line);
});

test("questions belong to their introduction, quotes are bounded and unique", () => {
  const questions = ["Why here?", "When can you start?", "What did you build?", "What did you learn?"];
  assert.deepEqual(advertAsks("Submit your CV and tell us:\n"+questions.map(q=>"1. "+q).join("\n")+"\nWhy now?", "", ""),
    questions.map(quote=>({quote,state:"yours"})));
  assert.deepEqual(advertAsks("Why here?\nPlease answer these questions:\nWhy here?\nWhy here?\nBenefits\nOther questions?", "", "").map(a=>a.quote), ["Why here?"]);
  assert.equal(advertAsks("Share an example of "+"work ".repeat(100),"","")[0].quote.length,160);
  const start = performance.now();
  for (const c of [" ", "-", "(", "]"]) assert.deepEqual(advertAsks(c.repeat(19000),"",""),[]);
  assert.ok(performance.now() - start < 2000);
});

test("a matching link or a letter can be ready, never a password or written answer", () => {
  const cv = "GitHub: https://github.com/rae-test";
  const letter = "Dear team,\nI am applying for the role. I built a tool. I tested it.\nYours sincerely,\nRae";
  const state = (q:string, text=cv, l=letter) => advertAsks(q,text,l)[0].state;
  assert.equal(state("Please include your GitHub link."),"ready");
  assert.equal(state("Please include your GitHub link.","I use GitHub"),"yours");
  assert.equal(state("Please attach a cover letter."),"ready");
  assert.equal(state("Please attach a cover letter.",cv,""),"yours");
  assert.equal(state("Please share your portfolio link."),"yours");
  assert.equal(state("Please share your portfolio link.","Portfolio: https://rae.test"),"ready");
  assert.equal(state("Include your portfolio link and password.","Portfolio: https://rae.test"),"yours");
  assert.equal(state("Please indicate your preferred working schedule in your cover letter."),"yours");
  assert.equal(state("Include your GitHub link and a short explanation."),"yours");
});

test("advert requests sit last inside existing checks or alone, without holding downloads", () => {
  const show = (jd:string, lines:string[]=[]) => renderToStaticMarkup(createElement(DownloadChecks,
    {groups:[],lines,letter:false,advert:{jd,cv:"https://github.com/rae-test",letter:""}}));
  assert.equal(show("No instructions"),"");
  const jd="Share your GitHub link. Include your salary goals.";
  const html=show(jd);
  assert.match(html,/The advert also asks for/);
  assert.match(html,/In your CV already: GitHub link/);
  assert.equal(html.match(/>Copy</g)?.length,1);
  assert.doesNotMatch(html,/data-honesty-warning/);
  assert.match(show(jd,["Check this"]),/Check this.*The advert also asks for.*<\/details>/);
});

test("a removed link in the main CV is not proof on the finished download", async()=>{
  const {downloadEvidence} = await import("../src/lib/advertAsks.ts");
  const {readFileSync}=await import("node:fs");
  const url="https://github.com/ella-test";
  const state=(cv:string)=>advertAsks("Send your GitHub link.",cv,"")[0].state;
  assert.equal(state(downloadEvidence({summary:"Edited",projects:{0:[url]}},null)),"yours");
  assert.equal(state(downloadEvidence({experience:url},null)),"ready");
  assert.equal(state(downloadEvidence({},{github:url})),"ready");
  assert.equal(state(downloadEvidence({},{projects:[{name:"Team rota",tech:"",originalBullets:[],links:[{url,label:"GitHub",text:""}]}]})),"ready");
  assert.match(readFileSync("src/app/app/Review.tsx","utf8"),/cv:\s*view.previewCv/);
});
test("optional letters and client duties are not application requests",()=>{
  for(const line of ["Submit your CV; a cover letter is not required.","Send links to clients."])
    assert.deepEqual(advertAsks(line,"",""),[]);
});

test("Tailor shows both sentences of a missing tool choice before making the CV",async()=>{
  const {triageJd,buildTriageProfile}=await import("../src/lib/triage/jdTriage.ts");
  const shownTriage=triageJd("Core Technical Skills\nTableau or Looker",buildTriageProfile({}, "Python, AWS, React"));
  const receipt=jobVerdict({...checked,shownTriage});
  assert.equal(receipt?.stamp,"Apply","the same stamp as on Jobs");
  assert.equal(receipt?.reason,"It asks for Tableau or Looker. Your CV shows neither.");
  assert.equal(shownTriage.verdict,"apply","a stored row says the same");
});

test("only a displayed missing tool links to My CV without replacing the check",async()=>{
  const {triageJd,buildTriageProfile}=await import("../src/lib/triage/jdTriage.ts");
  const shownTriage = triageJd("Core Technical Skills\nTableau",buildTriageProfile({}, "Python, AWS, React"));
  const html = checking({...checked, shownTriage});
  const link = html.match(/<a [^>]+>Used it\? Add it<\/a>/)?.[0] ?? "";
  assert.match(link,/href="\/customize#master-cv"/);
  assert.match(link,/target="_blank"/);
  assert.match(link,/rel="noopener noreferrer"/);
  assert.doesNotMatch(checking(checked),/Used it\?/);
  assert.match(checking({...checked, shownTriage, companyBlocks:true}), /Tableau.*Used it\?/);
  const gates = [{gate:{category:"sponsorship"}, verdict:"hard",reason:"No visa sponsorship."}];
  const blocked = checking({...checked, shownTriage, gateRead:"skip", gateVerdicts:gates as TailorView["gateVerdicts"]});
  assert.match(blocked,/No visa sponsorship/);
  assert.doesNotMatch(blocked,/Used it\?/);
  assert.equal(jobVerdict({...checked,shownTriage})?.stamp,jobVerdict(checked)?.stamp);
});

test("the prep page and PDF use British spelling while the category stays behavioral",()=>{
  assert.match(readFileSync("src/app/applications/[id]/prep/page.tsx","utf8"),/behavioural, technical/);
  assert.match(readFileSync("src/lib/buildPrepPdf.ts","utf8"),/behavioral: "Behavioural"/);
});

test("only an exact interviews origin returns there, including links from earlier packs",async()=>{
  const { prepBack } = await import("../src/app/applications/[id]/prep/prepDisplay.ts");
  assert.deepEqual(prepBack("interviews"),{href:"/interviews",label:"Back to interviews"});
  for (const from of [undefined,"Interviews","interviews/","https://other.invalid",["interviews","other"]]) {
    assert.deepEqual(prepBack(from),{href:"/applications",label:"Back to applications"});
  }
  for (const file of ["BookingAction","History"]) {
    assert.match(readFileSync("src/app/interviews/"+file+".tsx","utf8"),/\/prep\?from=interviews/);
  }
});

test("prep cost waits for usage and stays visible on a failed read", async()=>{
  const { prepCost } = await import("../src/app/applications/[id]/prep/prepDisplay.ts");
  for (const again of [false,true]) {
    for (const usage of [undefined, {unlimited:true}]) assert.doesNotMatch(prepCost(usage,again),/counts as/i);
    for (const usage of [null,{unlimited:false}]) assert.match(prepCost(usage,again),/counts as 1 tailored CV/i);
    if (again) assert.match(prepCost({unlimited:true},again),/resets your ratings/);
  }
});
