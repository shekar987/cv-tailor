import type { ReactNode } from "react";

export default function ApplicationTools({children}: {children: ReactNode}) {
  return <details className="applicationTools">
    <summary>More</summary>
    {children}
  </details>;
}
