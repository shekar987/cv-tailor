"use client";

// /start (Chunk JH-15A): steps 1 and 2 of guided setup.
// A file saves as soon as it is chosen, through the same saveMasterCV and
// /api/extract-profile path as "Save my CV" on My CV. Step 2 confirms the
// details only when checkContact passes, and writes right to work and years
// through saveEligibility. My CV stays the place for later edits.
//
// JH-116: step 2 is one tap. The job they want and the years come from the CV
// and are shown, the right-to-work button saves it all and opens their jobs.

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  getMasterCV,
  getProfile,
  getUserSettings,
  importFromLocalStorageIfNeeded,
  saveClaims,
  saveEligibility,
  saveMasterCV,
  savePreferences,
  saveProfile,
  type Profile,
} from "@/lib/cvStore";
import { normalizeProfile } from "@/lib/profile";
import { reviewedProfile, uncertainItems, type Decisions, type ProfileSource } from "@/lib/quickStart";
import { rememberOmissions } from "@/lib/startNotice";
import { EMPTY_ELIGIBILITY, normalizeEligibility, type Eligibility } from "@/lib/knockouts";
import { mergeClaims, normalizeClaims, normalizeSkillGuesses, seedClaimsFromCv, type ClaimsRegistry } from "@/lib/claims";
import { checkContact } from "@/lib/contactCheck";
import { stripMarkdown } from "@/lib/markdownText";
import { MAX_CV_CHARS } from "@/lib/limits";
import { loadWorkspace, saveWorkspace } from "@/lib/workspace";
import { afterSetup } from "@/lib/startRouting";
import { guessRole, rolesToSave, savedChoices, yearsInRole } from "@/lib/targetRole";
import {
  startReadyBlock,
  startStep,
  withStartAnswers,
  yearChipFor,
  yearsToSave,
  type StartRightToWork,
  type YearChipId,
} from "@/lib/startStep";
import AppHeader from "@/components/ui/AppHeader";
import Skeleton from "@/components/ui/Skeleton";
import CvUpload from "../CvUpload";
import StartView, { EMPTY_START_FIELDS, fieldsFromProfile, type StartFields } from "./StartView";

const CONTACT_FIX_LABELS: Record<string, string> = { email: "email", linkedin: "LinkedIn link", github: "GitHub link" };

function contactFixText(raw: unknown): string {
  if (!Array.isArray(raw)) return "";
  const lines = raw
    .filter((f): f is { field: string; from: unknown; to: string } => !!f && typeof f === "object" && typeof (f as { to?: unknown }).to === "string")
    .map((f) => `your ${CONTACT_FIX_LABELS[f.field] ?? f.field} as ${f.to}${typeof f.from === "string" && f.from ? ` (the CV showed '${f.from}')` : ""}`);
  return lines.length ? `Read ${lines.join(", ")}. Check it is right.` : "";
}

export default function StartPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [reading, setReading] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [cvDraft, setCvDraft] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fields, setFields] = useState<StartFields>(EMPTY_START_FIELDS);
  const [review, setReview] = useState<{ profile: Profile; cvText: string; source: ProfileSource } | null>(null);
  const items = useMemo(() => review && !review.profile.detailsConfirmedAt
    ? uncertainItems(review.cvText, review.profile) : [], [review]);
  const [eligibility, setEligibility] = useState<Eligibility>(EMPTY_ELIGIBILITY);
  const [rightToWork, setRightToWork] = useState<StartRightToWork>("unknown");
  const [yearChip, setYearChip] = useState<YearChipId | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  // What the CV's dates say, until the user picks a number themselves.
  const [yearsRead, setYearsRead] = useState<number | null>(null);
  const userIdRef = useRef<string | null>(null);
  const savingRef = useRef(false);
  const settingsOk = useRef(true);
  const claimsRef = useRef<ClaimsRegistry | null>(null);

  /** The job and the years a CV points to. A number they saved before stays. */
  function readRole(cvText: string, next: string[], saved: number | null) {
    const read = next.length ? yearsInRole(cvText, next) : null;
    setRoles(next);
    setYearsRead(read);
    setYearChip(yearChipFor(saved ?? read));
  }

  useEffect(() => {
    if (step === 3 && !loading) router.replace(afterSetup());
  }, [step, loading, router]);

  useEffect(() => {
    let active = true;
    (async () => {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        router.replace("/auth/login?next=/start");
        return;
      }
      if (!active) return;
      userIdRef.current = session.user.id;
      let stored = await getMasterCV();
      if (!stored) {
        const imported = await importFromLocalStorageIfNeeded();
        if (imported) stored = imported;
      }
      const profile = await getProfile();
      const settings = await getUserSettings();
      if (!active) return;
      settingsOk.current = !settings.readFailed && !settings.missingTable;
      claimsRef.current = normalizeClaims(settings.claims);
      const elig = settings.eligibility ? normalizeEligibility(settings.eligibility) : EMPTY_ELIGIBILITY;
      setEligibility(elig);
      setRightToWork(elig.rightToWork.status);
      const cvText = stored?.text ?? "";
      const chosen = savedChoices(settings.preferences);
      readRole(cvText, chosen.length ? chosen : [guessRole(cvText)].filter((id) => id !== null), elig.yearsExperience);
      setReview({ profile: profile ?? normalizeProfile({}), cvText: stored?.text ?? "", source: "saved" });
      setFields(fieldsFromProfile(profile));
      if (settings.readFailed) {
        setError("We couldn't read your saved settings. What you see may be out of date, and changes won't save until you reload the page.");
      }
      setStep(
        startStep({
          hasCv: !!stored?.text.trim(),
          detailsConfirmed: !!profile?.detailsConfirmedAt,
          rightToWork: elig.rightToWork.status,
          yearsExperience: elig.yearsExperience,
        })
      );
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  function changeRoles(next: string[]) {
    // Years belong to the job: a new job counts again, unless they chose the number.
    const read = next.length ? yearsInRole(review?.cvText ?? "", next) : null;
    const untouched = eligibility.yearsExperience === null && yearChip === yearChipFor(yearsRead);
    setRoles(next);
    if (!untouched) return;
    setYearsRead(read);
    setYearChip(yearChipFor(read));
  }

  function invalidateWorkspace() {
    const userId = userIdRef.current;
    if (!userId) return;
    const existing = loadWorkspace(userId);
    saveWorkspace(userId, { jobDescription: existing?.jobDescription ?? "", result: null, ranProvider: null });
  }

  async function reseedClaims(cvText: string, guesses: unknown) {
    if (!settingsOk.current) return;
    const seed = seedClaimsFromCv(cvText, normalizeSkillGuesses(guesses));
    if (seed.skills.length === 0) return;
    const merged = mergeClaims(claimsRef.current, seed);
    claimsRef.current = merged;
    const res = await saveClaims(merged);
    if (res.missingTable) settingsOk.current = false;
  }

  async function saveCvText(raw: string) {
    if (savingRef.current) return;
    const draft = stripMarkdown(raw).trim();
    if (draft !== raw.trim()) setCvDraft(draft);
    if (!draft) {
      setError("Paste your CV before saving.");
      setReading(false);
      return;
    }
    if (draft.length > MAX_CV_CHARS) {
      setError(
        `Your CV is ${draft.length.toLocaleString("en-GB")} characters — the limit is ${MAX_CV_CHARS.toLocaleString("en-GB")}. Trim it, or keep just the sections that matter.`
      );
      setReading(false);
      return;
    }
    savingRef.current = true;
    setError("");
    setNotice("");
    setReading(true);
    try {
      const rec = await saveMasterCV(draft);
      if (!rec) {
        setError("Couldn't save your CV. Check your connection and try again.");
        return;
      }
      invalidateWorkspace();
      let next: Profile = normalizeProfile({});
      let extractError = "";
      let fixNote = "";
      try {
        const res = await fetch("/api/extract-profile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cvText: rec.text }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.profile) {
          next = normalizeProfile(data.profile);
          delete next.detailsConfirmedAt;
          fixNote = contactFixText(data.contactFixes);
          // Keep the complete extraction in memory for review. Even an
          // interrupted setup must not persist an unsupported value.
          const persisted = await saveProfile(reviewedProfile(rec.text, next, "extracted").profile);
          await reseedClaims(rec.text, data.skills);
          if (!persisted) extractError = "Your CV is saved, but your details couldn't be stored. Type them below.";
        } else {
          extractError = data.error
            ? `Your CV is saved, but reading your details out of it failed: ${data.error} Type them below.`
            : "Your CV is saved, but your details couldn't be read. Type them below.";
        }
      } catch {
        extractError = "Your CV is saved, but the server couldn't be reached to read your details. Type them below.";
      }
      setReview({ profile: next, cvText: rec.text, source: "extracted" });
      setFields(fieldsFromProfile(next));
      const guess = guessRole(rec.text);
      readRole(rec.text, roles.length ? roles : guess ? [guess] : [], eligibility.yearsExperience);
      setNotice(fixNote);
      setError(extractError);
      setStep(2);
    } finally {
      savingRef.current = false;
      setReading(false);
    }
  }

  async function continueToJobs(decisions: Decisions, status: Exclude<StartRightToWork, "unknown">) {
    if (savingRef.current || !review) return;
    if (yearChip === null || startReadyBlock(checkContact(fields), roles, yearChip)) return;
    const years = yearsToSave(yearChip, eligibility.yearsExperience ?? yearsRead);
    setRightToWork(status);
    savingRef.current = true;
    setSaving(true);
    setError("");
    let left = false;
    try {
      const reviewed = reviewedProfile(review.cvText, review.profile, review.source, decisions);
      const nextProfile: Profile = {
        ...reviewed.profile,
        name: fields.name.trim(),
        email: fields.email.trim(),
        phone: fields.phone.trim(),
        location: fields.location.trim(),
        linkedin: fields.linkedin.trim(),
        github: fields.github.trim(),
        website: fields.website.trim(),
        detailsConfirmedAt: new Date().toISOString(),
      };
      if (checkContact(nextProfile).length > 0) return;
      const savedProfile = await saveProfile(nextProfile);
      if (!savedProfile) {
        setError("Couldn't save your details. Check your connection and try again.");
        return;
      }
      const nextElig = withStartAnswers(eligibility, { rightToWork: status, yearsExperience: years });
      const res = await saveEligibility(nextElig);
      if (!res.ok) {
        setError(
          res.missingTable
            ? "Your database doesn't have this feature's table yet — run supabase/migrations/20260917120000_user_settings_and_jd_lookup.sql in the Supabase SQL editor, then save again."
            : "Couldn't save your right to work and years. Check your connection and try again."
        );
        return;
      }
      setEligibility(nextElig);
      // Without the job they want, a graduate would be shown an empty list.
      const wanted = await savePreferences({ targetRoles: rolesToSave(roles) });
      if (!wanted.ok && !wanted.missingColumn && !wanted.missingTable) {
        setError("Couldn't save the job you want. Check your connection and tap again.");
        return;
      }
      if (userIdRef.current) rememberOmissions(userIdRef.current, reviewed.omitted);
      left = true;
      router.replace(afterSetup());
    } finally {
      savingRef.current = false;
      if (!left) setSaving(false);
    }
  }

  return (
    <main className="page">
      <div className="container container--ruled container--narrow">
        <AppHeader currentHref={null} />
        {loading ? (
          <Skeleton lines={4} label="Loading your setup" />
        ) : (
          <StartView
            step={step}
            reading={reading}
            uploadBusy={uploadBusy}
            saving={saving}
            pasting={pasting}
            cvDraft={cvDraft}
            error={error}
            notice={notice}
            upload={
              <CvUpload
                disabled={reading}
                busyTitle="Reading your CV and contact details..."
                onBusyChange={setUploadBusy}
                onExtracted={(text) => {
                  void saveCvText(text);
                }}
              />
            }
            fields={fields}
            items={items}
            roles={roles}
            yearsFromCv={eligibility.yearsExperience === null && yearsRead !== null && yearChipFor(yearsRead) === yearChip ? yearsRead : null}
            onRoles={changeRoles}
            rightToWork={rightToWork}
            yearChip={yearChip}
            onPaste={() => {
              setPasting(true);
              setError("");
            }}
            onCvDraft={setCvDraft}
            onSaveText={() => {
              void saveCvText(cvDraft);
            }}
            onField={(field, value) => setFields((f) => ({ ...f, [field]: value }))}
            onYearChip={setYearChip}
            onContinue={(decisions, status) => {
              void continueToJobs(decisions, status);
            }}
          />
        )}
      </div>
    </main>
  );
}
