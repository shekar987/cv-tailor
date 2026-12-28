"use client";
// Where a form can be sent from (JH-128): "chrome" runs our extension, "phone" and "computer" cannot, so the
// user sends each form. Nothing on the server and in the first paint, so no line is drawn and taken away again.
import { useSyncExternalStore } from "react";
import { canUseExtension, onPhone } from "@/lib/agent/canUseExtension";

export type SendsFrom = "chrome" | "phone" | "computer";

function here(): SendsFrom {
  const hints = { touch: navigator.maxTouchPoints, finger: window.matchMedia("(pointer: coarse)").matches };
  return canUseExtension(navigator.userAgent, hints) ? "chrome" : onPhone(navigator.userAgent, hints) ? "phone" : "computer";
}
const never = () => () => {};

export const useBrowser = (): SendsFrom | undefined => useSyncExternalStore(never, here, () => undefined);
