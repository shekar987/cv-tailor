import type { FactReport } from "@/lib/documentFacts";
import type { ReactNode } from "react";

export default function DownloadChecks({ groups, lines, letter, children, facts, confirmFact }: {
  facts?: FactReport; confirmFact?: (key: string) => void;
  groups: { items: string[] }[]; lines: string[]; letter: boolean; children?: ReactNode;
}) {
  const count = groups.reduce((sum, group) => sum + group.items.length, lines.length + Number(letter) + (facts?.issues.length ?? 0) + Number(!!facts?.notice));
  if (!count) return null;
  return (
    <details className="decision" data-honesty-warning open>
      <summary>Check {count} {count === 1 ? "thing" : "things"} before you download</summary>
      {facts?.notice && <p>{facts.notice}</p>}
      {facts?.issues.map(issue => (
        <div key={issue.key} style={{overflowWrap:"anywhere"}}>
          <p><strong>{issue.where}</strong> “{issue.line}”</p>
          <p>{issue.source ? <>Your main CV says “{issue.source}”</> : "We couldn't find this in your main CV."}</p>
          {issue.confirm
            ? <button type="button" className="inlineLink" onClick={() => confirmFact?.(issue.key)}>It is correct</button>
            : <p>Correct this line in the preview before downloading.</p>}
        </div>
      ))}
      {lines.length > 0 && <p><strong>Check unverified wording</strong></p>}
      {lines.map((line, index) => <p key={index}>{line}</p>)}
      {children}
    </details>
  );
}
