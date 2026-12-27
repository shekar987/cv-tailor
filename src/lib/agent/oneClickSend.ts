// "Apply in one click": the click the user already made may send a filled form, but only
// when nothing on it needs their own eyes. Everything here can only stop a form, never
// send one: the extension still compares the form with the review before it presses Submit.
import type { FormReview } from "../../../extension/src/lib/formReview.ts";
import { rightToWorkStatement } from "../rightToWorkText.ts";
import { ownEyes, privacyOnly } from "./ownEyes.ts";
import { buildAnswerBank, type AnswerFacts } from "../answerBank.ts";

/** Said for a CV made before 27 December 2026, which had the name and no email, projects or education. */
export const OLD_CV = "This CV was made before an update and is not complete. Make a new one.";

/** Said when lines our check flagged have not been ticked by the user. */
export const UNCHECKED_CV = "Some lines in this CV still need your check. Cancel this job, press Retry, then tick them.";

/** A click counts for this long. After that the user looks again. */
export const CLICK_LASTS_MS = 60 * 60_000;
export const clickCounts = (at: string | null | undefined, now = Date.now()) => {
  const age = now - Date.parse(at ?? "");
  return Number.isFinite(age) && age >= -60_000 && age <= CLICK_LASTS_MS;
};

const short = (label: string) => `“${label.length > 90 ? label.slice(0, 89).trimEnd() + "…" : label}”`;

/** Why this filled form needs the user's own look first. Empty: the click may send it. */
export function oneClickStops(review: FormReview | null | undefined, rules: { notices: boolean }): string[] {
  if (!review) return ["We could not read this form."];
  if (review.blocks.length) return review.blocks;
  if (review.asks.length) return ["This form asks something only you can answer."];
  // Only an extension that says which answers are ours may send without a look.
  if (!review.sources) return ["Update the Jobhuntz extension to apply in one click. Until then, check this one and press Send."];
  const stops: string[] = [];
  for (const { label, value, found } of review.filled) {
    if (found && label === "The other questions") {
      stops.push("You answered questions in the form’s tab, so this one waits for your Send.");
      continue;
    }
    const kind = ownEyes(label);
    if (kind) stops.push(`This form has ${kind}: ${short(label)}`);
    else if (found) stops.push(`The form already had an answer that we did not write: ${short(`${label}: ${value}`)}`);
    // Honest, and almost always the end of the application: the user decides, not a click.
    else if (/\bright to work\b|\b(?:eligible|entitled|authori[sz]ed|permitted|allowed) to work\b/i.test(label) && /^no\b/i.test(value.trim()))
      stops.push(`Your true answer to ${short(label)} is No.`);
  }
  for (const { label, value } of review.consents) {
    if (!privacyOnly(label, value)) stops.push(`This form asks you to agree to something: ${short(label)}`);
    else if (!rules.notices) stops.push(`This form has a privacy notice to accept: ${short(label)}`);
  }
  return [...new Set(stops)];
}

export type RuleLine = { label: string; value: string | null; fix: string };
type Person = { name?: string; email?: string; phone?: string; location?: string; linkedin?: string; github?: string; website?: string; education?: { degree: string; dates: string }[] } | null;
const DETAILS = "/customize#your-details", ANSWERS = "/customize#eligibility";

/** What Jobhuntz tells an employer without asking again, in the order a form asks it. */
export function applyRules(person: Person, facts: AnswerFacts, now = new Date()): { lines: RuleLine[]; missing: string[]; check: string[] } {
  const own = (value?: string | null) => value?.trim() || null;
  const bank = new Map(buildAnswerBank(facts).map(entry => [entry.key, entry.answer]));
  const lines: RuleLine[] = [
    { label: "Name", value: own(person?.name), fix: DETAILS },
    { label: "Email", value: own(person?.email), fix: DETAILS },
    { label: "Phone", value: own(person?.phone), fix: DETAILS },
    { label: "Where you live", value: own(person?.location), fix: DETAILS },
    { label: "Links", value: own([person?.linkedin, person?.github, person?.website].filter(Boolean).join(" · ")), fix: DETAILS },
    { label: "Right to work in the UK", value: bank.get("right_to_work") ?? null, fix: ANSWERS },
    { label: "Sponsorship, now or in the future", value: bank.get("sponsorship_future") ?? null, fix: ANSWERS },
    { label: "Your visa in one sentence", value: rightToWorkSentence(facts), fix: ANSWERS },
    { label: "When you can start", value: bank.get("start_date") ?? null, fix: ANSWERS },
    { label: "Full time", value: bank.get("full_time") ?? null, fix: ANSWERS },
    { label: "Pay you ask for", value: bank.get("salary_expectation") ?? null, fix: ANSWERS },
  ];
  const needed = new Set(["Name", "Email", "Phone", "Right to work in the UK", "Sponsorship, now or in the future"]);
  return { lines, check: studyCheck(person?.education ?? [], facts, now), missing: lines.filter(line => !line.value && needed.has(line.label)).map(line => line.label) };
}
const MONTHS = "january february march april may june july august september october november december".split(" ");
/** A course that ends after the day the user says they can start full time. Both can be true, so this only asks them to look. */
function studyCheck(education: { degree: string; dates: string }[], facts: AnswerFacts, now: Date): string[] {
  if (facts.canWorkFullTime !== "yes" || facts.availability.status === "unknown") return [];
  const today = now.getFullYear() * 12 + now.getMonth();
  const from = /^(\d{4})-(\d{2})$/.exec(facts.availability.from ?? "");
  const start = facts.availability.status === "from" && from ? Number(from[1]) * 12 + Number(from[2]) - 1 : today;
  return education.flatMap(({ degree, dates }) => {
    const [, month, year] = [...dates.matchAll(/(?:\b([a-z]{3,9})\.?\s+)?\b(20\d{2})\b/gi)].at(-1) ?? [];
    if (!year) return [];
    const at = month ? MONTHS.findIndex(name => name.startsWith(month.slice(0, 3).toLowerCase())) : -1;
    // With a year alone, only a later year is sure to end after the start.
    const ends = Number(year) * 12 + Math.max(at, 0);
    if (ends <= Math.max(start, today)) return [];
    const when = at >= 0 ? `${MONTHS[at][0].toUpperCase()}${MONTHS[at].slice(1)} ${year}` : year;
    return [`Your CV says ${degree.trim() ? `your ${degree.trim()}` : "a course"} ends in ${when}. You tell employers you can start before that and work full time. If that is right, carry on.`];
  }).slice(0, 1);
}
function rightToWorkSentence(facts: AnswerFacts) {
  return rightToWorkStatement({ ...facts, rightToWork: { ...facts.rightToWork, countries: facts.rightToWork.countries ?? [],
    permissionEnds: facts.rightToWork.permissionEnds ?? null } }).rtwSentence || null;
}

/** One line after a run, so nobody has to read three lists to know what happened. */
export function runSummary(rows: { status: string; extension?: { status?: string } | null }[]): string {
  const count = (test: (row: typeof rows[number]) => boolean) => rows.filter(test).length;
  const sent = count(row => row.status === "submitted");
  const unsure = count(row => row.status === "needs_human" && row.extension?.status === "check_needed");
  const yours = count(row => row.status === "needs_human" && row.extension?.status !== "check_needed");
  const look = count(row => row.status === "dry_run_done");
  const rest = rows.length - sent - unsure - yours - look;
  const say = (n: number, one: string, more: string) => n ? [`${n} ${n === 1 ? one : more}`] : [];
  const parts = [
    ...say(sent, "application sent and saved in your tracker", "applications sent and saved in your tracker"),
    ...say(yours, "needs you", "need you"),
    ...say(look, "waits for your look before it is sent", "wait for your look before they are sent"),
    ...say(unsure, "was submitted without a confirmation, so check your email", "were submitted without a confirmation, so check your email"),
    ...say(rest, "was not filled", "were not filled"),
  ];
  return parts.length ? parts.join(". ") + "." : "";
}

/** "1 min 40 s", from the click to the employer's confirmation. */
export function tookText(from: string | null | undefined, to: string | null | undefined): string | null {
  const seconds = Math.round((Date.parse(to ?? "") - Date.parse(from ?? "")) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > 7200) return null;
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} s` : ""}`;
}

/** The newest press on each job that nothing has cleared since. */
export function livePress(events: { step: string | null; ts: string }[]): string | null {
  const last = events.filter(e => e.step === "one_click" || e.step === "one_click_off").sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))[0];
  return last?.step === "one_click" ? last.ts : null;
}

/** One job at each employer in a run. The rest stay in the queue. */
export function onePerEmployer<T extends { company: string | null }>(jobs: T[], same: (a: string, b: string) => boolean) {
  const run: T[] = [], later: T[] = [];
  for (const job of jobs)
    (job.company && run.some(row => row.company && same(row.company, job.company!)) ? later : run).push(job);
  return { run, later };
}
