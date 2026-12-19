import type { ReactNode } from "react";

export default function ApplicationTools({children}: {children: ReactNode}) {
  return <details className="applicationTools" onToggle={event => {
    if (event.currentTarget.open) event.currentTarget.scrollIntoView({block: "start"});
  }}>
    <summary>More</summary>
    {children}
  </details>;
}
