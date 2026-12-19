import TriageBadge from "../TriageBadge";
import { MAX_JD_CHARS } from "@/lib/limits";
import Button from "@/components/ui/Button";
import Textarea from "@/components/ui/Textarea";
import Input from "@/components/ui/Input";
import FormField from "@/components/ui/FormField";
import StatusText from "@/components/ui/StatusText";
import { type TailorView } from "./useTailor";

export default function JobFields({ view }: { view: TailorView }) {
  const { handleImport, importUrl, setImportUrl, importError, setImportError, loading, importing, importedJob, jobDescription, changeJobDescription, shownTriage, usage } = view;
  return (<>
            <div className="importJob">
              <FormField
                label="Paste a job link"
                htmlFor="importUrl"
                help="Lever, Ashby, Greenhouse, Workable, SmartRecruiters, BambooHR or LinkedIn. We read the job description into the box below; check it before you tailor."
              >
                <form
                  className="researchRow"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleImport();
                  }}
                >
                  <Input
                    id="importUrl"
                    type="text"
                    inputMode="url"
                    value={importUrl}
                    onChange={(e) => {
                      setImportUrl(e.target.value);
                      if (importError) setImportError(null);
                    }}
                    placeholder="e.g. https://jobs.lever.co/company/…"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  {/* Busy, not disabled, while importing: a disabled button drops
                      focus to the page, and the replace dialog then has nowhere
                      to hand it back (handleImport ignores a second press). */}
                  <Button type="submit" variant="secondary" disabled={loading || !importUrl.trim()} aria-disabled={importing || undefined} aria-busy={importing || undefined}>
                    {importing ? "Importing…" : "Import"}
                  </Button>
                </form>
              </FormField>
              {importError && (
                <StatusText role="alert" data-import-error className="importJob__note">
                  {importError.message}
                  {importError.detail && importError.detail !== importError.message ? ` ${importError.detail}` : ""}
                </StatusText>
              )}
              {importedJob && !importError && importedJob.description === jobDescription && (
                <p className="importJob__note importJob__note--done" role="status" data-import-done>
                  Imported from {importedJob.source}
                  {importedJob.title ? `: ${importedJob.title}` : ""}
                  {importedJob.company ? ` at ${importedJob.company}` : ""}.
                </p>
              )}
            </div>
            <FormField label="Job description" htmlFor="jd">
              <Textarea
                id="jd"
                value={jobDescription}
                onChange={(e) => changeJobDescription(e.target.value)}
                placeholder="Paste the job description for the role you're applying to…"
                rows={8}
              />
              <p className={"charCount" + (jobDescription.length > MAX_JD_CHARS ? " over" : "")} aria-live="polite">
                {jobDescription.length.toLocaleString()} / {MAX_JD_CHARS.toLocaleString()}
              </p>
            </FormField>
            <TriageBadge triage={shownTriage} />
            {usage && !usage.unlimited && (
              <p className="usageRow">
                <span data-usage-free>
                  Free tailored CVs:{" "}
                  <strong>{Math.max(usage.claudeLimit - usage.claudeUsed, 0)} of {usage.claudeLimit}</strong> left
                </span>
                <span aria-hidden="true">·</span>
                <span data-usage-today>
                  Today:{" "}
                  <strong>{Math.max(usage.dailyLimit - usage.dailyUsed, 0)} of {usage.dailyLimit}</strong> left
                </span>
              </p>
            )}
  </>);
}
