"use client";

// The /start screens (Chunk JH-15A). Presentational: the page saves through
// the same master-CV, extract and eligibility functions My CV already uses.
// Relative imports so tests/startStep can render this under node:test.

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Decisions, UncertainItem } from "../../lib/quickStart.ts";
import QuickReview from "./QuickReview.tsx";
import RolePicker from "./RolePicker.tsx";
import Button from "../../components/ui/Button.tsx";
import Card from "../../components/ui/Card.tsx";
import Input from "../../components/ui/Input.tsx";
import { RTW_CHOICES } from "../../lib/firstRun.ts";
import { checkContact, type ContactField } from "../../lib/contactCheck.ts";
import { roleLabel } from "../../lib/targetRole.ts";
import { MAX_CV_CHARS } from "../../lib/limits.ts";
import {
  YEAR_CHIPS,
  startReadyBlock,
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
  onYearChip?: (id: YearChipId) => void;
  items?: UncertainItem[];
  /** The exact number the CV's dates give, while it is the one in use. */
  yearsFromCv?: number | null;
  /** The job they want: a guess from the CV until they change it. */
  roles?: readonly string[];
  onRoles?: (roles: string[]) => void;
  /** The one tap: saves everything on this screen and opens the jobs. */
  onContinue?: (decisions: Decisions, status: Exclude<StartRightToWork, "unknown">) => void;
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
  onYearChip,
  items = [],
  roles = [],
  yearsFromCv = null,
  onRoles,
  onContinue,
}: StartViewProps) {
  const [decisions, setDecisions] = useState<Decisions>({});
  const [open, setOpen] = useState(false);
  // Choosing a job keeps the choices up, without bringing the contact form with them.
  const [picking, setPicking] = useState(false);
  const [tapped, setTapped] = useState<StartRightToWork>("unknown");
  const problems = checkContact(fields);
  const remaining = items.filter((item) => decisions[item.id] === undefined).length;
  const block = startReadyBlock(problems, roles, yearChip);
  // Anything we could not read is opened for them. The rest is one quiet line.
  const editing = open || picking || !!block;
  // The number they are about to save is said in full, with where it came from.
  const level = yearChip === "0" ? "graduate level" : yearsFromCv !== null
    ? `${yearsFromCv} ${yearsFromCv === 1 ? "year" : "years"} in this work, from the dates on your CV`
    : yearChip ? `${yearChip} years in this work` : "";
  const over = cvDraft.length > MAX_CV_CHARS;
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (pasting) pasteRef.current?.focus();
  }, [pasting]);

  return (
    <div className="start">
      <h1 className="pageTitle" data-start-step={step}>
        {step === 1 ? "Add your CV" : step === 2 ? "One tap, then your jobs" : "You are ready"}
      </h1>
      {step === 1 && (
        <p className="tagline">We read it, find jobs you can win and write a CV for each one. You add it once.</p>
      )}
      {step === 3 && <p className="tagline">Everything is saved.</p>}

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
            <Button href="/jobs?welcome=1">See my jobs</Button>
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
        <div className="startQuick">
          <Card className="startFound">
            {editing ? (
              <>
                <fieldset className="startGroup">
                  <legend className="label">Which job do you want?</legend>
                  <RolePicker roles={roles} disabled={saving} name="start-role" onChange={(next) => { setPicking(true); onRoles?.(next); }} />
                </fieldset>
                <fieldset className="startGroup">
                  <legend className="label">Years in this kind of work</legend>
                  <div className="startChips">
                    {YEAR_CHIPS.map((c) => (
                      <label key={c.id} className="startChip" data-years={c.id} data-selected={yearChip === c.id ? "true" : undefined}>
                        <input type="radio" className="srOnly" name="start-years" value={c.id} checked={yearChip === c.id} disabled={saving}
                          onChange={() => { setPicking(true); onYearChip?.(c.id); }} />
                        {c.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                {(open || problems.length > 0) && <div className="startFields" onChange={() => setOpen(true)}>
                  <Field label="Name" id="start-name" value={fields.name} autoComplete="name" onChange={(v) => onField?.("name", v)} />
                  <Field label="Email" id="start-email" value={fields.email} type="email" autoComplete="email" inputMode="email"
                    message={fieldMessage(problems, "email")} field="email" onChange={(v) => onField?.("email", v)} />
                  <Field label="Phone" id="start-phone" value={fields.phone} type="tel" autoComplete="tel" inputMode="tel"
                    message={fieldMessage(problems, "phone")} field="phone" onChange={(v) => onField?.("phone", v)} />
                  <Field label="Location" id="start-location" value={fields.location} autoComplete="address-level2"
                    onChange={(v) => onField?.("location", v)} />
                  {LINK_FIELDS.map(({ field, label }) => (
                    <Field key={field} label={label} id={`start-${field}`} value={fields[field]} message={fieldMessage(problems, field)}
                      field={field} onChange={(v) => onField?.(field, v)} />
                  ))}
                </div>}
              </>
            ) : (
              <div className="startContactLine">
                <p>
                  <strong>{roles.map(roleLabel).filter(Boolean).join(", ")}</strong>, {level}
                  <span>{[fields.name, fields.email].filter(Boolean).join(" · ")}</span>
                </p>
                <Button variant="ghost" type="button" disabled={saving} onClick={() => setOpen(true)} data-start-change>Change</Button>
              </div>
            )}
          </Card>

          <Card>
            <fieldset className="startGroup">
              <legend className="label">What is your right to work in the UK?</legend>
              <div className="startChoices">
                {RTW_CHOICES.map((c) => (
                  <button key={c.status} type="button" className="startChoice" data-rtw={c.status}
                    data-selected={(tapped === "unknown" ? rightToWork : tapped) === c.status ? "true" : undefined}
                    disabled={saving || !!block} aria-describedby={block ? "start-reason" : undefined}
                    onClick={() => { setTapped(c.status); onContinue?.(decisions, c.status); }}>
                    <span className="startChoice__label">{saving && tapped === c.status ? "Finding your jobs…" : c.label}</span>
                    <span className="startChoice__detail">{c.detail}</span>
                  </button>
                ))}
              </div>
              {block && <p id="start-reason" className="fitEvidence" data-warn role="alert">{block}</p>}
            </fieldset>
          </Card>

          {items.length > 0 && (
            <details className="startLater">
              <summary>{remaining === 0 ? "Checked. Thank you." : remaining === 1 ? "1 thing on your CV was hard to read. Check it if you like." : `${remaining} things on your CV were hard to read. Check them if you like.`}</summary>
              <div className="startLater__list">
                <QuickReview items={items} decisions={decisions} onChange={setDecisions} saving={saving} />
              </div>
            </details>
          )}
        </div>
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
