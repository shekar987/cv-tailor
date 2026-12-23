"use client";

import Button from "@/components/ui/Button";

// PDF and Word as two buttons. The CV's PDF is the page's filled action;
// Word, and both of the letter's, stay outlined. `label` ("Download CV" /
// "Download letter") is the accessible name so the two toolbars differ.
export default function DownloadButton({
  onPdf,
  onWord,
  busy = false,
  disabled = false,
  disabledReason,
  label = "Download",
  primary = false,
  compact = false,
}: {
  onPdf: () => void;
  onWord: () => void;
  busy?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  label?: string;
  primary?: boolean;
  compact?: boolean;
}) {
  const held = busy || disabled;
  const reason = disabled && !busy ? disabledReason : undefined;
  return (
    <div className="dlWrap">
      <Button
        type="button"
        className={primary ? "dlBtn dlBtn--primary" : "dlBtn"}
        variant={primary ? "primary" : "secondary"}
        onClick={onPdf}
        disabled={held}
        title={reason}
        aria-busy={busy || undefined}
        aria-label={busy ? `Generating the ${label} PDF` : `${label} as PDF`}
        data-download="pdf"
      >
        {busy ? "Generating…" : compact ? "Download CV" : "Download PDF"}
      </Button>
      <Button
        type="button"
        variant="secondary"
        className="dlBtn"
        onClick={onWord}
        disabled={held}
        title={reason}
        aria-busy={busy || undefined}
        aria-label={busy ? `Generating the ${label} Word document` : `${label} as Word`}
        data-download="word"
      >
        {busy ? "Generating…" : compact ? "Word" : "Download Word"}
      </Button>
      {compact && <a className="inlineLink" href="#cover-letter" onClick={event => {
        const letter = document.getElementById("cover-letter");
        if (!(letter instanceof HTMLDetailsElement)) return;
        event.preventDefault();
        const more = letter.parentElement?.closest("details");
        if (more) more.open = true;
        letter.open = true;
        letter.querySelector("summary")?.focus({ preventScroll: true });
        letter.scrollIntoView({ block: "start", behavior: "instant" });
      }}>Cover letter</a>}
    </div>
  );
}
