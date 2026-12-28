import { Children, type ReactNode } from "react";

/** What a job offers beside its next step (JH-127). With nothing to offer, nothing is shown. */
export function More({ about, children }: { about: string; children: ReactNode }) {
  if (!Children.toArray(children).length) return null;
  return (
    <details className="ad-rest">
      <summary>More<span className="srOnly"> for {about}</span></summary>
      <div className="ad-links">{children}</div>
    </details>
  );
}
