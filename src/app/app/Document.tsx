import CvPreview from "../CvPreview";
import { CLAIMS_CHECK_FAILED } from "@/lib/claimsHold";
import { normalizeFormatStyle } from "@/lib/formatStyles/ids";
import { type TailorView, STALE_REASON, buildFileBaseName } from "./useTailor";
import WhatChanged from "./WhatChanged";

export default function Document({ view }: { view: TailorView }) {
  const { claimsHeld, resultSource, runColdOutreachTailor, runFullTailor, appliedChecking, appliedState, appliedId, previewKey, previewRef, cvData, displayProfile, result, onePageTarget, contactBlock, retiredCvReason, staleRun, runSectionOrder } = view;
  if (!result) return null;
  return (<>
              {claimsHeld && (
                <p className="cvReadyNote" data-claims-held>
                  {CLAIMS_CHECK_FAILED}{" "}
                  <button
                    type="button"
                    className="inlineLink"
                    data-claims-retry
                    onClick={() => (resultSource === "outreach" ? void runColdOutreachTailor() : void runFullTailor())}
                  >
                    Try again
                  </button>
                </p>
              )}
              {/* Never the key of its neighbour below: React would then leave the old line on the page. */}
              <WhatChanged key={`changes-${previewKey}`} view={view} />
              <CvPreview
                compact
                appliedLabel={
                  appliedChecking
                    ? "Checking…"
                    : appliedState === "saving"
                      ? "Saving…"
                      : appliedState === "saved"
                        ? "Saved to Applications ✓"
                        : appliedState === "already"
                          ? "Already in Applications"
                          : "I applied"
                }
                appliedDisabled={appliedChecking || appliedState === "saving" || appliedState === "saved" || appliedState === "already"}
                trackerHref={
                  appliedState === "saved" || appliedState === "already"
                    ? appliedId ? `/applications?saved=${encodeURIComponent(appliedId)}` : "/applications"
                    : undefined
                }
                newJobLabel={appliedState === "saved" || appliedState === "already" ? "Start a new job" : undefined}
                key={previewKey}
                ref={previewRef}
                data={cvData}
                profile={displayProfile}
                formatStyle={normalizeFormatStyle(result.formatStyle)}
                targetPages={onePageTarget}
                downloadsDisabledReason={claimsHeld ? CLAIMS_CHECK_FAILED : view.factsReason || contactBlock || retiredCvReason || (staleRun ? STALE_REASON : undefined)}
                sectionOrder={runSectionOrder}
                fileBaseName={buildFileBaseName(displayProfile, result.analysis, "CV")}
                downloadsDisabled={claimsHeld || !!view.factsReason || staleRun || !!contactBlock || !!retiredCvReason}
                claimsLeftOut={claimsHeld ? undefined : result.claimsLeftOut}
              />
  </>);
}
