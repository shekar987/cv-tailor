"use client";

import { useEffect, useRef, useState } from "react";
import StatusText from "@/components/ui/StatusText";
import { MAX_UPLOAD_BYTES, UPLOAD_TOO_LARGE } from "@/lib/limits";

// Upload a CV file and hand the extracted text back to the caller. This does NOT
// save anything: the text lands in the existing master-CV textarea so the user
// reviews and edits it first, and saving still goes through the normal flow.
// Parsing happens server-side in /api/parse-cv, unless the page passes `read`: on /try
// nobody has an account yet, so the file is read in the browser and never sent.

const ACCEPT = ".pdf,.docx,.txt";
const ACCEPT_RE = /\.(pdf|docx|txt)$/i;
const MAX_BYTES = MAX_UPLOAD_BYTES;

export default function CvUpload({
  onExtracted,
  disabled = false,
  busyTitle = "Reading your CV…",
  onBusyChange,
  read,
}: {
  onExtracted: (text: string, meta: { filename: string; characters: number }) => void;
  disabled?: boolean;
  /** Shown in the drop zone while the file is being read. My CV keeps the default. */
  busyTitle?: string;
  /** Fired when a read starts and when it finishes, including a rejected file. */
  onBusyChange?: (busy: boolean) => void;
  /** Reads the file here instead of sending it. Throws an Error whose message is for the user. */
  read?: (file: File) => Promise<string>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  // dragenter/dragleave fire for every child element crossed, so a plain
  // boolean flickers; a depth counter only clears when the pointer truly leaves.
  const dragDepth = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onBusyChangeRef = useRef(onBusyChange);
  onBusyChangeRef.current = onBusyChange;
  useEffect(() => {
    onBusyChangeRef.current?.(busy);
  }, [busy]);
  const [dragging, setDragging] = useState(false);

  async function handleFile(file: File) {
    setError(null);

    // Cheap client-side checks so an obviously wrong file never leaves the
    // browser (drag-and-drop bypasses the input's accept list). The server
    // sniffs the real bytes regardless.
    if (!ACCEPT_RE.test(file.name)) {
      setError("Upload a PDF, Word (.docx) or .txt file.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError(UPLOAD_TOO_LARGE);
      return;
    }

    setBusy(true);
    if (read) {
      try {
        // Two frames, so "Reading your CV" is on the screen before the work starts.
        await new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next)));
        const text = await read(file);
        onExtracted(text, { filename: file.name, characters: text.length });
      } catch (problem) {
        setError(problem instanceof Error && problem.name === "CvParseError" ? problem.message
          : "We could not read that file here. Please paste your CV text instead.");
      } finally {
        setBusy(false);
        if (inputRef.current) inputRef.current.value = "";
      }
      return;
    }
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/parse-cv", { method: "POST", body });
      // The host's own refusal of an oversized body is plain text, not JSON.
      if (res.status === 413) {
        setError(UPLOAD_TOO_LARGE);
        return;
      }

      // A non-JSON body (proxy error, HTML error page) must not throw past the
      // finally block and leave the button stuck on "Reading…".
      let data: { text?: string; characters?: number; error?: string } = {};
      try {
        data = await res.json();
      } catch {
        setError("Something went wrong reading that file. Please try again.");
        return;
      }

      if (!res.ok) {
        setError(data.error || "Could not read that file. Please paste your CV text instead.");
        return;
      }
      if (!data.text) {
        setError("No text could be read from that file. Please paste your CV text instead.");
        return;
      }

      onExtracted(data.text, { filename: file.name, characters: data.characters ?? data.text.length });
    } catch {
      // Network failure, offline, aborted request.
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
      // Clear the input so re-selecting the same file fires onChange again.
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const inert = disabled || busy;

  return (
    <div className="uploadBlock">
      <div
        className={`dropZone${dragging ? " dragging" : ""}${busy ? " busy" : ""}`}
        onDragEnter={(e) => {
          e.preventDefault();
          dragDepth.current += 1;
          if (!inert) setDragging(true);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={() => {
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          if (inert) return;
          const file = e.dataTransfer.files?.[0];
          if (file) handleFile(file);
        }}
      >
        {/* Covers the zone so a drop anywhere lands on it; tabIndex -1 keeps
            this invisible control out of the keyboard order — the visible
            "Upload a file" button is the focusable affordance. */}
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="dropInput"
          tabIndex={-1}
          aria-hidden="true"
          disabled={inert}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleFile(file);
          }}
        />
        <span className="srOnly" role="status">{busy ? busyTitle : ""}</span>
        <div className="dropInner">
          {busy ? (
            <>
              <span className="dropSpinner" aria-hidden="true" />
              <span className="dropTitle">{busyTitle}</span>
              <span className="dropHint">Reading the text. This usually takes a few seconds.</span>
            </>
          ) : (
            <>
              <span className="dropTitle">
                <button
                  type="button"
                  className="dropBrowse"
                  disabled={disabled}
                  onClick={() => inputRef.current?.click()}
                >
                  Upload a file
                </button>
                <span className="dropOr"> or drag it here</span>
              </span>
              <span className="dropHint">PDF, Word (.docx) or .txt, up to 4MB</span>
            </>
          )}
        </div>
      </div>
      {error && <StatusText role="alert" className="uploadError">{error}</StatusText>}
    </div>
  );
}
