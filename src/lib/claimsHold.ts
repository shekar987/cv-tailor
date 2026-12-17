// Whether a finished tailor may be downloaded. A repair that threw, or a
// check that still blocks, holds both the CV and the letter. Placement-rule
// warnings do not: those are not blocking.
export const CLAIMS_CHECK_FAILED = "We couldn't finish checking this CV. Try again.";

export function claimsDownloadHeld(check: { blocking?: boolean } | null | undefined, repairFailed: boolean): boolean {
  return repairFailed || !!check?.blocking;
}
