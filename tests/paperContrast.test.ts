// JH-129: every colour of the screens, measured. A text needs 4.5:1 on what it stands on. Large text, the edge of
// a field and a mark with a meaning need 3:1. The values come from the stylesheets, so a value that changes is
// measured again and a colour that is new is measured for the first time. Both looks: paper, and the dark one that
// the profile, the to-do list and the mock interview still have.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rulesOf, split, stylesheets, type Rule } from "./support/css.ts";

type Colour = [number, number, number, number];
type Look = Record<string, string>;

const rules = stylesheets().flatMap(rulesOf).filter((rule) => !rule.selectors.every((one) => /data-look="(?:trace|board)"/.test(one)));
const names = (selector: string): Look => Object.assign({}, ...rules.filter((rule) => !rule.media && rule.selectors.includes(selector)).map((rule) => rule.set));
const dark = names(":root"), paper: Look = { ...dark, ...names('[data-look="verdict"]') };
// The menu bar of Today and Jobs is a little lighter than on the other paper pages.
const LOOKS: [string, Look][] = [["paper", paper], ["the menu bar of Today", { ...paper, ...names(".td-root .appHeader") }], ["dark", dark]];

/** A colour as numbers. Undefined: not one colour (a gradient), or a name that this look does not have. */
function read(value: string | undefined, look: Look): Colour | undefined {
  const text = value?.trim() ?? "";
  const [name, other] = /^var\(/.test(text) ? split(text.slice(4, -1), ",") : [];
  if (name) return read(look[name] ?? other, look);
  const hex = text.match(/^#(?:([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})|([0-9a-f])([0-9a-f])([0-9a-f]))$/i);
  if (hex) return [...[hex[1] ?? hex[4]! + hex[4], hex[2] ?? hex[5]! + hex[5], hex[3] ?? hex[6]! + hex[6]].map((two) => parseInt(two, 16)), 1] as Colour;
  const rgb = text.match(/^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/);
  return rgb ? [+rgb[1]!, +rgb[2]!, +rgb[3]!, +(rgb[4] ?? 1)] : undefined;
}
const over = (top: Colour, under: Colour, seen = 1): Colour => [0, 1, 2].map((i) => top[i]! * top[3] * seen + under[i]! * (1 - top[3] * seen)).concat(1) as Colour;
function light(colour: Colour): number {
  const [r, g, b] = colour.map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function ratio(a: Colour, b: Colour): number {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
}
const token = (name: string, look: Look) => read(`var(${name})`, look)!;
const PAGE = ["--bg", "--surface"], GROUNDS = [...PAGE, "--surface-2", "--surface-3"];
const TINTS = ["--amber-dim", "--success-dim", "--danger-dim"];
/** What a text can stand on: the page, a card, a panel, a menu, and a box with a tint on the page or on a card. */
const grounds = (look: Look): [string, Colour][] => [
  ...GROUNDS.map((name): [string, Colour] => [name, token(name, look)]),
  ...TINTS.flatMap((tint) => PAGE.map((name): [string, Colour] => [`${tint} on ${name}`, over(token(tint, look), token(name, look))])),
];
const NONE = /^(?:none|transparent|inherit|currentColor|unset|0)$/;
/** The weakest of them, in words, when it is under the limit. */
function weak(what: string, colour: Colour, on: [string, Colour][], limit: number): string[] {
  const [name, value] = on.map(([ground, under]): [string, number] => [ground, ratio(over(colour, under), under)]).sort((a, b) => a[1] - b[1])[0]!;
  return value < limit ? [`${what}: ${value.toFixed(2)} on ${name}, needs ${limit}`] : [];
}
/** Which looks a rule is seen in. A file of a paper page, or a name of the paper palette, is paper only. */
const looksOf = (rule: Rule) => (/\/globals\.css:/.test(rule.where) && !/--jh-/.test(JSON.stringify(rule.set)) ? LOOKS : LOOKS.slice(0, 1));

// The orange of the stamps is 3.17:1 on paper: for large text only. 24px, or 18.66px when it is bold.
const LARGE = [
  ".ad-stamp", // 20px, 900
  ".jobs-count", ".tryCount", '[data-look="verdict"] .td-h1 .jh-count', // The number in a main heading, 32px and more.
  ".td-stamp--apply", // 22px, 900. On a phone it is 16px, and --jh-stamp-text (jobs.css).
  '[data-look="verdict"] .jh-stamp--ready', // 28px, 900
];

test("the reader of colours is right about the colours we know", () => {
  assert.deepEqual([read("#fff", {}), read("#15130F", {}), read("rgba(224, 160, 77, 0.12)", {}), read("var(--a, #000)", {}), read("var(--a)", { "--a": "var(--b)", "--b": "#010203" })],
    [[255, 255, 255, 1], [21, 19, 15, 1], [224, 160, 77, 0.12], [0, 0, 0, 1], [1, 2, 3, 1]]);
  const of = (a: string, b: string) => ratio(read(a, {})!, read(b, {})!).toFixed(2);
  assert.equal(of("#000", "#fff"), "21.00");
  // The fault that this chunk began with, and its repair.
  assert.equal(of("#1A1206", "#B5320F"), "3.03");
  assert.equal(of("#F2EFE8", "#B5320F"), "5.33");
  assert.equal(over([0, 0, 0, 0.5], [255, 255, 255, 1])[0], 127.5);
});

test("a text can be read on every ground of its look", () => {
  const bad: string[] = [];
  let measured = 0;
  for (const rule of rules) {
    const own = rule.set.background ?? rule.set["background-color"];
    if (!rule.set.color || NONE.test(rule.set.color)) continue;
    for (const [name, look] of looksOf(rule)) {
      const colour = read(rule.set.color, look), what = `${rule.where} ${rule.selectors[0]} in ${name}`;
      // The mock interview gives each interviewer a colour, and a stage has its colour: an icon with its word beside it.
      if (!colour) { if (!/--(?:persona-accent|text-muted)/.test(rule.set.color)) bad.push(`${what}: ${rule.set.color} is not a colour`); continue; }
      measured++;
      // The words in a card that turns dark under the pointer: ".startChoice:hover .startChoice__label".
      const card = rule.selectors[0]!.match(/^(.*:(?:hover|active)\S*) \S/)?.[1];
      const turned = card && rules.find((other) => other.set.background && other.selectors.includes(card))?.set.background;
      const ground = read(own ?? turned, look);
      // The white CV keeps its own colours in both looks.
      if (/--doc-/.test(rule.set.color)) { bad.push(...weak(what, colour, [["the CV", token("--doc-paper", look)]], 4.5)); continue; }
      if (/^var\(--stage-/.test(rule.set.color)) continue;
      const large = rule.selectors.every((one) => LARGE.includes(one));
      // With a ground of its own it is that pair that counts.
      const on: [string, Colour][] = ground?.[3] === 1 ? [[own ?? turned!, ground]] : large ? PAGE.map((page) => [page, token(page, look)]) : grounds(look);
      bad.push(...weak(what, colour, on, large ? 3 : 4.5));
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(measured > 900, `${measured} texts measured`);
});

test("a control that changes its ground under the pointer keeps a text that can be read", () => {
  const base = (selector: string) => selector.replace(/:(?:hover|active|focus-visible|not\(:disabled\))/g, "");
  const bad: string[] = [], pairs = new Set<string>();
  for (const rule of rules) for (const selector of rule.selectors) {
    const own = rule.set.background ?? rule.set["background-color"];
    if (!own || rule.set.color || !/:(?:hover|active)/.test(selector) || /:disabled(?!\))/.test(selector)) continue;
    // Its text is the one of the control at rest.
    const rest = rules.findLast((other) => other.set.color && other.selectors.includes(base(selector)));
    if (!rest || NONE.test(rest.set.color!)) continue;
    for (const [name, look] of looksOf(rule)) {
      const colour = read(rest.set.color, look), ground = read(own, look);
      if (!colour || !ground) continue;
      pairs.add(`${rest.set.color} on ${own}`);
      bad.push(...weak(`${rule.where} ${selector} in ${name}`, colour, ground[3] === 1 ? [[own, ground]] : PAGE.map((page) => [`${own} on ${page}`, over(ground, token(page, look))]), 4.5));
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(pairs.has("var(--amber-ink) on var(--amber-bright)") && pairs.has("var(--jh-paper) on var(--jh-stamp-text)"), [...pairs].join("; "));
});

test("no text is made fainter with opacity, unless it can still be read", () => {
  // The text and the ground of each. The whole of it is drawn over the page.
  const FAINT: Record<string, [string, string, Look]> = {
    ".calDay[data-outside]": ["--text", "--surface", dark], // The days of another month, on Schedule.
    ".keyCardMuted": ["--muted", "--surface", paper], // The key that nothing uses yet, in Settings.
  };
  // Drawings, not text: the arrow of a menu, the dot before a step, the rings of the mock interview.
  const DRAWN = /^(?:\.dlCaret|\.loading li::before|\.callStage.*__(?:ring|dashed)[\w-]*)$/;
  const bad: string[] = [];
  for (const rule of rules) for (const selector of rule.selectors) {
    const seen = +(rule.set.opacity ?? 1);
    // What is off, being pressed or being dragged is not text to read.
    if (seen === 0 || seen === 1 || DRAWN.test(selector) || /:disabled|:active|\.dragging/.test(selector)) continue;
    const pair = FAINT[selector];
    if (!pair) { bad.push(`${rule.where} ${selector}: opacity ${seen}`); continue; }
    const [text, ground, look] = pair, page = token("--bg", look), card = token(ground, look);
    const under = selector === ".calDay[data-outside]" ? card : over(card, page, seen);
    bad.push(...weak(`${rule.where} ${selector}`, over(over(token(text, look), card), selector === ".calDay[data-outside]" ? card : page, seen), [[ground, under]], 4.5));
  }
  assert.deepEqual(bad, []);
});

test("the edge of a field can be seen, and so can the mark of the keyboard", () => {
  const FIELD = /(?:^|[\s(,>])(?:input|textarea|select)(?![\w-])|(?:Input|Select|Search|-input)(?![\w-])|\.dropZone/;
  const bad: string[] = [];
  let edges = 0;
  for (const rule of rules) for (const selector of rule.selectors) {
    if (!FIELD.test(selector)) continue;
    for (const key of ["border", "border-color"]) {
      const written = rule.set[key]?.replace(/^[\d.]+px (?:solid|dashed) /, "");
      if (!written || NONE.test(written)) continue;
      for (const [name, look] of looksOf(rule)) {
        const colour = read(written, look), what = `${rule.where} ${selector} in ${name}`;
        edges++;
        // On a dark page a field is darker than the card it is in, and its edge is measured against its own ground.
        bad.push(...(colour ? weak(what, colour, (name === "dark" ? ["--bg"] : GROUNDS).map((ground) => [ground, token(ground, look)]), 3) : [`${what}: ${written} is not a colour`]));
      }
    }
  }
  assert.ok(edges > 25, `${edges} edges measured`);
  for (const [name, look] of LOOKS) {
    assert.equal(look["--focus-ring"], "0 0 0 2px var(--amber)");
    // The colours that a mark can have (tests/accessibleMarkup.test.ts), and the ink of the paper pages.
    for (const mark of ["--amber", "--text", ...(name === "paper" ? ["--jh-ink", "--jh-stamp-text"] : [])]) bad.push(...weak(`the mark ${mark} in ${name}`, token(mark, look), GROUNDS.map((ground) => [ground, token(ground, look)]), 3));
    // A dot for "saved", "sent" or "failed", and a picture on a button.
    for (const mark of ["--success", "--danger", "--muted"]) bad.push(...weak(`the mark ${mark} in ${name}`, token(mark, look), GROUNDS.map((ground) => [ground, token(ground, look)]), 3));
  }
  bad.push(...weak("the stamp", token("--jh-stamp", paper), PAGE.map((ground) => [ground, token(ground, paper)]), 3));
  assert.deepEqual(bad, []);
});

test("the older names mean a colour of the paper look on a paper page, in one place", () => {
  // Three lists of them had grown apart: an error on Applications and in Tailor was 1.9 to 2.5:1.
  const lists = rules.filter((rule) => rule.set["--bg"] && !rule.selectors.some((one) => [":root", ".td-root .appHeader"].includes(one)));
  // The feedback line stands under the page and outside the look, so it repeats the list: the same colours, always.
  const under = 'html:has([data-look="verdict"] main) .appFooter';
  assert.deepEqual(lists.map((rule) => rule.selectors), [['[data-look="verdict"]'], [under]]);
  const [, onPaper] = LOOKS.find(([name]) => name === "paper")!;
  for (const name of Object.keys(lists[1]!.set)) assert.equal(String(token(name, lists[1]!.set)).toLowerCase(), String(token(name, onPaper)).toLowerCase(), `${name} under the page`);
  for (const name of ["--bg", "--surface", "--surface-2", "--surface-3", "--text", "--text-subtle", "--muted", "--border-strong", "--amber", "--amber-bright", "--amber-ink", "--success", "--danger", "--focus-ring"]) assert.ok(lists[0]!.set[name], `${name} has its dark value on paper`);
  // One of them written again further down would be drawn, but not measured here.
  const again = rules.filter((rule) => !rule.selectors.some((one) => [":root", '[data-look="verdict"]', ".td-root .appHeader", under].includes(one)) && Object.keys(rule.set).some((key) => GROUNDS.includes(key) || /^--(?:text(?:-subtle)?|muted|amber(?:-\w+)?|success|danger|border-strong|focus-ring)$/.test(key)));
  assert.deepEqual(again.map((rule) => `${rule.where} ${rule.selectors[0]}`), []);
});

test("Settings uses Verdict paper with one closed Advanced box and honest usage", async()=>{
  const {readFileSync}=await import("node:fs");
  const page=readFileSync("src/app/settings/page.tsx","utf8");
  const layout=readFileSync("src/app/settings/layout.tsx","utf8");
  assert.match(layout,/data-look="verdict"[^]*<AppHeader[^]*{children}/);
  assert.doesNotMatch(layout,/<main/);
  assert.match(page,/<main id="content"/);
  assert.ok(stylesheets().includes("settings/settings.css"));
  assert.match(page,/Your account[^]*data-cal-feed[^]*data-your-data[^]*<details[^]*<summary>Advanced<\/summary>[^]*data-tailoring-engine[^]*data-laptop-ai/);
  assert.match(page,/advanced\.current\.open = true/);
  assert.match(page,/usage\?\.unlimited === false && [^\n]*Premium uses the/);
  assert.match(page,/savedGbp > 0 && <p[^>]*data-saved-counter/);
  assert.doesNotMatch(page,/open-weight model|the worker|WebGPU|Clear cached model|feed URL|Folio|saved £0\.00/);
  assert.match(page,/calendar\/render\?cid=/);
  assert.match(page,/!calFeedUrl && calFeedActive !== false && action !== "replace"/);
});

test("calendar replacement needs an explicit press after reload or a failed status read", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: CalendarActions } = await import("../src/app/settings/CalendarActions.tsx");
  const show = (active:boolean|null|undefined, known=false) => renderToStaticMarkup(createElement(CalendarActions,
    {active,known,busy:false,act:()=>{}}));
  assert.match(show(undefined),/>Checking</);
  assert.doesNotMatch(show(undefined),/<button|already has a link/);
  assert.doesNotMatch(show(null),/already has a link/);
  for (const state of [true,null]) {
    const html=show(state);
    assert.match(html,state ? /Your calendar already has a link\. A new one stops the old one\./
      : /We could not check your calendar link\. A new one stops any old one\./);
    assert.equal(html.match(/<button/g)?.length,1);
    assert.match(html,/Make a new link/);
    assert.doesNotMatch(html,/Google|Copy link/);
    assert.match(show(state,true),/Add to Google Calendar.*Copy link/);
  }
  assert.match(show(false),/Add to Google Calendar.*Copy link/);
  assert.doesNotMatch(show(false),/Make a new link/);
});

test("Settings names free CVs, explains laptop polish and keeps data rights visible", async()=>{
  const {readFileSync}=await import("node:fs");
  const page=readFileSync("src/app/settings/page.tsx","utf8");
  assert.match(page,/accountAllowance\(usage\)/);
  assert.doesNotMatch(page,/\+" CVs left today"|setPageError/);
  assert.match(page,/data-your-data[^]*Privacy notice[^]*Terms of use[^]*<summary>Advanced/);
  assert.match(page,/data-laptop-ai[^]*Polish your CV on this computer/);
});

test("the account shows available AI CVs and never a zero limit for Smart Match",async()=>{
  const {accountAllowance}=await import("../src/lib/routingText.ts");
  const usage={unlimited:false,claudeLimit:3,claudeUsed:1,dailyLimit:10,dailyUsed:2};
  const free="Smart Match CVs are always free.";
  assert.equal(accountAllowance(usage),"2 of 3 AI CVs left. "+free);
  assert.equal(accountAllowance({...usage,claudeUsed:3}),free);
  assert.equal(accountAllowance({...usage,dailyUsed:10}),free);
  assert.equal(accountAllowance({...usage,unlimited:true}),"Unlimited CVs");
});

test("Settings makes replacement secondary and explains a fresh link",async()=>{
  const {readFileSync}=await import("node:fs");
  assert.match(readFileSync("src/app/settings/CalendarActions.tsx","utf8"),/className="cta secondary"[^>]*disabled[^]*Make a new link/);
  assert.match(readFileSync("src/app/settings/page.tsx","utf8"),/calFeedUrl &&[^]*Shown once\. Google can take a day to fill in\./);
  assert.match(readFileSync("src/app/settings/settings.css","utf8"),/\.settings \.td-h1\s*\{[^}]*margin-bottom:\s*[^0]/);
});
test("round reset minutes before splitting hours",async()=>{
  const {resetsIn}=await import("../src/lib/routingText.ts");
  assert.equal(resetsIn(new Date(Date.now()+7199000).toISOString()),"resets in 2h");
});
