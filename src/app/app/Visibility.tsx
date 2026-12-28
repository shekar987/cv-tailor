import Link from "next/link";
import { gapFor, normalizeGapCheck } from "@/lib/gapCheck";
import { scoreChangeLine } from "@/lib/scoreChange";
import Badge from "@/components/ui/Badge";
import { type TailorView, MainCvText } from "./useTailor";

export default function Visibility({ view }: { view: TailorView }) {
  const { result, beforeAfter, verdict, cardCopy, missSplit, masterCvText } = view;
  if (!result) return null;
  return (<>
            <aside className="resultsRail" aria-label="Your recruiter search visibility">
              {result.atsScore?.keyword_coverage && (
                <div className="scoreCard">
                  <div className="scoreLabel">
                    Recruiter search visibility, after tailoring
                  </div>
                  <div className="scoreValue">{result.atsScore.keyword_coverage}</div>
                  {beforeAfter && (
                    <p className="scoreBefore" data-score-before={`${beforeAfter.before.matched}/${beforeAfter.before.total}`}>
                      <MainCvText text={scoreChangeLine(beforeAfter)} />
                    </p>
                  )}
                  {verdict && (
                    <div className="scoreVerdict" data-band={verdict.band} data-visibility-verdict data-improved={cardCopy?.improved ? "" : undefined}>
                      {cardCopy?.headline ?? verdict.label}
                    </div>
                  )}
                  {verdict?.fitNote && (
                    <div className="scoreSub" data-fit-reference>
                      {verdict.fitNote}
                    </div>
                  )}
                  {result.atsScore.required_skill_coverage && (
                    <div className="scoreSub">
                      Required skills in the tailored CV: {result.atsScore.required_skill_coverage}
                      {(result.atsScore.required_misses?.length ?? 0) > 0
                        ? ` — not present: ${result.atsScore.required_misses!.join(", ")}`
                        : ""}
                    </div>
                  )}
                  <p className="scoreNote">
                    Recruiters search their list of applicants by key words. This score counts how many of this job&apos;s key words your tailored CV names, or shows with a tool, like PostgreSQL for SQL. The exact word is easier to find. More matches make your CV more likely to appear in their search.
                  </p>

                  {Array.isArray(result.atsScore.hits) && result.atsScore.hits.length > 0 && (
                    <div className="atsGroup">
                      <div className="atsGroupLabel hits">Matched ({result.atsScore.hits.length})</div>
                      <ul className="atsList">
                        {result.atsScore.hits.map((h, i) => (
                          <li key={i}><Badge variant="dot" tone="hit">✓</Badge>{h}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {missSplit.missing.length > 0 && (
                    <div className="atsGroup" data-score-missing>
                      <div className="atsGroupLabel misses">Missing ({missSplit.missing.length})</div>
                      <ul className="atsList">
                        {missSplit.missing.map((m, i) => {
                          const gap = gapFor(normalizeGapCheck(result.gapCheck), m, masterCvText);
                          return (
                            <li key={i} data-miss-class={gap?.class}>
                              <Badge variant="dot" tone="miss">✕</Badge>
                              <span>
                                {m}
                                {gap?.class === "rename" && gap.line && (
                                  <span className="fitEvidence" style={{ display: "block" }}>Your CV may show this as &ldquo;{gap.line}&rdquo;. If it is the same work, you can name it that way in your <Link href="/customize" className="inlineLink" data-main-cv-link>main CV</Link>.</span>
                                )}
                                {gap?.class === "core" && (
                                  <span className="fitEvidence" style={{ display: "block" }}>{gap.learning ? "Being learnt: never claimed." : <MainCvText text="Not in your main CV at all." />}</span>
                                )}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {missSplit.leftOut.length > 0 && (
                    <div className="atsGroup" data-score-left-out>
                      <div className="atsGroupLabel recs">In your main CV, but not in this tailored CV ({missSplit.leftOut.length})</div>
                      <ul className="atsList">
                        {missSplit.leftOut.map((t, i) => (
                          <li key={i}><Badge variant="dot" tone="rec">→</Badge>{t}</li>
                        ))}
                      </ul>
                      <p className="scoreNote">
                        The free check found {missSplit.leftOut.length === 1 ? "this term" : "these terms"} in your <Link href="/customize" className="inlineLink" data-main-cv-link>main CV</Link>. This score reads only the tailored summary, skills, experience and projects. {missSplit.leftOut.length === 1 ? "The term is" : "The terms are"} in another section (for example Education), or in a line this CV left out. You can add {missSplit.leftOut.length === 1 ? "it" : "them"} in the preview. The number above does not change when you edit the preview.
                      </p>
                    </div>
                  )}

                  {Array.isArray(result.atsScore.recommendations) && result.atsScore.recommendations.length > 0 && (
                    <div className="atsGroup" data-score-edits>
                      <div className="atsGroupLabel recs">
                        {cardCopy?.editsHeading ?? (verdict?.band === "weak" ? "Fix first" : verdict?.band === "borderline" ? "Fix before sending" : "Optional edits")}
                      </div>
                      <ul className="atsList">
                        {result.atsScore.recommendations.map((r, i) => (
                          <li key={i}><Badge variant="dot" tone="rec">→</Badge><span><MainCvText text={r} /></span></li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {Array.isArray(result.atsScore.needs_evidence) && result.atsScore.needs_evidence.length > 0 && (
                    <div className="atsGroup" data-needs-evidence>
                      <div className="atsGroupLabel misses">We could not confirm these from your CV ({result.atsScore.needs_evidence.length})</div>
                      <ul className="atsList">
                        {result.atsScore.needs_evidence.map((n, i) => (
                          <li key={i}><Badge variant="dot" tone="miss">?</Badge><span><MainCvText text={n.note} /></span></li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </aside>
  </>);
}
