// A tailored CV that was saved earlier, read again when it is opened. Before 27 December
// 2026 a fault printed one project's bullets under another project, and such a draft still
// opens. The checks are the ones a new CV passes (lib/documentFacts, lib/placedBullets);
// this file adds only the question they cannot answer: is the draft wrong, or has the user
// changed the main CV since? Pure, no network, tests in tests/savedDraft.
import { canonicalHeader, parseMasterExperience, type RoleChanges } from "./bulletIds.ts";
import { compareDocumentFacts, fold, type FactIssue, type FactReport, type FinishedFacts } from "./documentFacts.ts";
import { headedIn, printedBullets } from "./placedBullets.ts";
import type { Profile } from "./profile.ts";
import { CLOSED_STATUSES, normalizeStatus } from "./tracker.ts";

export const CV_UNREAD = "We could not read your main CV, so we did not check this CV.";
export const DRAFT_HELD = "Some lines do not match your main CV. Make a new CV before you send one.";

/** issues hold the download. changed are lines the main CV had, or most likely had, when the draft was made. */
export type DraftReport = FactReport & { changed: FactIssue[] };

/** What we know about edits to the main CV: its jobs as the draft recorded them, or a yes or no from dates or a fingerprint. */
export type EditEvidence = { then: readonly RoleChanges[] } | { edited: boolean } | null;

export type DraftCheck = {
  master: string;
  /** The project pool's text, "" when there is none. */
  pool: string;
  /** Every project the user has, printed or not. */
  projectList: readonly string[];
  doc: Omit<FinishedFacts, "printed">;
  projects: readonly { name: string; originalBullets?: string[] }[];
  evidence: EditEvidence;
  manual?: readonly string[];
  confirmed?: readonly string[];
};

const header = (line: string) => fold(canonicalHeader(line));

/** The jobs and lines a draft recorded are not all in today's main CV. */
function jobsChanged(master: string, then: readonly RoleChanges[]): boolean {
  const roles = parseMasterExperience(master, true);
  const now = new Set([...roles.map((r) => header(r.header)), ...roles.flatMap((r) => r.bullets.map((b) => fold(b.text)))]);
  return then.some((r) => (!/^Role \d+$/.test(r.role) && !now.has(header(r.role))) ||
    [...(r.bullets ?? []).map((b) => b.master), ...(r.dropped ?? []).map((d) => d.text)].some((text) => !!text && !now.has(fold(text))));
}

export function checkDraft(input: DraftCheck): DraftReport {
  const { master, pool, doc, projects, evidence, manual = [], confirmed = [] } = input;
  if (!master.trim()) return { issues: [], changed: [], held: false, notice: CV_UNREAD };
  const source = [master, pool].join("\n");
  const printed = projects.map((p) => p.name);
  // Without the projects this CV leaves out, their lines read as part of the project above them.
  const others = input.projectList.filter((name) => name.trim() && !printed.includes(name));
  const report = compareDocumentFacts(master, null, { ...doc, printed: { names: [...printed, ...others], bullets: printedBullets(projects, doc.projects), source } }, manual, confirmed);
  if (!report.issues.length) return { ...report, changed: [] };

  const edited = !evidence ? null : "then" in evidence ? jobsChanged(master, evidence.then) : evidence.edited;
  const shown = printed.map((name) => name.split(" | ")[0].trim());
  const explained = (issue: FactIssue) => {
    // After an edit, a date, a title, a class or a certificate may have been right when the draft was made.
    if (!issue.placed) return edited === true;
    const { printedUnder, belongsTo } = issue.placed;
    // belongsTo is always a job or project named today: the check knows no other. A line under a
    // job, or under a project that still has its heading, is in the wrong place whatever was edited.
    if (!shown.includes(printedUnder) || headedIn(source, printedUnder)) return false;
    // The heading is gone: the project was renamed. With no word on edits, only when its new name is not printed too.
    return edited === true || (!(evidence && "edited" in evidence) && !shown.includes(belongsTo));
  };
  const changed = report.issues.filter((i) => !i.manual && explained(i));
  const issues = report.issues.filter((i) => !changed.includes(i));
  return { ...report, issues, changed, held: issues.some((i) => !i.manual) };
}

type Snapshot = { summary?: unknown; skills?: unknown; experience?: unknown; projects?: unknown; coverLetter?: unknown; profile?: Profile | null };
const text = (v: unknown) => (typeof v === "string" ? v : "");
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** The copy stored with an application, against the main CV as it is today. */
export function checkSnapshot(snap: Snapshot, savedAt: string, today: {
  master: string; pool: string; projectList: readonly string[]; updatedAt: number; profile: Profile | null;
}, confirmed: readonly string[] = []): DraftReport {
  const profile = snap.profile ?? today.profile;
  const projects = Object.fromEntries(Object.entries(snap.projects && typeof snap.projects === "object" ? snap.projects : {}).map(([id, list]) => [id, strings(list)]));
  return checkDraft({
    ...today, confirmed, evidence: { edited: today.updatedAt > Date.parse(savedAt) },
    projects: (Array.isArray(profile?.projects) ? profile.projects : []).map((p) => ({ name: text(p?.name), originalBullets: strings(p?.originalBullets) })),
    doc: {
      summary: text(snap.summary), skills: text(snap.skills), experience: text(snap.experience), coverLetter: text(snap.coverLetter), projects,
      headline: text(profile?.tagline), education: profile?.education ?? [], certifications: profile?.certifications ?? [],
    },
  });
}

/** Whether this application went out. Ready to submit, notes that say "not sent", and a row closed with no date applied did not. */
export function wasSent(row: { status: unknown; date_applied?: string | null; notes_not_submitted?: boolean }): boolean {
  const status = normalizeStatus(row.status);
  if (!status || status === "saved") return false;
  if (row.notes_not_submitted && status === "applied") return false;
  return !!row.date_applied || !CLOSED_STATUSES.has(status);
}
