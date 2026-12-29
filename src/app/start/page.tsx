"use client";

// /start (Chunk JH-15A): steps 1 and 2 of guided setup.
// A file saves as soon as it is chosen, through the same saveMasterCV and
// /api/extract-profile path as "Save my CV" on My CV. Step 2 confirms the
// details only when checkContact passes, and writes right to work and years
// through saveEligibility. My CV stays the place for later edits.
//
// JH-116: step 2 is two taps. The job they want is read from the CV and shown,
// years and right to work are asked, and the last answer opens their jobs.

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  readMasterCV,
  readProfile,
  getUserSettings,
  importFromLocalStorageIfNeeded,
  saveClaims,
  saveEligibility,
  clearMasterCV,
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
import { guessRole, rolesToSave, savedChoices } from "@/lib/targetRole";
import { fetchVisitor, visitorId, visitorSaved } from "@/lib/visitor";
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
import Button from "@/components/ui/Button";
import Skeleton from "@/components/ui/Skeleton";
import CvUpload from "../CvUpload";
import StartView, { EMPTY_START_FIELDS, fieldsFromProfile, type StartAnswers, type StartFields } from "./StartView";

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
  const userIdRef = useRef<string | null>(null);
  const savingRef = useRef(false);
  const settingsOk = useRef(true);
  const claimsRef = useRef<ClaimsRegistry | null>(null);
  // What they gave on /try, before this account existed (JH-118). `cv` is there while the account
  // has none: it is saved when they press "Show my jobs", after they have seen whose it is. On a
  // shared computer it can be someone else's.
  const [carried, setCarried] = useState<{ id: string; cv?: string; skills?: unknown } | null>(null);
  const [unread, setUnread] = useState(false);
  const keptOld = useRef(false);
  const savedRoles = useRef<string[]>([]);
  const cvSaved = useRef(false);

  useEffect(() => {
    if (step === 3 && !loading) router.replace(afterSetup() + (keptOld.current ? "&kept=1" : ""));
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
      const read = await readMasterCV();
      let stored = read.data;
      if (!stored && !read.readFailed) {
        const imported = await importFromLocalStorageIfNeeded();
        if (imported) stored = imported;
      }
      const details = await readProfile();
      const profile = details.data;
      const settings = await getUserSettings();
      // "Could not be read" is not "has none". Setting up again would write over what is there.
      if (read.readFailed || details.readFailed || settings.readFailed) {
        if (active) { setUnread(true); setLoading(false); }
        return;
      }
      const from = visitorId(window.location.search);
      const visitor = from ? await fetchVisitor(from, session.user.email ?? "") : null;
      if (!active) return;
      settingsOk.current = !settings.readFailed && !settings.missingTable;
      claimsRef.current = normalizeClaims(settings.claims);
      const elig = settings.eligibility ? normalizeEligibility(settings.eligibility) : EMPTY_ELIGIBILITY;
      setEligibility(elig);
      const cvText = stored?.text ?? "";
      const hasCv = !!cvText.trim();
      const chosen = savedChoices(settings.preferences);
      savedRoles.current = chosen;
      // What they gave before signing up fills what this account does not know yet. It never
      // takes the place of a saved answer, or of a saved CV. An account with another CV keeps
      // that one, and asks its own questions.
      const given = visitor && (!hasCv || stripMarkdown(visitor.cv).trim() === cvText.trim()) ? visitor : null;
      setRightToWork(elig.rightToWork.status === "unknown" && given ? given.status : elig.rightToWork.status);
      setYearChip(yearChipFor(elig.yearsExperience) ?? given?.years ?? null);
      setRoles(chosen.length ? chosen : given ? given.roles : [guessRole(cvText)].filter((id) => id !== null));
      setReview({ profile: profile ?? normalizeProfile({}), cvText: stored?.text ?? "", source: "saved" });
      setFields(fieldsFromProfile(profile));
      const at = startStep({
        hasCv,
        detailsConfirmed: !!profile?.detailsConfirmedAt,
        rightToWork: elig.rightToWork.status,
        yearsExperience: elig.yearsExperience,
      });
      setStep(at);
      if (from && visitor && !given) {
        keptOld.current = true;
        setNotice("This account has a CV already, so we kept that one. You can change it on My CV.");
      }
      if (from && visitor && (!given || at === 3)) visitorSaved(from);
      else if (from && given) {
        setCarried({ id: from });
        if (!hasCv) void readCarried(from, given.cv);
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [router]);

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

  /** Reads the name, the contact details and the rest out of a CV. Saves nothing. */
  async function readDetails(cvText: string): Promise<{ profile: Profile; skills?: unknown; note: string; problem: string }> {
    const none = { profile: normalizeProfile({}), note: "" };
    try {
      const res = await fetch("/api/extract-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cvText }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.profile) {
        return { ...none, problem: data.error ? `reading your details out of it failed: ${data.error} Type them below.` : "your details couldn't be read. Type them below." };
      }
      const profile = normalizeProfile(data.profile);
      delete profile.detailsConfirmedAt;
      return { profile, skills: data.skills, note: contactFixText(data.contactFixes), problem: "" };
    } catch {
      return { ...none, problem: "the server couldn't be reached to read your details. Type them below." };
    }
  }

  function showDetails(cvText: string, profile: Profile, note: string, problem: string) {
    setReview({ profile, cvText, source: "extracted" });
    setFields(fieldsFromProfile(profile));
    setRoles((now) => now.length ? now : [guessRole(cvText)].filter((id) => id !== null));
    setNotice(note);
    setError(problem);
    setStep(2);
  }

  /** The CV from /try: shown first, saved when they press the button. */
  async function readCarried(id: string, raw: string) {
    savingRef.current = true;
    setReading(true);
    try {
      const cv = stripMarkdown(raw).trim();
      const read = await readDetails(cv);
      setCarried({ id, cv, skills: read.skills });
      showDetails(cv, read.profile, read.note, read.problem && `We have your CV, but ${read.problem}`);
    } finally {
      savingRef.current = false;
      setReading(false);
    }
  }

  /** "Use another CV": what came from /try goes, and the account is as it was. */
  async function startAgain() {
    if (carried) visitorSaved(carried.id);
    // A save that stopped half way has put this CV in the account already.
    if (cvSaved.current) await clearMasterCV();
    cvSaved.current = false;
    setCarried(null);
    setReview(null);
    setFields(EMPTY_START_FIELDS);
    setRoles(savedRoles.current);
    setYearChip(yearChipFor(eligibility.yearsExperience));
    setRightToWork(eligibility.rightToWork.status);
    setNotice("");
    setError("");
    setStep(1);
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
        // The text stays on the screen, with its button, so that trying again is one press.
        setCvDraft(draft);
        setPasting(true);
        setError("Couldn't save your CV. Check your connection and try again.");
        return;
      }
      invalidateWorkspace();
      const read = await readDetails(rec.text);
      let problem = read.problem;
      if (!problem) {
        // Keep the complete extraction in memory for review. Even an
        // interrupted setup must not persist an unsupported value.
        const persisted = await saveProfile(reviewedProfile(rec.text, read.profile, "extracted").profile);
        await reseedClaims(rec.text, read.skills);
        if (!persisted) problem = "your details couldn't be stored. Type them below.";
      }
      showDetails(rec.text, read.profile, read.note, problem && `Your CV is saved, but ${problem}`);
    } finally {
      savingRef.current = false;
      setReading(false);
    }
  }

  async function continueToJobs(decisions: Decisions, { status, years: chip, roles: wantedRoles }: StartAnswers) {
    if (savingRef.current || !review) return;
    if (startReadyBlock(checkContact(fields), wantedRoles, chip, status)) return;
    const years = yearsToSave(chip, eligibility.yearsExperience);
    setRoles(wantedRoles);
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
      if (carried?.cv) {
        // Another tab or device can have saved a CV since this page opened. That one stays.
        const now = await readMasterCV();
        if (now.readFailed) {
          setError("Couldn't save your CV. Check your connection and try again.");
          return;
        }
        const there = now.data?.text.trim();
        if (there && there !== carried.cv) {
          left = true;
          window.location.reload();
          return;
        }
        const rec = await saveMasterCV(carried.cv);
        if (!rec) {
          setError("Couldn't save your CV. Check your connection and try again.");
          return;
        }
        cvSaved.current = true;
        invalidateWorkspace();
        await reseedClaims(rec.text, carried.skills);
      }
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
      const wanted = await savePreferences({ targetRoles: rolesToSave(wantedRoles) });
      if (!wanted.ok && !wanted.missingColumn && !wanted.missingTable) {
        setError("Couldn't save the job you want. Check your connection and tap again.");
        return;
      }
      if (userIdRef.current) rememberOmissions(userIdRef.current, reviewed.omitted);
      if (carried) visitorSaved(carried.id);
      left = true;
      router.replace(afterSetup());
    } finally {
      savingRef.current = false;
      if (!left) setSaving(false);
    }
  }

  return (
    <div className="page">
      <div className="container container--ruled container--narrow">
        <AppHeader currentHref={null} />
        <main id="content">
        {loading ? (
          <Skeleton lines={4} label="Loading your setup" />
        ) : unread ? (
          <div className="start">
            <h1 className="pageTitle">We could not open your account</h1>
            <p role="alert" className="tagline">Nothing is lost. Check your connection and load the page again.</p>
            <div className="startActions"><Button type="button" onClick={() => window.location.reload()}>Load it again</Button></div>
          </div>
        ) : (
          <StartView
            step={step}
            carried={carried !== null}
            onStartAgain={() => void startAgain()}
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
            onRoles={setRoles}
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
            onRightToWork={setRightToWork}
            onContinue={(decisions, answers) => {
              void continueToJobs(decisions, answers);
            }}
          />
        )}
        </main>
      </div>
    </div>
  );
}
