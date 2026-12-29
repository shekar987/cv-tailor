"use client";

import { useEffect, useRef, type ReactNode } from "react";

export function SetupDrawer({
  open, onClose, practice, children,
}: {
  open: boolean;
  onClose: () => void;
  /** Null: the extension does not say. Nothing: no extension can run here, so there is nothing to practise with. */
  practice?: boolean | null;
  children: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
      if (event.key !== "Tab") return;
      // The page behind is covered, so past the last control comes the first, and the other way round.
      const stops = [...panelRef.current!.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href], summary")].filter(stop => !stop.matches(":disabled") && stop.checkVisibility());
      const at = stops.indexOf(document.activeElement as HTMLElement), end = event.shiftKey ? 0 : stops.length - 1;
      if (at !== -1 && at !== end) return;
      event.preventDefault();
      stops[event.shiftKey ? stops.length - 1 : 0]?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); before?.focus?.(); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="ad-setup" data-setup-drawer role="dialog" aria-modal="true" aria-labelledby="ad-setup-title">
      <div className="ad-setup-panel" ref={panelRef}>
        <div className="ad-setup-head">
          <h2 id="ad-setup-title">Setup</h2>
          <button ref={closeRef} type="button" className="ad-quiet" onClick={onClose}>Close</button>
        </div>
        {children}
        {practice !== undefined && <section>
          <h3>Practice only</h3>
          <p className="ad-note">
            {practice
              ? "Practice only is on. Forms are filled and nothing is sent."
              : (practice === false ? "Practice only is off: Send goes to the employer. " : "") + "Its switch is in the Jobhuntz extension. When it is on, forms are filled and nothing is sent."}
          </p>
        </section>}
      </div>
    </div>
  );
}
