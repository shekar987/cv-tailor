import { useState } from "react";
import CvUpload from "../CvUpload";
import FormField from "@/components/ui/FormField";
import Button from "@/components/ui/Button";
import Textarea from "@/components/ui/Textarea";
import StatusText from "@/components/ui/StatusText";
import { MAX_CV_CHARS } from "@/lib/limits";
import { stripMarkdown } from "@/lib/markdownText";

type EditorProps = {
  cvDraft: string;
  setCvDraft: (text: string) => void;
  cvError: string;
  setCvError: (text: string) => void;
  uploadNotice: string | null;
  setUploadNotice: (message: string | null) => void;
  extracting: boolean;
  handleSaveCv: () => void;
  masterCvText: string;
  setEditingCv: (edit: boolean) => void;
};

export default function CvEditor({ cvDraft, setCvDraft, cvError, setCvError, uploadNotice,
  setUploadNotice, extracting, handleSaveCv, masterCvText, setEditingCv }: EditorProps) {
  const [reading, setReading] = useState(false);
  return (
    <FormField
      label="Main CV"
      htmlFor="cv"
    >
      <CvUpload onBusyChange={setReading}
        disabled={extracting}
        onExtracted={(text, meta) => {
          // Populate the SAME textarea the paste flow uses. Nothing is
          // saved yet — the user reviews and edits, then hits Save.
          // Markdown cleanup applies to uploads too (.md files arrive
          // through the plain-text path).
          setCvDraft(stripMarkdown(text));
          setCvError("");
          setUploadNotice(
            `Text read from ${meta.filename} (${meta.characters.toLocaleString()} characters). ` +
            `Check it below before saving — PDFs and Word files can lose formatting, so fix any run-together ` +
            `lines or missing headings now.`
          );
        }}
      />

      <div className="orDivider"><span>or paste it below</span></div>

      {uploadNotice && (
        <p className="uploadNotice" role="status">{uploadNotice}</p>
      )}

      <Textarea
        id="cv"
        value={cvDraft}
        onChange={(e) => {
          setCvDraft(e.target.value);
          if (uploadNotice) setUploadNotice(null);
        }}
        placeholder="Paste your full CV here…"
        rows={7}
        disabled={extracting}
      />
      <p className={"charCount" + (cvDraft.length > MAX_CV_CHARS ? " over" : "")} aria-live="polite">
        {cvDraft.length.toLocaleString()} / {MAX_CV_CHARS.toLocaleString()}
      </p>
      <div className="actions">
        <Button onClick={handleSaveCv} disabled={extracting || reading || !cvDraft.trim()}>
          {extracting ? "Saving…" : "Save my CV"}
        </Button>
        {masterCvText && (
          <Button variant="secondary" onClick={() => setEditingCv(false)} disabled={extracting || reading}>Cancel</Button>
        )}
        {cvError && <StatusText as="span" role="alert">{cvError}</StatusText>}
      </div>
    </FormField>
  );
}
