"use client";

// The /start screens (Chunk JH-15A). Presentational: the page saves through
// the same master-CV, extract and eligibility functions My CV already uses.
// Relative imports so tests/startStep can render this under node:test.

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Decisions, UncertainItem } from "../../lib/quickStart.ts";
import QuickReview from "./QuickReview.tsx";
import Button from "../../components/ui/Button.tsx";
import Card from "../../components/ui/Card.tsx";
import Input from "../../components/ui/Input.tsx";
import { RTW_CHOICES } from "../../lib/firstRun.ts";
import { checkContact, type ContactField } from "../../lib/contactCheck.ts";
import { MAX_CV_CHARS } from "../../lib/limits.ts";
import {
  YEAR_CHIPS,
  startContinueBlock,
  yearsForChip,
  type StartRightToWork,
  type YearChipId,
} from "../../lib/startStep.ts";

export type StartFields = {
  name: string;
  email: string;
  phone: string;
  location: string;
  linkedin: string;
  github: string;
  website: string;
};

export const EMPTY_START_FIELDS: StartFields = {
  name: "",
  email: "",
  phone: "",
  location: "",
  linkedin: "",
  github: "",
  website: "",
};

export function fieldsFromProfile(p: Partial<StartFields> | null | undefined): StartFields {
  return {
    name: p?.name ?? "",
    email: p?.email ?? "",
    phone: p?.phone ?? "",
    location: p?.location ?? "",
    linkedin: p?.linkedin ?? "",
    github: p?.github ?? "",
    website: p?.website ?? "",
  };
}

const LINK_FIELDS: { field: "linkedin" | "github" | "website"; label: string }[] = [
  { field: "linkedin", label: "LinkedIn" },
  { field: "github", label: "GitHub" },
  { field: "website", label: "Website" },
];

export type StartViewProps = {
  step: 1 | 2 | 3;
  reading?: boolean;
  /** A file is being read in the drop zone. Paste stays off until that finishes. */
  uploadBusy?: boolean;
  saving?: boolean;
  pasting?: boolean;
  cvDraft?: string;
  error?: string;
  notice?: string;
  /** The file drop zone. Hidden while the CV is being read. */
  upload?: ReactNode;
  fields: StartFields;
  rightToWork: StartRightToWork;
  yearChip: YearChipId | null;
  onPaste?: () => void;
  onCvDraft?: (value: string) => void;
  onSaveText?: () => void;
  onField?: (field: keyof StartFields, value: string) => void;
  onRightToWork?: (status: Exclude<StartRightToWork, "unknown">) => void;
  onYearChip?: (id: YearChipId) => void;
  items?: UncertainItem[];
  readCount?: number;
  onContinue?: (decisions: Decisions) => void;
};

function fieldMessage(problems: { field: ContactField; message: string }[], field: ContactField): string | null {
  return problems.find((p) => p.field === field)?.message ?? null;
}

export default function StartView({
  step,
  reading = false,
  uploadBusy = false,
  saving = false,
  pasting = false,
  cvDraft = "",
  error = "",
  notice = "",
  upload = null,
  fields,
  rightToWork,
  yearChip,
  onPaste,
  onCvDraft,
  onSaveText,
  onField,
  onRightToWork,
  onYearChip,
  items = [],
  readCount = 0,
  onContinue,
}: StartViewProps) {
  const [decisions, setDecisions] = useState<Decisions>({});
  const [editContact, setEditContact] = useState(false);
  const problems = checkContact(fields);
  const remaining = items.filter((item) => decisions[item.id] === undefined).length;
  const summary = remaining === 0 ? "Nothing needs checking." : remaining === 1 ? "1 needs a quick look." : remaining + " need a quick look.";
  const years = yearChip === null ? null : yearsForChip(yearChip);
  const reason = step === 2 ? startContinueBlock(problems, rightToWork, years) : "";
  const over = cvDraft.length > MAX_CV_CHARS;
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (pasting) pasteRef.current?.focus();
  }, [pasting]);

  return (
    <div className="start">
      <h1 className="pageTitle" data-start-step={step}>
        Step {step} of 3
      </h1>
      {step === 1 && (
        <p className="tagline">Add your CV once. We save it as soon as you choose a file, then read your contact details.</p>
      )}
      {step === 2 && (
        <p className="startSummary" aria-live="polite">
          We read {readCount} {readCount === 1 ? "thing" : "things"} from your CV. {summary}
        </p>
      )}
      {step === 3 && <p className="tagline">Your CV, your details, your right to work and your years are saved.</p>}

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="cvHelp" data-contact-fixed>
          {notice}
        </p>
      )}

      {step === 3 && (
        <Card>
          <div className="startActions">
            <Button href="/app?welcome=1">Go to your first job</Button>
          </div>
        </Card>
      )}

      {step === 1 && (
        <Card>
          {reading ? (
            <p className="startReading" role="status" data-start-reading>
              Reading your CV and contact details...
            </p>
          ) : (
            <>
              <div className="startUpload">{upload}</div>
              {!pasting ? (
                <div className="startActions">
                  <Button variant="secondary" type="button" onClick={onPaste} disabled={uploadBusy} data-paste-cv>
                    Paste CV text instead
                  </Button>
                </div>
              ) : (
                <form
                  className="startPaste"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!reading && !uploadBusy && cvDraft.trim() && !over) onSaveText?.();
                  }}
                >
                  <label className="label" htmlFor="start-cv">
                    CV text
                  </label>
                  <textarea
                    ref={pasteRef}
                    id="start-cv"
                    value={cvDraft}
                    onChange={(e) => onCvDraft?.(e.target.value)}
                    placeholder="Paste your full CV here…"
                    rows={10}
                  />
                  <p className={"charCount" + (over ? " over" : "")} aria-live="polite">
                    {cvDraft.length.toLocaleString("en-GB")} / {MAX_CV_CHARS.toLocaleString("en-GB")}
                  </p>
                  {over && (
                    <p role="alert" className="error">
                      Your CV is {cvDraft.length.toLocaleString("en-GB")} characters — the limit is {MAX_CV_CHARS.toLocaleString("en-GB")}. Trim it, or keep just the sections that matter.
                    </p>
                  )}
                  <div className="startActions">
                    <Button type="submit" disabled={reading || uploadBusy || !cvDraft.trim() || over} data-save-cv>
                      Save and continue
                    </Button>
                  </div>
                </form>
              )}
            </>
          )}
        </Card>
      )}

      {step === 2 && (
        <form className="startQuick"
          onSubmit={(e) => {
            e.preventDefault();
            if (!saving && !reason) onContinue?.(decisions);
          }}
        >
          <QuickReview items={items} decisions={decisions} onChange={setDecisions} saving={saving} />

          <Card className="startContact">
            {editContact || problems.length > 0 ? (
              <>
                <div className="startContactLine">
                  <strong>Your details</strong>
                  {problems.length === 0 && (
                    <Button variant="ghost" type="button" onClick={() => setEditContact(false)}>Done</Button>
                  )}
                </div>
                <div className="startFields" onChange={() => setEditContact(true)}>
                  <Field label="Name" id="start-name" value={fields.name} autoComplete="name" onChange={(v) => onField?.("name", v)} />
                  <Field
                    label="Email"
                    id="start-email"
                    value={fields.email}
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    message={fieldMessage(problems, "email")}
                    field="email"
                    onChange={(v) => onField?.("email", v)}
                  />
                  <Field
                    label="Phone"
                    id="start-phone"
                    value={fields.phone}
                    type="tel"
                    autoComplete="tel"
                    inputMode="tel"
                    message={fieldMessage(problems, "phone")}
                    field="phone"
                    onChange={(v) => onField?.("phone", v)}
                  />
                  <Field
                    label="Location"
                    id="start-location"
                    value={fields.location}
                    autoComplete="address-level2"
                    onChange={(v) => onField?.("location", v)}
                  />
                  {LINK_FIELDS.map(({ field, label }) => {
                    const message = fieldMessage(problems, field);
                    return (
                      <Field
                        key={field}
                        label={label}
                        id={`start-${field}`}
                        value={fields[field]}
                        message={message}
                        field={field}
                        onChange={(v) => onField?.(field, v)}
                      />
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="startContactLine">
                <span>{[fields.name, fields.email].filter(Boolean).join(" · ")}</span>
                <Button variant="ghost" type="button" onClick={() => setEditContact(true)}>Edit</Button>
              </div>
            )}
          </Card>

          <Card>
            <fieldset className="startGroup">
              <legend className="label">Right to work</legend>
              <p className="cvHelp">This is your answer. We do not read it from your CV.</p>
              <div className="startChoices">
                {RTW_CHOICES.map((c) => (
                  <label key={c.status} className="startChoice" data-rtw={c.status} data-selected={rightToWork === c.status ? "true" : undefined}>
                    <input
                      type="radio"
                      className="srOnly"
                      name="start-rtw"
                      value={c.status}
                      checked={rightToWork === c.status}
                      onChange={() => onRightToWork?.(c.status)}
                    />
                    <span className="startChoice__label">{c.label}</span>
                    <span className="startChoice__detail">{c.detail}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </Card>

          <Card>
            <fieldset className="startGroup">
              <legend className="label">Years of experience</legend>
              <p className="cvHelp">A mid-level job stays on &quot;Tailor anyway&quot; until this is set. You can type an exact number later on My CV.</p>
              <div className="startChips">
                {YEAR_CHIPS.map((c) => (
                  <label key={c.id} className="startChip" data-years={c.id} data-selected={yearChip === c.id ? "true" : undefined}>
                    <input
                      type="radio"
                      className="srOnly"
                      name="start-years"
                      value={c.id}
                      checked={yearChip === c.id}
                      onChange={() => onYearChip?.(c.id)}
                    />
                    {c.label}
                  </label>
                ))}
              </div>
            </fieldset>
          </Card>

          <div className="startActions">
            <Button type="submit" disabled={saving || !!reason} aria-describedby={reason ? "start-reason" : undefined} data-start-continue>
              {saving ? "Saving…" : "Tailor my first CV"}
            </Button>
            {reason && (
              <p id="start-reason" className="fitEvidence" data-warn role="alert">
                {reason}
              </p>
            )}
          </div>
        </form>
      )}
    </div>
  );
}

function Field({
  label,
  id,
  value,
  onChange,
  type = "text",
  autoComplete,
  inputMode,
  message,
  field,
}: {
  label: string;
  id: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete?: string;
  inputMode?: "email" | "tel" | "text";
  message?: string | null;
  field?: ContactField;
}) {
  const errId = message ? `${id}-error` : undefined;
  return (
    <label className="startField" htmlFor={id}>
      <span>{label}</span>
      <Input
        id={id}
        type={type}
        value={value}
        autoComplete={autoComplete}
        inputMode={inputMode}
        spellCheck={type === "email" ? false : undefined}
        aria-invalid={message ? true : undefined}
        aria-describedby={errId}
        onChange={(e) => onChange(e.target.value)}
      />
      {message && (
        <span id={errId} className="fitEvidence" data-warn data-contact-error={field} role="alert">
          {message}
        </span>
      )}
    </label>
  );
}
