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
export type Receipt = ReturnType<typeof jobVerdict> | typeof unchecked | typeof localSkip;
export function autoContinue(receipt: Receipt) {
  return !!receipt && receipt.stamp !== "Skip" && !("ask" in receipt);
}

export function jobVerdict(view: TailorView) {
  const { gateRead, gateVerdicts, gateExtras, shownTriage } = view;
  if (!view.jobDescription.trim() || gateExtras?.companyHits?.jd !== view.jobDescription) return null;
  const skip = gateRead === "skip" || shownTriage?.verdict === "skip" || view.companyBlocks;
  const stretch = gateRead === "long_shot" || shownTriage?.verdict === "review" || view.seniorityBlocks || view.gapBlocks;
  const stamp = skip ? "Skip" : stretch ? "Stretch" : "Apply";
  const sponsorship = gateVerdicts.find(g => g.gate.category === "sponsorship" && g.verdict === "hard");
  const match = gateExtras.evidence?.items.find(item => item.evidence?.trim());
  const reason = sponsorship?.reason || gateVerdicts.find(g => g.verdict === (skip ? "hard" : "soft"))?.reason ||
    ((skip || stretch) && shownTriage?.reasons[0]) || (view.seniorityBlocks && gateExtras?.seniority?.reason) ||
    (skip ? "Check the job requirements before applying." : stretch ? "Your CV may not cover every requirement." : match ? `Your CV shows ${match.term}.` : "We found nothing in this advert that rules you out.");
  return { stamp, sponsorNote: gateExtras.sponsorNote, reason: reason.split(/(?<=[.!?])\s/)[0], items: gateExtras?.evidence?.items.slice(0, 4) ?? [] };
}

export default function Checking({ receipt, choose, proceed, busy }: {
  receipt: Receipt | null;
  choose: () => void;
  proceed: () => void;
  busy?: boolean;
}) {
  return (
    <section className="tailor-sheet check-job" aria-live="polite">
      <h1>Checking the job</h1>
      {!receipt ? <div className="checking-line" role="progressbar" aria-label="Checking" /> : <>
        <div className="job-verdict">
          {receipt.stamp && <strong data-stamp={receipt.stamp}>{receipt.stamp}</strong>}
          <p>{receipt.reason}</p>
        </div>
        {"sponsorNote" in receipt && receipt.sponsorNote && <div className="gateNote">
          <p>{receipt.sponsorNote}</p>
          <small>Contains public sector information licensed under the Open Government Licence v3.0.</small>
        </div>}
        {!autoContinue(receipt) && !busy && <div className="tailor-row">
          <button className="tailor-primary" onClick={choose}>Choose another job</button>
          <button className="inlineLink" onClick={proceed}>Make it anyway</button>
        </div>}
        <ul>{receipt.items.map(({term, evidence},i) => (
          <li key={i} style={{ animationDelay: (i + 1) * 180 + "ms" }}>
            <strong>{term}</strong><span>{evidence || "Not in your CV yet"}</span>
          </li>
        ))}</ul>
      </>}
    </section>
  );
}
