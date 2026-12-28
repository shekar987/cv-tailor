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
import { roleLabel, withTyped } from "../../lib/targetRole.ts";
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

export type StartAnswers = { status: Exclude<StartRightToWork, "unknown">; years: YearChipId; roles: string[] };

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
  /** The job they want: a guess from the CV until they change it. */
  roles?: readonly string[];
  onRoles?: (roles: string[]) => void;
  onRightToWork?: (status: Exclude<StartRightToWork, "unknown">) => void;
  /** Saves everything on this screen and opens the jobs. */
  onContinue?: (decisions: Decisions, answers: StartAnswers) => void;
  /** /try: no account yet, so contact details are not needed and not asked. */
  visitor?: boolean;
  /** They added the CV before signing up. It is shown here once, and saved when they go on. */
  carried?: boolean;
  /** Drops that CV: the way out for the wrong file, or the wrong person. */
  onStartAgain?: () => void;
};

function yearsSaid(chip: YearChipId | null): string {
  if (chip === null) return "";
  return chip === "0" ? "no full year in this job yet" : `${YEAR_CHIPS.find((c) => c.id === chip)!.label} full ${chip === "1" ? "year" : "years"} in this job`;
}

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
  onRightToWork,
  items = [],
  roles = [],
  onRoles,
  onContinue,
  visitor = false,
  carried = false,
  onStartAgain,
}: StartViewProps) {
  const [decisions, setDecisions] = useState<Decisions>({});
  const [open, setOpen] = useState(false);
  // Choosing a job keeps the choices up, without bringing the contact form with them.
  const [picking, setPicking] = useState(false);
  const [typed, setTyped] = useState("");
  const problems = visitor ? [] : checkContact(fields);
  const remaining = items.filter((item) => decisions[item.id] === undefined).length;
  const wanted = withTyped(roles, typed);
  const block = startReadyBlock(problems, wanted, yearChip, rightToWork);
  // A CV whose name could not be read: that is asked too, not passed over.
  const nameless = carried && !fields.name.trim();
  const contactOpen = !visitor && (open || problems.length > 0 || nameless);
  const rolesOpen = open || picking || !roles.length;
  // Everything was answered before the account existed. One look at it, and one press.
  const brief = carried && !open && !picking && !block && !nameless;
  /** Saves and opens the jobs. */
  function go(years: YearChipId | null, status: StartRightToWork) {
    if (years !== null && status !== "unknown" && !startReadyBlock(problems, wanted, years, status))
      onContinue?.(decisions, { years, status, roles: wanted });
  }
  const another = carried && onStartAgain && <p className="tryAgain"><button type="button" disabled={saving} onClick={onStartAgain}>Use another CV</button></p>;
  const over = cvDraft.length > MAX_CV_CHARS;
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (pasting) pasteRef.current?.focus();
  }, [pasting]);

  return (
    <div className="start">
      <h1 className="pageTitle" data-start-step={step}>
        {step === 1 ? (carried && reading ? "Reading your CV" : "Add your CV") : step === 2 ? (brief ? "Is this right?" : "Two taps, then your jobs") : "You are ready"}
      </h1>
      {step === 1 && (
        <p className="tagline">{carried && reading ? "Your CV and your answers came with you."
          : visitor ? "See UK jobs you can win. No account needed for that."
          : "We read it, find jobs you can win and write a CV for each one. You add it once."}</p>
      )}
      {step === 2 && brief && <p className="tagline">From your CV and your answers. Check it, then see your jobs.</p>}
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
              {visitor && <p className="cvHelp">Your file stays on this device. Its text goes to our server once, to find jobs, and is not kept. <a href="/privacy">Privacy</a></p>}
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
                      {visitor ? "Continue" : "Save and continue"}
                    </Button>
                  </div>
                </form>
              )}
            </>
          )}
        </Card>
      )}

      {step === 2 && brief && (
        <div className="startQuick">
          <Card className="startFound">
            <div className="startContactLine">
              <p>
                <strong>{fields.name || fields.email}</strong>
                <span>{[fields.email, fields.phone, fields.location].filter(Boolean).join(" · ")}</span>
                <span>{[roles.map(roleLabel).filter(Boolean).join(", "), yearsSaid(yearChip), RTW_CHOICES.find((c) => c.status === rightToWork)?.label].filter(Boolean).join(" · ")}</span>
              </p>
              <Button variant="ghost" type="button" disabled={saving} onClick={() => setOpen(true)} data-start-change>Change</Button>
            </div>
          </Card>
          <div className="startActions">
            <Button type="button" disabled={saving} data-start-continue onClick={() => go(yearChip, rightToWork)}>{saving ? "Finding your jobs…" : "Show my jobs"}</Button>
          </div>
          {another}
        </div>
      )}

      {step === 2 && !brief && (
        <div className="startQuick">
          <Card className="startFound">
            {!rolesOpen && !contactOpen ? (
              <div className="startContactLine">
                <p>
                  <strong>{roles.map(roleLabel).filter(Boolean).join(", ")}</strong>
                  <span>{[fields.name, fields.email, fields.phone].filter(Boolean).join(" · ")}</span>
                </p>
                <Button variant="ghost" type="button" disabled={saving} onClick={() => setOpen(true)} data-start-change>Change</Button>
              </div>
            ) : (
              <>
                {rolesOpen && <fieldset className="startGroup">
                  <legend className="label">Which job do you want?</legend>
                  <RolePicker roles={roles} typed={typed} onTyped={setTyped} disabled={saving} onChange={(next) => { setPicking(true); onRoles?.(next); }} />
                </fieldset>}
                {contactOpen && <div className="startFields" onChange={() => setOpen(true)}>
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
            )}
          </Card>

          {/* The tap that answers the last open question goes on by itself. Changing an answer already
              given never does: the button below is there for that. */}
          <Card>
            <fieldset className="startGroup">
              <legend className="label">How many full years have you worked in this job?</legend>
              <div className="startChips">
                {YEAR_CHIPS.map((c) => (
                  <button key={c.id} type="button" className="startChip" data-years={c.id} disabled={saving} aria-pressed={yearChip === c.id}
                    data-selected={yearChip === c.id ? "true" : undefined}
                    onClick={() => { onYearChip?.(c.id); if (yearChip === null) go(c.id, rightToWork); }}>{c.label}</button>
                ))}
              </div>
            </fieldset>
          </Card>

          <Card>
            <fieldset className="startGroup">
              <legend className="label">What is your right to work in the UK?</legend>
              <div className="startChoices">
                {RTW_CHOICES.map((c) => (
                  <button key={c.status} type="button" className="startChoice" data-rtw={c.status} disabled={saving} aria-pressed={rightToWork === c.status}
                    data-selected={rightToWork === c.status ? "true" : undefined}
                    onClick={() => { onRightToWork?.(c.status); if (rightToWork === "unknown") go(yearChip, c.status); }}>
                    <span className="startChoice__label">{c.label}</span>
                    <span className="startChoice__detail">{c.detail}</span>
                  </button>
                ))}
              </div>
            </fieldset>
          </Card>

          {/* Says what is missing, or, when a choice above came last or a save failed, offers the way on. */}
          <div className="startActions" aria-live="polite">
            {block ? (rightToWork !== "unknown" || yearChip !== null || problems.length > 0) &&
              <p id="start-reason" className="fitEvidence" data-warn>{block}</p>
              : <Button type="button" disabled={saving} data-start-continue onClick={() => go(yearChip, rightToWork)}>{saving ? "Finding your jobs…" : "Show my jobs"}</Button>}
          </div>

          {items.length > 0 && (
            <details className="startLater">
              <summary>{remaining === 0 ? "Checked. Thank you." : remaining === 1 ? "1 thing on your CV was hard to read. Check it if you like." : `${remaining} things on your CV were hard to read. Check them if you like.`}</summary>
              <div className="startLater__list">
                <QuickReview items={items} decisions={decisions} onChange={setDecisions} saving={saving} />
              </div>
            </details>
          )}
          {another}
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
