import { checkAvailability, draftFreeTextAnswer } from "./lib/promptApi.ts";
import { boardOf } from "../../src/lib/agent/oneClick.ts";
import { buildAnswerMap } from "./lib/answerBank.ts";
import { matchFieldLabel } from "./lib/fieldMatcher.ts";
import { VISA, acceptOption, answer, choice, diversity, normal, notice, sensitive } from "./lib/questions.ts";
import { reviewFields, sameAnswers, type FormField, type FormReview } from "./lib/formReview.ts";
import type { JobApplyRequest } from "./lib/types.ts";

// Chrome runs this file again each time we return to the tab, so what must
// survive lives on the page's extension world, not in this file.
type Kept = { filling: number; reviewed: string | null; wrote: Map<string, Set<string>> };
const context = globalThis as typeof globalThis & { jhInstalled?: boolean; jhKept?: Kept };
const kept = (context.jhKept ??= { filling: 0, reviewed: null, wrote: new Map() });
/** What this extension put in each field, as the form shows it. Anything else came from somewhere else. */
function wrote(label: string, value: string) {
  if (value) kept.wrote.set(label, (kept.wrote.get(label) ?? new Set()).add(value));
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type Field = {
  label: string;
  kind: FormField["kind"];
  required: boolean;
  el: Control;
  read: () => string;
  /** Options the form offers now. Long lists that need typing return []. */
  options?: () => Promise<string[]> | string[];
  /** A list that is searched by typing. Trying another value could lose the one it holds. */
  search?: boolean;
  /** Pick by option index or, for searchable lists, by text. */
  pick?: (value: string) => Promise<boolean>;
};
// Chrome slows timers in background tabs to one a minute. The extension's own
// clock is not slowed, so forms keep filling while the user does something else.
const wait = (ms: number) => chrome.runtime.sendMessage({ type: "JH_WAIT", ms }).catch(() => {});
async function until(test: () => boolean, ms: number) {
  for (let spent = 0; spent < ms; spent += 200) {
    if (test()) return true;
    await wait(200);
  }
  return test();
}
const text = (node?: Element | null) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const shown = (el?: Element | null) => !!el?.getClientRects().length;
const pinpoint = () => boardOf(location.href) === "pinpoint";
const teamtailor = () => boardOf(location.href) === "teamtailor" || !!document.getElementById("job-application-form");
const folded = (el: Element) => teamtailor() && !!el.closest(".hidden, .max-h-0, [hidden], [aria-hidden=true]");

// ── Reading the form ────────────────────────────────────────────────────────

const BOX = "[data-field-path],.application-question,.field,.question,.select__container,.input-wrapper,.file-upload,fieldset,[role=radiogroup],[role=group]";
/** Most specific first. */
const TITLES = [".ashby-application-form-question-title", ".application-label", "legend", "[data-label]", "label", ".label"];
const titleIn = (box?: Element | null) => TITLES.map(title => box?.querySelector(title)).find(Boolean);
const SUBMIT = /^(?:submit(?: (?:my |your )?application)?|send application|apply now)$/i;

function caption(label?: Element | null) {
  if (!label) return "";
  const copy = label.cloneNode(true) as Element;
  copy.querySelectorAll(teamtailor() ? "input,textarea,select,button,svg,style,ul,.sr-only,[data-asterisk]" : "input,textarea,select,button,svg,style,ul").forEach((node) => node.remove());
  return text(copy);
}
const byIds = (ids: string | null) => (ids ?? "").split(/\s+/).map(id => id && caption(document.getElementById(id))).filter(Boolean).join(" ");
const ownLabel = (el: Control) => caption(el.labels?.[0]) || el.getAttribute("aria-label") || byIds(el.getAttribute("aria-labelledby"));
function boxOf(el: Element) {
  return el.closest("[data-field-path],.application-question") ?? el.closest(BOX);
}
function titleOf(el: Element) {
  const box = boxOf(el);
  return byIds(box?.getAttribute("aria-labelledby") ?? null) || caption(titleIn(box)) || box?.getAttribute("aria-label") || "";
}
function controls(root: Element) {
  return [...root.querySelectorAll<Control>("input,textarea,select")].filter(
    (el) =>
      !el.matches(":disabled,[type=hidden],[type=button],[type=submit],[type=reset],[type=image],[name$=captcha-response]") &&
      !el.closest("[hidden],[aria-hidden=true],[class*=autofill i]") &&
      !folded(el) &&
      (el.type === "file" || el.closest("[data-field-path]") || shown(el) || [...(el.labels ?? [])].some(shown) ||
        (teamtailor() && (/^candidate_consent_given/.test(el.id) || (el.type === "file" && !!el.closest("#upload_resume_field"))))),
  );
}
const submitButton = (root: ParentNode) =>
  [...root.querySelectorAll<HTMLElement>("button,input[type=submit]")].find(
    (b) => shown(b) && SUBMIT.test((b.innerText || b.getAttribute("value") || "").trim()),
  );
const holdsForm = (root: Element) => {
  const all = controls(root);
  return all.length > 0 && (all.length > 2 || all.some(el => el.type === "file" || el.type === "email"));
};
/** Most boards use a <form>. Ashby does not, so take the smallest block with the questions and its Submit button. */
function application(): Element | null {
  if (pinpoint()) {
    const forms = document.querySelectorAll<HTMLFormElement>("form#application-form.external-form");
    const form = forms[0];
    const target = location.origin + location.pathname.replace(/\/new\/?$/, "");
    return forms.length === 1 && form.method === "post" && form.action === target &&
      /\/applications\/new\/?$/.test(location.pathname) && !form.querySelector("[formaction]") ? form : null;
  }
  const size = (form: Element) => controls(form).length + (form.querySelector("input[type=file]") ? 50 : 0);
  const teamtailorForm = document.querySelector<HTMLFormElement>("#job-application-form");
  if (teamtailorForm && holdsForm(teamtailorForm)) return teamtailorForm;
  const form = [...document.forms].filter(holdsForm).sort((a, b) => size(b) - size(a))[0];
  if (form) return form;
  for (let node: Element | null | undefined = submitButton(document)?.parentElement; node; node = node.parentElement)
    if (holdsForm(node)) return node;
  return null;
}
/** Something only the user may do: sign in, or a security check that is really on screen. */
function wall() {
  if (document.querySelector("input[type=password]") || /sign in to (?:continue|apply)/i.test(document.body.innerText))
    return "Sign in on the form’s tab, then check it again.";
  const solved = [...document.querySelectorAll<HTMLTextAreaElement>("[name$=captcha-response]")].some(el => el.value);
  const visible = [...document.querySelectorAll('iframe[src*="captcha"],iframe[src*="challenges.cloudflare"],.g-recaptcha,.h-captcha')].some((el) => {
    const box = el.getBoundingClientRect();
    return box.height > 10 && box.width > 10 && box.bottom > 0 && getComputedStyle(el).visibility !== "hidden" &&
      !el.closest(".grecaptcha-badge,[data-size=invisible]") && !/size=invisible/.test(el.getAttribute("src") ?? "");
  });
  return visible && !solved ? "Complete the security check in the form’s tab." : null;
}

// ── One adapter for each kind of question ───────────────────────────────────

function setValue(el: Control, value: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}
/** A tab in the background never gets real focus events, and dropdowns wait for them. */
function focus(el: HTMLElement) {
  let fired = false;
  const mark = () => { fired = true; };
  el.addEventListener("focusin", mark, { once: true });
  el.focus();
  if (!fired) el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
}
function leave(el: HTMLElement) {
  let fired = false;
  const mark = () => { fired = true; };
  el.addEventListener("focusout", mark, { once: true });
  el.blur();
  if (!fired) el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
}
const press = (el: Element, type: string) =>
  el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }));

function combobox(el: HTMLInputElement, label: string): Pick<Field, "kind" | "read" | "options" | "pick" | "search"> {
  const control = () => el.closest(".select__control") ?? el;
  const shell = () => el.closest(".select-shell,.select__container,[data-field-path]") ?? control().parentElement!;
  const many = !!el.closest(".select__value-container--is-multi");
  const list = () => {
    const id = el.getAttribute("aria-controls") || el.getAttribute("aria-owns");
    const root = (id && document.getElementById(id)) || shell();
    return [...root.querySelectorAll<HTMLElement>("[role=option]")].filter(o => o.getAttribute("aria-disabled") !== "true");
  };
  const open = async () => {
    focus(el);
    // The list opens on a press, once the field has registered its focus.
    for (let tries = 0; tries < 3 && !list().length; tries++) {
      await wait(60);
      press(control(), "mousedown");
      await until(() => list().length > 0, 400);
    }
  };
  const close = () => {
    if (el.value) setValue(el, "");
    leave(el);
  };
  const read = () => {
    const picked = [...control().querySelectorAll(".select__single-value,.select__multi-value__label")].map(text);
    return picked.length ? picked.join("\n") : control() === el ? el.value.trim() : "";
  };
  return {
    kind: many ? "many" : "one",
    search: true,
    read,
    options: async () => {
      await open();
      const all = list().map(text);
      close();
      return all.length > 60 ? [] : all;
    },
    pick: async (value) => {
      for (const part of value.split("\n")) {
        await open();
        let index = choice(list().map(text), part, label);
        if (index < 0) {
          // A long or remote list: search it, the way a person would.
          const [first, ...rest] = part.split(",").map(s => s.trim());
          setValue(el, first);
          await until(() => list().some(o => normal(text(o)).includes(normal(first))), 6000);
          const names = list().map(o => normal(text(o)));
          index = choice(names, part, label);
          const near = names.flatMap((name, i) => name.startsWith(normal(first)) ? [i] : []);
          if (index < 0 && matchFieldLabel(titleOf(el) || ownLabel(el)).key === "location")
            index = near.find(i => rest.length && rest.every(r => names[i].includes(normal(r)))) ??
              near.find(i => /united kingdom|\buk\b/.test(names[i])) ??
              // A bare city name is fine. A London somewhere else is not.
              near.find(i => names[i] === normal(first)) ?? -1;
        }
        const option = list()[index];
        if (!option) { close(); return false; }
        press(option, "mousedown");
        option.click();
        await wait(150);
      }
      leave(el);
      return !!read();
    },
  };
}

// Only the four personal inputs and the profile CV have stable meanings across
// employers. Never infer a Pinpoint field from a question or an adjacent label.
function pinpointFields(root: Element): Field[] {
  const fields: Field[] = [];
  if (!pinpoint() || root !== application()) return fields;
  for (const [key,label,type] of [
    ["first_name","First name","text"], ["last_name","Last name","text"],
    ["email","Email","email"], ["phone","Phone","tel"], ["cv","CV","file"],
  ]) {
    const name = "application_form[application]["+key+"]";
    const id = key === "cv" ? name : "application_form_application_"+key;
    const section = key === "cv" ? "profile" : "details";
    const inputs = root.querySelectorAll<HTMLInputElement>('input[name="'+name+'"]');
    const el = inputs[0];
    const visible = {visibilityProperty:true,opacityProperty:true};
    // Pinpoint overlays its visible CV picker with a transparent native file input.
    const picker = key === "cv" && el?.matches(".file-field > input.file-field__input") &&
      el.checkVisibility({visibilityProperty:true}) && el.parentElement?.checkVisibility(visible);
    if (inputs.length !== 1 || el.form !== root || el.id !== id || el.type !== type ||
        !el.closest("#application-fieldset-"+section) || el.matches(":disabled,[readonly]") ||
        el.closest("[hidden],[aria-hidden=true],[inert]") || (!picker && !el.checkVisibility(visible))) continue;
    fields.push({label,el,required:true,kind:type==="file"?"file":"text",
      read:()=>type==="file" ? el.files?.[0]?.name ?? "" : el.value.trim()});
  }
  return fields;
}

function fieldsOf(root: Element): Field[] {
  if (pinpoint()) return pinpointFields(root);
  const all = controls(root);
  const done = new Set<Element>();
  const fields: Field[] = [];
  for (const el of all) {
    if (done.has(el)) continue;
    done.add(el);
    const box = boxOf(el);
    // Two plain buttons and a hidden tick box: Ashby's Yes / No question.
    const buttons = el.type === "checkbox" && el.closest("[data-field-path]")
      ? [...el.closest("[data-field-path]")!.querySelectorAll<HTMLButtonElement>("button[type=button]")].filter(b => /^(yes|no)$/i.test(text(b))) : [];
    const group = el.type === "radio" || el.type === "checkbox"
      ? all.filter(x => x.type === el.type && (x === el || (el.name ? x.name === el.name : el.type === "checkbox" && box?.matches("fieldset,[data-field-path],.application-question") && boxOf(x) === box))) as HTMLInputElement[]
      : [];
    group.forEach(x => done.add(x));
    const grouped = buttons.length === 2 || el.type === "radio" || group.length > 1;
    const raw = (grouped || el.type === "file" || el.closest("[data-field-path],.application-question") ? titleOf(el) : "") || ownLabel(el) || titleOf(el) ||
      el.getAttribute("placeholder") || (el.name || el.id).replace(/[_-]+/g, " ");
    const label = raw.replace(/\s*[*✱]\s*/g, " ").replace(/\s*\((?:required|optional)\)\s*$/i, "").trim();
    const title = titleIn(box);
    const required = [el, ...group].some(x => (x.required || x.getAttribute("aria-required") === "true")) ||
      /[*✱]|\(required\)/i.test(raw) || !!box?.matches(".required,[aria-required=true]") ||
      [title, el.labels?.[0]].some(l => /(?:^|[\s_-])required(?:$|[\s_-])/i.test(l?.getAttribute("class") ?? "")) ||
      (teamtailor() && (!!el.closest("[data-question-mandatory=true]") ||
        !!(el.labels?.[0] ?? title)?.querySelector("[data-asterisk]") ||
        /\brequired\b/i.test((el.labels?.[0] ?? title)?.textContent ?? "") ||
        !!el.closest("[data-careersite--form-target=qualifyingAnswers]")));
    const base = { label, required, el };
    if (buttons.length === 2) {
      const on = (b: Element) => b.getAttribute("aria-pressed") === "true" || b.getAttribute("aria-checked") === "true" ||
        /(?:^|[\s_-])(?:active|selected|checked)(?:$|[\s_-])/i.test(b.className);
      const read = () => text(buttons.find(on)) || ((el as HTMLInputElement).checked ? "Yes" : "");
      fields.push({ ...base, kind: "one", read, options: () => buttons.map(text), pick: async value => {
        const button = buttons[choice(buttons.map(text), value, label)];
        button?.click();
        return !!button && until(() => normal(read()) === normal(text(button)), 1000);
      } });
    } else if (grouped) {
      const names = group.map(x => ownLabel(x) || x.value);
      const many = el.type === "checkbox";
      const read = () => names.filter((_, i) => group[i].checked).join("\n");
      fields.push({ ...base, kind: many ? "many" : "one", read, options: () => names, pick: async value => {
        const picks = value.split("\n").map(part => choice(names, part, label));
        if (picks.includes(-1) || (!many && picks.length > 1)) return false;
        for (const i of picks) if (!group[i].checked) group[i].click();
        await wait(100);
        return picks.every(i => group[i].checked);
      } });
    } else if (el.type === "checkbox") {
      fields.push({ ...base, kind: "tick", read: () => (el as HTMLInputElement).checked ? "Yes" : "", pick: async value => {
        if (!/^(yes|true|checked)$/i.test(value)) return false;
        el.click();
        await wait(100);
        return (el as HTMLInputElement).checked;
      } });
    } else if (el instanceof HTMLSelectElement) {
      const real = [...el.options].filter(o => !o.disabled && o.value && !/^(?:select|choose|please select|--)/i.test(o.text.trim()));
      fields.push({ ...base, kind: el.multiple ? "many" : "one",
        read: () => real.filter(o => o.selected).map(o => o.text.trim()).join("\n"),
        options: () => real.length > 60 ? [] : real.map(o => o.text.trim()),
        pick: async value => {
          const picks = (el.multiple ? value.split("\n") : [value]).map(part =>
            real[choice(real.map(o => o.text), part, label)] ?? (VISA.test(label) ? undefined : real[choice(real.map(o => o.value), part)]));
          if (picks.some(option => !option)) return false;
          if (!el.multiple) setValue(el, picks[0]!.value);
          else {
            for (const option of real) option.selected = picks.includes(option);
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
          }
          return picks.every(option => option!.selected);
        } });
    } else if (el.getAttribute("role") === "combobox") {
      // Teamtailor's address box only counts after a suggestion is picked. We cannot
      // do that reliably, so it is left for the user.
      if (teamtailor() && (el.id === "candidate_location" || el.name === "candidate[location][query]"))
        fields.push({ ...base, kind: "text", read: () => (el as HTMLInputElement).value.trim() });
      else fields.push({ ...base, ...combobox(el as HTMLInputElement, label) });
    } else if (el.type === "file") {
      fields.push({ ...base, kind: "file", read: () => (el as HTMLInputElement).files?.[0]?.name ?? "" });
    } else {
      fields.push({ ...base, kind: el instanceof HTMLTextAreaElement ? "long" : "text", read: () => el.value.trim() });
    }
  }
  if (teamtailor()) {
    for (const box of root.querySelectorAll<HTMLElement>("[data-controller='forms--inputs--upload'],[data-controller=\"forms--inputs--upload\"]")) {
      if (box.querySelector("input[type=file]")) continue;
      const label = caption(box.querySelector("label")) || "Upload CV";
      const required = /upload cv|resume|cv/i.test(label) || box.id === "upload_resume_field";
      const input = document.createElement("input");
      input.type = "file";
      fields.push({
        label: label.replace(/\s*[*✱]\s*/g, " ").replace(/\s*Required\s*$/i, "").trim() || "Upload CV",
        kind: "file",
        required,
        el: input,
        read: () => "",
      });
    }
    for (const wrap of root.querySelectorAll<HTMLElement>("[data-forms--inputs--choice-multiple-value='true']")) {
      if (folded(wrap)) continue;
      const box = wrap.closest(".question,fieldset") ?? wrap;
      const label = caption(box.querySelector("legend,label")) || "Choose";
      const items = [...wrap.querySelectorAll<HTMLElement>("[role=menuitemcheckbox]")];
      const boxes = [...(box.querySelectorAll<HTMLInputElement>("input[type=checkbox]"))];
      const names = items.map((item) => text(item.querySelector("[data-label-value]") ?? item));
      fields.push({
        label: label.replace(/\s*[*✱]\s*/g, " ").replace(/\s*Required\s*$/i, "").trim(),
        kind: "many",
        required: true,
        el: boxes[0] ?? (wrap.querySelector("button") as unknown as HTMLInputElement),
        read: () => names.filter((_, i) => items[i].getAttribute("aria-checked") === "true" || boxes[i]?.checked).join("\n"),
        options: () => names,
        pick: async (value) => {
          const picks = value.split("\n").map((part) => choice(names, part, label));
          if (picks.includes(-1)) return false;
          wrap.querySelector<HTMLElement>("[data-common--dropdown-target=button]")?.click();
          await wait(80);
          for (const i of picks) {
            items[i]?.click();
            if (boxes[i] && !boxes[i].checked) boxes[i].click();
          }
          await wait(80);
          return picks.every((i) => items[i]?.getAttribute("aria-checked") === "true" || boxes[i]?.checked);
        },
      });
    }
  }
  return fields;
}

// ── Filling it ──────────────────────────────────────────────────────────────

const OTHERS = /\b(refer\w*|manager|emergency|employer|company|school|university|recruiter|previous|preferred|middle|next of kin)\b/i;
function documentKind(field: Field) {
  const hint = [field.label, field.el.name, field.el.id, field.el.closest("[data-field-path]")?.getAttribute("data-field-path"), field.el.getAttribute("data-ui")]
    .join(" ").replace(/_systemfield_|[_-]/g, " ");
  return /\bcover(?:ing)? letter\b/i.test(hint) ? "letter" : /\b(resume|résumé|cv|curriculum vitae)\b/i.test(hint) ? "cv" : null;
}
function valueFor(field: Field, job: JobApplyRequest): { value: string; check?: boolean } | null {
  const { label, kind, el } = field;
  if (pinpoint()) {
    const values: Record<string,string> = {"First name":job.profile.firstName,"Last name":job.profile.lastName,
      Email:job.profile.email,Phone:job.profile.phone};
    return values[label] ? {value:values[label]} : null;
  }
  // Address only counts after a suggestion is picked. A typed answer, even the user's, is not that pick.
  if (teamtailor() && (el.id === "candidate_location" || el.name === "candidate[location][query]")) return null;
  const own = job.decisions?.find(d => normal(d.question) === normal(label));
  if (own) return { value: own.value, ...(diversity(label) ? {} : { check: true }) };
  // Qualifying questions can lock the rest of a Teamtailor form. Only the user answers them.
  if (el.closest("[data-careersite--form-target=qualifyingAnswers]")) return null;
  const given = answer(label, job.answers, job.facts, job.uk, !!field.options);
  if (given) return given;
  const { profile } = job;
  if (/^(?:full |your |legal |full legal )*name$/i.test(label))
    return { value: [profile.firstName, profile.lastName].join(" ").trim() };
  if (/^(?:country|country code|country of residence|(?:what|which) country (?:do you live in|are you (?:based|located) in)\??)$/i.test(label))
    return /\b(uk|united kingdom|england|scotland|wales|northern ireland|london)\b/i.test(profile.location) || /^(?:\+44|0044|07)/.test(profile.phone.replace(/[^\d+]/g, ""))
      ? { value: "United Kingdom" } : null;
  const lever = boardOf(location.href) === "lever" && el.name === "comments" && /cover letter/i.test(el.getAttribute("placeholder") ?? "");
  const key = lever ? "cover_letter" : matchFieldLabel(label.normalize("NFD").replace(/[\u0300-\u036f]/g, "")).key;
  if (key === "cover_letter") return kind === "long" && job.coverLetterText && !/own words/i.test(label) ? { value: job.coverLetterText } : null;
  if (OTHERS.test(label) || sensitive(label) || label.split(" ").length > 9 ||
      (/\?|\b(?:why|explain|describe)\b/i.test(label) && !/^(?:what is |what’s |what's )?your [\w ]{4,24}\??$/i.test(label))) return null;
  const value = buildAnswerMap(profile)[key];
  return value ? { value } : null;
}

const uploadFailed = (box?: Element | null) => !!box?.querySelector("[aria-invalid=true],.upload-error,.error-message");

async function upload(field: Field, job: JobApplyRequest, letter: boolean) {
  const el = field.el as HTMLInputElement;
  const name = letter ? job.letterName : job.cvName;
  const raw = letter ? job.files?.letter : job.files?.cv;
  if (!name || !raw) return false;
  const box = boxOf(el) ?? el.parentElement!;
  const file = new File([Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))], name, { type: "application/pdf" });
  const data = new DataTransfer();
  data.items.add(file);
  el.files = data.files;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  await wait(400);
  const failed = () => uploadFailed(box);
  // Either the form keeps the file, or it uploads it and shows its name.
  const kept = () => (el.isConnected && el.files?.[0]?.name === name) || attached(name);
  await until(() => failed() || kept(), 25000);
  await wait(800); // A refusal can follow a moment later.
  return kept() && !failed();
}

const attached = (name: string) => document.body.innerText.includes(name);
/** Teamtailor's Dropzone input sits in the CV trigger and uses the label's for= id. */
function teamtailorCvInput() {
  const area = document.getElementById("upload_resume_field");
  const ready = () => area?.querySelector<HTMLInputElement>("[data-forms--inputs--upload-target=trigger] input[type=file], input#candidate_resume_remote_url[type=file]") ?? null;
  return until(() => !!ready(), 4000).then(() => {
    const input = ready();
    return input && input.id !== "candidate_file_remote_url" ? input : null;
  });
}
function cvAttached(name: string) {
  if (pinpoint()) {
    const root = application();
    return !!root && !!name && pinpointFields(root).some(f=>f.kind==="file" && f.read()===name);
  }
  if (!teamtailor()) return attached(name);
  const area = document.getElementById("upload_resume_field");
  const input = area?.querySelector<HTMLInputElement>("input[type=file]");
  const remote = document.querySelector<HTMLInputElement>("input[name='candidate[resume_remote_url]']");
  const preview = area?.querySelector("[data-forms--inputs--upload-target=previewsContainer]")?.textContent ?? "";
  return input?.id !== "candidate_file_remote_url" && (
    input?.files?.[0]?.name === name || preview.includes(name) || (!!remote?.value && attached(name))
  );
}

async function samePdf(file: File, encoded: string) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const expected = atob(encoded);
  return bytes.length === expected.length && bytes.every((byte,i)=>byte===expected.charCodeAt(i));
}

async function read(root: Element, job: JobApplyRequest, checks: Set<string>, drafts: boolean): Promise<FormReview> {
  const rows: FormField[] = [];
  for (const field of fieldsOf(root)) {
    const { label, kind, el } = field;
    let { required } = field;
    let value = field.read();
    if (kind === "file") {
      const type = documentKind(field);
      const name = type === "letter" ? job.letterName : type === "cv" ? job.cvName : undefined;
      if (!value && name && (type === "cv" ? cvAttached(name) : attached(name))) value = name;
      // Never send without this job's CV, even where the form allows it.
      if (type === "cv") {
        required = true;
        if (value !== name || uploadFailed(boxOf(el)) || (teamtailor() && !cvAttached(name ?? ""))) value = "";
      }
    }
    const found = !!value && kind !== "file" && !ours(label, value);
    // Equality answers go to the employer only. We never copy them back.
    if (value && diversity(label)) value = "Answered";
    const ask = !value && required && field.options;
    rows.push({ label, kind, required, value, check: checks.has(label), found, invalid: !!value && !el.validity.valid,
      options: ask ? await field.options!() : undefined });
  }
  // Some forms swap the upload for the file's name once it is attached.
  if ((teamtailor() || pinpoint() ? cvAttached(job.cvName) : attached(job.cvName)) && !rows.some(row => row.value === job.cvName))
    rows.unshift({ label: "CV", kind: "file", required: true, value: job.cvName });
  if (teamtailor() && !cvAttached(job.cvName)) {
    const cv = rows.find((row) => row.kind === "file" && /upload cv|cv|resume/i.test(row.label));
    if (cv) { cv.required = true; cv.value = ""; }
    else rows.unshift({ label: "Upload CV", kind: "file", required: true, value: "" });
  }
  const review = reviewFields(rows);
  if (pinpoint()) {
    // The employer's questions are answered in the tab and we do not copy them. The review says so,
    // and "found" keeps one click from ever sending a form whose answers we have not read.
    review.filled.push({ label: "The other questions", value: "You answered these in the form’s tab. They are not shown here.", found: true });
    const consent = root.querySelector<HTMLInputElement>("#application-fieldset-submit input#application_process_information[type=checkbox]");
    const cv = pinpointFields(root).find(f=>f.kind==="file")?.el as HTMLInputElement | undefined;
    if (!cv || !job.files?.cv || !cv.files?.[0] || cv.files[0].name !== job.cvName ||
        !(await samePdf(cv.files[0],job.files.cv))) review.blocks.push("Attach this job’s CV in the form tab.");
    if (rows.length !== 5 || !consent?.checked || root.querySelector(":invalid,[aria-invalid=true]"))
      review.blocks.push("Check the questions and consent in the Pinpoint form tab.");
  }
  // A typed Jobhuntz answer cannot pick a Teamtailor address suggestion, so this
  // is a block, not a question that would come back after the user answers it.
  if (teamtailor()) {
    const address = review.asks.findIndex((ask) => /^address$/i.test(ask.label));
    if (address >= 0) {
      review.asks.splice(address, 1);
      review.blocks.push("Pick your address in the form’s own tab.");
    }
  }
  const block = wall();
  if (block) review.blocks.unshift(block);
  if (drafts && review.asks.some(a => a.long) && (await checkAvailability()) === "available") {
    for (const ask of review.asks.filter(a => a.long && !sensitive(a.label)).slice(0, 3))
      ask.draft = (await draftFreeTextAnswer(ask.label, [
        ...Object.entries(job.answers).slice(0, 8).map(([k, v]) => k + ": " + v), ...job.cvLines,
      ])) ?? undefined;
  }
  return review;
}

/** Everything the form would send and where to, kept in this tab only. It includes
 *  what the review leaves out: equality answers, and the address it posts to. */
function fingerprint(root: Element, consents: { label: string }[]) {
  const accepted = new Set(consents.map(item => item.label));
  const button = submitButton(root);
  return JSON.stringify([
    root instanceof HTMLFormElement ? [root.getAttribute("action"), root.method, root.target] : null,
    button?.getAttribute("formaction") ?? null,
    ...(pinpoint() ? [[...root.querySelectorAll<Control>("input:not([type=hidden]),textarea,select")]
      .map(el=>[el.name,el.value,el instanceof HTMLInputElement && el.checked])] : []),
    // Which job it is for. Other hidden values (tokens, times) change by themselves.
    [...root.querySelectorAll<HTMLInputElement>("input[type=hidden]")]
      .filter(input => /job|posting|vacancy|requisition|position|opening|role/i.test(input.name || input.id)).map(input => [input.name, input.value]),
    fieldsOf(root).filter(field => !accepted.has(field.label)).map(field => [field.label, field.read()]),
  ]);
}

/** Ours, also when the form tidied it a moment later ("7700 900123"). */
const ours = (label: string, value: string) => {
  const mine = kept.wrote.get(label);
  return !!mine && (mine.has(value) || (!!squeezed(value) && [...mine].some(v => squeezed(v) === squeezed(value))));
};
const squeezed = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "").replace(/^(?:0044|44|0)(?=7\d{9}$)/, "");
async function fill(job: JobApplyRequest): Promise<{ review?: FormReview; problem?: string; changed?: boolean; reloaded?: boolean }> {
  await until(() => !!application() && !!submitButton(document), 10000);
  let root = application();
  if (!root) return { problem: wall() ?? "We could not read this form. Finish it in its tab." };
  const block = wall();
  if (block) return { problem: block };
  const checks = new Set<string>();
  if (teamtailor() && job.cvName && job.files?.cv && !cvAttached(job.cvName)) {
    const live = await teamtailorCvInput();
    if (live) await upload({ label: "Upload CV", kind: "file", required: true, el: live, read: () => live.files?.[0]?.name ?? "" }, job, false);
  }
  // The first time here, the user's own details replace what the form guessed from the CV or
  // the browser. Later the tab may hold their corrections, so nothing is replaced again.
  const first = !job.send && !job.resume && !kept.wrote.size;
  // Two passes: an answer can make the form show another question.
  for (let pass = 0; pass < 2; pass++) {
    for (const field of fieldsOf(root)) {
      const { label, kind, el } = field;
      if (!label) continue;
      if (kind === "file") {
        const type = documentKind(field);
        const name = type === "letter" ? job.letterName : type === "cv" ? job.cvName : undefined;
        if (pinpoint()) {
          if (!job.send && pass === 0 && type === "cv") await upload(field,job,false);
          continue;
        }
        // A different CV left by the form's own autofill is replaced.
        if (type && name && field.read() !== name && !cvAttached(name) && (type === "cv" || !field.read())) {
          if (teamtailor() && type === "cv") {
            const live = await teamtailorCvInput();
            if (live) await upload({ ...field, el: live }, job, false);
          } else if (!(teamtailor() && field.el.type === "file" && !field.el.isConnected)) {
            await upload(field, job, type === "letter");
          }
        }
        continue;
      }
      const given = valueFor(field, job);
      if (given?.check) checks.add(label);
      if (!given) continue;
      const now = field.read();
      if (now) {
        // The user's own answer for this job replaces what the form guessed. On
        // Send nothing is replaced: they may have corrected it in the tab.
        const own = !job.send && job.decisions?.some(d => normal(d.question) === normal(label));
        if (normal(now) === normal(given.value)) { wrote(label, now); continue; }
        // A searched list or a date keeps what it holds: it may be right, and one click stops on it anyway.
        const guessed = first && !ours(label, now) && !field.search && !/^(?:date|month|week|time|datetime-local|number)$/.test(el.type);
        if (!(own || guessed) || ["many", "tick"].includes(kind)) continue;
      }
      if (field.pick) {
        if (await field.pick(given.value)) wrote(label, field.read());
        else checks.delete(label);
      } else {
        let value = given.value;
        if (el.type === "number") {
          const numbers = [...value.replace(/(\d),(?=\d{3})/g, "$1").matchAll(/(\d+(?:\.\d+)?)\s*(k\b)?/gi)];
          if (numbers.length !== 1) continue; // "£30k to £35k" is not one number.
          value = String(Number(numbers[0][1]) * (numbers[0][2] ? 1000 : 1));
        }
        focus(el);
        setValue(el, value);
        leave(el);
        await wait(0);
        // A form may tidy what we typed ("+44 7700 900123"). Only the same answer counts as ours.
        const shows = field.read();
        if (!shows && now) setValue(el, now); // The form refused ours. Better its own than nothing.
        else if (squeezed(shows) === squeezed(value)) wrote(label, shows);
      }
    }
    await wait(350);
    root = application() ?? root;
  }
  // Compare with what the user reviewed before touching anything else. A tab that
  // was reloaded has nothing to compare with, so it goes back to them once too.
  if (job.send) {
    const now = fingerprint(root, job.consents ?? []);
    const problem = kept.reviewed === null ? "reloaded" : kept.reviewed !== now ? "changed" : null;
    if (problem) {
      const review = await read(root, job, checks, false);
      kept.reviewed = fingerprint(root, review.consents);
      return { review, [problem]: true };
    }
  }
  if (job.send && !pinpoint()) await acceptNotices(root, job.consents ?? []);
  const review = await read(root, job, checks, !job.send);
  kept.reviewed = fingerprint(root, job.send ? job.consents ?? [] : review.consents);
  return { review };
}

/** Only the notices listed on the review the user approved. */
async function acceptNotices(root: Element, approved: { label: string; value: string }[]) {
  for (const field of fieldsOf(root)) {
    const agreed = approved.find(item => item.label === field.label);
    if (field.read() || !field.required || !field.pick || !agreed || !notice(field.label)) continue;
    if (field.kind === "tick") await field.pick("Yes");
    else {
      const options = (await field.options?.()) ?? [];
      if (options[acceptOption(options)] === agreed.value) await field.pick(agreed.value);
    }
  }
}

/** After Submit: did the form refuse, or is it asking for something only the user can do? */
function state() {
  const root = application();
  const errors = root ? [...root.querySelectorAll("[aria-invalid=true]")].map(el =>
    titleOf(el) || (el instanceof HTMLInputElement ? ownLabel(el) : "")).filter(Boolean) : [];
  return { wall: wall(), errors: [...new Set(errors)].slice(0, 5) };
}

/** The last look before Submit. The form must still hold exactly what was approved. */
async function click(job: JobApplyRequest): Promise<{ clicked: boolean; changed?: boolean }> {
  const root = application();
  if (!root || !job.send) return { clicked: false };
  const now = await read(root, job, new Set(), false);
  if (now.asks.length || now.blocks.length || now.consents.length || kept.reviewed !== fingerprint(root, job.consents ?? []) || !sameAnswers(job.approved ?? [], now.filled, job.consents ?? []))
    return { clicked: false, changed: true };
  kept.reviewed = null;
  const button = submitButton(root);
  return { clicked: !!button && !button.matches(":disabled,[aria-disabled=true]") };
}

if (!context.jhInstalled) {
  context.jhInstalled = true;
  // While we fill, nothing may send the form: some dropdown options are plain
  // buttons, and a plain button in a form submits it.
  window.addEventListener("submit", (event) => {
    if (!kept.filling) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  chrome.runtime.onMessage.addListener((msg, sender, send) => {
    if (sender.id !== chrome.runtime.id) return false;
    if (msg.type === "JH_FILL") {
      kept.filling++;
      fill(msg.job).then(send, () => send({ problem: "We could not read this form. Finish it in its tab." }))
        .finally(() => { kept.filling--; });
      return true;
    }
    if (msg.type === "JH_STATE") send(state());
    if (msg.type === "JH_CLICK") {
      kept.filling++;
      click(msg.job).catch(() => ({ clicked: false })).then((result) => {
        kept.filling--;
        send(result);
        if (result.clicked) submitButton(application() ?? document)?.click();
      });
      return true;
    }
    return false;
  });
}
