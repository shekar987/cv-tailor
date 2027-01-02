import { useEffect, useRef } from "react";
import Link from "next/link";
import { formGates } from "@/lib/formCheck";
import { openLanguage } from "@/lib/knockouts";
import { stretchReason, togetherOnce, triageLine } from "@/lib/triage/jdTriage";
import { VISA_PAY_READ_ON, visaSalary } from "@/lib/visaSalary";
import type { TailorView } from "./useTailor";

export function checkOutcome(status: number, body: Record<string, unknown> | null) {
  if ((status >= 400 && status < 500) || body?.limitReached ||
      ["provider_credit","provider_limit","user_key_limit","needs_openrouter_key","needs_keys","user_limit"].includes(String(body?.errorType))) return "stop";
  const gates = body?.knockouts as NonNullable<TailorView["gateExtras"]>["knockouts"];
  const result = body?.result;
  if (!status || status >= 500 || body?.error || !result || typeof result !== "object" ||
      Array.isArray(result) || !Object.keys(result).length ||
      !Array.isArray(gates?.verdicts) ||
      gates.verdicts.some(v => !v?.gate || typeof v.reason !== "string" || !["hard","soft","pass","unknown"].includes(v.verdict)) ||
      !validEvidence(body?.evidence) || !["apply","long_shot","skip"].includes(gates.read?.read)) return "continue";
  return "review";
}

function validEvidence(value: unknown) {
  if (value == null) return true;
  const items = (value as { items?: unknown }).items;
  return Array.isArray(items) && items.every(item => typeof item?.term === "string" &&
    (item.evidence == null || typeof item.evidence === "string"));
}

export const unchecked = { stamp: null, reason: "We couldn't check this job. Making your CV anyway.", items: [] };
export const localSkip = { stamp: null, reason: "We couldn't check this job. It may not suit you.", items: [], ask: true };
export type Receipt = ReturnType<typeof jobVerdict> | typeof unchecked | ReturnType<typeof uncheckedReceipt>;
export function autoContinue(receipt: Receipt) {
  return !!receipt && receipt.stamp !== "Skip" && !("ask" in receipt);
}

// What the application form adds to the verdict (lib/formCheck): a stop's exact question, or one line for a risk.
function formNote(view: TailorView) {
  const gate = formGates(view.formCheck)[0];
  if (!gate) return undefined;
  return gate.state === "stop" ? `The form asks: “${gate.question}”` : `The form asks about ${gate.topic}. ${gate.reason}`;
}
const formStop = (view: TailorView) => formGates(view.formCheck).find(i => i.state === "stop");

// The check could not run: what the job text and the form already say still counts.
export function uncheckedReceipt(view: TailorView) {
  const stop = formStop(view);
  if (stop?.reason) return { ...localSkip, reason: stop.reason, formNote: formNote(view) };
  return view.shownTriage?.verdict === "skip" ? localSkip : unchecked;
}

export function jobVerdict(view: TailorView) {
  const { gateRead, gateVerdicts, gateExtras, shownTriage } = view;
  if (!view.jobDescription.trim() || gateExtras?.companyHits?.jd !== view.jobDescription) return null;
  const stop = formStop(view);
  const skip = !!stop || gateRead === "skip" || shownTriage?.verdict === "skip" || view.companyBlocks;
  const against = stretchReason(shownTriage, view.eligibility?.yearsExperience);
  // Only the user knows if they speak it, or hold the qualification, so this waits for them: no CV is made by itself.
  const language = skip ? undefined : openLanguage(gateVerdicts);
  // Pay under the least a visa usually needs is a stretch for a person who needs a sponsor now, and a note for one who will later.
  const status = view.eligibility?.rightToWork?.status;
  const pay = visaSalary(view.jobDescription, view.gateInfo?.role || view.importedJob?.title || "", view.gateInfo?.company || view.importedJob?.company || "", status);
  const lowPay = !skip && pay?.under && status === "needs_sponsorship" ? pay.text : undefined;
  const stretch = !!language || !!lowPay || gateRead === "long_shot" || !!against || view.seniorityBlocks || view.gapBlocks;
  const stamp = skip ? "Skip" : stretch ? "Stretch" : "Apply";
  const sponsorship = gateVerdicts.find(g => g.gate.category === "sponsorship" && g.verdict === "hard");
  // A missing main tool is named. It never changes the stamp, so Jobs and Tailor say the same.
  const tool = shownTriage?.hits.find(h => h.rule === "tool_required");
  const toolLine = tool && triageLine(tool);
  const match = gateExtras.evidence?.items.find(item => item.evidence?.trim());
  const reason = sponsorship?.reason || stop?.reason || language || gateVerdicts.find(g => g.verdict === (skip ? "hard" : "soft"))?.reason ||
    (skip && shownTriage?.hits[0] && triageLine(shownTriage.hits[0])) || (stretch && against) || (view.seniorityBlocks && gateExtras?.seniority?.reason) ||
    (skip ? "Check the job requirements before applying." : stretch ? "Your CV may not cover every requirement." : toolLine ? toolLine : match ? `Your CV shows ${match.term}.` : "We found nothing in this advert that rules you out.");
  // The same for a rule they have not answered on My CV, such as clearance or contract work.
  const question = skip ? undefined : togetherOnce([language, ...(shownTriage?.hits ?? []).filter(hit => hit.ask).map(triageLine)]) || undefined;
  const asked = question ? { ask: true } : {};
  const shown = question ?? lowPay ?? (reason === toolLine ? reason : reason.split(/(?<=[.!?])\s/)[0]);
  return { ...asked, stamp, formNote: formNote(view), sponsorNote: gateExtras.sponsorNote, reason: shown,
    missingTool: !!toolLine && shown === toolLine,
    pay: pay ? { note: pay.text === shown ? undefined : pay.text, url: pay.url } : undefined, items: gateExtras?.evidence?.items ?? [] };
}

type Question = {
  number: number; total: number; name: string; quote: string; saving: boolean; error?: string;
  answer: TailorView["answerGap"]; skip: () => void;
};

function ToolQuestion({question:q}: {question: Question}) {
  const prompt = useRef<HTMLHeadingElement>(null);
  useEffect(() => { prompt.current?.focus({preventScroll:true}); }, [q.name]);
  return <div className="tool-question">
    {q.total > 1 && <p>Question {q.number} of {q.total}</p>}
    <div className="tool-source">{q.quote && <strong>THE ADVERT SAYS</strong>}<span>Not found in your CV</span></div>
    {q.quote && <blockquote>“{q.quote}”</blockquote>}
    <h2 tabIndex={-1} ref={prompt}>Have you used {q.name}?</h2>
    <p>Saying no is fine. We only write what is true.</p>
    <div className="tailor-row">
      {([["Used at work","production"],["Used in a project","project"],["Studied it","familiar"],["Not yet",null]] as const)
        .map(([label,level]) => <button key={label} type="button" className="claimChip"
          disabled={q.saving} onClick={() => void q.answer(q.name,level)}>{label}</button>)}
    </div>
    {q.error && <p role="alert">{q.error}</p>}
    <button type="button" className="inlineLink" disabled={q.saving} onClick={q.skip}>Skip, make my CV</button>
  </div>;
}

export default function Checking({ receipt, choose, proceed, busy, idle, question }: {
  receipt: Receipt | null;
  choose: () => void;
  proceed: () => void;
  busy?: boolean;
  idle?: boolean;
  question?: Question;
}) {
  const heading = question ? (question.total === 1 ? "1 quick question" : question.total+" quick questions")
    : busy ? "Writing your CV"
    : idle ? "Your CV is ready"
    : receipt && !autoContinue(receipt) ? "Choose another job or make your CV"
    : "Checking the job";
  return (
    <section className="tailor-sheet check-job">
      <h1 aria-live="polite" aria-atomic="true">{heading}</h1>
      {question && <ToolQuestion question={question} />}
      {!receipt ? <div className="checking-line" role="progressbar" aria-label="Checking" /> : <>
        <div className="job-verdict">
          {receipt.stamp && <strong data-stamp={receipt.stamp}>{receipt.stamp === "Apply" ? "FITS" : receipt.stamp}</strong>}
          <p>{receipt.reason}{"missingTool" in receipt && receipt.missingTool && <>{" "}
            <small><Link className="inlineLink" href="/customize#master-cv" target="_blank" rel="noopener noreferrer">Used it? Add it</Link></small>
          </>}</p>
        </div>
        {"formNote" in receipt && receipt.formNote && <p className="gateNote" data-form-note>{receipt.formNote}</p>}
        {"sponsorNote" in receipt && receipt.sponsorNote && <div className="gateNote">
          <p>{receipt.sponsorNote}</p>
          <small>Contains public sector information licensed under the Open Government Licence v3.0.</small>
        </div>}
        {"pay" in receipt && receipt.pay && <div className="gateNote" data-pay-note>
          {receipt.pay.note && <p>{receipt.pay.note}</p>}
          <small>Amounts from <a href={receipt.pay.url} target="_blank" rel="noopener noreferrer">GOV.UK</a>, read on {VISA_PAY_READ_ON}.</small>
        </div>}
        {!autoContinue(receipt) && !busy && !idle && !question && <div className="tailor-row">
          <button className="tailor-primary" onClick={choose}>Choose another job</button>
          <button className="inlineLink" onClick={proceed}>Make it anyway</button>
        </div>}
        <EvidenceCard items={receipt.items} stamp={receipt.stamp} />
        {/* A new tab: a run may be going on this page. */}
        {receipt.stamp && <Link className="inlineLink" href="/how-we-check" target="_blank" rel="noopener noreferrer">How we check</Link>}
      </>}
    </section>
  );
}

type Proof = { term: string; evidence?: string | null };

export function EvidenceCard({items, stamp, compact}: {
  items?: Proof[]; stamp?: string | null; compact?: boolean;
}) {
  if (!Array.isArray(items) || !items.length) return null;
  const seen = new Set<string>();
  const used = new Set<string>();
  // Three different CV lines are stronger proof than one line repeated, and any
  // proof comes before a gap. The sort keeps the advert's order within a rank.
  const rows = items.filter(item => {
    const key = item?.term?.trim().toLowerCase();
    if (!key || key.includes("%") || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(item => {
    const line = item.evidence?.trim();
    const rank = !line ? 2 : used.has(line) ? 1 : 0;
    if (line) used.add(line);
    return {...item, rank};
  }).sort((a,b) => a.rank - b.rank).slice(0,3);
  if (!rows.length) return null;
  const heading = stamp === "Skip" ? "Why we would skip this"
    : stamp === "Stretch" ? "What you have, and what is missing"
    : stamp === "Apply" ? "Why you can win" : "What the job asks for";
  return <section className={compact ? "job-proof compact" : "job-proof"}>
    <h2>{heading}</h2>
    <ul>{rows.map(({term,evidence}) => (
      <li key={term}><strong>{term}</strong><span>{evidence?.trim() || "Not in your CV yet"}</span></li>
    ))}</ul>
  </section>;
}
