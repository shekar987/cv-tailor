"use client";

// A rejected row's "Ask for a person to review it" (JH-90): the facts, an email to copy,
// and an optional line in the notes. Every word is lib/humanReview.
import { useState } from "react";
import Button from "@/components/ui/Button";
import StatusText from "@/components/ui/StatusText";
import Textarea from "@/components/ui/Textarea";
import { ICO_REVIEW_URL, REVIEW_FACTS, reviewRequest, tidyRequest, type ReviewRow } from "@/lib/humanReview";
import { copyText } from "../app/next/planUi";

export default function AskForReview({ row, onNote, onClose }: {
  row: ReviewRow;
  /** Adds the line to the notes: the error to show, or null. */
  onNote: () => Promise<string | null>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(() => reviewRequest(row));
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState("");

  async function copy() {
    const ok = await copyText(tidyRequest(draft));
    setCopied(ok);
    setError(ok ? "" : "Could not copy it. Select the text and copy it yourself.");
  }

  async function addNote() {
    setNote("saving");
    const message = await onNote();
    setNote(message ? "idle" : "saved");
    setError(message ?? "");
  }

  return (
    <div className="appsPanel" data-ask-review>
      <div className="appsPanelHead">
        <span className="appsPanelTitle">Ask for a review</span>
        <button type="button" className="appsActionBtn" onClick={onClose}>Close</button>
      </div>
      <p className="cvHelp">
        {REVIEW_FACTS}{" "}
        <a className="inlineLink" href={ICO_REVIEW_URL} target="_blank" rel="noopener noreferrer">Read the ICO&apos;s guidance</a>
      </p>
      <Textarea
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setCopied(false);
        }}
        rows={14}
        aria-label="Email to copy"
      />
      <p className="cvHelp">Add your own point on the empty line if you have one. We do not send it: you choose who to send it to.</p>
      <div className="actions">
        <Button variant="secondary" onClick={() => void copy()} data-review-copy>{copied ? "Copied" : "Copy email"}</Button>
        {note === "saved" ? <span className="cvHelp" role="status">Added to your notes.</span> : (
          <Button variant="ghost" onClick={() => void addNote()} disabled={note === "saving"} data-review-note>
            {note === "saving" ? "Saving…" : "Note that I asked"}
          </Button>
        )}
        {error && <StatusText as="span" role="alert">{error}</StatusText>}
      </div>
    </div>
  );
}
