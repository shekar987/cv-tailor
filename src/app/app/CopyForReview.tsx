"use client";

import { useState } from "react";
import { copyReview } from "@/lib/reviewPack";
import type { TailorView } from "./useTailor";

export default function CopyForReview({view}: {view: TailorView}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function copy() {
    setBusy(true);
    setMessage("");
    const status = await copyReview(view.resultJd ?? view.jobDescription, () => {
      const root = view.previewRef.current?.getRoot();
      if (!root) throw new Error("Missing CV");
      const printedName = root.querySelector(".cvName")?.textContent?.trim() ?? "";
      // Read live text rather than the generated draft. The contact row
      // includes display labels for links which are not part of the CV body.
      const contact = root.querySelector<HTMLElement>(".cvContact")?.innerText;
      const cv = contact ? root.innerText.replace(contact, "") : root.innerText;
      const letter = view.coverRef.current?.collectText(true);
      return {cv, letter, printedName};
    }, view.displayProfile, text => navigator.clipboard.writeText(text));
    setMessage(status);
    setBusy(false);
  }

  return <div>
    <button type="button" className="inlineLink" disabled={busy} onClick={copy}>Copy for review</button>
    {message && <p role="status">{message}</p>}
  </div>;
}
