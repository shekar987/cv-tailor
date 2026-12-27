"use client";

import type { ReactNode } from "react";

export function SetupDrawer({
  open, onClose, practiceOn, children,
}: {
  open: boolean;
  onClose: () => void;
  practiceOn: boolean;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="ad-setup" data-setup-drawer role="dialog" aria-modal="true" aria-labelledby="ad-setup-title">
      <div className="ad-setup-panel">
        <div className="ad-setup-head">
          <h2 id="ad-setup-title">Setup</h2>
          <button type="button" className="ad-quiet" onClick={onClose}>Close</button>
        </div>
        <section>
          <h3>Practice only</h3>
          <p className="ad-note">
            {practiceOn
              ? "Practice only is on. Forms are filled and nothing is sent."
              : "Practice only is switched in the Jobhuntz extension. When it is on, forms are filled and nothing is sent."}
          </p>
        </section>
        {children}
      </div>
    </div>
  );
}
