import { applyPreviewPolish } from "../CvPreview";
import { normalizeFormatStyle, STYLE_RULES } from "@/lib/formatStyles/ids";
import ProjectsUsed from "./ProjectsUsed";
import Button from "@/components/ui/Button";
import { applyPolishedLines } from "@/lib/browserAi/polish";
import { type TailorView } from "./useTailor";

export default function ProjectTools({ view }: { view: TailorView }) {
  const { result, preferences, swapBusy, swapError, swapNote, swapProject, onePageTarget, webGpuCapable, polishResult, polishLoading, polishProgress, setPolishLoading, setPolishError, setPolishProgress, jobDescription, masterCvText, editedSections, claims, projectsPool, runGrafts, resultJd, previewRef, setPolishResult, setPolishUndone, polishError, polishUndone } = view;
  if (!result) return null;
  return (<>
              {(result.poolFit?.message || result.poolFit?.pinWarning || (result.poolFit?.techLeftOut?.length ?? 0) > 0) && (
                <div className="limitNotice" role="status" data-pool-fit>
                  {[
                    result.poolFit?.message,
                    result.poolFit?.pinWarning,
                    (result.poolFit?.techLeftOut?.length ?? 0) > 0 ? `Left off the tech lines, because your skill levels list marks them as learning: ${result.poolFit!.techLeftOut!.join(", ")}.` : "",
                  ].filter(Boolean).join(" ")}
                </div>
              )}
              {result.projectsUsed && result.projectsUsed.length > 0 && (
                <ProjectsUsed used={result.projectsUsed} cards={preferences.projectCards} busy={swapBusy} error={swapError} note={swapNote} onSwap={(i, id) => void swapProject(i, id, onePageTarget === 1)} />
              )}
              {result.bulletChanges && (result.bulletChanges.experience || result.bulletChanges.projects.length > 0) && (
                <details className="changesView" data-bullet-changes>
                  <summary>
                    Changes from your main CV
                    {result.bulletChanges.experience && (
                      <span className="changesView__counts">
                        {" "}— {result.bulletChanges.experience.kept} kept, {result.bulletChanges.experience.edited} edited,{" "}
                        {result.bulletChanges.experience.dropped} left out
                        {result.bulletChanges.experience.added > 0 ? `, ${result.bulletChanges.experience.added} not in the main CV` : ""}
                      </span>
                    )}
                  </summary>
                  <p className="fitEvidence">
                    Every experience bullet is one from your main CV, chosen and reordered for this job, with at most two words changed. {result.bulletChanges.protocol ? "Each bullet was matched to your main CV by its number." : "The bullets came back without numbers, so the comparison below is by closest match."}{" "}
                    Roles run newest first{result.bulletChanges.chronology?.moved ? " (reordered by date)" : ""}. Role titles, employers and dates are the main CV&apos;s, verbatim
                    {result.bulletChanges.headers && (result.bulletChanges.headers.locked.length > 0 || result.bulletChanges.headers.droppedEmpty.length > 0)
                      ? ` (${[
                          result.bulletChanges.headers.locked.length > 0 ? `${result.bulletChanges.headers.locked.length} restored` : "",
                          result.bulletChanges.headers.droppedEmpty.length > 0 ? `${result.bulletChanges.headers.droppedEmpty.length} invented role${result.bulletChanges.headers.droppedEmpty.length === 1 ? "" : "s"} removed` : "",
                        ]
                          .filter(Boolean)
                          .join(", ")})`
                      : ""}
                    .
                  </p>
                  {result.bulletChanges.headers && result.bulletChanges.headers.locked.length > 0 && (
                    <ul className="atsList" data-header-lock>
                      {result.bulletChanges.headers.locked.map((h, i) => (
                        <li key={i}>
                          <span className="changesView__diff">&ldquo;{h.output}&rdquo;</span> → {h.master}
                        </li>
                      ))}
                    </ul>
                  )}
                  {[...(result.bulletChanges.experience?.roles ?? []), ...result.bulletChanges.projects].map((r, ri) => (
                    <div key={ri} className="changesView__role">
                      <div className="changesView__title">
                        {r.role}
                        {r.reordered && <span className="changesView__tag">reordered</span>}
                      </div>
                      <ul className="atsList">
                        {r.bullets.map((b, bi) => (
                          <li key={bi} data-status={b.status}>
                            <span className="changesView__status">{b.status === "kept" ? "kept" : b.status === "edited" ? "edited" : b.status === "reverted" ? "reverted to your main CV" : "not in your main CV"}</span>
                            <span>
                              {b.output}
                              {b.status === "edited" && (b.from.length > 0 || b.to.length > 0) && (
                                <span className="changesView__diff">
                                  {" "}({b.from.length > 0 ? b.from.join(" ") : "—"} → {b.to.length > 0 ? b.to.join(" ") : "—"})
                                </span>
                              )}
                            </span>
                          </li>
                        ))}
                        {r.dropped.map((d, di) => (
                          <li key={`d${di}`} data-status="dropped">
                            <span className="changesView__status">left out</span>
                            <span>{d.text}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </details>
              )}
              {result.isFreeMatch && (result.coveredBy || result.gaps) && (
                <div className="inputCard" style={{ marginTop: "var(--space-6)" }} data-tl4-coverage>
                  <h2 className="clHeading">Requirement coverage</h2>
                  {result.coveredBy && Object.keys(result.coveredBy).length > 0 && (
                    <ul className="atsList" style={{ marginBottom: "var(--space-3)" }}>
                      {Object.entries(result.coveredBy).map(([req, excerpt]) => (
                        <li key={req} data-status="pass">
                          <span className="changesView__status">covered</span>
                          <span>
                            <strong>{req}</strong>
                            {" — "}
                            <span style={{ color: "var(--text-subtle)" }}>{excerpt}{excerpt.length >= 60 ? "…" : ""}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {result.gaps && result.gaps.length > 0 && (
                    <ul className="atsList">
                      {result.gaps.map((gap) => (
                        <li key={gap} data-status="missing">
                          <span className="changesView__status">gap</span>
                          <span>{gap}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {result.gaps && result.gaps.length === 0 && (
                    <p className="cardNote">All requirements are covered.</p>
                  )}
                </div>
              )}
              {result.isFreeMatch && webGpuCapable && preferences.useLaptopAi !== false && (
                <div className="inputCard" style={{ marginTop: "var(--space-6)" }}>
                  <h2 className="clHeading">Polish on this laptop</h2>
                  <p className="cardNote" style={{ marginBottom: "var(--space-4)" }}>
                    Rewrites up to 3 bullets and your summary toward the job keywords — using a local AI model on your laptop. Nothing leaves your computer.
                  </p>
                  {!polishResult && (
                    <div>
                      {polishLoading ? (
                        <div>
                          <p className="cardNote" style={{ marginBottom: "var(--space-2)" }}>
                            {polishProgress
                              ? polishProgress.text || `Loading… ${Math.round(polishProgress.progress * 100)}%`
                              : "Starting up local AI…"}
                          </p>
                          {polishProgress && (
                            <div
                              role="progressbar"
                              aria-valuenow={Math.round(polishProgress.progress * 100)}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              style={{ height: "4px", background: "var(--border)", borderRadius: "2px", overflow: "hidden", marginBottom: "var(--space-2)" }}
                            >
                              <div style={{ height: "100%", width: `${Math.round(polishProgress.progress * 100)}%`, background: "var(--amber)", transition: "width 0.3s ease" }} />
                            </div>
                          )}
                        </div>
                      ) : (
                        <Button
                          onClick={async () => {
                            setPolishLoading(true);
                            setPolishError("");
                            try {
                              const [{ getOrLoadEngine }, { polishSmartMatch }] = await Promise.all([
                                import("@/lib/browserAi/engine"),
                                import("@/lib/browserAi/polish"),
                              ]);
                              const engine = await getOrLoadEngine((report) => setPolishProgress(report));
                              // Only suggest changes to generated lines. Any edits made
                              // before or during inference win at the live comparison.
                              const smResult = {
                                sections: {
                                  summary: result.summary ?? "",
                                  skills: result.skills ?? "",
                                  experience: result.experience ?? "",
                                  projects: {},
                                },
                                coverage: 0,
                                gaps: result.gaps ?? [],
                                evidenceIds: result.evidenceIds ?? [],
                                isFreeMatch: true as const,
                                coveredBy: result.coveredBy ?? {},
                              };
                              const pr = await polishSmartMatch({
                                engine,
                                result: smResult,
                                jdText: jobDescription,
                                cvText: masterCvText,
                                retiredClaims: preferences.retiredClaims ?? [],
                              });
                              const live = editedSections();
                              const applied = applyPolishedLines(live.summary, live.experience, pr.lines, new Set(), {
                                registry: claims,
                                sources: [masterCvText, projectsPool],
                                grafts: runGrafts,
                                skills: live.skills,
                                projects: live.projects,
                                coverLetter: live.coverLetter,
                                extraSources: [resultJd ?? jobDescription],
                                skillsShape: STYLE_RULES[normalizeFormatStyle(result.formatStyle)].skills,
                              });
                              applyPreviewPolish(previewRef.current?.getRoot(), applied.lines);
                              setPolishResult({ ...pr, lines: applied.lines, keptCount: applied.lines.filter((line) => line.kept).length });
                              setPolishUndone(new Set());
                            } catch (err) {
                              setPolishError(err instanceof Error ? err.message : "Local AI failed to start. Try again.");
                            } finally {
                              setPolishLoading(false);
                              setPolishProgress(null);
                            }
                          }}
                        >
                          Polish on this laptop (free, private){" "}
                          <span style={{ color: "var(--text-subtle)", fontWeight: 400, fontSize: "0.9em" }}>~640 MB first use</span>
                        </Button>
                      )}
                      {polishError && (
                        <p className="cardNote" style={{ color: "var(--danger)", marginTop: "var(--space-2)" }}>{polishError}</p>
                      )}
                    </div>
                  )}
                  {polishResult && (
                    <div>
                      <p className="cardNote" style={{ marginBottom: "var(--space-3)" }}>
                        {polishResult.keptCount === 0
                          ? "No improvements found — the original text already matches the keywords."
                          : `Kept ${polishResult.keptCount} of ${polishResult.lines.length} line${polishResult.lines.length === 1 ? "" : "s"}.`}
                      </p>
                      <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "var(--space-3)" }}>
                        {polishResult.lines.map((line, i) => {
                          const undone = polishUndone.has(i);
                          return (
                            <li key={i} style={{ background: "var(--surface-2)", borderRadius: "var(--r-sm)", padding: "var(--space-3)" }}>
                              <p style={{ margin: 0, fontSize: "var(--fs-sm)", color: "var(--text-subtle)", marginBottom: "var(--space-1)" }}>
                                {line.kept && !undone ? "✓ improved" : "original"}
                              </p>
                              <p style={{ margin: 0 }}>{undone ? line.original : line.polished}</p>
                              {line.kept && (
                                <button
                                  className="linkBtn"
                                  style={{ marginTop: "var(--space-2)" }}
                                  onClick={() => {
                                    const live = editedSections();
                                    const change = undone ? { ...line } : { ...line, original: line.polished, polished: line.original };
                                    const applied = applyPolishedLines(live.summary, live.experience, [change], new Set(), {
                                      registry: claims,
                                      sources: [masterCvText, projectsPool],
                                      grafts: runGrafts,
                                      skills: live.skills,
                                      projects: live.projects,
                                      coverLetter: live.coverLetter,
                                      extraSources: [resultJd ?? jobDescription],
                                      skillsShape: STYLE_RULES[normalizeFormatStyle(result.formatStyle)].skills,
                                    });
                                    applyPreviewPolish(previewRef.current?.getRoot(), applied.lines);
                                    if (!applied.lines[0].kept) return;
                                    const next = new Set(polishUndone);
                                    if (undone) next.delete(i);
                                    else next.add(i);
                                    setPolishUndone(next);
                                  }}
                                >
                                  {undone ? "Restore improvement" : "Undo"}
                                </button>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                      <div style={{ display: "flex", gap: "var(--space-3)", marginTop: "var(--space-4)" }}>
                        <Button onClick={() => { setPolishResult(null); setPolishUndone(new Set()); setPolishError(""); }}>
                          Polish again
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
  </>);
}
