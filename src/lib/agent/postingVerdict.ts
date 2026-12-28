// The verdict for one pasted link, from the same checks as Tailor and the Jobs page.
// The fit gate alone called a job "strong" that Tailor called a stretch.
import { payFloor, runFitGate, type FitGateOutput } from "../fitGate.ts";
import { compareGates, detectGates, normalizeEligibility, openLanguage } from "../knockouts.ts";
import { checkForm, formGates } from "../formCheck.ts";
import { skipLabel } from "../todayView.ts";
import { buildTriageProfile, stretchReason, triageJd, triageLine } from "../triage/jdTriage.ts";

/** The question on the application form that no true answer passes, in one sentence, or null. */
export function formStop(questions: unknown, eligibility: unknown, place = ""): string | null {
  const stop = formGates(checkForm(questions, normalizeEligibility(eligibility), place)).find(item => item.state === "stop");
  if (!stop) return null;
  const asked = stop.question.length > 140 ? stop.question.slice(0, 139).trimEnd() + "…" : stop.question;
  return `The form asks “${asked}” ${stop.reason ?? "No choice on the form is true for you."}`;
}

/** Whether a job is held for the user. "ticked" is a tick on the Jobs page, which can be on a job
 *  nobody has checked yet, so it does not answer a question only the user can. */
export function waitsForUser(gate: Pick<FitGateOutput, "verdict" | "ask">, yes: boolean | "ticked"): boolean {
  return gate.verdict === "stretch" && (!yes || (yes === "ticked" && !!gate.ask));
}

/** A tap answers the question only when the question was on the screen. A job that was never checked,
 *  or was checked before we asked, has shown none, so the tap counts like a tick on the Jobs page. */
export function tapAnswers(events: ReadonlyArray<{ step?: string | null; data?: unknown }>): true | "ticked" {
  const shown = events.find(event => event.step === "fit_gate")?.data as { ask?: unknown } | null | undefined;
  return shown?.ask ? true : "ticked";
}

export function postingVerdict({ title, text, ats, existingApps, eligibility: saved, masterCv }: {
  title: string; text: string; ats: string; existingApps: { company: string; date_applied: string }[]; eligibility: unknown; masterCv: string;
}): FitGateOutput {
  const eligibility = normalizeEligibility(saved);
  const jobText = title && !text.startsWith(title) ? title + "\n" + text : text;
  const gate = runFitGate({ jobText, ats, existingApps, salaryFloor: payFloor(eligibility.salaryExpectation) });
  if (gate.verdict === "skip") return gate;
  const gates = compareGates(detectGates(jobText), eligibility, undefined, masterCv);
  const hard = gates.find(item => item.verdict === "hard");
  if (hard) return { ...gate, verdict: "skip", reasons: [skipLabel(hard.reason)] };
  const triage = triageJd(jobText, buildTriageProfile(eligibility, masterCv));
  if (triage.verdict === "skip") return { ...gate, verdict: "skip", reasons: [triageLine(triage.hits[0])] };
  const question = openLanguage(gates);
  if (question) return { ...gate, verdict: "stretch", reasons: [question, ...gate.reasons].slice(0, 3),
    ask: gates.some(item => item.verdict === "unknown" && item.gate.value.kind === "sponsorship" && !!item.gate.value.check) ? "visa" : gates.some(item => item.verdict === "unknown" && item.gate.value.kind === "language") ? "language" : "qualification" };
  if (gate.verdict === "stretch") return gate;
  const stretch = gates.find(item => item.verdict === "soft")?.reason ?? stretchReason(triage, eligibility.yearsExperience);
  return stretch ? { ...gate, verdict: "stretch", reasons: [stretch] } : gate;
}
