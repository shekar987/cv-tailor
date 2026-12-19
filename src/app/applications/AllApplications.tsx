import { flushSync } from "react-dom";
import { useEffect, useState, type ReactNode } from "react";
import { openInitially } from "@/lib/needsYou";

const key = "applications.list.open";
export function useApplicationList(ready: boolean, due: number) {
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => {
    if (!ready || open !== null) return;
    let saved = null;
    try { saved = localStorage.getItem(key); } catch { /* private browsing */ }
    setOpen(openInitially(saved, due, !!(location.search || location.hash)));
  }, [ready, due, open]);

  function toggle() {
    const next = !open;
    if (document.startViewTransition && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      document.startViewTransition(() => flushSync(() => setOpen(next)));
    } else {
      setOpen(next);
    }
    try { localStorage.setItem(key, next ? "open" : "closed"); } catch { /* session only */ }
  }
  return { open: !!open, toggle, reveal: () => setOpen(true) };
}

export default function AllApplications({total, open, toggle, children}: {
  total: number; open: boolean; toggle: () => void; children: ReactNode;
}) {
  return <section id="all-applications">
    <h2><button className="allToggle" aria-controls="all-jobs" aria-expanded={open} onClick={toggle}>
      All applications · {total}<span aria-hidden="true">{open ? "−" : "+"}</span>
    </button></h2>
    <div id="all-jobs" hidden={!open}>{children}</div>
  </section>;
}
