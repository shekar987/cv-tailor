import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import { type TailorView, supportSkippedText, clip } from "./useTailor";

export default function RunWarnings({ view }: { view: TailorView }) {
  const { staleRun, setJobDescription, resultJd, clearResult, partialIssues, result } = view;
  if (!result) return null;
  return (<>
            {staleRun && (
              <div className="limitNotice" role="alert" data-stale-jd>
                <div className="limitNotice__title">The job description changed since this CV was tailored</div>
                <div className="limitNotice__body">
                  You cannot download until the text above matches the job description this CV was tailored for. (Applied still saves it with the job description it was tailored from.) Restore that text, or clear this result and tailor for the new job.
                </div>
                <div className="limitNotice__cta" style={{ gap: "var(--space-2)" }}>
                  <Button type="button" variant="secondary" onClick={() => setJobDescription(resultJd ?? "")}>
                    Restore that job description
                  </Button>
                  <Button type="button" variant="ghost" onClick={clearResult}>
                    Clear this result
                  </Button>
                </div>
              </div>
            )}
            {partialIssues.length > 0 && (
              <div className="limitNotice" role="status">
                {partialIssues.join(" ")} Tailoring the same job description again retries those steps. It counts as a new tailored CV.
              </div>
            )}
            {result.supportCheck?.skipped && (
              <details className="decision" data-honesty-warning>
                <summary>Check your cover letter before sending</summary>
              <div className="limitNotice" role="status" data-support-check data-support-skipped={result.supportCheck.skipped}>
                <div className="limitNotice__title">The fact check did not run</div>
                <div className="limitNotice__body">
                  <p className="fitEvidence">
                    {supportSkippedText(result.supportCheck)} The automatic checks still ran
                    {result.supportCheck.changed.length > 0 ? " and changed the sentences below" : ""}. The cover letter&apos;s download is held until you confirm you have read it; the
                    unchecked sentences are listed beside the letter.
                  </p>
                  {result.supportCheck.changed.length > 0 && (
                    <ul className="atsList">
                      {result.supportCheck.changed.map((c, i) => (
                        <li key={i} data-support-change={c.action}>
                          <Badge variant="dot" tone={c.action === "removed" ? "miss" : "rec"}>{c.action === "removed" ? "−" : "→"}</Badge>
                          <span>
                            <strong>{c.section === "summary" ? "Summary" : "Cover letter"}</strong> — {c.action}: &ldquo;{clip(c.sentence)}&rdquo;
                            {c.replacement && <span className="changesView__diff"> (now &ldquo;{clip(c.replacement)}&rdquo;)</span>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              </details>
            )}
  </>);
}
