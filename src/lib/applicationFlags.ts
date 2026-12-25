export const flagLabels = {
  ownAnswer: "Write this yourself (no AI)",
  referralPending: "Referral pending: don't submit yet",
};
export type ApplicationFlags = Record<keyof typeof flagLabels, boolean>;
const own = "[jh:own-answer]";
const pending = "[jh:referral-pending]";
const lines = (notes: unknown) => typeof notes === "string" ? notes.split(/\r?\n/) : [];

export function readFlags(notes: unknown): ApplicationFlags {
  const tags = lines(notes);
  return { ownAnswer: tags.includes(own), referralPending: tags.includes(pending) };
}

export function plainNotes(notes: unknown) {
  return lines(notes).filter(line => line !== own && line !== pending).join("\n");
}

export function writeFlags(notes: string, flags: ApplicationFlags) {
  return [plainNotes(notes), flags.ownAnswer && own, flags.referralPending && pending].filter(Boolean).join("\n");
}

export type FlaggedRow = { id:string; company_name:string; role:string; notes:string; tailor_session_id:string | null };
type Job = { id?:string; application_id?:string | null; job_url?:string };

export function flagsForJob(job: Job, rows: FlaggedRow[]) {
  const flags = {ownAnswer:false,referralPending:false};
  for (const row of rows) {
    const matches = job.application_id ? job.application_id === row.id :
      (job.id && row.tailor_session_id === "extension-" + job.id) ||
      (job.job_url && lines(row.notes).includes(job.job_url.trim()));
    if (!matches) continue;
    const current = readFlags(row.notes);
    flags.ownAnswer ||= current.ownAnswer;
    flags.referralPending ||= current.referralPending;
  }
  return flags.ownAnswer || flags.referralPending ? flags : undefined;
}
