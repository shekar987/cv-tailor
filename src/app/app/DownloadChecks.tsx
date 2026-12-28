import type { FactReport } from "@/lib/documentFacts";
import DraftLines from "../DraftLines";
import type { ReactNode } from "react";

export default function DownloadChecks({ groups, lines, letter, children, facts, confirmFact, remake }: {
  facts?: FactReport; confirmFact?: (key: string) => void;
  /** Shown while the CV is held: one way on that needs no editing. */
  remake?: ReactNode;
  groups: { items: string[] }[]; lines: string[]; letter: boolean; children?: ReactNode;
}) {
  const count = groups.reduce((sum, group) => sum + group.items.length, lines.length + Number(letter) + (facts?.issues.length ?? 0) + Number(!!facts?.notice));
  if (!count) return null;
  return (
    <details className="decision" data-honesty-warning open>
      <summary>Check {count} {count === 1 ? "thing" : "things"} before you download</summary>
      {facts?.notice && <p>{facts.notice}</p>}
      {facts && <DraftLines fixHere issues={facts.issues} onConfirm={key => confirmFact?.(key)} />}
      {facts?.held && remake}
      {lines.length > 0 && <p><strong>Check unverified wording</strong></p>}
      {lines.map((line, index) => <p key={index}>{line}</p>)}
      {children}
    </details>
  );
}
