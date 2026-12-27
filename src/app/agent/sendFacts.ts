import { SENSITIVE_QUESTIONS } from "@/lib/agent/guardrails";
import { workerPresence } from "@/lib/agent/deviceStatus";
import { rightToWorkStatement, type RtwFacts } from "@/lib/rightToWorkText";

const SPONSOR_KEYS = new Set(["sponsorship", "visa", "right_to_work"]);

export function savedSponsorshipAnswer(facts: Partial<RtwFacts> | null | undefined): string {
  if (!facts?.rightToWork || facts.rightToWork.status === "unknown") return "Your sponsorship answer is not saved yet.";
  return rightToWorkStatement({
    rightToWork: facts.rightToWork,
    availability: facts.availability ?? { status: "unknown", from: null },
    canWorkFullTime: facts.canWorkFullTime ?? "unknown",
  }).rtwSentence ?? "Your sponsorship answer is not saved yet.";
}

export function formSponsorshipAnswer(
  filled: { label: string; value: string }[] | undefined,
  saved: string,
): string {
  const hit = (filled ?? []).find(item =>
    SENSITIVE_QUESTIONS.some(q => SPONSOR_KEYS.has(q.key) && q.pattern.test(item.label)),
  );
  return hit?.value?.trim() ? `Sponsorship: this form will get “${hit.value.trim()}”.` : saved;
}

const SEEN = "jh-chrome-seen";
type Store = Pick<Storage, "getItem" | "setItem">;
/** Remember when this browser last had the extension. Storage may be off; then nothing is said. */
export function noteChromeSeen(store: () => Store, now: number) {
  try { store().setItem(SEEN, String(now)); } catch { /* the line is an extra */ }
}
export function chromeLastSeen(store: () => Store, now: number): string | null {
  try {
    const at = Number(store().getItem(SEEN));
    if (!at || at > now) return null;
    const presence = workerPresence(new Date(at).toISOString(), now);
    return presence.relative ?? "on " + new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Europe/London" });
  } catch { return null; }
}

/** One line about Chrome, true now. An extension older than 0.4.0 does not say if practice is on. */
export function chromeLine({ connected, practice, lastSeen }: { connected: boolean; practice?: boolean; lastSeen?: string | null }): string {
  if (!connected) return lastSeen ? `Chrome is not connected. Last seen here ${lastSeen}.` : "";
  if (practice === undefined) return "Chrome is connected.";
  return practice ? "Chrome is connected. Practice only is on: forms are filled, nothing is sent."
    : "Chrome is connected. Practice only is off: Send goes to the employer.";
}
