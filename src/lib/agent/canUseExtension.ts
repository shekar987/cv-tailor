// Can this browser run the Jobhuntz extension (JH-128)? It runs in Chrome, Edge, Brave and Opera on a
// computer. Anywhere else the user sends each form, so Apply gives them the form and the files.
// Pure (tests/applyOnPhone). components/useBrowser asks it, after the first paint.

/** What a browser tells about the device beside its name. */
export type Hints = {
  /** navigator.maxTouchPoints */
  touch?: number;
  /** A finger is the main pointer, not a mouse. */
  finger?: boolean;
};

/** A phone or a tablet. An iPad says it is a Mac, and no Mac has a touch screen. Android can ask for the desktop site and then says Linux. */
export function onPhone(userAgent: string, { touch = 0, finger = false }: Hints = {}): boolean {
  return /android|iphone|ipad|ipod|mobile/i.test(userAgent) || (/macintosh/i.test(userAgent) && touch > 1) ||
    (/linux/i.test(userAgent) && touch > 0 && finger);
}

/** Every browser that takes Chrome extensions says "Chrome/" in its name. Firefox and Safari do not. */
export const canUseExtension = (userAgent: string, hints: Hints = {}) => /chrome\/\d/i.test(userAgent) && !onPhone(userAgent, hints);

/** The one line on Apply where the extension cannot run. `ready`: there is a job whose files are ready, and its buttons are on the page. */
export const byHandLine = (phone: boolean, ready: boolean) => phone
  ? `On a phone you send each form yourself.${ready ? " Your CV and letter are ready for it." : ""}`
  : `We fill forms only in Chrome or Edge.${ready ? "" : " Here you send each form yourself."}`;

/** Browser support alone does not mean a device is connected. */
export const CHECK_MS = 2000;
export function connectionMode(browser: "chrome" | "computer" | "phone" | undefined,
  connected: boolean, unpaired: boolean, timedOut: boolean) {
  if (connected) return "connected"; // It answered, whatever we guessed about the browser.
  if (browser === "phone" || browser === "computer") return "manual";
  return unpaired || timedOut ? "manual" : "checking";
}
