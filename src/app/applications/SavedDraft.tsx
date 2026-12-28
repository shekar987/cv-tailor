"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import DraftLines, { ChangedLines } from "../DraftLines";
import Button from "@/components/ui/Button";
import StatusText from "@/components/ui/StatusText";
import { getUserSettings, readMasterCV, readProfile } from "@/lib/cvStore";
import { normalizePreferences } from "@/lib/preferences";
import { cardsToPoolText } from "@/lib/projectPool";
import { checkSnapshot, CV_UNREAD, DRAFT_HELD, type DraftReport } from "@/lib/savedDraft";
import { rememberPendingJob } from "@/lib/startRouting";

type Today = Parameters<typeof checkSnapshot>[2];
export type Hold = { disabled: boolean; reason?: string };

/** The main CV and every project, as they are now. Null when any of it could not be read. */
async function readToday(): Promise<Today | null> {
  const [cv, details, settings] = await Promise.all([readMasterCV(), readProfile(), getUserSettings()]);
  if (!cv.data?.text.trim() || cv.readFailed || details.readFailed || settings.readFailed) return null;
  const cards = normalizePreferences(settings.preferences).projectCards;
  return {
    master: cv.data.text, updatedAt: cv.data.updatedAt, profile: details.data,
    pool: cards.length ? cardsToPoolText(cards) : cv.data.projectsPool ?? "",
    projectList: [...(details.data?.projects ?? []), ...cards].map((p) => p.name),
  };
}

/** What we say above a stored CV. A CV that went out is a record: it is never held. */
export function SavedDraftNote({ report, sent, sentLine, busy, error, onRemake, onConfirm }: {
  report: DraftReport; sent: boolean; sentLine: string; busy: boolean; error: string;
  onRemake: () => void; onConfirm: (key: string) => void;
}) {
  const { issues, changed, notice } = report;
  if (!issues.length && !changed.length) return notice && (!sent || notice === CV_UNREAD) ? <p className="fitEvidence" role="status" data-draft-unchecked>{notice}</p> : null;
  if (sent) return (
    <div className="fitEvidence" role="status" data-draft-sent>
      <p>{sentLine}</p>
      {issues.length > 0 && <details>
        <summary>{issues.length === 1 ? "One line does" : `${issues.length} lines do`} not match your main CV today. Do not use this copy for another job.</summary>
        <DraftLines issues={issues} quiet />
      </details>}
      <ChangedLines issues={changed} />
    </div>
  );
  if (!issues.length) return <div role="status"><ChangedLines issues={changed} /></div>;
  return (
    <div className="limitNotice" role={report.held ? "alert" : "status"} data-draft-held={report.held || undefined}>
      {report.held && <>
        <p><strong>{DRAFT_HELD}</strong></p>
        <DraftLines issues={issues} onConfirm={onConfirm} />
        <p><Button type="button" disabled={busy} onClick={onRemake} data-draft-remake>{busy ? "Opening Tailor…" : "Make a new CV"}</Button></p>
        <p style={{marginTop:"var(--space-2)"}}>This opens Tailor with the same job. You can still read this draft below, and it stays saved.</p>
        {error && <StatusText role="alert">{error} <a className="inlineLink" href="/app">Open Tailor</a></StatusText>}
      </>}
      <ChangedLines issues={changed} />
    </div>
  );
}

/** A stored CV is checked against today's main CV each time its panel opens. */
export default function SavedDraft({ snap, savedAt, sent, sentLine, readJob, children }: {
  snap: Parameters<typeof checkSnapshot>[0];
  savedAt: string;
  sent: boolean;
  sentLine: string;
  /** The advert's text for this application, or null when none is saved. Throws when it cannot be read. */
  readJob: () => Promise<string | null>;
  children: (hold: Hold) => ReactNode;
}) {
  const router = useRouter();
  const [today, setToday] = useState<Today | null | undefined>(undefined);
  const [confirmed, setConfirmed] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    readToday().catch(() => null).then((read) => { if (live) setToday(read); });
    return () => { live = false; };
  }, []);
  const report = useMemo<DraftReport | null>(() => {
    if (today === undefined) return null;
    const unread: DraftReport = { issues: [], changed: [], held: false, notice: CV_UNREAD };
    if (!today) return unread;
    try { return checkSnapshot(snap, savedAt, today, confirmed); }
    catch { return { ...unread, notice: "We could not check this CV." }; }
  }, [snap, savedAt, today, confirmed]);

  async function remake() {
    setBusy(true);
    setError("");
    try {
      const job = await readJob();
      if (!job?.trim()) {
        setBusy(false);
        setError("The job advert is not saved here. Open Tailor and paste it there.");
        return;
      }
      rememberPendingJob(job);
      router.push("/app");
    } catch {
      setBusy(false);
      setError("Could not open the job. Try again.");
    }
  }

  const hold: Hold = sent ? { disabled: false } : !report ? { disabled: true, reason: "Checking this CV…" } : report.held ? { disabled: true, reason: DRAFT_HELD } : { disabled: false };
  return <>
    {report && <SavedDraftNote report={report} sent={sent} sentLine={sentLine} busy={busy} error={error} onRemake={() => void remake()} onConfirm={(key) => setConfirmed((keys) => [...keys, key])} />}
    {children(hold)}
  </>;
}
