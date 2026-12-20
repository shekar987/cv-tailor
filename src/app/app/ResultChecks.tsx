import Link from "next/link";
import LocalTailorPanel from "../LocalTailorPanel";
import { ChecksPassed } from "./CalmTailor";
import { leadSkillsNotice } from "@/lib/variants";
import { normalizeFormatStyle, STYLE_RULES } from "@/lib/formatStyles/ids";
import { summarizeStyleCheck } from "@/lib/styleCheck";
import { fallbackNotice } from "@/lib/fallbackRoute";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import { type TailorView, clip, skillLinesNotice, fastCheckText } from "./useTailor";
import { filterUnverifiedSentences } from "@/lib/supportCheck";

export default function ResultChecks({ view }: { view: TailorView }) {
  const { jobDescription, result, isUnlimited, styleLabel, graduateLayout, setStandardOrderFor, tailorSessionId, styleCheck, recheckLatest } = view;
  if (!result) return null;
  const unverified = filterUnverifiedSentences(result.supportCheck?.unverified);
  return (<>
            <LocalTailorPanel jobDescription={jobDescription} paidSummary={result.summary ?? ""} />
            <ChecksPassed>
            {result.supportCheck && !result.supportCheck.skipped && (result.supportCheck.changed.length > 0 || unverified.length > 0) && (
              <div className="limitNotice" role="status" data-support-check>
                <div className="limitNotice__title">Checked against your main CV</div>
                <div className="limitNotice__body">
                  <p className="fitEvidence">
                    Every sentence about your past in the summary and the letter was checked against your main CV.{" "}
                    {result.supportCheck.changed.length === 0 ? "" : result.supportCheck.changed.length === 1 ? "One said" : `${result.supportCheck.changed.length} said`}
                    {result.supportCheck.changed.length > 0 ? " something it doesn't show:" : ""}
                  </p>
                  {unverified.length > 0 && (
                    <p className="fitEvidence" data-support-unverified>
                      {unverified.length === 1 ? "One sentence" : `${unverified.length} sentences`}
                      {" "}the check could not trace to a line of your CV — read {unverified.length === 1 ? "it" : "them"} yourself before sending:{" "}
                      {unverified.map((s, i) => (
                        <span key={i} className="changesView__diff">
                          &ldquo;{clip(s)}&rdquo;{i < unverified.length - 1 ? " · " : ""}
                        </span>
                      ))}
                    </p>
                  )}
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
            )}
            {(result.formatFixes?.appliedFor?.length || result.formatFixes?.tools || result.formatFixes?.summary || result.formatFixes?.unsupportedTools || result.formatFixes?.competencies || result.formatFixes?.restoredTools || result.formatFixes?.leadTools || result.formatFixes?.skillLines || result.formatFixes?.duplicateLines || result.formatFixes?.strayLines || result.formatFixes?.spelling || result.formatFixes?.pageOverflow || (isUnlimited && result.formatFixes?.style && (result.formatFixes.style.debolded + result.formatFixes.style.highlightsStripped + result.formatFixes.style.fullStopsStripped + result.formatFixes.style.swapped.length > 0))) && (
              <div className="limitNotice" role="status" data-format-fixes>
                <div className="limitNotice__title">Formatting rules applied</div>
                <div className="limitNotice__body">
                  <ul className="atsList">
                    {result.formatFixes.tools && (
                      <li data-format-fix="tools">
                        <Badge variant="dot" tone="rec">→</Badge>
                        <span>
                          Technical Tools ran to {result.formatFixes.tools.kept.length + result.formatFixes.tools.dropped.length}; kept the{" "}
                          {result.formatFixes.tools.kept.length} most relevant to this role and dropped:{" "}
                          {result.formatFixes.tools.dropped.join(", ")}. Add one back in the preview if it matters more than a term shown.
                        </span>
                      </li>
                    )}
                    {result.formatFixes.summary && (
                      <li data-format-fix="summary">
                        <Badge variant="dot" tone="rec">→</Badge>
                        <span>
                          {result.formatFixes.summary.words
                            ? `The summary came back at ${result.formatFixes.summary.words} words; kept the first ${result.formatFixes.summary.kept} sentences so it reads in seconds.`
                            : `The summary came back as ${result.formatFixes.summary.sentences} sentences; kept the first ${result.formatFixes.summary.kept}, one per line.`}{" "}
                          Check they still carry the role title and your strongest figure.
                        </span>
                      </li>
                    )}
                    {result.formatFixes.unsupportedTools && result.formatFixes.unsupportedTools.length > 0 && (
                      <li data-format-fix="unsupported-tools">
                        <Badge variant="dot" tone="miss">−</Badge>
                        <span>
                          Dropped from Technical Tools because your main CV never names them: {result.formatFixes.unsupportedTools.join(", ")}.
                        </span>
                      </li>
                    )}
                    {result.formatFixes.competencies && result.formatFixes.competencies.length > 0 && (
                      <li data-format-fix="competencies">
                        <Badge variant="dot" tone="miss">−</Badge>
                        <span>
                          Dropped from Functional Competencies because your main CV shows no such work: {result.formatFixes.competencies.join("; ")}.
                        </span>
                      </li>
                    )}
                    {result.formatFixes.restoredTools && result.formatFixes.restoredTools.length > 0 && (
                      <li data-format-fix="restored-tools">
                        <Badge variant="dot" tone="hit">+</Badge>
                        <span>
                          Put back on Technical Tools because the job description asks for them and your main CV lists them: {result.formatFixes.restoredTools.join(", ")}.
                        </span>
                      </li>
                    )}
                    {result.formatFixes.leadTools && result.formatFixes.leadTools.moved.length + result.formatFixes.leadTools.dropped.length > 0 && (
                      <li data-format-fix="lead-tools">
                        <Badge variant="dot" tone="rec">→</Badge>
                        <span>
                          {result.formatFixes.leadTools.moved.length > 0 && <>Moved out of the first 8 Technical Tools: {result.formatFixes.leadTools.moved.join(", ")}. </>}
                          {result.formatFixes.leadTools.dropped.length > 0 && <>Left off Technical Tools, which is too short to hold it after the first 8: {result.formatFixes.leadTools.dropped.join(", ")}.</>}
                        </span>
                      </li>
                    )}
                    {result.formatFixes.skillLines && (
                      <li data-format-fix="skill-lines">
                        <Badge variant="dot" tone="rec">→</Badge>
                        <span>{skillLinesNotice(result.formatFixes.skillLines)}</span>
                      </li>
                    )}
                    {result.formatFixes.pageOverflow && (
                      <li data-format-fix="page-overflow" data-page-fits={result.formatFixes.pageOverflow.fits ? "yes" : "no"}>
                        <Badge variant="dot" tone={result.formatFixes.pageOverflow.fits ? "rec" : "miss"}>{result.formatFixes.pageOverflow.fits ? "→" : "✕"}</Badge>
                        <span>
                          The PDF ran to {result.formatFixes.pageOverflow.pagesBefore} pages against the {result.formatFixes.pageOverflow.target}-page limit
                          {result.formatFixes.pageOverflow.dropped.length > 0
                            ? `, so the ${result.formatFixes.pageOverflow.dropped.length === 1 ? "least relevant bullet was" : `${result.formatFixes.pageOverflow.dropped.length} least relevant bullets were`} left out: ${result.formatFixes.pageOverflow.dropped
                                .slice(0, 3)
                                .map((d) => `“${clip(d.bullet, 70)}” (${d.owner})`)
                                .join("; ")}${result.formatFixes.pageOverflow.dropped.length > 3 ? " and more" : ""}`
                            : ""}
                          {result.formatFixes.pageOverflow.fits ? `. It now fits on ${result.formatFixes.pageOverflow.pagesAfter}.` : `. It still runs to ${result.formatFixes.pageOverflow.pagesAfter} — cut more in the preview.`}
                        </span>
                      </li>
                    )}
                    {(result.formatFixes.appliedFor?.length ?? 0) > 0 && (
                      <li data-format-fix="applied-for">
                        <Badge variant="dot" tone="rec">→</Badge>
                        <span>The summary no longer names the job you are applying for (&ldquo;…, applying for the … role&rdquo;): the clause came out of {result.formatFixes.appliedFor!.length === 1 ? "one sentence" : `${result.formatFixes.appliedFor!.length} sentences`}.</span>
                      </li>
                    )}
                    {result.formatFixes.spelling && result.formatFixes.spelling.count > 0 && (
                      <li data-format-fix="spelling">
                        <Badge variant="dot" tone="rec">→</Badge>
                        <span>
                          British spelling throughout: {result.formatFixes.spelling.count === 1 ? "one word" : `${result.formatFixes.spelling.count} words`} changed
                          {result.formatFixes.spelling.examples.length > 0 ? ` (${result.formatFixes.spelling.examples.join(", ")})` : ""}. Recruiter searches match either spelling.
                        </span>
                      </li>
                    )}
                    {/* The style pass (lib/stylePass): what the style's bullet rules changed. */}
                    {isUnlimited && result.formatFixes.style && (result.formatFixes.style.debolded + result.formatFixes.style.highlightsStripped + result.formatFixes.style.fullStopsStripped + result.formatFixes.style.swapped.length > 0) && (
                      <li data-format-fix="style">
                        <Badge variant="dot" tone="rec">→</Badge>
                        <span>
                          {styleLabel} style:{" "}
                          {[
                            result.formatFixes.style.debolded > 0 ? `bold removed from ${result.formatFixes.style.debolded} bullet${result.formatFixes.style.debolded === 1 ? "" : "s"}` : "",
                            result.formatFixes.style.highlightsStripped > 0 ? `${result.formatFixes.style.highlightsStripped} “Highlight:” prefix${result.formatFixes.style.highlightsStripped === 1 ? "" : "es"} dropped` : "",
                            result.formatFixes.style.fullStopsStripped > 0 ? `the full stop taken off ${result.formatFixes.style.fullStopsStripped} bullet${result.formatFixes.style.fullStopsStripped === 1 ? "" : "s"}` : "",
                            result.formatFixes.style.swapped.length > 0 ? `${result.formatFixes.style.swapped.map((s) => `“${s.from}” → “${s.to || "(dropped)"}”`).join(", ")}` : "",
                          ]
                            .filter(Boolean)
                            .join("; ")}
                          .{result.formatFixes.style.swapped.length > 0 ? " Every swap stays within the two words that a main CV bullet may change." : ""}
                        </span>
                      </li>
                    )}
                    {result.formatFixes.strayLines && result.formatFixes.strayLines.length > 0 && (
                      <li data-format-fix="stray-lines">
                        <Badge variant="dot" tone="miss">−</Badge>
                        <span>
                          {result.formatFixes.strayLines.length === 1 ? "A line" : `${result.formatFixes.strayLines.length} lines`} under the skills labels{" "}
                          {result.formatFixes.strayLines.length === 1 ? "was" : "were"} not skills and {result.formatFixes.strayLines.length === 1 ? "was" : "were"} dropped:{" "}
                          {result.formatFixes.strayLines.slice(0, 3).map((l) => `“${clip(l, 80)}”`).join(" · ")}
                          {result.formatFixes.strayLines.length > 3 ? ` and ${result.formatFixes.strayLines.length - 3} more` : ""}
                        </span>
                      </li>
                    )}
                    {result.formatFixes.duplicateLines && result.formatFixes.duplicateLines.length > 0 && (
                      <li data-format-fix="duplicate-lines">
                        <Badge variant="dot" tone="miss">−</Badge>
                        <span>
                          A skills line was written twice; the later copy was dropped:{" "}
                          {result.formatFixes.duplicateLines.map((l) => `“${clip(l, 80)}”`).join(" · ")}
                        </span>
                      </li>
                    )}
                  </ul>
                </div>
              </div>
            )}
            {result.variantLeadSkills && result.variantLeadSkills.dropped.length > 0 && (
              <div className="limitNotice" role="status" data-lead-skills-skipped>
                <div className="limitNotice__title">Skills not shown first</div>
                <div className="limitNotice__body">
                  {leadSkillsNotice(result.variantLeadSkills.dropped)} Change the level on My CV if it is production work, or remove it from the headline&apos;s skills.
                </div>
              </div>
            )}
            {result.fallback && (
              <div className="limitNotice" role="status" data-fallback-notice>
                <div className="limitNotice__title">Ran on OpenRouter</div>
                <div className="limitNotice__body">{fallbackNotice(result.fallback)}</div>
              </div>
            )}
            {result.fastMode && (
              <div className="limitNotice" role="status" data-fast-mode-notice>
                <div className="limitNotice__title">What ran on the free model</div>
                <div className="limitNotice__body">
                  Free models are slow, so four second attempts were skipped: the job title in the summary, weak bullets, the claims rewrite, and names in the letter (a sentence naming a place or product that your sources do not name was removed instead). Every automatic check still ran.{" "}
                  {fastCheckText(result.supportCheck)}
                </div>
              </div>
            )}
            {graduateLayout?.changed && (
              <div className="limitNotice" role="status" data-graduate-layout>
                <div className="limitNotice__title">Graduate-scheme layout</div>
                <div className="limitNotice__body">
                  This job is screened on the degree first, so Education sits under the summary for this CV. Your saved section order is unchanged.
                </div>
                <div className="limitNotice__cta">
                  <Button type="button" variant="secondary" onClick={() => setStandardOrderFor(tailorSessionId ?? "run")}>
                    Use my standard order for this CV
                  </Button>
                </div>
              </div>
            )}
            {result.pageFit &&
              (() => {
                const fit = result.pageFit;
                const leftOutTotal = fit.leftOut.experience.length + fit.leftOut.projects.length + fit.leftOut.summary.length + fit.leftOut.tools.length;
                // Two pages with nothing to report: the CV fitted as written.
                if (fit.target === 2 && fit.fits && leftOutTotal === 0 && fit.restored.length === 0) return null;
                const title =
                  fit.target === 1
                    ? fit.fits ? "Fitted to one page" : "Could not fit one page"
                    : !fit.fits ? "Could not fit two pages" : fit.restored.length > 0 ? "Filled to two pages from your main CV" : "Fitted to two pages";
                return (
                  <div className="limitNotice" role="status" data-page-fit={`${fit.target}-${fit.fits ? "fits" : "over"}`}>
                    <div className="limitNotice__title">{title}</div>
                    <div className="limitNotice__body">
                      {fit.target === 1
                        ? "You chose a one-page CV on My CV, so the download is laid out to one."
                        : "The download is laid out to two pages."}
                      {fit.restored.length > 0 && " These bullets from your main CV were put back to fill the second page:"}
                      {leftOutTotal > 0 && " Left out for length — paste one back into the preview if it matters more than what stayed:"}
                      {fit.target === 1 && leftOutTotal === 0 && " Nothing had to be left out."}
                      {!fit.fits && " Even at the tightest spacing it still runs over: shorten the remaining bullets in the preview."}
                      <ul className="atsList">
                        {fit.restored.map((r, i) => (
                          <li key={`r${i}`}>{r.section ? `${r.section}: ` : ""}{r.bullet}</li>
                        ))}
                        {fit.leftOut.summary.map((s, i) => (
                          <li key={`s${i}`}>Summary: {s}</li>
                        ))}
                        {fit.leftOut.tools.length > 0 && <li>Technical Tools: {fit.leftOut.tools.join(", ")}</li>}
                        {fit.leftOut.experience.map((e, i) => (
                          <li key={`e${i}`}>{e.role ? `${e.role}: ` : ""}{e.bullet}</li>
                        ))}
                        {fit.leftOut.projects.map((p, i) => (
                          <li key={`p${i}`}>{p.project}: {p.bullet}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                );
              })()}
            {result.rtwStripped && (result.rtwStripped.cv.length > 0 || result.rtwStripped.letter.length > 0) && (
              <div className="limitNotice" role="status" data-rtw-stripped>
                <div className="limitNotice__title">Right to Work kept off the document</div>
                <div className="limitNotice__body">
                  Your setting keeps immigration status off the CV, so these sentences were removed
                  {result.rtwStripped.cv.length > 0 && result.rtwStripped.letter.length > 0
                    ? " from the CV and the cover letter"
                    : result.rtwStripped.cv.length > 0
                      ? " from the CV"
                      : " from the cover letter"}
                  . The wording is still in the copy block below for application forms.
                  <ul className="atsList">
                    {[...result.rtwStripped.cv, ...result.rtwStripped.letter].map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            {result.letterCheck &&
              ((result.letterCheck.lint?.secondPerson.length ?? 0) > 0 ||
                (result.letterCheck.lint?.restatedJd.length ?? 0) > 0 ||
                (result.letterCheck.pageFit?.removed.length ?? 0) > 0 ||
                result.letterCheck.pageFit?.fits === false ||
                (result.letterCheck.honestGap?.expected && !result.letterCheck.honestGap.stated)) && (
                <div className="limitNotice" role="status" data-letter-lint>
                  <div className="limitNotice__title">Cover letter shape</div>
                  <div className="limitNotice__body">
                    <ul className="atsList">
                      {(result.letterCheck.lint?.restatedJd ?? []).map((s, i) => (
                        <li key={`r${i}`} data-letter-restated>
                          <Badge variant="dot" tone="miss">−</Badge>
                          <span>Removed. It told the reader their own job description back: &ldquo;{clip(s)}&rdquo;</span>
                        </li>
                      ))}
                      {(result.letterCheck.lint?.secondPerson ?? []).map((s, i) => (
                        <li key={`s${i}`} data-letter-second-person>
                          <Badge variant="dot" tone="miss">−</Badge>
                          <span>Removed — it narrated what the reader gets instead of stating a fact: &ldquo;{clip(s)}&rdquo;</span>
                        </li>
                      ))}
                      {result.letterCheck.pageFit && result.letterCheck.pageFit.removed.length > 0 && (
                        <li data-letter-page-fit>
                          <Badge variant="dot" tone="miss">−</Badge>
                          <span>
                            Fitted to one page: {result.letterCheck.pageFit.removed.length} sentence{result.letterCheck.pageFit.removed.length === 1 ? "" : "s"} removed from the
                            longest paragraph{result.letterCheck.pageFit.fits ? "" : " — it still runs over; shorten it in the preview"} (&ldquo;{clip(result.letterCheck.pageFit.removed[0])}&rdquo;
                            {result.letterCheck.pageFit.removed.length > 1 ? " and more" : ""}).
                          </span>
                        </li>
                      )}
                      {result.letterCheck.honestGap?.expected && !result.letterCheck.honestGap.stated && (
                        <li data-letter-gap>
                          <Badge variant="dot" tone="rec">?</Badge>
                          <span>
                            The job description asks for {result.letterCheck.honestGap.gaps.slice(0, 3).join(", ")}
                            {result.letterCheck.honestGap.gaps.length > 3 ? " and more" : ""}, which your main CV never shows, and the letter does not say so. One plain sentence that names the gap and your nearest real experience reads better than silence. Add it in the preview if you agree.
                          </span>
                        </li>
                      )}
                    </ul>
                  </div>
                </div>
              )}
            {result.rightToWork &&
              (result.rightToWork.asked.length > 0 || result.rightToWork.inserted || result.rightToWork.availability.replaced.length > 0 || result.rightToWork.availability.removed.length > 0 || !!result.rightToWork.appended) && (
                <div className="limitNotice" role="status" data-rtw-reconciled>
                  <div className="limitNotice__title">Right to work and availability come from your Eligibility answers</div>
                  <div className="limitNotice__body">
                    {result.rightToWork.appended && (
                      <p className="fitEvidence" data-rtw-appended>
                        The summary ends with your availability, written from your Eligibility answers: &ldquo;{result.rightToWork.appended}&rdquo;
                      </p>
                    )}
                    {result.rightToWork.inserted && (
                      <p className="fitEvidence" data-rtw-inserted>
                        The letter closes with your right-to-work statement: &ldquo;{result.rightToWork.statement}&rdquo;
                      </p>
                    )}
                    {result.rightToWork.availability.replaced.map((r, i) => (
                      <p key={i} className="fitEvidence" data-rtw-availability-replaced>
                        &ldquo;{clip(r.from)}&rdquo; became your own answer: &ldquo;{r.to}&rdquo;
                      </p>
                    ))}
                    {result.rightToWork.availability.removed.length > 0 && (
                      <p className="fitEvidence" data-rtw-availability-removed>
                        Removed, because it is not an answer you gave on My CV:{" "}
                        {result.rightToWork.availability.removed.map((s) => `“${clip(s)}”`).join(" · ")}
                      </p>
                    )}
                    {result.rightToWork.asked.length > 0 && (
                      <p className="fitEvidence" data-rtw-asked>
                        Answer{" "}
                        {result.rightToWork.asked.includes("status") && result.rightToWork.asked.includes("availability")
                          ? "your right to work and your availability"
                          : result.rightToWork.asked.includes("status")
                            ? "your right to work"
                            : "your availability"}{" "}
                        under Eligibility on <Link href="/customize">My CV</Link>, so the letter can state it in your words.
                      </p>
                    )}
                  </div>
                </div>
              )}
            {isUnlimited && result && styleCheck && STYLE_RULES[normalizeFormatStyle(result.formatStyle)].check && (
              <div className="limitNotice" role="status" data-style-check={summarizeStyleCheck(styleCheck).fail}>
                <div className="limitNotice__title">{styleLabel} format check</div>
                <div className="limitNotice__body">
                  <p className="fitEvidence">
                    Our own check of the {styleLabel}{" "}style&apos;s rules on the document as it stands — not a score from anywhere, and it never
                    holds a download.
                  </p>
                  <ul className="atsList">
                    {styleCheck.map((item) => (
                      <li key={item.key} data-style-item={item.key} data-style-status={item.status}>
                        <Badge variant="dot" tone={item.status === "fail" ? "miss" : item.status === "pass" ? "hit" : "rec"}>
                          {item.status === "fail" ? "✕" : item.status === "pass" ? "✓" : "–"}
                        </Badge>
                        <span>
                          <strong>{item.label}</strong> — {item.detail}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="fitEvidence">Edit the preview below; this read updates when you click away or re-check.</p>
                </div>
                <div className="limitNotice__cta">
                  <Button variant="secondary" onClick={recheckLatest} data-style-recheck>Check again</Button>
                </div>
              </div>
            )}
            {isUnlimited && result?.masterCvNotes && result.masterCvNotes.length > 0 && (
              <div className="limitNotice" role="status" data-master-cv-notes={result.masterCvNotes.length}>
                <div className="limitNotice__title">Your main CV</div>
                <div className="limitNotice__body">
                  <p className="fitEvidence">
                    These bullets break a rule of the {styleLabel} style that the tailoring may not fix for you. It never changes a main CV bullet by more than two words. Edit them on <Link href="/customize">My CV</Link>.
                  </p>
                  <ul className="atsList">
                    {result.masterCvNotes.map((n, i) => (
                      <li key={i} data-master-note={n.where}>
                        <Badge variant="dot" tone="rec">?</Badge>
                        <span>
                          <strong>{clip(n.bullet, 90)}</strong> ({n.owner}) — {n.problem}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            </ChecksPassed>
  </>);
}
