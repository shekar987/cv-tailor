import { boardOf } from "../../src/lib/agent/oneClick.ts";
import { checkAvailability, mapLabelToFieldKey, draftFreeTextAnswer } from "./lib/promptApi.ts";
import { buildAnswerMap } from "./lib/answerBank.ts";
import { matchFieldLabel } from "./lib/fieldMatcher.ts";
import { answer, choice, manual, normal, sensitive } from "./lib/questions.ts";
import type { JobApplyRequest } from "./lib/types.ts";

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const text = (node?: Element | null) => node?.textContent?.trim() || "";
function caption(label?: Element | null) {
  if (!label) return "";
  const copy = label.cloneNode(true) as Element;
  copy.querySelectorAll("input,textarea,select,button").forEach((node) => node.remove());
  return text(copy);
}
const labelOf = (el: Control) =>
  caption(el.labels?.[0]) ||
  el.getAttribute("aria-label") ||
  text(document.getElementById(el.getAttribute("aria-labelledby") || "")) ||
  caption(el.closest(".field,.application-question,.question")?.querySelector("label")) ||
  el.getAttribute("placeholder") ||
  (el.id || el.name).replace(/_/g, " ");
function controls(root: Element) {
  return [...root.querySelectorAll<Control>("input,textarea,select")].filter(
    (el) =>
      !el.matches(":disabled,[readonly],[type=hidden],[type=button],[type=submit],[type=reset],[type=image]") &&
      !el.closest("[hidden],[aria-hidden=true]"),
  );
}
function application() {
  return [...document.forms].sort((a, b) => score(b) - score(a))[0] ?? document.body;
}
function score(form: Element) {
  return controls(form).length + (form.querySelector("input[type=file]") ? 50 : 0);
}
function wall() {
  if (
    document.querySelector("input[type=password]") ||
    /sign in to (?:continue|apply)/i.test(document.body.innerText)
  )
    return "Sign in on the job tab";
  if (
    [...document.querySelectorAll('iframe[src*="captcha"],.g-recaptcha,.h-captcha,[data-sitekey]')].some(
      (e) => e.getBoundingClientRect().height > 10,
    ) &&
    !document.querySelector<HTMLTextAreaElement>('[name$="captcha-response"]')?.value
  )
    return "Complete the CAPTCHA on the job tab";
  return null;
}
function field(el: Control, all: Control[]) {
  const radio = el.type === "radio";
  const group = radio && el.name ? all.filter((x) => x.type === "radio" && x.name === el.name) : [el];
  const parent = el.closest("fieldset,[role=radiogroup],.field,.application-question,.question");
  const raw =
    (radio &&
      (text(parent?.querySelector("legend,.label,[data-label]")) ||
        parent?.getAttribute("aria-label") ||
        el.name)) ||
    labelOf(el);
  const label =
    raw
      .replace(/\s*\*\s*$/, "")
      .slice(0, 500)
      .trim() || "Unnamed field";
  const required =
    group.some((x) => x.required || x.getAttribute("aria-required") === "true") ||
    /\*|\(required\)/i.test(raw) ||
    !!parent?.matches(".required,[aria-required=true]");
  const tick = radio || el.type === "checkbox";
  const empty = tick ? !group.some((x) => (x as HTMLInputElement).checked) : !el.value.trim();
  return { label, group, required, empty, tick };
}
function setValue(el: Control, value: string) {
  const proto =
    el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.blur();
}
function review(root: Element, job: JobApplyRequest) {
  const missing: string[] = [];
  const all = controls(root);
  for (const el of all) {
    const { label, required, empty, group } = field(el, all);
    if (group[0] !== el) continue;
    const explicitNo =
      el.type === "checkbox" && !required && normal(answer(label, job.answers, job.facts) ?? "") === "no";
    if (
      (empty &&
        (required ||
          ((sensitive(label) || el instanceof HTMLTextAreaElement || /\?$/.test(label)) &&
            !manual(label) &&
            !explicitNo))) ||
      !el.validity.valid
    )
      missing.push(label);
  }
  for (const el of root.querySelectorAll("[aria-required=true]:not(input,textarea,select)")) {
    if (
      !el.querySelector("input:checked,[aria-checked=true],[aria-selected=true]") &&
      !el.getAttribute("aria-valuetext")
    )
      missing.push(el.getAttribute("aria-label") || "Required selection");
  }
  const block = wall();
  if (block) missing.unshift(block);
  return [...new Set(missing)];
}

async function fill(job: JobApplyRequest) {
  const root = application();
  if (wall()) return { questions: [wall()], manual: true };
  const map = buildAnswerMap(job.profile);
  const all = controls(root);
  const failed: string[] = [];
  for (const el of all) {
    const { label, group, empty } = field(el, all);
    if (group[0] !== el || !empty || manual(label)) continue;
    const provider = boardOf(location.href);
    const hint = (el.getAttribute("data-ui") || el.name || el.id).replace(/_systemfield_|_/g, " ");
    const leverLetter =
      provider === "lever" &&
      el instanceof HTMLTextAreaElement &&
      el.name === "comments" &&
      /cover letter/i.test(el.placeholder);
    const key = leverLetter
      ? "cover_letter"
      : matchFieldLabel(
          (label + " " + (el.type === "file" ? hint : ""))
            .trim()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, ""),
        ).key;
    if (el.type === "file") {
      if (key === "resume" || key === "cover_letter") {
        if (!(await upload(el as HTMLInputElement, job, key === "cover_letter"))) failed.push(label);
      }
      continue;
    }
    const saved = answer(label, job.answers, job.facts);
    const value =
      saved ||
      (/\?|\b(?:why|explain|describe|reference|referee|manager|employer)\b/i.test(label) &&
      !/^(?:what is )?your (?:name|email|phone|location)\??$/i.test(label)
        ? null
        : key === "cover_letter" && !/own words/i.test(label)
          ? job.coverLetterText
          : sensitive(label)
            ? null
            : /^(full |your )?name$/i.test(label)
              ? [job.profile.firstName, job.profile.lastName].join(" ").trim()
              : map[key]);
    if (!value) continue;
    if (el instanceof HTMLSelectElement) {
      const option = [...el.options].find(
        (x) => !x.disabled && x.value && [normal(x.text), normal(x.value)].includes(normal(value)),
      );
      if (option) setValue(el, option.value);
    } else if (el.type === "radio") {
      const index = choice(group.map(labelOf), value);
      const target =
        group[index] ||
        group[
          choice(
            group.map((x) => x.value),
            value,
          )
        ];
      target?.click();
    } else if (el.type === "checkbox") {
      if (saved && /^(yes|true|checked)$/i.test(saved)) el.click();
    } else setValue(el, value);
  }
  await wait(350);
  const questions = [...new Set([...failed, ...review(application(), job)])];
  const first = questions[0];
  const isManual = failed.length > 0 || !!(first && (manual(first) || wall()));
  let draft: string | null = null;
  if (first && !isManual && !sensitive(first) && (await checkAvailability()) === "available") {
    const mapped = await mapLabelToFieldKey(first, Object.keys(map));
    draft = mapped
      ? (map[mapped as keyof typeof map] ?? null)
      : await draftFreeTextAnswer(first, [
          ...Object.entries(job.answers)
            .slice(0, 8)
            .map(([k, v]) => k + ": " + v),
          ...job.cvLines,
        ]);
  }
  return { questions, manual: isManual, draft: draft || undefined };
}

async function upload(el: HTMLInputElement, job: JobApplyRequest, letter: boolean) {
  const name = letter ? job.letterName : job.cvName;
  const raw = letter ? job.files?.letter : job.files?.cv;
  if (!name || !raw) return false;
  const file = new File([Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))], name, { type: "application/pdf" });
  const data = new DataTransfer();
  data.items.add(file);
  el.files = data.files;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  await wait(400);
  const wrapper = el.closest(".field,.application-question,.question") ?? el.parentElement;
  if (wrapper?.querySelector("[aria-invalid=true],.upload-error")) return false;
  return (
    (el.isConnected && el.files?.[0]?.name === name && el.files[0].size === file.size) ||
    document.body.innerText.includes(name)
  );
}

const context = globalThis as typeof globalThis & { jhInstalled?: boolean };
if (!context.jhInstalled) {
  context.jhInstalled = true;
  chrome.runtime.onMessage.addListener((msg, sender, send) => {
    if (sender.id !== chrome.runtime.id) return false;
    if (msg.type === "JH_FILL") {
      fill(msg.job).then(send, () => send({ questions: ["Check the form in the job tab"], manual: true }));
      return true;
    }
    if (msg.type === "JH_CLICK") {
      const root = application();
      const questions = review(root, msg.job);
      const btn = [...root.querySelectorAll<HTMLElement>("button,input[type=submit]")].find(
        (b) =>
          !b.matches(":disabled,[aria-disabled=true]") &&
          b.getClientRects().length &&
          /^(?:submit(?: (?:my |your )?application)?|send application|apply now)$/i.test(
            (b.innerText || b.getAttribute("value") || "").trim(),
          ),
      );
      if (questions.length || !btn || root === document.body)
        send({ questions: questions.length ? questions : ["Check Submit in the job tab"], manual: true });
      else {
        send({ clicked: true });
        btn.click();
      }
    }
    return false;
  });
}
