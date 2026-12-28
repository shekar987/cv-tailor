import type { FactIssue } from "@/lib/documentFacts";

export const CV_CHANGED = "Your main CV has changed since this draft.";

/** Lines of a finished CV that do not match the main CV, each with the reason in plain words. */
export default function DraftLines({ issues, onConfirm, quiet, fixHere }: {
  issues: readonly FactIssue[];
  onConfirm?: (key: string) => void;
  /** A list to read, with nothing to answer. */
  quiet?: boolean;
  /** An edit in the preview is checked again here, so it can put a line right. */
  fixHere?: boolean;
}) {
  return <>{issues.map(issue => (
    <div key={issue.key} data-draft-line style={{overflowWrap:"anywhere",margin:"var(--space-3) 0"}}>
      <p><strong>{issue.where}</strong> “{issue.placed?.bullet ?? issue.line}”</p>
      <p>{issue.placed
        ? <>This line is under {issue.placed.printedUnder}. Your main CV has it under {issue.placed.belongsTo}{issue.placed.source === issue.placed.bullet ? "." : <>: “{issue.placed.source}”</>}</>
        : issue.source ? <>Your main CV says “{issue.source}”</> : "We couldn't find this in your main CV."}</p>
      {!quiet && (issue.confirm
        ? onConfirm && <button type="button" className="inlineLink" onClick={() => onConfirm(issue.key)}>It is correct</button>
        : fixHere && <p>Correct this line in the preview before downloading.</p>)}
    </div>
  ))}</>;
}

/** Lines the main CV no longer has. They never hold a download. */
export function ChangedLines({ issues }: { issues: readonly FactIssue[] }) {
  if (!issues.length) return null;
  return (
    <details className="fitEvidence" data-cv-changed>
      <summary>{CV_CHANGED} See {issues.length === 1 ? "the line" : `the ${issues.length} lines`}</summary>
      <DraftLines issues={issues} quiet />
    </details>
  );
}
