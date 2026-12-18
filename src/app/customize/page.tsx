"use client";

import { basicGroups, confirmSkill, suggestedBasics } from "@/lib/tailorSupport";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import {
  getMasterCV,
  saveMasterCV,
  clearMasterCV,
  saveProjectsPool,
  getUserSettings,
  saveEligibility,
  saveClaims,
  saveVariants,
  savePreferences,
  getProfile,
  saveProfile,
  clearProfile,
  importFromLocalStorageIfNeeded,
  countApplications,
  type Profile,
} from "@/lib/cvStore";
// The right-to-work select inside Eligibility: what /customize#eligibility-rtw opens.
const RTW_QUESTION_ID = "eligibility-rtw";
import { forgetSavedCv } from "@/components/FirstRunBanner";
import { firstRunMode, withRightToWork, type FirstRunFacts } from "@/lib/firstRun";
import { loadWorkspace, saveWorkspace } from "@/lib/workspace";
import { MAX_CV_CHARS, MAX_POOL_CHARS } from "@/lib/limits";
import { rightToWorkDisagrees, stripRightToWorkLines, type RtwStatus } from "@/lib/rightToWorkText";
import {
  EMPTY_ELIGIBILITY,
  normalizeEligibility,
  isEligibilitySet,
  type Eligibility,
  type EmploymentType,
} from "@/lib/knockouts";
import {
  normalizeClaims,
  normalizeSkillGuesses,
  skillKey,
  seedClaimsFromCv,
  mergeClaims,
  extractFigures,
  cvFingerprint,
  countUnconfirmed,
  type ClaimsRegistry,
  type ClaimLevel,
} from "@/lib/claims";

const NEXT_LEVEL: Record<ClaimLevel, ClaimLevel> = { production: "project", project: "familiar", familiar: "learning", learning: "production" };

import { splitTrailingDate } from "@/lib/projectDate";
import { stripMarkdown } from "@/lib/markdownText";
import { extractionFlags, mergeProfileEdits } from "@/lib/extractionCheck";
import { checkContact, type ContactField } from "@/lib/contactCheck";
import {
  normalizeVariants,
  newVariantId,
  ROLE_TYPES,
  ROLE_TYPE_LABEL,
  MAX_VARIANTS,
  type VariantsConfig,
  type Variant,
  type RoleType,
  productionLeadSkills,
  leadSkillsNotice,
} from "@/lib/variants";
import { normalizePreferences, DEFAULT_PREFERENCES, type Preferences, type CvLength } from "@/lib/preferences";
import { formatRetiredClaims, parseRetiredClaims, MAX_RETIRED_CLAIMS } from "@/lib/retiredClaims";
import { cardsToPoolText, type PoolCard, type PoolSettings } from "@/lib/projectPool";
import { parseMasterExperience } from "@/lib/bulletIds";
import ProjectPoolEditor from "./ProjectPoolEditor";

const SETTINGS_NOT_READ = "We couldn't read your saved settings, so this wasn't saved. Reload the page and try again.";
import { FORMAT_STYLE_LABELS, type FormatStyleId } from "@/lib/formatStyles/ids";
import { getUsage } from "@/lib/usage";
import {
  autoProjectLinks,
  cleanUrl,
  linksText,
  pairToLinks,
  projectCoreName,
  projectKey,
  displayUrl,
  linkPairLabel,
  type LinkPair,
  type ProjectLinkLike,
  type SavedProjectLinks,
  isLabelOnlyProjectName,
} from "@/lib/projectLinks";
import { projectFacts } from "@/lib/evidenceMap";
import { taglineRoles } from "@/lib/roleTitle";
import { classificationDisagrees, CLASS_LABEL } from "@/lib/knockouts";
import CvUpload from "../CvUpload";
import AppHeader from "@/components/ui/AppHeader";
import { formatDate } from "@/lib/formatDate";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Skeleton from "@/components/ui/Skeleton";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import FormField from "@/components/ui/FormField";
import StatusText from "@/components/ui/StatusText";
import SectionHeading from "@/components/ui/SectionHeading";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import { type IconName } from "@/components/ui/Icon";
import Folio from "@/components/ui/Folio";
import {
  DEFAULT_SECTION_ORDER,
  SECTION_LABELS,
  resolveSectionOrder,
  isDefaultOrder,
  type SectionId,
} from "@/lib/sectionOrder";

// The ten questions the Eligibility card asks. Counted for the section's
// summary line so an unanswered profile is visible without opening it —
// collapsing a section must never hide that something still needs doing.
const ELIGIBILITY_QUESTIONS = 12;
// How Customize names each right-to-work reading in the disagreement warning.
const RTW_LABELS: Record<RtwStatus, string> = {
  full: "a permanent right to work",
  time_limited: "a time-limited visa",
  needs_sponsorship: "needing sponsorship",
};
const rtwBannerKey = (userId: string) => `jobhuntz:rtw-full-banner:${userId}`;

function eligibilityAnswered(e: Eligibility): number {
  let n = 0;
  if (e.rightToWork.status !== "unknown") n++;
  if (e.clearance.held !== "unknown") n++;
  if (e.yearsExperience !== null) n++;
  if (e.location.base.length > 0) n++;
  if (e.location.onsiteOk !== null) n++;
  if (e.location.hybridOk !== null) n++;
  if (e.degree.level !== "unknown") n++;
  if (e.graduation.completed !== null || e.graduation.expected !== null) n++;
  if (e.licences.length > 0) n++;
  if (e.employmentTypes.length > 0) n++;
  if (e.availability.status !== "unknown") n++;
  if (e.canWorkFullTime !== "unknown") n++;
  return n;
}

// "Jan 2025 – Jan 2027" → the end month as "2027-01"; "07/2019 – 07/2023"
// → "2023-07". A year alone or "Present" gives nothing (a month is never
// guessed).
const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
function endMonthOf(dates: string): string | null {
  const parts = (dates || "").split(/\s*(?:–|—|-|to)\s*/i);
  const end = (parts[parts.length - 1] || "").trim().toLowerCase();
  const named = /^([a-z]{3})[a-z]*\.?\s+((?:19|20)\d{2})$/.exec(end);
  if (named && MONTH_NAMES.includes(named[1])) return `${named[2]}-${String(MONTH_NAMES.indexOf(named[1]) + 1).padStart(2, "0")}`;
  const numeric = /^(\d{1,2})\/((?:19|20)\d{2})$/.exec(end);
  if (numeric && Number(numeric[1]) >= 1 && Number(numeric[1]) <= 12) return `${numeric[2]}-${numeric[1].padStart(2, "0")}`;
  return null;
}
// The education entries' end months, split into the last one already past
// (completed) and the next one still to come (in progress). Offered by a
// button on the Eligibility card; only a click fills the fields.
function graduationFromEducation(education: { dates?: string }[] | undefined, now = new Date()): { completed: string | null; expected: string | null } {
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const ends = (education ?? []).map((e) => endMonthOf(e.dates ?? "")).filter((x): x is string => !!x).sort();
  return {
    completed: ends.filter((m) => m <= thisMonth).pop() ?? null,
    expected: ends.find((m) => m > thisMonth) ?? null,
  };
}

// The section nav. Ids match the section elements; `always` marks the two
// that are never collapsed, so clicking them only scrolls.
const NAV_GROUPS: { group: string; items: { id: string; icon: IconName; label: string; always?: boolean }[] }[] = [
  {
    group: "Your CV",
    items: [
      { id: "master-cv", icon: "document", label: "Main CV", always: true },
      // Straight under the CV (Chunk 29): the right-to-work question a new user is asked
      // in step 2 lives here, and nowhere else on the page.
      { id: "eligibility", icon: "shield", label: "Eligibility" },
      { id: "your-details", icon: "user", label: "Your details", always: true },
    ],
  },
  {
    group: "Tailoring",
    items: [
      { id: "claims", icon: "verified", label: "Skill levels" },
      { id: "variants", icon: "target", label: "Headlines" },
    ],
  },
  {
    group: "Document",
    items: [
      { id: "section-order", icon: "list", label: "Section order" },
      { id: "cv-length", icon: "document", label: "CV length" },
      { id: "right-to-work", icon: "globe", label: "Right to work on the CV" },
      { id: "project-links", icon: "link", label: "Project links" },
      { id: "advanced", icon: "sliders", label: "Project list" },
    ],
  },
];
// Each section's folio: its position in the index above, so the nav's
// numeral and the section's own numeral can never disagree.
const FOLIO: Record<string, number> = Object.fromEntries(NAV_GROUPS.flatMap((g) => g.items).map((it, i) => [it.id, i + 1]));

// /api/extract-profile's contactFixes as one line: what extraction took from
// the CV's own text in place of a label ("Gmail").
const CONTACT_FIX_LABELS: Record<string, string> = { email: "email", linkedin: "LinkedIn link", github: "GitHub link" };
function contactFixText(raw: unknown): string {
  if (!Array.isArray(raw)) return "";
  const lines = raw
    .filter((f): f is { field: string; from: unknown; to: string } => !!f && typeof f === "object" && typeof (f as { to?: unknown }).to === "string")
    .map((f) => `your ${CONTACT_FIX_LABELS[f.field] ?? f.field} as ${f.to}${typeof f.from === "string" && f.from ? ` (the CV showed '${f.from}')` : ""}`);
  return lines.length ? `Read ${lines.join(", ")}. Check it is right.` : "";
}

// Reorder the CV's standard sections. Section ORDER only — bullet counts and
// content are untouched and still come from the tailoring run.
//
// No drag-and-drop library: this is a five-item single-column list, and the
// project's guidance is not to add dependencies for small problems. Native
// HTML5 drag handles the mouse; the ↑/↓ buttons cover keyboard, screen readers
// and touch, which drag alone would not.
export default function CustomizePage() {
  const router = useRouter();
  const [order, setOrder] = useState<SectionId[]>(DEFAULT_SECTION_ORDER);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedMsg, setSavedMsg] = useState("");
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  // Identity for the /app workspace — used to drop a stale tailored result
  // when the master CV changes here (project bullets are index-keyed against
  // the profile's project list, so a result built from the old CV could
  // otherwise render bullets under the wrong project on /app).
  const [userId, setUserId] = useState<string | null>(null);

  // Master CV
  const [masterCvText, setMasterCvText] = useState("");
  const [cvDraft, setCvDraft] = useState("");
  const [editingCv, setEditingCv] = useState(false);
  const [cvSavedAt, setCvSavedAt] = useState<number | null>(null);
  const [cvLoading, setCvLoading] = useState(true);
  const [cvError, setCvError] = useState("");
  // Set when a CV is populated from an uploaded file, so the user is told to
  // check the extraction before saving. Cleared once they edit or save.
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  // Inline two-step confirms (no blocking window.confirm): replacing the CV is
  // destructive, and re-running extraction spends an AI call.
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [confirmReextract, setConfirmReextract] = useState(false);
  const [reextracting, setReextracting] = useState(false);

  // Profile details — extracted from the master CV, edited here.
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [extracting, setExtracting] = useState(false);
  // Extraction can fail while the CV itself saved fine; the user needs to
  // know, because a missing profile means a CV headed "YOUR NAME".
  const [profileError, setProfileError] = useState("");
  // The contact field being typed into: its error waits for the save (the
  // debounce below), so "jane@" mid-word is not called wrong.
  const [typingField, setTypingField] = useState<keyof Profile | null>(null);
  // What extraction recovered from the CV's own text (a link labelled "Gmail"
  // read as the email — /api/extract-profile contactFixes).
  const [contactFixNote, setContactFixNote] = useState("");

  // Advanced customization — the full project pool (master_cvs.projects_pool).
  // When saved, every tailor run selects the 2 most relevant pool projects
  // instead of tailoring the master CV's own projects.
  const [poolDraft, setPoolDraft] = useState("");
  const [poolSaved, setPoolSaved] = useState(false);
  const [poolSaving, setPoolSaving] = useState(false);
  const [poolMsg, setPoolMsg] = useState("");
  const [poolError, setPoolError] = useState("");
  const [confirmRemovePool, setConfirmRemovePool] = useState(false);
  // Links that answered 404, by project (the reachability check after a save).
  const [linkWarnings, setLinkWarnings] = useState<Record<string, string[]>>({});
  const [linksUnchecked, setLinksUnchecked] = useState(false);
  const [settingsReadFailed, setSettingsReadFailed] = useState(false);

  // Eligibility profile (user_settings.eligibility): the answers an
  // application form asks before anyone reads the CV. The pre-check on /app
  // compares each job's gates against these. Typed by the user, never
  // inferred from the CV; "not set" answers "unknown", never pass or fail.
  const [eligibility, setEligibility] = useState<Eligibility>(EMPTY_ELIGIBILITY);
  const [eligLoaded, setEligLoaded] = useState(false);
  // Eligibility as last read or saved: the first-run guide's right-to-work answer is
  // written on top of THIS, never on top of the section's unsaved draft (lib/firstRun).
  const [savedElig, setSavedElig] = useState<Eligibility>(EMPTY_ELIGIBILITY);
  // Every tracker row the account holds; null until read (and on a failed read, when no guide shows).
  const [applicationCount, setApplicationCount] = useState<number | null>(null);
  // Both the guide and the section's Save write the whole Eligibility value: never two at once.
  const [rtwGuideSaving, setRtwGuideSaving] = useState(false);
  // One-time nudge for a "Full right to work" answer: "full" means permanent,
  // and a visa holder who picked it gets no warning on postings that ask for
  // permanent status. Dismissed per user in localStorage.
  const [rtwBannerDismissed, setRtwBannerDismissed] = useState(false);
  const [settingsMissing, setSettingsMissing] = useState(false);
  const [eligSaving, setEligSaving] = useState(false);
  const [eligMsg, setEligMsg] = useState("");
  const [eligError, setEligError] = useState("");
  // The three list fields are typed as comma-separated text.
  const [eligCountries, setEligCountries] = useState("");
  const [eligBases, setEligBases] = useState("");
  const [eligLicences, setEligLicences] = useState("");

  // Claims registry (user_settings.claims): each skill's level, seeded from
  // the CV on extraction, confirmed once by the user. Tailoring may describe
  // a skill only at or below its level; learning skills never appear.
  const [claims, setClaims] = useState<ClaimsRegistry | null>(null);
  const [claimsSaving, setClaimsSaving] = useState(false);
  const [claimsMsg, setClaimsMsg] = useState("");
  const [claimsError, setClaimsError] = useState("");
  const [showFigures, setShowFigures] = useState(false);

  // Positioning variants (user_settings.variants): headline + lead skills per
  // role family, applied to the one master CV. Drafted here, saved as one.
  const [variantsDraft, setVariantsDraft] = useState<Variant[]>([]);
  const [leadSkillsText, setLeadSkillsText] = useState<Record<string, string>>({});
  const [variantsColumnMissing, setVariantsColumnMissing] = useState(false);
  const [variantsSaving, setVariantsSaving] = useState(false);
  const [variantsMsg, setVariantsMsg] = useState("");
  const [variantsError, setVariantsError] = useState("");
  // Document preferences (user_settings.preferences): Right to Work off the
  // CV by default. Saved on toggle; reverted if the save fails.
  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [prefsColumnMissing, setPrefsColumnMissing] = useState(false);
  const [prefsMsg, setPrefsMsg] = useState("");
  const [prefsError, setPrefsError] = useState("");
  // Which section the last preference save message belongs to.
  const [prefsMsgAt, setPrefsMsgAt] = useState<"rtw" | "length" | "links" | "style" | "retired" | "pool">("rtw");
  // The format-style default is the owner's for now (profiles.is_unlimited,
  // read fail-soft through lib/usage): everyone else sees nothing of it.
  const [isOwner, setIsOwner] = useState(false);
  // Project links (lib/projectLinks): addresses typed here, keyed by
  // projectKey, until they are saved into prefs.projectLinks.
  const [linkDrafts, setLinkDrafts] = useState<Record<string, LinkPair>>({});
  const [linksSaving, setLinksSaving] = useState(false);
  // One row per project the master CV or the saved pool names: what the CV
  // itself gives (auto) and the saved entry, if any. Only an entry that
  // differs from the CV is stored, so editing the CV later still shows through.
  const linkRows = useMemo(() => {
    const pool = poolSaved ? poolDraft : "";
    const sources = [masterCvText, pool];
    const rows: { key: string; name: string; own?: readonly ProjectLinkLike[] }[] = [];
    const seen = new Set<string>();
    const add = (name: string, own?: readonly ProjectLinkLike[]) => {
      const key = projectKey(name);
      // "Tech Stack" is a label the extraction once took for a project.
      if (!key || seen.has(key) || isLabelOnlyProjectName(name)) return;
      seen.add(key);
      rows.push({ key, name: projectCoreName(name), own });
    };
    for (const p of profile?.projects ?? []) add(p.name, p.links);
    for (const p of projectFacts(masterCvText, pool).projects) add(p.name);
    const names = rows.map((r) => r.name);
    return rows.map((r) => ({
      key: r.key,
      name: r.name,
      auto: autoProjectLinks(r.name, r.own, sources, names).pair,
      saved: Object.prototype.hasOwnProperty.call(prefs.projectLinks, r.key) ? prefs.projectLinks[r.key] : null,
    }));
  }, [profile, masterCvText, poolDraft, poolSaved, prefs.projectLinks]);
  const linkedProjects = linkRows.filter((r) => {
    const pair = r.saved ?? r.auto;
    return !!(pair.github || pair.live);
  }).length;
  const linkDraftInvalid = Object.values(linkDrafts).some(
    (d) => (!!d.github.trim() && !cleanUrl(d.github)) || (!!d.live.trim() && !cleanUrl(d.live))
  );

  // ── Section disclosure ────────────────────────────────────────────────────
  // Held here rather than inside CollapsibleSection so the nav can open a
  // section and scroll to it in one click. Master CV and Your details are not
  // in this set — they are always open.
  const [openSections, setOpenSections] = useState<ReadonlySet<string>>(() => new Set<string>());
  function toggleSection(id: string) {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
    if (id === "project-links" && !linkCheckRan.current) void checkSavedLinks(prefsRef.current.projectLinks);
  }
  function goToSection(id: string, always?: boolean) {
    if (!always) setOpenSections((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
    if (id === "project-links" && !linkCheckRan.current) void checkSavedLinks(prefsRef.current.projectLinks);
    // Scrolling to the header is safe before the expansion paints: a section
    // grows downward, so its own top doesn't move.
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  // The right-to-work question (Chunk 29): the first-run guide's "Change your answer" and
  // a link to /customize#eligibility-rtw open Eligibility and put focus on the one select.
  // The body paints after the open, so the focus waits two frames.
  function openRtwQuestion() {
    setOpenSections((prev) => (prev.has("eligibility") ? prev : new Set(prev).add("eligibility")));
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = document.getElementById(RTW_QUESTION_ID);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        el?.focus({ preventScroll: true });
      })
    );
  }
  // Step 1's "Check your details": Your details is always open; focus lands on the confirm.
  function checkDetails() {
    document.getElementById("your-details")?.scrollIntoView({ behavior: "smooth", block: "start" });
    document.getElementById("details-confirm")?.focus({ preventScroll: true });
  }
  const [retiredDraft, setRetiredDraft] = useState("");
  // Preferences are written whole, so a write starts from the latest of what is stored,
  // and never before that has been read: a failed read looks like "no settings", and
  // writing then would put defaults over the user's cards, pins, links and wording list.
  const prefsRef = useRef<Preferences>(DEFAULT_PREFERENCES);
  const prefsReady = useRef(false);
  async function updatePrefs(patch: Partial<Omit<Preferences, "version">>, at: "rtw" | "length" | "links" | "style" | "retired" | "pool", okMsg: string): Promise<boolean> {
    setPrefsMsg("");
    setPrefsError("");
    setPrefsMsgAt(at);
    if (!prefsReady.current) {
      setPrefsError(SETTINGS_NOT_READ);
      return false;
    }
    const previous = prefsRef.current;
    const updated: Preferences = { ...previous, ...patch };
    prefsRef.current = updated;
    setPrefs(updated);
    const res = await savePreferences(updated);
    if (res.ok) {
      setPrefsMsg(okMsg);
      return true;
    }
    // Only what this call changed goes back: a toggle made meanwhile stays.
    const restored = { ...prefsRef.current, ...Object.fromEntries(Object.keys(patch).map((k) => [k, previous[k as keyof Preferences]])) } as Preferences;
    prefsRef.current = restored;
    setPrefs(restored);
    if (res.missingTable) setPrefsError("Your database doesn't have the user_settings table yet — run supabase/migrations/20260917120000_user_settings_and_jd_lookup.sql first.");
    else if (res.missingColumn) {
      setPrefsColumnMissing(true);
      setPrefsError("Your database doesn't have this setting's column yet — run supabase/migrations/20260918120000_user_settings_preferences.sql in the Supabase SQL editor, then try again.");
    } else setPrefsError("Couldn't save. Check your connection and try again.");
    return false;
  }
  function toggleRightToWorkOnCv(next: boolean) {
    void updatePrefs(
      { includeRightToWorkOnCv: next },
      "rtw",
      next ? "Saved — Right to Work will appear on the CV document." : "Saved — Right to Work stays off the CV document."
    );
  }
  // The format style every tailor runs in by default (lib/formatStyles); the
  // tailoring page may override it per run.
  function setFormatStyle(formatStyle: FormatStyleId) {
    void updatePrefs(
      { formatStyle },
      "style",
      formatStyle === "careerset"
        ? "Saved. Every CV you tailor from now on uses the CareerSet style, unless you change it for one CV."
        : "Saved — every CV you tailor from now on uses the UKJI style."
    );
  }
  function setCvLength(cvLength: CvLength) {
    void updatePrefs(
      { cvLength, onePageCv: cvLength === "one" },
      "length",
      cvLength === "one"
        ? "Saved — every CV you tailor from now on is fitted to one page."
        : "Saved — every CV you tailor from now on is fitted to two pages."
    );
  }
  function setLinkDraft(key: string, base: LinkPair, patch: Partial<LinkPair>) {
    setLinkDrafts((prev) => ({ ...prev, [key]: { ...(prev[key] ?? base), ...patch } }));
    if (prefsMsgAt === "links") {
      setPrefsMsg("");
      setPrefsError("");
    }
  }
  async function saveProjectLinks() {
    const next: SavedProjectLinks = { ...prefs.projectLinks };
    for (const row of linkRows) {
      const draft = linkDrafts[row.key];
      if (!draft) continue;
      const pair = { github: cleanUrl(draft.github), live: cleanUrl(draft.live) };
      // The same as the CV gives: no entry, so the CV's own links keep applying.
      if (pair.github === row.auto.github && pair.live === row.auto.live) delete next[row.key];
      else next[row.key] = pair;
    }
    setLinksSaving(true);
    const ok = await updatePrefs(
      { projectLinks: next },
      "links",
      "Saved — these links appear under your projects on every CV you tailor from now on."
    );
    setLinksSaving(false);
    if (ok) {
      setLinkDrafts({});
      void checkSavedLinks(next);
    }
  }

  // A link that answers 404 is a warning, never a block (/api/check-link). Four to a
  // request, one request at a time, so a long list stays inside the burst limit; a check
  // that could not run says nothing about the link, and the page says it did not run.
  const linkCheckRan = useRef(false);
  async function checkSavedLinks(saved: SavedProjectLinks) {
    linkCheckRan.current = true;
    const owners = new Map<string, string[]>();
    for (const row of linkRows) {
      const pair = saved[row.key] ?? row.auto;
      for (const url of [pair.github, pair.live].filter(Boolean)) owners.set(url, [...(owners.get(url) ?? []), row.key]);
    }
    const urls = [...owners.keys()];
    const warnings: Record<string, string[]> = {};
    let unchecked = false;
    for (let i = 0; i < urls.length; i += 4) {
      try {
        const res = await fetch("/api/check-link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ urls: urls.slice(i, i + 4) }) });
        if (!res.ok) {
          unchecked = true;
          continue;
        }
        const data = await res.json();
        for (const r of (data.results ?? []) as { url: string; missing: boolean }[]) {
          if (!r.missing) continue;
          for (const key of owners.get(r.url) ?? []) warnings[key] = [...(warnings[key] ?? []), r.url];
        }
      } catch {
        unchecked = true;
      }
    }
    setLinkWarnings(warnings);
    setLinksUnchecked(unchecked);
  }
  const claimsSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (claimsSaveTimer.current) clearTimeout(claimsSaveTimer.current); }, []);
  // The figures the checker will accept, straight from the saved CV (and
  // shown so the user knows what "registered" means).
  const figureKeys = useMemo(() => {
    const seen = new Set<string>();
    for (const f of extractFigures(masterCvText)) seen.add(f.key);
    return [...seen];
  }, [masterCvText]);
  const suggestions = useMemo(()=>suggestedBasics(masterCvText),[masterCvText]);
  const claimsStale = !!claims?.seededFrom && !!masterCvText && claims.seededFrom !== cvFingerprint(masterCvText);
  // Contact details that are not addresses (lib/contactCheck) — each shown
  // under its field once typing pauses; /app refuses to tailor until fixed.
  const contactProblems = profile ? checkContact(profile) : [];
  const contactError = (field: ContactField) => {
    const p = contactProblems.find((x) => x.field === field);
    if (!p || typingField === field) return null;
    return <span className="fitEvidence" data-warn data-contact-error={field} role="alert">{p.message}</span>;
  };
  // Sections the CV seems to list more of than extraction returned - shown
  // for the user to check, never auto-corrected.
  const extractionIssues =
    profile && masterCvText
      ? extractionFlags(masterCvText, {
          projects: profile.projects.length,
          education: profile.education.length,
          certifications: profile.certifications.length,
        })
      : [];
  const unconfirmedCount = countUnconfirmed(claims);

  useEffect(() => {
    let active = true;
    async function load() {
      // The page is auth-gated by proxy.ts, but bounce defensively if the
      // session vanished between navigation and mount.
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        router.replace("/auth/login?next=/customize");
        return;
      }
      setUserId(session.user.id);
      try {
        setRtwBannerDismissed(localStorage.getItem(rtwBannerKey(session.user.id)) === "1");
      } catch {
        // Storage blocked: the nudge just shows each visit.
      }
      // For the first-run guide under the saved CV: an account with no application yet.
      void countApplications().then((n) => {
        if (active) setApplicationCount(n);
      });

      try {
        const res = await fetch("/api/section-order");
        const data = await res.json();
        if (!active) return;
        if (res.ok) setOrder(resolveSectionOrder(data.order));
      } catch {
        // Fall back to the default order — the page still works, and saving
        // will surface any real problem.
      } finally {
        if (active) setLoading(false);
      }

      let stored = await getMasterCV();
      if (!stored) {
        // First login, or user hasn't saved a CV yet — check localStorage for
        // a one-time migration of any pre-auth CV.
        const imported = await importFromLocalStorageIfNeeded();
        if (imported) stored = imported;
      }
      if (!active) return;
      if (stored) {
        setMasterCvText(stored.text);
        setCvSavedAt(stored.updatedAt);
        if (stored.projectsPool) {
          setPoolDraft(stored.projectsPool);
          setPoolSaved(true);
        }
        // A pool kept through a CV replacement leaves a row with no CV in it.
        if (!stored.text.trim()) setEditingCv(true);
      } else {
        setEditingCv(true); // no CV yet — open the editor so they set one
      }
      setCvLoading(false);

      const p = await getProfile();
      if (active) {
        setProfile(p);
        setProfileLoading(false);
      }

      const usage = await getUsage();
      if (active) setIsOwner(!!usage?.unlimited);

      const settings = await getUserSettings();
      if (active) {
        setSettingsMissing(settings.missingTable);
        // An empty registry is never the resting state: seed it from the CV's
        // own skills section and keep it (best effort, degrades quietly).
        let registry = normalizeClaims(settings.claims);
        if ((!registry || registry.skills.length === 0) && stored?.text.trim()) {
          const seeded = seedClaimsFromCv(stored.text);
          if (seeded.skills.length > 0) {
            registry = seeded;
            void saveClaims(seeded);
          }
        }
        setClaims(registry);
        setVariantsColumnMissing(settings.variantsColumnMissing);
        prefsReady.current = !settings.readFailed;
        setSettingsReadFailed(settings.readFailed);
        prefsRef.current = normalizePreferences(settings.preferences);
        setPrefs(prefsRef.current);
        setRetiredDraft(formatRetiredClaims(normalizePreferences(settings.preferences).retiredClaims));
        setPrefsColumnMissing(settings.preferencesColumnMissing);
        const vc = normalizeVariants(settings.variants);
        if (vc) {
          setVariantsDraft(vc.variants);
          setLeadSkillsText(Object.fromEntries(vc.variants.map((v) => [v.id, v.leadSkills.join(", ")])));
        }
        if (settings.eligibility) {
          setEligibility(settings.eligibility);
          setSavedElig(settings.eligibility);
          setEligCountries(settings.eligibility.rightToWork.countries.join(", "));
          setEligBases(settings.eligibility.location.base.join(", "));
          setEligLicences(settings.eligibility.licences.join(", "));
        } else if (p && p.certifications.length > 0) {
          // First visit: the licences box starts from the CV's own
          // certifications list (the user's text, labelled as such). Nothing
          // else is prefilled - eligibility answers are never inferred.
          setEligLicences(p.certifications.join(", "));
        }
        setEligLoaded(true);
        // A link to one section ("/customize#eligibility", from the first-run guide): open it
        // and scroll there, as the section nav does. Master CV and Your details are always open.
        const hash = decodeURIComponent(window.location.hash.slice(1));
        if (hash === RTW_QUESTION_ID) openRtwQuestion();
        else if (hash && Object.prototype.hasOwnProperty.call(FOLIO, hash)) {
          if (hash !== "master-cv" && hash !== "your-details") setOpenSections((prev) => (prev.has(hash) ? prev : new Set(prev).add(hash)));
          requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView({ block: "start" }));
        }
      }
    }
    load();
    return () => { active = false; };
  }, [router]);

  // One upsert per pause in typing, not per keystroke — the previous version
  // sent the whole profile on every character, and out-of-order responses
  // could persist a stale value.
  const profileSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (profileSaveTimer.current) clearTimeout(profileSaveTimer.current); }, []);

  function updateProfileField(field: keyof Profile, value: string) {
    if (!profile) return;
    const updated = { ...profile, [field]: value };
    setProfile(updated);
    setTypingField(field);
    if (profileSaveTimer.current) clearTimeout(profileSaveTimer.current);
    profileSaveTimer.current = setTimeout(() => {
      // Saved as typed (a refused value would vanish on reload); a contact
      // detail that is not an address shows its error from here on, and
      // /app holds every CV until it is fixed (lib/contactCheck).
      setTypingField(null);
      saveProfile(updated).then((ok) => {
        setProfileError(ok ? "" : "Couldn't save that change. Check your connection and try again.");
      });
    }, 500);
  }

  // Drops any tailored result sitting in the /app workspace without touching
  // the pasted job description — the JD is independent of the CV, but a
  // tailored result is not.
  function invalidateWorkspaceResult() {
    if (!userId) return;
    const existing = loadWorkspace(userId);
    saveWorkspace(userId, { jobDescription: existing?.jobDescription ?? "", result: null, ranProvider: null });
  }

  // Save (or clear, with empty text) the project pool. A result tailored
  // against the old pool is stale for the same reason a CV edit makes one
  // stale, so both paths invalidate the workspace result.
  async function savePoolSettings(next: PoolSettings) {
    await updatePrefs({ projectPoolSettings: next }, "pool", "Saved.");
  }

  // The cards are the source once confirmed; the pool text is regenerated from them, so
  // everything that reads the pool keeps working. The first confirm keeps the old text.
  async function savePoolCards(cards: PoolCard[]): Promise<boolean> {
    const text = cardsToPoolText(cards);
    setPoolMsg("");
    setPoolError("");
    if (!prefsReady.current) {
      setPoolError(SETTINGS_NOT_READ);
      return false;
    }
    setPoolSaving(true);
    // The cards and the backup first. If this write fails, the user's text is untouched; if
    // the one after it fails, the cards are still what tailoring reads (/api/tailor).
    const before = prefsRef.current;
    const ok = await updatePrefs(
      { projectCards: cards, poolTextBeforeCards: before.projectCards.length === 0 ? poolDraft : before.poolTextBeforeCards },
      "pool",
      `Saved ${cards.length} ${cards.length === 1 ? "project" : "projects"}.`
    );
    if (!ok) {
      setPoolSaving(false);
      return false;
    }
    const res = await saveProjectsPool(text);
    setPoolSaving(false);
    if (!res.ok) {
      setPoolError(res.missingColumn
        ? "Your cards are saved. The pool's text column is missing — run supabase/migrations/20260911120000_master_cvs_projects_pool.sql in the Supabase SQL editor, then save again."
        : "Your cards are saved and tailoring uses them, but the project list's text didn't update. Save again when you're back online.");
    }
    setPoolDraft(text);
    setPoolSaved(!!text);
    invalidateWorkspaceResult();
    return true;
  }

  async function handleSavePool(clear: boolean) {
    const pool = clear ? "" : poolDraft.trim();
    setPoolMsg("");
    setPoolError("");
    // Unread settings look like "no cards", and this would then say removed and leave them stored.
    if (clear && !prefsReady.current) {
      setPoolError(SETTINGS_NOT_READ);
      return;
    }
    if (!clear && !pool) {
      setPoolError("Paste your projects first, or use Remove project list to switch this off.");
      return;
    }
    if (pool.length > MAX_POOL_CHARS) {
      setPoolError(`Project list is too long (${pool.length.toLocaleString()} / ${MAX_POOL_CHARS.toLocaleString()} characters).`);
      return;
    }
    setPoolSaving(true);
    // Removing the pool removes its cards and the kept original too. First, because the
    // cards are what tailoring reads, and a later pool keeps its own original.
    if (clear && (prefsRef.current.projectCards.length > 0 || prefsRef.current.poolTextBeforeCards)) {
      const ok = await updatePrefs({ projectCards: [], poolTextBeforeCards: "" }, "pool", "Project list removed.");
      if (!ok) {
        setPoolSaving(false);
        return;
      }
    }
    const res = await saveProjectsPool(pool);
    setPoolSaving(false);
    if (res.ok) {
      setPoolDraft(pool);
      setPoolSaved(!clear);
      setConfirmRemovePool(false);
      invalidateWorkspaceResult();
      setPoolMsg(clear
        ? "Project list removed. Tailoring uses the projects from your main CV again."
        : "Saved. Your projects below can now be checked as cards.");
    } else if (res.missingColumn) {
      setPoolError("Your database doesn't have this feature's column yet — run supabase/migrations/20260911120000_master_cvs_projects_pool.sql in the Supabase SQL editor, then save again.");
    } else {
      setPoolError("Couldn't save the project list. Check your connection and try again.");
    }
  }

  function updateElig(patch: (e: Eligibility) => Eligibility) {
    setEligibility((e) => patch(e));
    setEligMsg("");
    setEligError("");
  }
  const splitList = (s: string) => s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
  const tri = (v: boolean | null) => (v === null ? "unknown" : v ? "yes" : "no");
  const fromTri = (s: string): boolean | null => (s === "yes" ? true : s === "no" ? false : null);

  // The CV's own right-to-work wording against the Eligibility answer
  // (lib/rightToWorkText): forms, the letter and the document are answered
  // from Eligibility, so a CV that reads differently is warned about, with
  // one click to take the lines out of the saved master CV.
  const rtwDisagreement = profile ? rightToWorkDisagrees(profile.rightToWork, eligibility.rightToWork.status) : null;
  const permissionEndsMissing = eligibility.rightToWork.status === "time_limited" && !eligibility.rightToWork.permissionEnds;
  const [confirmRtwRemove, setConfirmRtwRemove] = useState(false);
  const [rtwRemoving, setRtwRemoving] = useState(false);
  const [rtwRemoveMsg, setRtwRemoveMsg] = useState("");
  const [rtwRemoveError, setRtwRemoveError] = useState("");
  async function handleRemoveRtwFromCv() {
    if (!profile) return;
    setRtwRemoving(true);
    setRtwRemoveMsg("");
    setRtwRemoveError("");
    try {
      const r = stripRightToWorkLines(masterCvText);
      if (r.removed.length > 0) {
        const rec = await saveMasterCV(r.text);
        if (!rec) {
          setRtwRemoveError("Couldn't save the CV. Check your connection and try again.");
          return;
        }
        setMasterCvText(rec.text);
        setCvSavedAt(rec.updatedAt);
        if (editingCv) setCvDraft(rec.text);
        invalidateWorkspaceResult();
      }
      const updated: Profile = { ...profile, rightToWork: [] };
      setProfile(updated);
      const ok = await saveProfile(updated);
      if (!ok) {
        setRtwRemoveError("The CV was updated, but your details couldn't be stored. Reload and try again.");
        return;
      }
      setConfirmRtwRemove(false);
      setRtwRemoveMsg(
        `Removed ${r.removed.length === 1 ? "one line" : `${r.removed.length} lines`} from your main CV. Forms, the letter and the document now use your Eligibility answer.`
      );
    } finally {
      setRtwRemoving(false);
    }
  }
  // The lines the removal would take, shown in the confirm: the status
  // detector is deliberately broad, so the user sees exactly what goes.
  const rtwLinesToRemove = rtwDisagreement ? stripRightToWorkLines(masterCvText).removed : [];
  const rtwWarning = rtwDisagreement ? (
    <div className="limitNotice" role="status" data-rtw-disagree>
      <div className="limitNotice__title">Your CV and your Eligibility answer disagree</div>
      <div className="limitNotice__body">
        Your CV&apos;s right-to-work text reads as {RTW_LABELS[rtwDisagreement.cv]}, but Eligibility says {RTW_LABELS[rtwDisagreement.eligibility]}. Forms, the cover
        letter and the CV document are answered from Eligibility — fix whichever is wrong.
      </div>
      <div className="limitNotice__cta">
        {confirmRtwRemove ? (
          <>
            <StatusText as="span">
              {rtwLinesToRemove.length === 0
                ? "No line of your main CV looks like a right-to-work status. Only the details we read from it are cleared."
                : `Remove ${rtwLinesToRemove.length === 1 ? "this line" : `these ${rtwLinesToRemove.length} lines`} from your saved main CV?`}
            </StatusText>
            {rtwLinesToRemove.length > 0 && (
              <ul className="atsList" data-rtw-remove-lines>
                {rtwLinesToRemove.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            )}
            <Button variant="ghost" className="keyRemove" onClick={handleRemoveRtwFromCv} disabled={rtwRemoving} data-rtw-remove-confirm>
              {rtwRemoving ? "Removing…" : "Yes, remove"}
            </Button>
            <Button variant="ghost" onClick={() => setConfirmRtwRemove(false)} disabled={rtwRemoving}>Keep it</Button>
          </>
        ) : (
          <Button variant="secondary" onClick={() => setConfirmRtwRemove(true)} data-rtw-remove>Remove from main CV</Button>
        )}
      </div>
      {rtwRemoveError && <StatusText as="span" role="alert">{rtwRemoveError}</StatusText>}
    </div>
  ) : null;

  // "Yes, these are right" (Chunk 29): the details read from the CV are trusted only once
  // the user has seen them. A pending typed edit is saved with it (its timer would
  // otherwise write the profile without the confirmation a moment later).
  const [confirmingDetails, setConfirmingDetails] = useState(false);
  async function confirmDetails() {
    if (!profile || confirmingDetails) return;
    if (profileSaveTimer.current) clearTimeout(profileSaveTimer.current);
    setTypingField(null);
    setConfirmingDetails(true);
    const updated: Profile = { ...profile, detailsConfirmedAt: new Date().toISOString() };
    const ok = await saveProfile(updated);
    setConfirmingDetails(false);
    if (!ok) {
      setProfileError("Couldn't save your confirmation. Check your connection and try again.");
      return;
    }
    setProfileError("");
    setProfile(updated);
  }

  async function handleSaveEligibility() {
    setEligMsg("");
    setEligError("");
    setEligSaving(true);
    const next = normalizeEligibility({
      ...eligibility,
      rightToWork: { ...eligibility.rightToWork, countries: splitList(eligCountries) },
      location: { ...eligibility.location, base: splitList(eligBases) },
      licences: splitList(eligLicences),
    });
    const res = await saveEligibility(next);
    setEligSaving(false);
    if (res.ok) {
      setEligibility(next);
      setSavedElig(next);
      setEligCountries(next.rightToWork.countries.join(", "));
      setEligBases(next.location.base.join(", "));
      setEligLicences(next.licences.join(", "));
      setEligMsg("Saved. The free check on the Tailor page now compares each job's eligibility conditions against these answers.");
    } else if (res.missingTable) {
      setSettingsMissing(true);
      setEligError("Your database doesn't have this feature's table yet — run supabase/migrations/20260917120000_user_settings_and_jd_lookup.sql in the Supabase SQL editor, then save again.");
    } else {
      setEligError("Couldn't save. Check your connection and try again.");
    }
  }

  // The first-run guide's step 2 (lib/firstRun): one explicit click is the answer. Only the
  // right-to-work answer changes, on top of the Eligibility as last saved; the section's
  // unsaved draft (the licences box starts from the CV's certifications) is not written.
  async function chooseRightToWork(status: RtwStatus): Promise<boolean> {
    if (eligSaving) return false;
    const next = withRightToWork(savedElig, status);
    setRtwGuideSaving(true);
    const res = await saveEligibility(next);
    setRtwGuideSaving(false);
    if (!res.ok) return false;
    setSavedElig(next);
    setEligibility((e) => ({ ...e, rightToWork: { ...e.rightToWork, status } }));
    return true;
  }

  // Seed or refresh the claims registry from the CV itself plus the
  // extraction's skill guesses (seedClaimsFromCv: levels read from where the
  // CV shows each skill used, never promoted). Confirmed levels survive
  // (mergeClaims); a seed that named no skills leaves the registry alone.
  async function reseedClaims(cvText: string, guesses: unknown) {
    const seed = seedClaimsFromCv(cvText, normalizeSkillGuesses(guesses));
    if (seed.skills.length === 0) return;
    const merged = mergeClaims(claims, seed);
    setClaims(merged);
    const res = await saveClaims(merged);
    if (res.missingTable) setSettingsMissing(true);
  }

  function persistClaims(next: ClaimsRegistry, message: string) {
    setClaims(next);
    setClaimsMsg("");
    setClaimsError("");
    if (claimsSaveTimer.current) clearTimeout(claimsSaveTimer.current);
    claimsSaveTimer.current = setTimeout(async () => {
      setClaimsSaving(true);
      const res = await saveClaims(next);
      setClaimsSaving(false);
      if (res.ok) setClaimsMsg(message);
      else if (res.missingTable) {
        setSettingsMissing(true);
        setClaimsError("Your database doesn't have this feature's table yet — run supabase/migrations/20260917120000_user_settings_and_jd_lookup.sql in the Supabase SQL editor.");
      } else setClaimsError("Couldn't save that change. Check your connection and try again.");
    }, 400);
  }

  // A deliberate click on a chip is that skill's confirmation.
  function cycleLevel(name: string) {
    if (!claims) return;
    const next: ClaimsRegistry = {
      ...claims,
      skills: claims.skills.map((s) => (s.name === name ? { ...s, level: NEXT_LEVEL[s.level], confirmed: true } : s)),
    };
    persistClaims(next, "Saved.");
  }

  function handleConfirmClaims() {
    if (!claims) return;
    const next: ClaimsRegistry = {
      ...claims,
      skills: claims.skills.map((s) => ({ ...s, confirmed: true })),
      confirmedAt: claims.confirmedAt ?? new Date().toISOString(),
    };
    persistClaims(next, "Levels confirmed. From now on a figure that isn't on your CV, or a learning skill in the output, blocks the download until you fix it.");
  }

  function updateVariant(id: string, patch: Partial<Variant>) {
    setVariantsDraft((list) => list.map((v) => (v.id === id ? { ...v, ...patch } : v)));
    setVariantsMsg("");
    setVariantsError("");
  }
  function addVariant() {
    if (variantsDraft.length >= MAX_VARIANTS) return;
    const id = newVariantId();
    setVariantsDraft((list) => [...list, { id, name: "", headline: "", roleTypes: [], leadSkills: [] }]);
    setLeadSkillsText((m) => ({ ...m, [id]: "" }));
    setVariantsMsg("");
  }
  function removeVariant(id: string) {
    setVariantsDraft((list) => list.filter((v) => v.id !== id));
    setVariantsMsg("");
  }
  async function handleSaveVariants() {
    setVariantsMsg("");
    setVariantsError("");
    const config: VariantsConfig | null = normalizeVariants({
      variants: variantsDraft.map((v) => ({ ...v, leadSkills: splitList(leadSkillsText[v.id] ?? "") })),
    });
    const dropped = variantsDraft.filter((v) => !v.name.trim()).length;
    setVariantsSaving(true);
    const res = await saveVariants(config && config.variants.length > 0 ? config : null);
    setVariantsSaving(false);
    if (res.ok) {
      const saved = config?.variants ?? [];
      setVariantsDraft(saved);
      setLeadSkillsText(Object.fromEntries(saved.map((v) => [v.id, v.leadSkills.join(", ")])));
      setVariantsMsg(
        saved.length === 0
          ? "Saved with no headlines. Tailoring uses your CV's own headline."
          : `Saved ${saved.length} headline${saved.length === 1 ? "" : "s"}${dropped ? ` (${dropped} without a name removed)` : ""}. The free check picks one by the kind of job. You can change it for one CV.`
      );
    } else if (res.missingColumn || res.missingTable) {
      setVariantsColumnMissing(true);
      setVariantsError("Your database doesn't have this feature's column yet — run supabase/migrations/20260917130000_user_settings_variants.sql in the Supabase SQL editor, then save again.");
    } else {
      setVariantsError("Couldn't save. Check your connection and try again.");
    }
  }

  async function handleSaveCv() {
    if (extracting) return; // a second click mid-save would spend a second extraction call
    // A CV pasted from a markdown file carries **bold** and [label](url)
    // syntax that would otherwise leak literally into every output — the CV
    // text is quoted verbatim by the prompts and captured verbatim by
    // extraction. Clean it here and reflect the cleaned text in the box, so
    // what's stored is exactly what the user sees.
    const draft = stripMarkdown(cvDraft).trim();
    if (draft !== cvDraft) setCvDraft(draft);
    if (!draft) {
      setCvError("Paste your CV before saving.");
      return;
    }
    if (draft.length > MAX_CV_CHARS) {
      setCvError(
        `Your CV is ${draft.length.toLocaleString()} characters — the limit is ${MAX_CV_CHARS.toLocaleString()}. Trim it, or keep just the sections that matter.`
      );
      return;
    }
    setCvError("");
    setExtracting(true);
    try {
      const rec = await saveMasterCV(draft);
      if (!rec) {
        setCvError("Couldn't save your CV. Check your connection and try again.");
        return;
      }
      setMasterCvText(rec.text);
      setCvSavedAt(rec.updatedAt);
      setUploadNotice(null);
      invalidateWorkspaceResult();

      // Extract the profile (name/contact/education) from the new CV. The CV
      // is already saved at this point; a failure here is reported, not hidden.
      let extractError = "";
      try {
        const res = await fetch("/api/extract-profile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cvText: rec.text }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.profile) {
          setProfile(data.profile);
          setContactFixNote(contactFixText(data.contactFixes));
          const persisted = await saveProfile(data.profile);
          await reseedClaims(rec.text, data.skills);
          if (!persisted) {
            extractError = "Your CV is saved, but your details couldn't be stored. Reload and try Edit → Save again.";
          }
        } else {
          extractError = data.error
            ? `Your CV is saved, but reading your details out of it failed: ${data.error}`
            : "Your CV is saved, but your details couldn't be read out of it. Try Edit → Save again.";
        }
      } catch {
        extractError = "Your CV is saved, but the server couldn't be reached to read your details. Try Edit → Save again.";
      }
      setProfileError(extractError);
      setEditingCv(false);
    } finally {
      setExtracting(false);
    }
  }

  function handleEditCv() {
    setCvDraft(masterCvText);
    setEditingCv(true);
  }

  async function handleClearCv() {
    // Destructive and irreversible — reached only through the inline two-step
    // confirm below, so no blocking window.confirm here.
    setConfirmReplace(false);
    // Reset UI immediately so the user doesn't wait for the DB delete
    setProfile(null);
    setMasterCvText("");
    setCvSavedAt(null);
    setCvDraft("");
    setEditingCv(true);
    setUploadNotice(null);
    // The pool and its settings are kept: lib/cvStore clearMasterCV blanks the CV only.
    setPoolMsg("");
    setPoolError("");
    invalidateWorkspaceResult();
    // Delete from DB in the background
    // A replaced CV starts a fresh registry (eligibility is kept - it isn't
    // CV-derived).
    setClaims(null);
    // Other pages' "Start here: upload your CV" must ask again in this tab.
    forgetSavedCv(userId);
    await clearMasterCV();
    await clearProfile();
    await saveClaims(null);
  }

  // Re-runs profile extraction against the SAVED master CV — the recovery path
  // when extraction failed on save, or when the extracted details look wrong.
  // Spends one AI call, hence the two-step confirm in the UI.
  async function handleReextract() {
    if (!masterCvText || reextracting || extracting) return;
    setConfirmReextract(false);
    setReextracting(true);
    setProfileError("");
    try {
      const res = await fetch("/api/extract-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cvText: masterCvText }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.profile) {
        // Non-destructive: the eight contact fields keep whatever the user
        // has now (their edits included); the structured sections take the
        // fresh read.
        const merged = mergeProfileEdits(profile, data.profile as Profile);
        setProfile(merged);
        setContactFixNote(contactFixText(data.contactFixes));
        const persisted = await saveProfile(merged);
        await reseedClaims(masterCvText, data.skills);
        if (persisted) {
          // The project list may have changed shape — a tailored result keyed
          // by the old project indexes must not survive it.
          invalidateWorkspaceResult();
        } else {
          setProfileError("We read your CV, but could not save the result. Try again.");
        }
      } else {
        setProfileError(
          data.error
            ? `We could not read your CV: ${data.error}`
            : "We could not read your CV. Try again."
        );
      }
    } catch {
      setProfileError("Couldn't reach the server to read your CV. Try again.");
    } finally {
      setReextracting(false);
    }
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= order.length || from === to) return;
    setOrder((current) => {
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setSavedMsg("");
  }

  async function save() {
    setSaving(true);
    setError("");
    setSavedMsg("");
    try {
      const res = await fetch("/api/section-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not save. Please try again.");
      } else {
        setSavedMsg(
          isDefaultOrder(order)
            ? "Saved — you're back on the standard order."
            : "Saved. Every CV you tailor from now on uses this order."
        );
      }
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  // Summary lines for the collapsed sections. A folded section still states
  // what it holds, so nothing is hidden — only put away.
  const eligAnswered = eligibilityAnswered(eligibility);
  const eligSet = isEligibilitySet(eligibility);
  // Under the saved CV, for an account with no application yet: right to work, then the first job.
  // Not after a failed or missing settings read: "Not set" would then be a guess, and the write
  // would be refused anyway (lib/cvStore).
  const firstRunFacts: FirstRunFacts | null =
    masterCvText && eligLoaded && applicationCount !== null && !settingsReadFailed && !settingsMissing
      ? { hasCv: true, detailsConfirmed: !!profile?.detailsConfirmedAt, rtwStatus: savedElig.rightToWork.status, applicationCount }
      : null;
  const claimsTotal = claims?.skills.length ?? 0;
  const claimsUnconfirmed = countUnconfirmed(claims);
  const orderIsCustom = order.join() !== DEFAULT_SECTION_ORDER.join();
  const poolLength = poolDraft.trim().length;

  return (
    <main className="page">
      <div className="container container--ruled cstContainer">
        <AppHeader
          title="My CV"
          tagline="Your main CV, your details, and how each tailored CV looks."
        />
        {settingsReadFailed && (
          <div className="limitNotice" role="alert" data-settings-read-failed>
            We couldn&apos;t read your saved settings. What you see may be out of date, and changes won&apos;t save until you reload the page.
          </div>
        )}

        <div className="cstLayout">
          <nav className="cstNav" aria-label="Sections">
            {NAV_GROUPS.map((g) => (
              <div key={g.group}>
                <div className="cstNavGroup">{g.group}</div>
                {g.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="cstNavItem"
                    aria-current={!item.always && openSections.has(item.id) ? "true" : undefined}
                    onClick={() => goToSection(item.id, item.always)}
                  >
                    <Folio n={FOLIO[item.id]} />
                    {item.label}
                  </button>
                ))}
              </div>
            ))}
          </nav>

          <div className="cstMain">
        <Card id="master-cv">
          {cvLoading ? (
            <>
              <SectionHeading folio={FOLIO["master-cv"]}>Main CV</SectionHeading>
              <Skeleton lines={3} label="Loading your CV" />
            </>
          ) : editingCv ? (
            <FormField
              label="Main CV"
              htmlFor="cv"
              help="Add your full CV once. We save it in your account and use it for every job. After that you only paste the job description on the Tailor page."
            >
              <CvUpload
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
                rows={10}
                disabled={extracting}
              />
              <p className={"charCount" + (cvDraft.length > MAX_CV_CHARS ? " over" : "")} aria-live="polite">
                {cvDraft.length.toLocaleString()} / {MAX_CV_CHARS.toLocaleString()}
              </p>
              <div className="actions">
                <Button onClick={handleSaveCv} disabled={extracting}>
                  {extracting ? "Saving…" : "Save my CV"}
                </Button>
                {masterCvText && (
                  <Button variant="secondary" onClick={() => setEditingCv(false)} disabled={extracting}>Cancel</Button>
                )}
                {cvError && <StatusText as="span" role="alert">{cvError}</StatusText>}
              </div>
            </FormField>
          ) : (
            <>
            <SectionHeading folio={FOLIO["master-cv"]}>Main CV</SectionHeading>
            <div className="cvSavedRow">
              <div>
                <div className="cvSavedLabel">✓ Main CV saved</div>
                {cvSavedAt && (
                  <div className="cvSavedMeta">Last updated {formatDate(cvSavedAt)}</div>
                )}
              </div>
              <div className="cvSavedActions">
                {confirmReplace ? (
                  <>
                    <StatusText as="span">Delete your main CV and the details we read from it? Your project list is kept.</StatusText>
                    <Button variant="ghost" className="keyRemove" onClick={handleClearCv}>
                      Yes, replace
                    </Button>
                    <Button variant="ghost" onClick={() => setConfirmReplace(false)}>Keep it</Button>
                  </>
                ) : (
                  <>
                    <Button variant="secondary" onClick={handleEditCv}>Edit</Button>
                    <Button variant="ghost" onClick={() => setConfirmReplace(true)}>Replace</Button>
                  </>
                )}
              </div>
            </div>
            <p className="cvSavedMeta profileFactsLink">
              <Link href="/profile" className="inlineLink" data-profile-facts-link>Your profile facts →</Link>{" "}
              the numbers and skills behind every tailored CV, each traced to a line of this CV.
            </p>
            </>
          )}
        </Card>

        {/* Eligibility — the form questions that get an application rejected
            before the CV is read. Compared by the pre-check on /app. */}
        <CollapsibleSection
          id="eligibility"
          folio={FOLIO["eligibility"]}
          icon="shield"
          title="Eligibility"
          open={openSections.has("eligibility")}
          onToggle={toggleSection}
          tone={eligSet ? (eligAnswered === ELIGIBILITY_QUESTIONS ? "ok" : "neutral") : "warn"}
          summary={
            eligSet
              ? `${eligAnswered} of ${ELIGIBILITY_QUESTIONS} answered`
              : "Not set. The free check cannot warn you."
          }
        >
          <p className="cvHelp">
            These are the questions an application form asks before anyone reads your CV: right to work, clearance, years, location, degree and graduation date, licences, contract type. Answer once. The free check on the Tailor page then warns you when a job has a condition you do not meet, before you use a tailored CV. Nothing here is guessed from your CV. Leave anything you are unsure of as &quot;Not set&quot;.
          </p>
          {!eligLoaded ? (
            <Skeleton lines={3} label="Loading your eligibility answers" />
          ) : (
            <>
              {settingsMissing && (
                <p className="fitEvidence">
                  This feature&apos;s database table isn&apos;t set up yet (migration
                  20260917120000_user_settings_and_jd_lookup.sql). Answers can&apos;t be saved until it is.
                </p>
              )}
              {profile && profile.rightToWork.length > 0 && (
                <p className="fitEvidence">Your CV says: {profile.rightToWork.join(" · ")}</p>
              )}
              {rtwWarning}
              {rtwRemoveMsg && <StatusText as="span" tone="success" role="status" data-rtw-removed>{rtwRemoveMsg}</StatusText>}
              {permissionEndsMissing && (
                <p className="fitEvidence" data-warn data-rtw-ends-missing>
                  A time-limited visa needs its end month. Without it, the free check cannot tell if a job&apos;s start date is inside your permission, and the statement for forms cannot say when you would need sponsorship.
                </p>
              )}
              {eligibility.rightToWork.status === "full" && !rtwBannerDismissed && (
                <div className="limitNotice" role="status" data-rtw-full-banner>
                  <div className="limitNotice__title">Is your right to work permanent?</div>
                  <div className="limitNotice__body">
                    &quot;Full right to work&quot; means settled status, indefinite leave to remain or citizenship. On a Student, Graduate or Skilled Worker visa, choose &quot;Time-limited visa&quot;. Jobs that ask for permanent right to work are then marked before you use a tailored CV. Your answer also stays true when a form asks if you will ever need sponsorship.
                  </div>
                  <div className="limitNotice__cta">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        setRtwBannerDismissed(true);
                        try {
                          if (userId) localStorage.setItem(rtwBannerKey(userId), "1");
                        } catch {
                          // Storage blocked: dismissed for this visit only.
                        }
                      }}
                    >
                      Mine is permanent
                    </Button>
                  </div>
                </div>
              )}
              <div className="profileGrid eligGrid">
                <label>
                  Right to work
                  <select
                    id={RTW_QUESTION_ID}
                    className="appsSelect"
                    value={eligibility.rightToWork.status}
                    onChange={(e) => {
                      const status = e.target.value as Eligibility["rightToWork"]["status"];
                      updateElig((x) => ({ ...x, rightToWork: { ...x.rightToWork, status } }));
                    }}
                  >
                    <option value="unknown">Not set</option>
                    <option value="full">Full right to work — permanent, no sponsorship ever needed</option>
                    <option value="time_limited">Time-limited visa — no sponsorship needed to start, will need it later</option>
                    <option value="needs_sponsorship">I need visa sponsorship</option>
                  </select>
                </label>
                <label>
                  Countries you can work in
                  <Input value={eligCountries} onChange={(e) => { setEligCountries(e.target.value); setEligMsg(""); }} placeholder="e.g. UK, Ireland" />
                </label>
                {eligibility.rightToWork.status === "time_limited" && (
                  <label>
                    Current permission ends (month/year, optional)
                    <Input
                      type="month"
                      value={eligibility.rightToWork.permissionEnds ?? ""}
                      onChange={(e) => {
                        const permissionEnds = e.target.value || null;
                        updateElig((x) => ({ ...x, rightToWork: { ...x.rightToWork, permissionEnds } }));
                      }}
                    />
                  </label>
                )}
                <label>
                  Available to start
                  <select
                    className="appsSelect"
                    value={eligibility.availability.status}
                    onChange={(e) => {
                      const status = e.target.value as Eligibility["availability"]["status"];
                      updateElig((x) => ({ ...x, availability: { ...x.availability, status } }));
                    }}
                    data-elig-availability
                  >
                    <option value="unknown">Not set</option>
                    <option value="now">Immediately</option>
                    <option value="from">From a month</option>
                  </select>
                </label>
                {eligibility.availability.status === "from" && (
                  <label>
                    Available from (month/year)
                    <Input
                      type="month"
                      value={eligibility.availability.from ?? ""}
                      onChange={(e) => {
                        const from = e.target.value || null;
                        updateElig((x) => ({ ...x, availability: { ...x.availability, from } }));
                      }}
                      data-elig-availability-from
                    />
                  </label>
                )}
                <label>
                  Can you work full time now?
                  <select
                    className="appsSelect"
                    value={eligibility.canWorkFullTime}
                    onChange={(e) => {
                      const canWorkFullTime = e.target.value as Eligibility["canWorkFullTime"];
                      updateElig((x) => ({ ...x, canWorkFullTime }));
                    }}
                    data-elig-fulltime
                  >
                    <option value="unknown">Not set</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                </label>
                <label>
                  Security clearance held
                  <select
                    className="appsSelect"
                    value={eligibility.clearance.held}
                    onChange={(e) => {
                      const held = e.target.value as Eligibility["clearance"]["held"];
                      updateElig((x) => ({ ...x, clearance: { ...x.clearance, held } }));
                    }}
                  >
                    <option value="unknown">Not set</option>
                    <option value="none">None</option>
                    <option value="bpss">BPSS</option>
                    <option value="ctc">CTC</option>
                    <option value="sc">SC</option>
                    <option value="dv">DV</option>
                  </select>
                </label>
                <label>
                  Eligible to be cleared (e.g. 5 years UK residency)
                  <select
                    className="appsSelect"
                    value={tri(eligibility.clearance.eligible)}
                    onChange={(e) => { const eligible = fromTri(e.target.value); updateElig((x) => ({ ...x, clearance: { ...x.clearance, eligible } })); }}
                  >
                    <option value="unknown">Not set</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                </label>
                <label>
                  Years of professional experience
                  <Input
                    type="number"
                    min={0}
                    max={60}
                    value={eligibility.yearsExperience ?? ""}
                    onChange={(e) => { const raw = e.target.value; updateElig((x) => ({ ...x, yearsExperience: raw === "" ? null : Number(raw) })); }}
                    placeholder="Not set"
                  />
                  {eligibility.yearsExperience === null && (
                    <span className="fitEvidence" data-warn data-years-missing>
                      Set this. The free check compares each job&apos;s level with it. A mid-level or senior job is held until it is set.
                    </span>
                  )}
                </label>
                <div data-early-career-only>
                  <label className="eligCheck">
                    <input
                      type="checkbox"
                      checked={eligibility.earlyCareerOnly}
                      onChange={(e) => { const on = e.target.checked; updateElig((x) => ({ ...x, earlyCareerOnly: on })); }}
                    />
                    I look for junior and early-career roles only
                  </label>
                  <span className="fitEvidence" style={{ display: "block" }}>
                    The free check then holds every job that looks mid-level or senior, whatever your years say.
                  </span>
                </div>
                <label>
                  Base location(s)
                  <Input value={eligBases} onChange={(e) => { setEligBases(e.target.value); setEligMsg(""); }} placeholder="e.g. London" />
                </label>
                <label>
                  On-site roles
                  <select className="appsSelect" value={tri(eligibility.location.onsiteOk)} onChange={(e) => { const onsiteOk = fromTri(e.target.value); updateElig((x) => ({ ...x, location: { ...x.location, onsiteOk } })); }}>
                    <option value="unknown">Not set</option>
                    <option value="yes">Fine with me</option>
                    <option value="no">Rather not</option>
                  </select>
                </label>
                <label>
                  Hybrid roles
                  <select className="appsSelect" value={tri(eligibility.location.hybridOk)} onChange={(e) => { const hybridOk = fromTri(e.target.value); updateElig((x) => ({ ...x, location: { ...x.location, hybridOk } })); }}>
                    <option value="unknown">Not set</option>
                    <option value="yes">Fine with me</option>
                    <option value="no">Rather not</option>
                  </select>
                </label>
                <label>
                  Willing to relocate
                  <select className="appsSelect" value={tri(eligibility.location.relocateOk)} onChange={(e) => { const relocateOk = fromTri(e.target.value); updateElig((x) => ({ ...x, location: { ...x.location, relocateOk } })); }}>
                    <option value="unknown">Not set</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                </label>
                <label>
                  Highest degree
                  <select
                    className="appsSelect"
                    value={eligibility.degree.level}
                    onChange={(e) => { const level = e.target.value as Eligibility["degree"]["level"]; updateElig((x) => ({ ...x, degree: { ...x.degree, level } })); }}
                  >
                    <option value="unknown">Not set</option>
                    <option value="none">No degree</option>
                    <option value="bachelors">Bachelor&apos;s</option>
                    <option value="masters">Master&apos;s</option>
                    <option value="phd">PhD</option>
                  </select>
                </label>
                <label>
                  Degree classification
                  <select
                    className="appsSelect"
                    value={eligibility.degree.classification}
                    onChange={(e) => { const classification = e.target.value as Eligibility["degree"]["classification"]; updateElig((x) => ({ ...x, degree: { ...x.degree, classification } })); }}
                  >
                    <option value="unknown">Not set</option>
                    <option value="first">First</option>
                    <option value="2:1">2:1</option>
                    <option value="2:2">2:2</option>
                    <option value="other">Other / not on the UK scale</option>
                  </select>
                  {(() => {
                    const d = classificationDisagrees(masterCvText, eligibility.degree.classification);
                    return d ? (
                      <span className="fitEvidence" data-warn data-class-disagree>
                        Your CV mentions {d.cv.map((c) => CLASS_LABEL[c]).join(" and ")} but this says {CLASS_LABEL[d.answer]}. Check whichever is wrong — nothing is changed for you.
                      </span>
                    ) : null;
                  })()}
                </label>
                <label>
                  Last degree completed (month and year)
                  <Input
                    type="month"
                    value={eligibility.graduation.completed ?? ""}
                    onChange={(e) => {
                      const completed = e.target.value || null;
                      updateElig((x) => ({ ...x, graduation: { ...x.graduation, completed } }));
                    }}
                    data-elig-grad-completed
                  />
                </label>
                <label>
                  Degree you&apos;re studying completes (if any)
                  <Input
                    type="month"
                    value={eligibility.graduation.expected ?? ""}
                    onChange={(e) => {
                      const expected = e.target.value || null;
                      updateElig((x) => ({ ...x, graduation: { ...x.graduation, expected } }));
                    }}
                    data-elig-grad-expected
                  />
                </label>
                {!eligibility.graduation.completed &&
                  !eligibility.graduation.expected &&
                  (() => {
                    const fromCv = graduationFromEducation(profile?.education);
                    if (!fromCv.completed && !fromCv.expected) return null;
                    return (
                      <p className="fitEvidence" data-elig-grad-suggest>
                        Graduate roles often screen on when you graduated.{" "}
                        <Button
                          variant="ghost"
                          onClick={() => updateElig((x) => ({ ...x, graduation: fromCv }))}
                          data-elig-grad-fill
                        >
                          Use my CV&apos;s dates
                          {fromCv.completed ? ` (completed ${fromCv.completed}` : " ("}
                          {fromCv.completed && fromCv.expected ? ", " : ""}
                          {fromCv.expected ? `completes ${fromCv.expected}` : ""})
                        </Button>
                      </p>
                    );
                  })()}
                <label>
                  Licences and certifications you hold
                  <Input value={eligLicences} onChange={(e) => { setEligLicences(e.target.value); setEligMsg(""); }} placeholder="e.g. Full UK driving licence, AWS Solutions Architect" />
                </label>
              </div>
              <div className="eligChecks">
                <span className="eligChecksLabel">Contract types you&apos;d take (leave all unticked for no preference)</span>
                {(
                  [
                    ["permanent", "Permanent"],
                    ["contract", "Contract"],
                    ["fixed_term", "Fixed-term"],
                    ["internship", "Internship"],
                    ["part_time", "Part-time"],
                  ] as [EmploymentType, string][]
                ).map(([t, label]) => (
                  <label key={t} className="eligCheck">
                    <input
                      type="checkbox"
                      checked={eligibility.employmentTypes.includes(t)}
                      onChange={(e) => {
                        const on = e.target.checked;
                        updateElig((x) => ({
                          ...x,
                          employmentTypes: on ? [...x.employmentTypes.filter((y) => y !== t), t] : x.employmentTypes.filter((y) => y !== t),
                        }));
                      }}
                    />
                    {label}
                  </label>
                ))}
              </div>
              <div className="actions">
                <Button onClick={handleSaveEligibility} disabled={eligSaving || rtwGuideSaving || settingsMissing}>
                  {eligSaving ? "Saving…" : "Save eligibility"}
                </Button>
                {isEligibilitySet(eligibility) && eligibility.updatedAt && (
                  <span className="cvSavedMeta">Last saved {formatDate(eligibility.updatedAt)}</span>
                )}
              </div>
              {eligError && <StatusText className="msgBelow" role="alert">{eligError}</StatusText>}
              {eligMsg && <StatusText tone="success" className="msgBelow" role="status">{eligMsg}</StatusText>}
            </>
          )}
        </CollapsibleSection>

        <Card id="your-details">
          <SectionHeading folio={FOLIO["your-details"]}>
            Your details {extracting && <span className="cvSavedMeta">(reading your CV…)</span>}
          </SectionHeading>
          {profileError && <p role="alert" className="keyError">{profileError}</p>}
          {profileLoading ? (
            <Skeleton lines={2} label="Loading your details" />
          ) : profile ? (
            <>
              <p className="cvHelp">We read these from your CV. Check that they are right. They appear at the top of every tailored CV.</p>
              {profile.detailsConfirmedAt ? (
                <p className="cvSavedMeta detailsConfirmed" data-details-confirmed>
                  ✓ You confirmed these on {formatDate(profile.detailsConfirmedAt)}.
                  {firstRunFacts && firstRunMode(firstRunFacts) === "guide" && firstRunFacts.rtwStatus === "unknown" && (
                    <>
                      {" "}Next:{" "}
                      <button
                        type="button"
                        className="inlineLink"
                        onClick={() => {
                          document.getElementById("first-run")?.scrollIntoView({ behavior: "smooth", block: "center" });
                          document.querySelector<HTMLElement>("[data-first-run-rtw]")?.focus({ preventScroll: true });
                        }}
                        data-details-next
                      >
                        answer the right-to-work question
                      </button>
                      .
                    </>
                  )}
                </p>
              ) : (
                <div className="limitNotice detailsConfirm" role="region" aria-labelledby="details-confirm-title" data-details-confirm>
                  <div className="limitNotice__title" id="details-confirm-title">Is this right?</div>
                  <div className="limitNotice__body">
                    This is what we read from your CV. Application forms and every tailored CV use it, so check each line. Fix anything wrong in the boxes below, then confirm.
                  </div>
                  <dl className="detailsConfirm__list">
                    {([
                      ["Name", profile.name],
                      ["Email", profile.email],
                      ["Phone", profile.phone],
                      ["Location", profile.location],
                      [
                        "Education",
                        profile.education
                          .map((e) => [e.degree, e.institution, e.dates].filter(Boolean).join(", "))
                          .filter(Boolean)
                          .join(" · "),
                      ],
                    ] as const).map(([label, value]) => (
                      <div key={label} className="detailsConfirm__row">
                        <dt>{label}</dt>
                        <dd data-empty={value ? undefined : ""}>{value || "Not found in your CV"}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="limitNotice__cta">
                    <Button id="details-confirm" onClick={confirmDetails} disabled={confirmingDetails || typingField !== null}>
                      {confirmingDetails ? "Saving…" : "Yes, these are right"}
                    </Button>
                  </div>
                </div>
              )}
              <div className="profileGrid">
                <label>Name<Input value={profile.name} onChange={(e) => updateProfileField("name", e.target.value)} /></label>
                <label>
                  Tagline
                  <Input value={profile.tagline} onChange={(e) => updateProfileField("tagline", e.target.value)} />
                  {taglineRoles(profile.tagline).length >= 2 && (
                    <span className="fitEvidence" data-warn data-tagline-roles>
                      This names {taglineRoles(profile.tagline).length} roles ({taglineRoles(profile.tagline).join(" / ")}). A headline with two job titles is weaker than a headline with one. Keep one here, and add the other under Headlines below.
                    </span>
                  )}
                </label>
                <label>Location<Input value={profile.location} onChange={(e) => updateProfileField("location", e.target.value)} /></label>
                <label>Phone<Input value={profile.phone} onChange={(e) => updateProfileField("phone", e.target.value)} aria-invalid={!!contactError("phone")} />{contactError("phone")}</label>
                <label>Email<Input value={profile.email} onChange={(e) => updateProfileField("email", e.target.value)} aria-invalid={!!contactError("email")} />{contactError("email")}</label>
                <label>LinkedIn<Input value={profile.linkedin} onChange={(e) => updateProfileField("linkedin", e.target.value)} aria-invalid={!!contactError("linkedin")} />{contactError("linkedin")}</label>
                <label>GitHub<Input value={profile.github} onChange={(e) => updateProfileField("github", e.target.value)} aria-invalid={!!contactError("github")} />{contactError("github")}</label>
                <label>Website<Input value={profile.website} onChange={(e) => updateProfileField("website", e.target.value)} aria-invalid={!!contactError("website")} />{contactError("website")}</label>
              </div>

              {contactFixNote && (
                <StatusText className="msgBelow" role="status" data-contact-fixed>{contactFixNote}</StatusText>
              )}

              {extractionIssues.map((f) => (
                <StatusText key={f.section} className="msgBelow" role="alert" data-extraction-flag={f.section}>
                  Your CV&apos;s {f.label} section seems to list {f.expected} entries, but {f.got}{" "}
                  {f.got === 1 ? "was" : "were"} were read. Check the list below. If something is missing, press Read my CV again.
                </StatusText>
              ))}

              {(profile.projects.length > 0 ||
                profile.education.length > 0 ||
                profile.certifications.length > 0 ||
                (profile.extraSections?.length ?? 0) > 0) && (
                <div className="extractSummary">
                  <div className="extractLabel">Also read from your CV</div>
                  <dl className="extractGrid">
                    {profile.projects.length > 0 && (
                      <div className="extractRow">
                        <dt>Projects ({profile.projects.length})</dt>
                        <dd>
                          {profile.projects
                            .map((pr) => splitTrailingDate(pr.name || "").title || pr.name)
                            .filter(Boolean)
                            .join(" · ")}
                        </dd>
                      </div>
                    )}
                    {profile.education.length > 0 && (
                      <div className="extractRow">
                        <dt>Education ({profile.education.length})</dt>
                        <dd>
                          {profile.education
                            .map((e) => [e.degree, e.institution].filter(Boolean).join(" — "))
                            .join(" · ")}
                        </dd>
                      </div>
                    )}
                    {profile.certifications.length > 0 && (
                      <div className="extractRow">
                        <dt>Certifications ({profile.certifications.length})</dt>
                        <dd>{profile.certifications.join(" · ")}</dd>
                      </div>
                    )}
                    {(profile.extraSections?.length ?? 0) > 0 && (
                      <div className="extractRow">
                        <dt>Extra sections</dt>
                        <dd>{(profile.extraSections ?? []).map((s) => s.title).join(" · ")}</dd>
                      </div>
                    )}
                  </dl>
                  <p className="cvHelp cvHelpTight">
                    This list shows what we read from your CV. To change the wording, edit the tailored CV preview.
                  </p>
                </div>
              )}
            </>
          ) : masterCvText ? (
            <p className="cvHelp">
              Your CV is saved, but we have not read your details from it yet. Press Read my CV again below.
            </p>
          ) : (
            <p className="cvHelp">
              No details yet. Add your main CV above and we read them from it automatically.
            </p>
          )}
          {!profileLoading && masterCvText && (
            <div className="actions">
              {confirmReextract ? (
                <>
                  <StatusText as="span">We will read your CV again. This takes a few seconds. Continue?</StatusText>
                  <Button variant="secondary" onClick={handleReextract} disabled={reextracting}>
                    Yes, read it again
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirmReextract(false)} disabled={reextracting}>
                    Cancel
                  </Button>
                </>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => setConfirmReextract(true)}
                  disabled={reextracting || extracting || editingCv}
                >
                  {reextracting ? "Reading your CV…" : "Read my CV again"}
                </Button>
              )}
            </div>
          )}
        </Card>

        {/* Claims registry — what each skill can honestly be called. Seeded on
            extraction, so it only exists once a CV is saved. */}
        {masterCvText && (
          <CollapsibleSection
            id="claims"
            folio={FOLIO["claims"]}
            icon="verified"
            title="Skill levels"
            open={openSections.has("claims")}
            onToggle={toggleSection}
            tone={claimsTotal === 0 ? "neutral" : claimsUnconfirmed > 0 ? "warn" : "ok"}
            summary={
              claimsTotal === 0
                ? "Made when we read your CV"
                : claimsUnconfirmed > 0
                  ? `${claimsTotal} skills — ${claimsUnconfirmed} to confirm`
                  : `${claimsTotal} skills confirmed`
            }
          >
            <p className="cvHelp">
              Tailoring may describe a skill only at the level you set here. <strong>Production</strong> = used in
              paid work; <strong>project</strong> = personal projects only (written as &quot;built X with it&quot;, never
              &quot;proficient in it&quot;); <strong>familiar</strong> = the CV says &quot;familiar with&quot; (listed in skills, not as years of
              production use); <strong>learning</strong> = currently studying, and it never appears. Click a skill to change its level. Figures in generated text are checked against your main CV automatically.
            </p>
            <h3>Basic skills</h3>
            <p className="cvHelp">Tick skills you can defend. Suggestions are based on your degree and projects. New ticks go in skills only.</p>
            {Object.entries(basicGroups).map(([group,names]) => <fieldset key={group} style={{border:0,padding:0,marginBlock:14}}>
              <legend><strong>{group}</strong></legend>
              <div style={{display:"flex",flexWrap:"wrap",gap:"8px 18px"}}>
                {names.map(name => {
                  const existing = claims?.skills.find(s=>skillKey(s.name)===skillKey(name));
                  const checked = !!existing?.confirmed && existing.level !== "learning";
                  return <label key={name}>
                    <input type="checkbox" checked={checked} disabled={claimsSaving} onChange={()=>{
                      const current = claims ?? seedClaimsFromCv(masterCvText);
                      const next = checked
                        ? {...current,skills:current.skills.filter(s=>skillKey(s.name)!==skillKey(name))}
                        : confirmSkill(current,name,"familiar");
                      if (next.skills.length > 120) return setClaimsError("Your saved skills list is full.");
                      persistClaims(next,"Saved.");
                    }}/> {name}{!checked && suggestions.has(name) && <small> (suggested)</small>}
                  </label>;
                })}
              </div>
            </fieldset>)}
            {!claims || claims.skills.length === 0 ? (
              <p className="cvHelp cvHelpTight">
                No skills yet. Press Read my CV again above to fill this list from your CV.
              </p>
            ) : (
              <>
                {claimsStale && (
                  <p className="fitEvidence">
                    Your CV changed after this list was made. Press Read my CV again above to update it. Levels you confirmed are kept.
                  </p>
                )}
                <div className="claimLegend" aria-hidden="true">
                  <span className="claimChip production">production</span>
                  <span className="claimChip project">project</span>
                  <span className="claimChip familiar">familiar</span>
                  <span className="claimChip learning">learning</span>
                  <span className="claimChip project unconfirmed">not confirmed yet</span>
                </div>
                <div className="stackChips claimChips" data-claims-list>
                  {claims.skills.map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      className={"claimChip " + s.level + (s.confirmed ? "" : " unconfirmed")}
                      onClick={() => cycleLevel(s.name)}
                      title={`${s.level}${s.confirmed ? "" : " (not confirmed)"} — click to change`}
                      data-level={s.level}
                      data-confirmed={s.confirmed ? "1" : "0"}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
                <div className="actions">
                  {unconfirmedCount > 0 ? (
                    <>
                      <Button onClick={handleConfirmClaims} disabled={claimsSaving || settingsMissing}>
                        {claimsSaving ? "Saving…" : `Confirm levels (${unconfirmedCount})`}
                      </Button>
                      <span className="cvSavedMeta">
                        We read these levels from your CV and already use them. If a tailored CV claims a skill above its level, or a number that is not in your CV, you cannot download it until it is fixed. Press Confirm when you have checked the levels.
                      </span>
                    </>
                  ) : (
                    <span className="cvSavedLabel">
                      ✓ Levels reviewed — a figure that isn&apos;t on your CV, a learning skill in the output, or a project-only
                      skill written as work experience blocks the download until you fix it.
                    </span>
                  )}
                </div>
                <div className="actions">
                  <Button variant="ghost" onClick={() => setShowFigures((v) => !v)}>
                    {showFigures ? "Hide" : "Show"} the {figureKeys.length} figures the checker knows from your CV
                  </Button>
                </div>
                {showFigures && (
                  <div className="stackChips" style={{ marginTop: "var(--space-2)" }}>
                    {figureKeys.length === 0 ? (
                      <span className="fitEvidence">No quantified figures found in your CV.</span>
                    ) : (
                      figureKeys.map((k) => <span key={k} className="stackChip muted">{k}</span>)
                    )}
                  </div>
                )}
                {claimsError && <StatusText className="msgBelow" role="alert">{claimsError}</StatusText>}
                {claimsMsg && <StatusText tone="success" className="msgBelow" role="status">{claimsMsg}</StatusText>}
              </>
            )}
            <div className="retiredClaims" data-retired-claims>
              <label className="label" htmlFor="retiredClaimsText">Wording your CV must never say</label>
              <p className="cvHelp cvHelpTight">
                One phrase a line, up to {MAX_RETIRED_CLAIMS}. Write <code>phrase =&gt; what to say instead</code> to replace it; with nothing after
                the arrow, the sentence or bullet that says it is removed. A tailored CV or letter that still says one can&apos;t be downloaded.
              </p>
              <textarea
                id="retiredClaimsText"
                className="textInput"
                rows={4}
                value={retiredDraft}
                onChange={(e) => setRetiredDraft(e.target.value)}
                data-retired-claims-text
              />
              <div className="actions">
                <Button
                  variant="secondary"
                  data-retired-claims-save
                  onClick={async () => {
                    const rules = parseRetiredClaims(retiredDraft);
                    if (await updatePrefs({ retiredClaims: rules }, "retired", `Saved: ${rules.length} on your list.`)) setRetiredDraft(formatRetiredClaims(rules));
                  }}
                >
                  Save the list
                </Button>
                {prefsMsgAt === "retired" && prefsMsg && <StatusText as="span" tone="success" role="status">{prefsMsg}</StatusText>}
                {prefsMsgAt === "retired" && prefsError && <StatusText as="span" role="alert">{prefsError}</StatusText>}
              </div>
            </div>
          </CollapsibleSection>
        )}

        {/* Positioning variants — one headline + lead skills per role family,
            applied to the one master CV. Only meaningful once a CV exists. */}
        {masterCvText && (
          <CollapsibleSection
            id="variants"
            folio={FOLIO["variants"]}
            icon="target"
            title="Headlines"
            open={openSections.has("variants")}
            onToggle={toggleSection}
            summary={
              variantsDraft.length === 0
                ? "None. Your CV's own headline is used."
                : `${variantsDraft.length} headline${variantsDraft.length === 1 ? "" : "s"}`
            }
          >
            <p className="cvHelp">
              A headline with two job titles (&quot;Full Stack Engineer | AI Engineer&quot;) is weaker than a headline with one. Set one headline for each kind of job. The summary opens with it, and the skills section starts with the skills you choose. The free check picks the headline that fits the job. You can change it for one CV.
            </p>
            {variantsColumnMissing && (
              <p className="fitEvidence">
                This feature&apos;s database column isn&apos;t set up yet (migration 20260917130000_user_settings_variants.sql).
                Variants can&apos;t be saved until it is.
              </p>
            )}
            {variantsDraft.map((v, idx) => (
              <div className="extractSummary" key={v.id} data-variant-row={idx}>
                <div className="profileGrid eligGrid">
                  <label>
                    Name
                    <Input value={v.name} onChange={(e) => updateVariant(v.id, { name: e.target.value })} placeholder="e.g. Backend" />
                  </label>
                  <label>
                    Headline (one job title)
                    <Input value={v.headline} onChange={(e) => updateVariant(v.id, { headline: e.target.value })} placeholder="e.g. Backend engineer (Java, Spring Boot)" />
                  </label>
                  <label>
                    Skills to show first (separate with commas; only skills at production level in Skill levels)
                    <Input
                      value={leadSkillsText[v.id] ?? ""}
                      onChange={(e) => { const t = e.target.value; setLeadSkillsText((m) => ({ ...m, [v.id]: t })); setVariantsMsg(""); }}
                      placeholder="e.g. Java, Spring Boot, PostgreSQL"
                    />
                  </label>
                  {(() => {
                    const check = productionLeadSkills(splitList(leadSkillsText[v.id] ?? ""), claims);
                    return check.dropped.length > 0 ? (
                      <p className="fitEvidence" data-warn data-lead-skills-warn>
                        {leadSkillsNotice(check.dropped)}
                      </p>
                    ) : null;
                  })()}
                </div>
                <div className="eligChecks">
                  <span className="eligChecksLabel">Use for these kinds of role</span>
                  {ROLE_TYPES.map((t: RoleType) => (
                    <label key={t} className="eligCheck">
                      <input
                        type="checkbox"
                        checked={v.roleTypes.includes(t)}
                        onChange={(e) => {
                          const on = e.target.checked;
                          updateVariant(v.id, { roleTypes: on ? [...v.roleTypes.filter((x) => x !== t), t] : v.roleTypes.filter((x) => x !== t) });
                        }}
                      />
                      {ROLE_TYPE_LABEL[t]}
                    </label>
                  ))}
                </div>
                <div className="actions">
                  <Button variant="ghost" className="keyRemove" onClick={() => removeVariant(v.id)} disabled={variantsSaving}>
                    Remove headline
                  </Button>
                </div>
              </div>
            ))}
            <div className="actions">
              <Button variant="secondary" onClick={addVariant} disabled={variantsSaving || variantsDraft.length >= MAX_VARIANTS}>
                Add a headline
              </Button>
              <Button onClick={handleSaveVariants} disabled={variantsSaving || variantsColumnMissing}>
                {variantsSaving ? "Saving…" : "Save headlines"}
              </Button>
            </div>
            {variantsError && <StatusText className="msgBelow" role="alert">{variantsError}</StatusText>}
            {variantsMsg && <StatusText tone="success" className="msgBelow" role="status">{variantsMsg}</StatusText>}
          </CollapsibleSection>
        )}

        <CollapsibleSection
          id="section-order"
          folio={FOLIO["section-order"]}
          icon="list"
          title="Section order"
          open={openSections.has("section-order")}
          onToggle={toggleSection}
          summary={orderIsCustom ? "Custom order" : "Standard order"}
        >
          <FormField
            label="Section order"
            help="Drag a section, or use the arrows. This changes the order only — how many bullets each section gets is still decided by the tailoring for each specific job."
          >
          {loading ? (
            <Skeleton lines={5} label="Loading your layout" />
          ) : (
            <>
              <ul className="orderList">
                {order.map((id, index) => (
                  <li
                    key={id}
                    className={
                      "orderItem" +
                      (dragIndex === index ? " dragging" : "") +
                      (overIndex === index && dragIndex !== index ? " dropTarget" : "")
                    }
                    draggable
                    onDragStart={() => setDragIndex(index)}
                    onDragOver={(e) => {
                      e.preventDefault(); // required for onDrop to fire
                      setOverIndex(index);
                    }}
                    onDragLeave={() => setOverIndex((i) => (i === index ? null : i))}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragIndex !== null) move(dragIndex, index);
                      setDragIndex(null);
                      setOverIndex(null);
                    }}
                    onDragEnd={() => { setDragIndex(null); setOverIndex(null); }}
                  >
                    <span className="orderGrip" aria-hidden="true">⋮⋮</span>
                    <span className="orderNum">{index + 1}</span>
                    {/* The real CV heading style, so what's being reordered is
                        recognisably the same thing that appears on the CV. */}
                    <span className="cvHead orderHead">{SECTION_LABELS[id]}</span>
                    <span className="orderBtns">
                      <button
                        type="button"
                        className="orderBtn"
                        onClick={() => move(index, index - 1)}
                        disabled={index === 0}
                        aria-label={`Move ${SECTION_LABELS[id]} up`}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="orderBtn"
                        onClick={() => move(index, index + 1)}
                        disabled={index === order.length - 1}
                        aria-label={`Move ${SECTION_LABELS[id]} down`}
                      >
                        ↓
                      </button>
                    </span>
                  </li>
                ))}
              </ul>

              <div className="actions">
                <Button onClick={save} disabled={saving}>
                  {saving ? "Saving…" : "Save order"}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => { setOrder([...DEFAULT_SECTION_ORDER]); setSavedMsg(""); }}
                  disabled={saving || isDefaultOrder(order)}
                >
                  Reset to standard
                </Button>
              </div>

              {error && <StatusText className="msgBelow" role="alert">{error}</StatusText>}
              {savedMsg && <StatusText tone="success" className="msgBelow" role="status">{savedMsg}</StatusText>}
            </>
          )}
          </FormField>
          {/* Was its own card headed "Not affected by this" — a whole card for
              one sentence about the card above it. It belongs here. */}
          <p className="cvHelp cvHelpTight cstFootnote">
            Not affected by this: your name and contact details stay at the top, and certifications and
            any extra sections from your CV stay after the sections above, in that order. Right to Work
            is a separate switch.
          </p>
        </CollapsibleSection>

        {/* CV length: two pages by default (lib/onePage fills them from the
            master CV), one page as an opt-in trim. Stored in
            user_settings.preferences.onePageCv. */}
        <CollapsibleSection
          id="cv-length"
          folio={FOLIO["cv-length"]}
          icon="document"
          title="CV length"
          open={openSections.has("cv-length")}
          onToggle={toggleSection}
          summary={`${prefs.cvLength === "one" ? "One page" : "Two pages, filled"}${isOwner ? ` · ${FORMAT_STYLE_LABELS[prefs.formatStyle]} style` : ""}`}
        >
          <p className="cvHelp">
            Two pages is the default. The tailored CV keeps your main CV&apos;s content. When tailoring leaves a bullet out and there is room, the most relevant ones are put back, so both pages are used. We check the page count of the real PDF, never an estimate. One page cuts the least relevant bullets to fit, and the results page lists every one. (The UK Jobs Insider method prefers one page for graduate schemes. Choose by your own rule.)
          </p>
          {prefsColumnMissing && (
            <p className="fitEvidence">
              This setting&apos;s database column isn&apos;t set up yet (migration 20260918120000_user_settings_preferences.sql).
              The default — two pages — applies until it is.
            </p>
          )}
          <div className="eligChecks" role="radiogroup" aria-label="CV length">
            <label className="eligCheck">
              <input type="radio" name="cvLength" checked={prefs.cvLength !== "one"} onChange={() => setCvLength("two")} data-pref-length="2" />
              Two pages — fill both with your strongest real content (default)
            </label>
            <label className="eligCheck">
              <input type="radio" name="cvLength" checked={prefs.cvLength === "one"} onChange={() => setCvLength("one")} data-pref-length="1" />
              One page — trim the least relevant bullets to fit
            </label>
          </div>
          {prefsMsgAt === "length" && prefsMsg && <StatusText as="span" tone="success" role="status">{prefsMsg}</StatusText>}
          {prefsMsgAt === "length" && prefsError && <StatusText as="span" role="alert">{prefsError}</StatusText>}
          {/* The format style (lib/formatStyles) — the owner's account only while
              the two styles are compared by reply rate. */}
          {isOwner && (
            <>
              <p className="cvHelp" data-pref-style-help>
                Format style. UKJI is the shape every CV has had. CareerSet is the shape tuned by hand in the university&apos;s CV tool. It prints contact addresses, groups the tool lines, and uses no bold and no full stops on bullets. Both run the same honesty checks and count as 1 tailored CV. This is the default. The Style control on the Tailor page changes it for one CV.
              </p>
              <div className="eligChecks" role="radiogroup" aria-label="Format style">
                <label className="eligCheck">
                  <input type="radio" name="formatStyle" checked={prefs.formatStyle !== "careerset"} onChange={() => setFormatStyle("ukji")} data-pref-style="ukji" />
                  {FORMAT_STYLE_LABELS.ukji} (default)
                </label>
                <label className="eligCheck">
                  <input type="radio" name="formatStyle" checked={prefs.formatStyle === "careerset"} onChange={() => setFormatStyle("careerset")} data-pref-style="careerset" />
                  {FORMAT_STYLE_LABELS.careerset}
                </label>
              </div>
              {prefsMsgAt === "style" && prefsMsg && <StatusText as="span" tone="success" role="status">{prefsMsg}</StatusText>}
              {prefsMsgAt === "style" && prefsError && <StatusText as="span" role="alert">{prefsError}</StatusText>}
            </>
          )}
        </CollapsibleSection>

        {/* Right to Work stays off the CV document by default: a reviewer who
            sees immigration status before any experience screens on it, and
            the form asks the question in a better context. The wording is
            kept and offered for forms; the cover letter is unchanged. */}
        <CollapsibleSection
          id="right-to-work"
          folio={FOLIO["right-to-work"]}
          icon="globe"
          title="Right to work on the CV"
          open={openSections.has("right-to-work")}
          onToggle={toggleSection}
          summary={prefs.includeRightToWorkOnCv ? "Shown on the CV" : "Off the CV — offered for forms"}
        >
          <p className="cvHelp">
            Off by default. A reviewer who sees your immigration status first may judge you on it, and the application form asks the same question in a better place. This is only about the CV document: your answer itself is the right-to-work question under Eligibility. The wording comes from your Eligibility answers, never from your CV&apos;s text. You get it as a block to copy into forms, beside the download buttons. It closes the cover letter only when this is on. Turn it on only when a job asks for it on the CV itself.
          </p>
          {profile && profile.rightToWork.length > 0 && (
            <p className="fitEvidence">Your CV says: {profile.rightToWork.join(" · ")}</p>
          )}
          {rtwWarning}
          {prefsColumnMissing && (
            <p className="fitEvidence">
              This setting&apos;s database column isn&apos;t set up yet (migration 20260918120000_user_settings_preferences.sql).
              The default — off — applies until it is.
            </p>
          )}
          <div className="eligChecks">
            <label className="eligCheck">
              <input
                type="checkbox"
                checked={prefs.includeRightToWorkOnCv}
                onChange={(e) => toggleRightToWorkOnCv(e.target.checked)}
                data-pref-rtw
              />
              Include Right to Work on the CV
            </label>
          </div>
          {prefsMsgAt === "rtw" && prefsMsg && <StatusText as="span" tone="success" role="status">{prefsMsg}</StatusText>}
          {prefsMsgAt === "rtw" && prefsError && <StatusText as="span" role="alert">{prefsError}</StatusText>}
        </CollapsibleSection>

        {/* Project links: the GitHub repository and live site under each
            project on every tailored CV (lib/projectLinks). Rows come from
            the master CV and the saved pool; each is prefilled with what the
            CV writes, and only an answer that differs is stored, in
            user_settings.preferences.projectLinks. */}
        <CollapsibleSection
          id="project-links"
          folio={FOLIO["project-links"]}
          icon="link"
          title="Project links"
          open={openSections.has("project-links")}
          onToggle={toggleSection}
          summary={
            linkRows.length === 0
              ? "No projects yet"
              : `${linkedProjects} of ${linkRows.length} ${linkRows.length === 1 ? "project has" : "projects have"} links`
          }
        >
          <p className="cvHelp">
            The GitHub repository and live site shown under each project on every tailored CV: in the preview, the Word file, the PDF and the copy saved on Applications. The address itself is printed, not only the word &quot;GitHub&quot;, so a recruiter&apos;s system that keeps only text still has it. A link that your CV or project list already writes is filled in for you.
          </p>
          {prefsColumnMissing && (
            <p className="fitEvidence">
              This setting&apos;s database column isn&apos;t set up yet (migration 20260918120000_user_settings_preferences.sql).
              Links your CV writes are still used until it is.
            </p>
          )}
          {linkRows.length === 0 ? (
            <p className="fitEvidence">Your projects appear here once your main CV is saved.</p>
          ) : (
            <div className="projectLinkRows">
              {linkRows.map((row) => {
                const base = row.saved ?? row.auto;
                const current = linkDrafts[row.key] ?? base;
                const githubBad = !!current.github.trim() && !cleanUrl(current.github);
                const liveBad = !!current.live.trim() && !cleanUrl(current.live);
                const shown = linksText(pairToLinks({ github: cleanUrl(current.github), live: cleanUrl(current.live) }));
                const cvGives = linksText(pairToLinks(row.auto));
                const differsFromCv = !!row.saved && !!cvGives && (row.saved.github !== row.auto.github || row.saved.live !== row.auto.live);
                return (
                  <div key={row.key} className="projectLinkRow" data-project-links={row.key}>
                    <div className="projectLinkName">{row.name}</div>
                    <div className="profileGrid">
                      <label>
                        GitHub repository
                        <Input
                          value={current.github}
                          onChange={(e) => setLinkDraft(row.key, base, { github: e.target.value })}
                          placeholder="github.com/you/project"
                          inputMode="url"
                          spellCheck={false}
                          aria-invalid={githubBad || undefined}
                          disabled={linksSaving}
                          data-link-github
                        />
                      </label>
                      <label>
                        Live site
                        <Input
                          value={current.live}
                          onChange={(e) => setLinkDraft(row.key, base, { live: e.target.value })}
                          placeholder="yourproject.app"
                          inputMode="url"
                          spellCheck={false}
                          aria-invalid={liveBad || undefined}
                          disabled={linksSaving}
                          data-link-live
                        />
                      </label>
                    </div>
                    {githubBad || liveBad ? (
                      <StatusText className="msgBelow" role="alert">
                        That isn&apos;t a web address. Use the form github.com/you/project or yourproject.app.
                      </StatusText>
                    ) : (
                      <p className="fitEvidence" data-link-shown>
                        {shown ? `On your CV: ${shown}` : "No links on your CV for this project."}
                        {!row.saved && !linkDrafts[row.key] && cvGives ? " (found in your CV)" : ""}
                      </p>
                    )}
                    {differsFromCv && row.saved && (
                      <fieldset className="linkChoice" data-link-choice>
                        <legend className="fitEvidence">Which link is correct?</legend>
                        <label className="planRadio">
                          <input
                            type="radio"
                            name={`link-choice-${row.key}`}
                            checked={!linkDrafts[row.key]}
                            onChange={() => setLinkDrafts((drafts) => {
                              const next = { ...drafts };
                              delete next[row.key];
                              return next;
                            })}
                            data-link-choice-saved
                          />
                          {linkPairLabel(row.saved) || "No links on this project"}
                        </label>
                        <label className="planRadio">
                          <input
                            type="radio"
                            name={`link-choice-${row.key}`}
                            checked={!!linkDrafts[row.key] && cleanUrl(linkDrafts[row.key].github) === row.auto.github && cleanUrl(linkDrafts[row.key].live) === row.auto.live}
                            onChange={() => setLinkDraft(row.key, base, row.auto)}
                            data-link-choice-cv
                          />
                          {linkPairLabel(row.auto) || "No links on this project"}
                        </label>
                        <p className="fitEvidence">Your choice is used everywhere once you save.</p>
                      </fieldset>
                    )}
                    {(linkWarnings[row.key] ?? []).map((url) => (
                      <StatusText key={url} className="msgBelow" role="status" data-link-missing>
                        {displayUrl(url)} answered &quot;not found&quot;. Check the address.
                      </StatusText>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
          {linkRows.length > 0 && (
            <div className="actions">
              <Button
                onClick={() => void saveProjectLinks()}
                disabled={linksSaving || linkDraftInvalid || Object.keys(linkDrafts).length === 0}
                data-save-links
              >
                {linksSaving ? "Saving…" : "Save links"}
              </Button>
              {Object.keys(linkDrafts).length > 0 && !linksSaving && (
                <Button variant="ghost" onClick={() => setLinkDrafts({})}>
                  Discard changes
                </Button>
              )}
            </div>
          )}
          {linksUnchecked && <p className="fitEvidence" data-links-unchecked>Some links couldn&apos;t be checked just now. That says nothing about the links themselves.</p>}
          {prefsMsgAt === "links" && prefsMsg && <StatusText as="span" tone="success" role="status">{prefsMsg}</StatusText>}
          {prefsMsgAt === "links" && prefsError && <StatusText as="span" role="alert">{prefsError}</StatusText>}
        </CollapsibleSection>

        {/* Advanced customization — the full project pool. Only meaningful
            once a master CV exists (the pool augments it, and the DB write is
            an update against that row). */}
        {masterCvText && (
          <CollapsibleSection
            id="advanced"
            folio={FOLIO["advanced"]}
            icon="sliders"
            title="Project list"
            open={openSections.has("advanced")}
            onToggle={toggleSection}
            summary={
              poolLength > 0
                ? `${poolLength.toLocaleString()} characters saved`
                : "Not set — tailoring uses your CV's projects"
            }
          >
            {/* No inner "Advanced customization" button any more: the section
                header IS the disclosure, and a disclosure inside a disclosure
                made the user click twice to reach one textarea. */}
            <ProjectPoolEditor
              poolText={poolSaved ? poolDraft : ""}
              cards={prefs.projectCards}
              settings={prefs.projectPoolSettings}
              pageTarget={prefs.cvLength === "one" ? 1 : 2}
              roles={parseMasterExperience(masterCvText).length}
              oldText={prefs.poolTextBeforeCards}
              saving={poolSaving}
              linksFor={(name) => {
                const row = linkRows.find((r) => r.key === projectKey(name));
                return row ? linksText(pairToLinks(row.saved ?? row.auto)) : "";
              }}
              onSaveSettings={(next) => void savePoolSettings(next)}
              onSaveCards={savePoolCards}
            />
            {prefsMsgAt === "pool" && prefsMsg && <StatusText className="msgBelow" tone="success" role="status" data-pool-saved>{prefsMsg}</StatusText>}
            {prefsMsgAt === "pool" && prefsError && <StatusText className="msgBelow" role="alert">{prefsError}</StatusText>}
            {prefs.projectCards.length === 0 && (
            <FormField
                label="Project list"
                help="Paste ALL your projects here, in your own words: names, dates, tech, and what you did. After you save, each project becomes a card that you can check, order, or mark &quot;Always include&quot;. Until then, each tailored CV uses the 2 projects that best fit the job, in place of the projects in your main CV. Remove the project list to go back. Replacing your main CV keeps the project list."
              >
                <Textarea
                  rows={12}
                  value={poolDraft}
                  onChange={(e) => { setPoolDraft(e.target.value); setPoolMsg(""); setPoolError(""); }}
                  placeholder={"Project name | Jan 2025\nTech: React, Node.js, PostgreSQL\n- What you built and the outcome\n\nNext project…"}
                  disabled={poolSaving}
                />
                <p className="charCount">
                  {poolDraft.length.toLocaleString()} / {MAX_POOL_CHARS.toLocaleString()}
                </p>
                <div className="actions">
                  <Button onClick={() => handleSavePool(false)} disabled={poolSaving}>
                    {poolSaving ? "Saving…" : "Save project list"}
                  </Button>
                  <Button variant="ghost" onClick={() => toggleSection("advanced")} disabled={poolSaving}>
                    Close
                  </Button>
                </div>
            </FormField>
            )}
            {poolSaved && (
              <div className="actions" data-pool-remove-area>
                {confirmRemovePool ? (
                  <>
                    <StatusText as="span">Delete your whole project list?</StatusText>
                    <Button variant="secondary" autoFocus onClick={() => setConfirmRemovePool(false)} data-pool-keep>Keep it</Button>
                    <Button variant="ghost" className="keyRemove" onClick={() => handleSavePool(true)} disabled={poolSaving} data-pool-remove-confirm>Delete it</Button>
                  </>
                ) : (
                  <Button variant="ghost" className="keyRemove" onClick={() => setConfirmRemovePool(true)} disabled={poolSaving} data-pool-remove-all>Remove project list</Button>
                )}
              </div>
            )}
            {poolError && <StatusText className="msgBelow" role="alert">{poolError}</StatusText>}
            {poolMsg && <StatusText tone="success" className="msgBelow" role="status">{poolMsg}</StatusText>}
          </CollapsibleSection>
        )}
          </div>
        </div>
      </div>
    </main>
  );
}
