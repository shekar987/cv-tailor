// What an employer's form will ask, put to the user before the form is opened (JH-109). The
// form is already read when a CV is made (lib/formCheck); nothing new is fetched here. A
// question we get wrong costs nothing: the extension reads the real form again and asks there.
import type { FormQuestion } from "../formCheck.ts";
import type { Ask } from "../../../extension/src/lib/formReview.ts";
import { acceptOption, choice, notice, stillShared } from "../../../extension/src/lib/questions.ts";
import type { Profile } from "../profile.ts";
import { parseWorkSection } from "../bulletIds.ts";
import { writtenDraft } from "./writtenDraft.ts";
import { normalizeCompanyName } from "../companyMatch.ts";
import { known, type Known } from "../../../extension/src/lib/known.ts";

/** Longer labels were cut when they were read, so they would not match the form again. */
const WHOLE_LABEL = 399;
const MAX_ASKS = 40;
/** One employer's list of schools is not worth keeping with every job. */
const MAX_SIZE = 40_000;

/** The required questions of a form in the shape the desk shows. Files, privacy notices and
 *  lists we could not read whole are left to the form itself. */
export function formAsks(questions: readonly FormQuestion[] | undefined): Ask[] {
  const asks = new Map<string, Ask>();
  for (const { label, required, own, fields } of questions ?? []) {
    const [field, more] = fields;
    if (!required || !field || more || label.length >= WHOLE_LABEL || asks.has(label)) continue;
    const many = field.type === "multi_value_multi_select";
    if (many || field.type === "multi_value_single_select") {
      const options = field.values.map(value => value.label);
      if (!options.length || new Set(options).size < options.length) continue;
      if (notice(label) && acceptOption(options) >= 0) continue;
      asks.set(label, { label, options, ...(many ? { many } : {}), ...(own ? { own } : {}) });
    } else if (field.type === "input_text" || field.type === "textarea") {
      if (notice(label)) continue;
      asks.set(label, { label, ...(field.type === "textarea" ? { long: true } : {}), ...(own ? { own } : {}) });
    }
  }
  const list = [...asks.values()].slice(0, MAX_ASKS);
  while (JSON.stringify(list).length > MAX_SIZE)
    list.splice(list.reduce((at, ask, i) => JSON.stringify(ask).length > JSON.stringify(list[at]).length ? i : at, 0), 1);
  return list;
}

/** A place to start for each written question, from the lines of this very CV that no check has marked. */
export function withDrafts(asks: Ask[], cv: { sections: { experience: string; projects: Record<string, string[]> } | null; flaggedLines: readonly string[] }, jobText: string): Ask[] {
  const { sections, flaggedLines } = cv;
  if (!sections) return asks;
  const clean = (lines: string[]) => lines.map(line => line.replace(/^\s*[•\-*]\s+/, "").replace(/\*\*/g, "").trim())
    .filter(line => !flaggedLines.some(flag => flag.includes(line)));
  const work = clean(parseWorkSection(sections.experience).flatMap(role => role.bullets.map(bullet => bullet.text)));
  const projects = Object.values(sections.projects).map(clean);
  return asks.map(ask => {
    const draft = ask.long ? writtenDraft(ask.label, { work, projects, jobText }) : null;
    return draft ? { ...ask, draft } : ask;
  });
}

/** Read back from the job's own record: only what formAsks could have written. */
export function savedAsks(raw: unknown): Ask[] {
  return Array.isArray(raw) ? raw.filter((ask): ask is Ask => typeof ask?.label === "string" &&
    (ask.options === undefined || (Array.isArray(ask.options) && ask.options.every((option: unknown) => typeof option === "string")))) : [];
}

/** The user's details in the names a form uses. */
export function formPerson(p: Profile): Known["profile"] {
  const [firstName, ...rest] = p.name.trim().split(/\s+/);
  return { firstName, lastName: rest.join(" "), email: p.email, phone: p.phone, location: p.location,
    linkedin: p.linkedin, github: p.github, website: p.website };
}
/** Saved answers from their records, newest first: the newest one counts. */
export const savedAnswers = (rows: { data: { key: string; value: string; list?: boolean } }[]): Record<string, string> =>
  Object.fromEntries([...rows].reverse().filter(({ data }) => typeof data?.key === "string" && typeof data.value === "string" && stillShared(data))
    .map(({ data }) => [data.key, data.value]));
/** First words that many names share. */
const COMMON = new Set(["university", "first", "london", "british", "royal", "national", "global", "united", "city", "bank", "data", "digital", "new", "open", "one", "smart", "yes", "graduate"]);
/** An employer's name, the way people write it: "Oakline" for Oakline Technologies Ltd. */
export function namesEmployer(value: string, companies: readonly (string | null)[]) {
  const said = ` ${normalizeCompanyName(value)} `;
  return companies.some(company => {
    const words = normalizeCompanyName(company).split(" ");
    const name = words.slice(0, COMMON.has(words[0]) ? 3 : words[0].length < 3 ? 2 : 1).join(" ");
    return name.length > 2 && said.includes(` ${name} `);
  });
}

type AskRow = { job_id: string; data: { asks?: unknown } | null };
type DecisionRow = { job_id: string; data: { decisions?: Known["decisions"] } | null };
/** For each job not opened yet: the short questions to ask now, and the written ones. Those can also wait for the open
 *  form, where Chrome can draft them, so they never hold a job. Rows come newest first. */
export function askBeforeApply(jobs: { id: string; job_url: string }[], asked: AskRow[], decided: DecisionRow[], person: Omit<Known, "decisions" | "uk">, ukUrls: ReadonlySet<string>) {
  return new Map(jobs.flatMap(({ id, job_url }) => {
    const asks = savedAsks(asked.find(row => row.job_id === id)?.data?.asks);
    if (!asks.length) return [];
    const left = unanswered(asks, { ...person, uk: ukUrls.has(job_url), decisions: decided.find(row => row.job_id === id)?.data?.decisions ?? [] });
    return [[id, { asks: left.filter(ask => !ask.long), written: left.filter(ask => ask.long) }] as const];
  }));
}

/** What only the user can say: nothing they saved answers it, or no choice on the list means the same. */
export function unanswered(asks: readonly Ask[], person: Known): Ask[] {
  return asks.filter(({ label, options, many, long, own }) => {
    const given = known(label, person, { long: !!long, list: !!options, ownOnly: !!own })?.value.trim();
    if (!given) return true;
    return !!options && !(many ? given.split("\n") : [given]).every(value => choice(options, value, label) >= 0);
  });
}
