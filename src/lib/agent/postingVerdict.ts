// The verdict for one pasted link, from the same checks as Tailor and the Jobs page.
// The fit gate alone called a job "strong" that Tailor called a stretch.
import { payFloor, runFitGate, type FitGateOutput } from "../fitGate.ts";
import { compareGates, detectGates, normalizeEligibility } from "../knockouts.ts";
import { skipLabel } from "../todayView.ts";
import { buildTriageProfile, stretchReason, triageJd, triageLine } from "../triage/jdTriage.ts";

export function postingVerdict({ title, text, ats, existingApps, eligibility: saved, masterCv }: {
  title: string; text: string; ats: string; existingApps: { company: string; date_applied: string }[]; eligibility: unknown; masterCv: string;
}): FitGateOutput {
  const eligibility = normalizeEligibility(saved);
  const jobText = title && !text.startsWith(title) ? title + "\n" + text : text;
  const gate = runFitGate({ jobText, ats, existingApps, salaryFloor: payFloor(eligibility.salaryExpectation) });
  if (gate.verdict === "skip") return gate;
  const gates = compareGates(detectGates(jobText), eligibility);
  const hard = gates.find(item => item.verdict === "hard");
  if (hard) return { ...gate, verdict: "skip", reasons: [skipLabel(hard.reason)] };
  const triage = triageJd(jobText, buildTriageProfile(eligibility, masterCv));
  if (triage.verdict === "skip") return { ...gate, verdict: "skip", reasons: [triageLine(triage.hits[0])] };
  if (gate.verdict === "stretch") return gate;
  const stretch = gates.find(item => item.verdict === "soft")?.reason ?? stretchReason(triage, eligibility.yearsExperience);
  return stretch ? { ...gate, verdict: "stretch", reasons: [stretch] } : gate;
}
