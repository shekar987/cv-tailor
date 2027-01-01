"use client";

import Link from "next/link";

import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import SectionHeading from "@/components/ui/SectionHeading";
import EmptyState from "@/components/ui/EmptyState";
import Skeleton from "@/components/ui/Skeleton";
import StatusText from "@/components/ui/StatusText";
import { ROUNDS, type InterviewType } from "@/lib/interviewTypes";
import { statusLabel } from "@/lib/tracker";
import { formatDate } from "@/lib/formatDate";

export type InterviewRow = {
  id: string;
  application_id: string;
  type: string;
  status: string;
  created_at: string;
  finished_at: string | null;
  readout: { band: string; label: string; passed?: number; total?: number } | null;
  application: { company_name: string; role: string } | { company_name: string; role: string }[] | null;
};
export type PrepRow = { id: string; company_name: string; role: string; status: string; prep_generated_at?: string | null };

function appOf(row: InterviewRow): { company_name: string; role: string } | null {
  const a = row.application;
  if (!a) return null;
  return Array.isArray(a) ? a[0] ?? null : a;
}

export default function History({interviews, packs, error, notice}: {
  interviews: InterviewRow[] | null;
  packs: PrepRow[] | null;
  error: string;
  notice: string;
}) {
  const loading = interviews === null && !error;
  return <>
    {error && <StatusText role="alert">{error}</StatusText>}
    {notice && <div role="status">{notice}</div>}
        <Card variant="ruled" data-interviews-list>
          <SectionHeading folio={1}>Mock interviews</SectionHeading>
          {loading ? (
            <Skeleton lines={3} label="Loading your interviews" />
          ) : !interviews || interviews.length === 0 ? (
            <EmptyState title="No mock interviews yet" actions={<Button variant="secondary" href="/applications">Open your applications list</Button>}>
              Each application has an Interview button. Pick the UK round, and an interviewer built from that job and your CV asks the questions out loud. Each interview counts as 1 tailored CV.
            </EmptyState>
          ) : (
            <ul className="interviewPast" data-interview-rows>
              {interviews.map((iv) => {
                const app = appOf(iv);
                const round = ROUNDS[iv.type as InterviewType]?.label ?? iv.type;
                return (
                  <li key={iv.id}>
                    <span>
                      <strong>{app ? `${app.company_name} — ${app.role}` : "Application deleted"}</strong> · {round} · {formatDate(iv.created_at)}
                    </span>
                    {iv.readout ? (
                      <span className="interviewBand" data-band={iv.readout.band}>{iv.readout.label}</span>
                    ) : (
                      <span className="cvHelp">{iv.status === "active" ? "Not finished" : "No feedback"}</span>
                    )}
                    <Link href={`/applications/${iv.application_id}/interview`} className="inlineLink">
                      Open
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card variant="ruled" data-prep-list>
          <SectionHeading folio={2}>Interview packs</SectionHeading>
          {packs === null && !error ? (
            <Skeleton lines={3} label="Loading your interview packs" />
          ) : !packs || packs.length === 0 ? (
            <EmptyState title="No interview packs yet" actions={<Button variant="secondary" href="/applications">Open your applications list</Button>}>
              Each application has a Prep button: the likely questions for that job with answers built only from your CV, each line traced back to it.
            </EmptyState>
          ) : (
            <ul className="interviewPast" data-prep-rows>
              {packs.map((p) => (
                <li key={p.id}>
                  <span>
                    <strong>{p.company_name} — {p.role}</strong> · built {formatDate(p.prep_generated_at)} · {statusLabel(p.status)}
                  </span>
                  <Link href={`/applications/${p.id}/prep?from=interviews`} className="inlineLink">
                    Open
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
  </>;
}
