// Run after npm run build:ext. Exercise both built scripts with an offline Chrome bridge.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const browser = await chromium.launch({ executablePath: process.argv[2] });
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  await page.route("**/*", route => route.fulfill({ contentType: "text/html", body: `
    <form>
      <label>Website<input type="text"></label>
      <label>What is your gender?<select><option value="">Choose</option></select></label>
      <label>Where did you hear about us?<select><option value="">Choose</option></select></label>
      <label>Why us?<textarea></textarea></label>
      <button type="submit">Submit application</button>
    </form>` }));
  await page.goto("https://boards.greenhouse.io/fictional/jobs/42");
  await page.evaluate(() => {
    const origin = "https://jobhuntz.app";
    const stored = { jh_credential: { origin, userId:"viewer", deviceId:"fixture", token:"fictional",
      expiresAt: Date.now() + 7200000 }, "tab:job":1 };
    const storage = {
      get: async () => stored,
      set: async data => Object.assign(stored, data),
      remove: async key => delete stored[key],
      setAccessLevel: async () => {},
    };
    let external, content, result, changeForm;
    Object.assign(window.chrome, {
      runtime: {
        id:"fixture", onStartup:{addListener(){}},
        onMessageExternal:{addListener(fn){external = fn;}},
        onMessage:{addListener(fn){content = fn;}},
      },
      permissions:{contains:async () => true}, storage:{local:storage,session:storage},
      scripting:{executeScript:async ({func}) => func ? [{frameId:0,result:func()}] : []},
      tabs:{
        get:async () => ({id:1,url:location.href,status:"complete"}),
        sendMessage:(_,msg) => new Promise(resolve => content(msg,{id:"fixture"},resolve)),
      },
    });
    window.fetch = async (_,init) => {
      const body = JSON.parse(init.body);
      if (body.action === "file") return new Response("%PDF-1.7\nfixture\n%%EOF",{headers:{"Content-Type":"application/pdf"}});
      if (body.action === "active" && changeForm) {
        document.forms[0].insertAdjacentHTML("beforeend", '<label id="late">Reference<input required></label>');
      }
      if (body.action === "report") result = body.result;
      return Response.json({ok:true,url:location.href});
    };
    let clicks = 0;
    document.querySelector("button").onclick = () => clicks++;
    document.forms[0].onsubmit = event => {
      event.preventDefault();
      document.body.innerHTML = "<h1>Thank you for applying!</h1>";
    };
    window.resume = async ({enabled, value, required, late, seenChoices}) => {
      document.querySelector("#late")?.remove();
      changeForm = late;
      stored.jh_submit_real = enabled;
      const box = document.querySelector("textarea");
      box.value = "";
      box.required = required;
      const job = {jobId:"job",jobUrl:location.href,userId:"viewer",resume:true,cvName:"example.pdf",
        profile:{},answers:{"i agree to receive marketing emails":"Yes","preferred role":"Engineer"},cvLines:[],seenChoices,decisions:[{question:"Why us?",value}]};
      const reply = await new Promise(resolve => external({type:"JH_APPLY",job},
        {origin,frameId:0,url:origin+"/agent"},resolve));
      if (!reply.ok) throw Error(reply.error);
      if (seenChoices && !enabled) return {status:result.status, review:result.review, clicks};
      return {status:result.status, clicks, text:box.value};
    };
  });
  for (const name of ["content-board","background"]) {
    const code = readFileSync(`extension/dist/${name}.js`, "utf8");
    await page.addScriptTag({content:`(() => { ${code}\n})();`});
  }
  const run = (enabled, value, required = false, late = false, seenChoices) =>
    page.evaluate(options => window.resume(options), {enabled,value,required,late,seenChoices});
  const text = "I enjoy making accessible tools.";
  assert.deepEqual(await run(false,text), {status:"filled_dry_run",clicks:0,text});
  assert.deepEqual(await run(true,null,true), {status:"needs_you",clicks:0,text:""});
  assert.deepEqual(await run(false,null), {status:"filled_dry_run",clicks:0,text:""});
  assert.deepEqual(await run(true,text,false,true), {status:"needs_you",clicks:0,text});
  const marketing = "I agree to receive marketing emails";
  const privacy = "I accept the privacy policy";
  const review = seenChoices => page.evaluate(options => window.resume(options), {enabled:false,value:text,seenChoices});
  await page.evaluate(label => document.forms[0].insertAdjacentHTML("beforeend",
    `<label><input type="checkbox" id="marketing"><span>${label}</span></label>`), marketing);
  const first = await review([]);
  assert.equal(first.status, "needs_you");
  assert.deepEqual(first.review.optionalChoices, [marketing]);
  const { seenChoicesFor } = await import("../extension/src/lib/formReview.ts");
  assert.equal(seenChoicesFor(first.review, ["Never shown"]), null);
  const seen = seenChoicesFor(first.review, [marketing]);
  assert.equal((await review(seen)).status, "filled_dry_run");
  assert.equal(await page.locator("#marketing").isChecked(), false);
  await page.evaluate(label => document.forms[0].insertAdjacentHTML("beforeend",
    `<label><input type="checkbox" id="privacy" required>${label}</label>`), privacy);
  const both = await review([]);
  assert.deepEqual(both.review.choices, [marketing,privacy]);
  assert.equal(seenChoicesFor(both.review, [privacy]), null);
  for (let i = 0; i < 2; i++) {
    const again = await review(seen);
    assert.equal(again.status, "needs_you");
    assert.deepEqual(again.review.choices, [privacy]);
  }
  assert.equal(await page.locator("#privacy").isChecked(), false);
  await page.locator("#privacy").check();
  await page.evaluate(() => {
    document.querySelector("#marketing + span").textContent = "I agree to receive product updates";
    document.forms[0].insertAdjacentHTML("beforeend",
      '<label>Preferred role<select><option value="">Choose</option><option>Engineer</option></select></label>');
  });
  const added = await review(seen);
  assert.deepEqual(added.review.optionalChoices, ["I agree to receive product updates","Preferred role"]);
  const acknowledged = [...seen,...added.review.optionalChoices];
  assert.equal((await review(acknowledged)).status, "filled_dry_run");
  assert.equal(await page.locator("#marketing").isChecked(), false);
  assert.equal(await page.locator("select").last().inputValue(), "");
  console.log("Passed: exact optional labels, renamed and new choices, required privacy, rejected unseen labels");
  assert.deepEqual(await run(true,text,false,false,acknowledged), {status:"submitted",clicks:1,text});
  console.log("Passed: off, required and optional skips, late required field, on after answering (one fixture click)");
} finally {
  await browser.close();
}
