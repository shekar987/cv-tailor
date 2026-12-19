import CoverLetterPreview from "../CoverLetterPreview";
import FreePractice from "../applications/[id]/interview/FreePractice";
import Button from "@/components/ui/Button";
import StatusText from "@/components/ui/StatusText";
import { type TailorView, realValue, buildFileBaseName, supportSkippedText } from "./useTailor";

export default function LetterTools({ view }: { view: TailorView }) {
  const { result, freeLetterError, runFreeLetter, freeLetterLoading, startFreePractice, freePracticeQuestions, setFreePracticeQuestions, previewKey, coverRef, displayProfile, letterBlocked, letterReason, letterUnchecked, letterAttested, setAttestedFor, tailorSessionId } = view;
  if (!result) return null;
  return (<>
              {result.isFreeMatch && !result.coverLetter && (
                <div className="inputCard" style={{ marginTop: "var(--space-6)" }}>
                  <h2 className="clHeading">Cover Letter</h2>
                  <p className="cardNote" style={{ marginBottom: "var(--space-4)" }}>
                    Built only from your CV. Nothing invented.
                  </p>
                  {freeLetterError && (
                    <StatusText tone="error">{freeLetterError}</StatusText>
                  )}
                  <div className="actions">
                    <Button onClick={runFreeLetter} disabled={freeLetterLoading} data-letter-smart>
                      {freeLetterLoading ? "Writing…" : "Write letter free"}
                    </Button>
                    <Button variant="secondary" onClick={startFreePractice} data-free-practice>
                      Practice interview free
                    </Button>
                  </div>
                </div>
              )}
              {freePracticeQuestions && (
                <FreePractice
                  questions={freePracticeQuestions}
                  company={realValue(result.analysis?.company_name) || undefined}
                  onDone={() => setFreePracticeQuestions(null)}
                  startImmediately
                />
              )}
              {result.coverLetter && (
                <>
                  <div className="actions">
                    <Button variant="secondary" onClick={startFreePractice} data-free-practice>
                      Practice interview free
                    </Button>
                  </div>
                  <h2 className="clHeading">Cover Letter</h2>
                  <CoverLetterPreview
                    key={previewKey}
                    ref={coverRef}
                    coverLetter={result.coverLetter}
                    fileBaseName={buildFileBaseName(displayProfile, result.analysis, "CoverLetter")}
                    downloadsDisabled={letterBlocked}
                    downloadsDisabledReason={letterReason}
                    attestation={
                      letterUnchecked && result.supportCheck
                        ? {
                            checked: letterAttested,
                            onChange: (v) => setAttestedFor(v ? (tailorSessionId ?? "run") : null),
                            unverified: result.supportCheck.unverified,
                            note: supportSkippedText(result.supportCheck),
                          }
                        : null
                    }
                  />
                </>
              )}
  </>);
}
