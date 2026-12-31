// A queue job as GET /api/agent/jobs answers it.
import type { Ats } from "@/lib/agent/ats";
import type { ListedJob } from "@/lib/agent/applyDesk";
import type { ApplicationFlags } from "@/lib/applicationFlags";
import type { ApplyStatus } from "../../../extension/src/lib/types";
import type { ObserverData } from "./FieldsDrawer";

export type JobEvent = { ts: string; level: string; step: string | null; message: string | null } | null;

export type Job = ListedJob & {
  ats: Ats;
  mode: "dry_run" | "submit";
  attempts: number;
  claimed_at?: string | null;
  heartbeat_at?: string | null;
  last_error: string | null;
  confirmation_url: string | null;
  application_id?: string | null;
  applicationFlags?: ApplicationFlags;
  screenshot_path?: string | null;
  screenshot_url?: string | null;
  observer?: ObserverData | null;
  fit_gate?: { verdict: "strong" | "stretch" | "skip"; reasons: string[]; matched: number; total: number } | null;
  cv_hold?: { kind: "needs_check" | "waiting"; message: string | null; flaggedLines: string[]; waitUntil: string | null } | null;
  tailored_cv?: {
    cvFileName: string | null;
    letterFileName: string | null;
    source: "pipeline" | "smart" | "own" | null;
    stored: boolean;
    /** Made before 27 December 2026, without email, projects or education. */
    old?: boolean;
    /** Lines our check marked that nobody has ticked. */
    unchecked?: boolean;
  } | null;
  /** When the user last pressed Apply on this job, with one-click on. */
  one_click_at?: string | null;
  took?: string | null;
  /** "4 Nov": the day it went out, from the tracker or from the user. */
  undo_until?: number | null;
  sent_on?: string | null;
  extension?: ApplyStatus;
  last_event: JobEvent;
};
