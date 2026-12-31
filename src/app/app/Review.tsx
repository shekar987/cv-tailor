import DownloadChecks from "./DownloadChecks";
import { ChangedLines } from "../DraftLines";
import { LetterWarning } from "./RunWarnings";
import { filterUnverifiedSentences } from "@/lib/supportCheck";
import { removeSummarySentence } from "../CvPreview";
import { summarySentenceRange, factGuardItemKey } from "@/lib/factGuard";
import Button from "@/components/ui/Button";
import StatusText from "@/components/ui/StatusText";
import { type TailorView } from "./useTailor";

export default function Review({ view }: { view: TailorView }) {
  const { appliedError, appliedConfirm, appliedState, handleApplied, setAppliedConfirm, appliedNotice, result, factGuardList, setFactGuardOk, factGuardRun, previewRef, editedAfterSave, appliedResult } = view;
  if (!result) return null;
  const lines = result.supportCheck?.skipped ? [] : filterUnverifiedSentences(result.supportCheck?.unverified);
  const letter = view.letterUnchecked && !view.letterAttested;
  return (<>
            {/* The Applied button itself sits in the preview's toolbar beside
                Download (plain props; its click is delegated on the wrapper
                below, like Fix it). This row carries only its messages. */}
            {appliedError && (
              <div className="actions appliedRow">
                <StatusText as="span" role="alert">{appliedError}</StatusText>
              </div>
            )}
            {appliedConfirm && appliedState !== "saving" && appliedState !== "saved" && (
              <div className="limitNotice" role="status" data-send-confirm>
                <p><strong>Send anyway?</strong> Before you save this as applied:</p>
                <ul className="atsList">
                  {appliedConfirm.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
                <div className="actions">
                  <Button variant="secondary" onClick={() => void handleApplied(true)} data-send-anyway>
                    Save anyway
                  </Button>
                  <button type="button" className="inlineLink" onClick={() => setAppliedConfirm(null)}>
                    Not yet
                  </button>
                </div>
              </div>
            )}
            {appliedNotice && (
              <div className="limitNotice" role="status">{appliedNotice}</div>
            )}
            {!!result?.retiredClaims && (result.retiredClaims.replaced.length > 0 || result.retiredClaims.removed.length > 0) && (
              <div className="limitNotice" role="status" data-retired-notice>
                Left out as requested — {[...new Set([
                  ...result.retiredClaims.removed, ...result.retiredClaims.replaced.map(r => r.from),
                ])].join(", ")}.
              </div>
            )}
            {!!view.facts?.changed.length && <div role="status"><ChangedLines issues={view.facts.changed} /></div>}
            <DownloadChecks advert={{jd:view.resultJd ?? "", cv:view.masterCvText, letter:view.previewLetter}} groups={factGuardList} lines={lines} letter={letter} facts={view.facts} confirmFact={view.confirmFact} remake={view.staleRun ? undefined : <>
              <p><Button type="button" disabled={view.loading} data-draft-remake
                onClick={() => (view.resultSource === "outreach" ? void view.runColdOutreachTailor() : void view.runFullTailor())}>
                {view.loading ? "Making the CV…" : "Make a new CV"}
              </Button></p>
              <p>You can still read this draft below. It stays here until the new one is ready.</p>
              {view.appliedId && appliedState === "saved" && <p>The CV you sent is on <a className="inlineLink" href={`/applications?saved=${encodeURIComponent(view.appliedId)}`}>Applications</a>.</p>}
              {view.error && <StatusText role="alert">{view.error}</StatusText>}
            </>}>
              {letter && <LetterWarning view={view} />}
              {factGuardList.length > 0 && (
              <div data-fact-guard>
                <strong>{factGuardList.some(n => n.kind === "liftedPhrases") ? "Is this wording true for you?" : "Check these changes"}</strong>
                {factGuardList.map((notice) => (
                  <div key={notice.kind} className="factGuardNotice__group" data-fact-guard-kind={notice.kind}>
                    <p className="limitNotice__body">{notice.label}</p>
                    <ul className="factGuardNotice__list">
                      {notice.items.map((item) => (
                        <li key={item}>
                          <span>{notice.kind === "liftedPhrases" ? `“${item}”` : item}</span>
                          <button
                            type="button"
                            className="inlineLink"
                            onClick={() => setFactGuardOk((ok) => [...ok, `${factGuardRun}|${factGuardItemKey(notice.kind, item)}`])}
                            aria-label={`${notice.kind === "liftedPhrases" ? "Keep" : "OK"}: ${item}`}
                            data-fact-guard-ok
                          >
                            {notice.kind === "liftedPhrases" ? "Keep" : "OK"}
                          </button>
                          {notice.kind === "liftedPhrases" && (
                            <button
                              type="button"
                              className="inlineLink"
                              aria-label={`Remove: ${item}`}
                              onClick={() => {
                                const root = previewRef.current?.getRoot();
                                if (!root) return;
                                removeSummarySentence(root, item);
                                const remaining = Array.from(root.querySelectorAll('[data-polish="summary"]'));
                                const resolved = notice.items.filter(phrase =>
                                  !remaining.some(p => summarySentenceRange(p.textContent ?? "", phrase))
                                );
                                setFactGuardOk(ok => [...ok, ...resolved.map(phrase =>
                                  `${factGuardRun}|${factGuardItemKey(notice.kind, phrase)}`
                                )]);
                              }}
                            >
                              Remove
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              )}
            </DownloadChecks>

            {/* Focus leaving either editable preview re-runs the claim check
                on the edited text (focusout bubbles; the previews stay memo'd
                and untouched). */}
            {(appliedState === "saved" || appliedState === "already") && (editedAfterSave || (appliedResult !== null && result !== appliedResult)) && (
              <div className="limitNotice" role="status" data-changed-since-saved>
                Changed since you saved it. Applications keeps the CV and letter as they were when you clicked Applied. The downloads here give this version.
              </div>
            )}
  </>);
}
