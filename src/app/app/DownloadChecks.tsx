import type { ReactNode } from "react";

export default function DownloadChecks({ groups, lines, letter, children }: {
  groups: { items: string[] }[]; lines: string[]; letter: boolean; children?: ReactNode;
}) {
  const count = groups.reduce((sum, group) => sum + group.items.length, lines.length + Number(letter));
  if (!count) return null;
  return (
    <details className="decision" data-honesty-warning open>
      <summary>Check {count} {count === 1 ? "thing" : "things"} before you download</summary>
      {lines.length > 0 && <p><strong>Check unverified wording</strong></p>}
      {lines.map((line, index) => <p key={index}>{line}</p>)}
      {children}
    </details>
  );
}
