import { useState } from "react";
import CoverLetterPreview from "../CoverLetterPreview";
import { letterIsComplete } from "@/lib/letterReady";
import FreePractice from "../applications/[id]/interview/FreePractice";
import Button from "@/components/ui/Button";
import StatusText from "@/components/ui/StatusText";
import { type TailorView, realValue, buildFileBaseName, supportSkippedText } from "./useTailor";

export default function LetterTools({ view }: { view: TailorView }) {
  const { result, freeLetterError, runFreeLetter, freeLetterLoading, addReason, startFreePractice, freePracticeQuestions, setFreePracticeQuestions, previewKey, coverRef, displayProfile, letterBlocked, letterReason, letterUnchecked, letterAttested, setAttestedFor, tailorSessionId } = view;
  const [why, setWhy] = useState("");
  if (!result) return null;
  const employer = realValue(result.analysis?.company_name) || "this employer";
  return (<>
            <details id="cover-letter">
              <summary>Cover letter</summary>
              {!letterIsComplete(result.coverLetter) && (
                <div className="inputCard" style={{ marginTop: "var(--space-6)" }}>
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
                  </div>
                </div>
              )}
              {result.coverLetter && (
                <>
                  <form className="whyLine" onSubmit={(e) => { e.preventDefault(); if (why.trim()) addReason(why); }}>
                    <label htmlFor="letter-why">Why {employer}? One line in your own words. We can&apos;t write this one for you.</label>
                    <div>
                      <input id="letter-why" value={why} maxLength={300} autoComplete="off" onChange={(e) => setWhy(e.target.value)} />
                      <Button type="submit" variant="secondary" disabled={!why.trim()}>Add to letter</Button>
                    </div>
                  </form>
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
            </details>
            <details>
              <summary>Interview practice</summary>
                    <Button variant="secondary" onClick={startFreePractice} data-free-practice>
                      Practice interview free
                    </Button>
              {freePracticeQuestions && (
                <FreePractice
                  questions={freePracticeQuestions}
                  company={realValue(result.analysis?.company_name) || undefined}
                  onDone={() => setFreePracticeQuestions(null)}
                  startImmediately
                />
              )}
            </details>
  </>);
}
