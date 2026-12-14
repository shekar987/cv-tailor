// Routing helper for /start (Chunk JH-15B).
// A signed-in user who has not completed setup (startStep < 3) is sent to
// /start before they can use /app or /app/next. This module holds the pure
// logic so node:test can verify it without React or a router.

import { startStep, type StartState } from "./startStep.ts";

/** true when this user still needs to complete guided setup on /start. */
export function needsSetup(state: StartState): boolean {
  return startStep(state) < 3;
}
