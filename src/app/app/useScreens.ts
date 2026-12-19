import { useEffect, useRef, useState } from "react";
import { jobVerdict } from "./Checking";
import type { TailorView } from "./useTailor";

type Screen = "job" | "check" | "ready";

export function useScreens(view: TailorView) {
  const [screen, go] = useState<Screen>("job");
  const [phase, setPhase] = useState<"idle" | "checking" | "review" | "running">("idle");
  const [receipt, setReceipt] = useState<ReturnType<typeof jobVerdict> | null>(null);
  const last = useRef<string | null>(null);
  const starting = useRef(false);
  const { tailorSessionId, result, loading } = view;

  async function check() {
    setReceipt(null);
    go("check");
    setPhase("checking");
    const ok = await view.handlePreCheck();
    if (ok) setPhase("review");
    else {
      setPhase("idle");
      go("job");
    }
  }

  async function proceed() {
    if (starting.current || loading) return;
    starting.current = true;
    setPhase("running");
    try {
      await view.runFullTailor(true);
    } finally {
      starting.current = false;
      setPhase("idle");
    }
  }

  // Capture the free check before a successful run clears its data.
  useEffect(() => {
    if (phase === "review" && !receipt) setReceipt(jobVerdict(view));
  }, [phase, receipt, view]);

  useEffect(() => {
    if (screen !== "check" || phase !== "review" || !receipt || receipt.stamp === "Skip") return;
    const timer = window.setTimeout(() => void proceed(), 1000);
    return () => clearTimeout(timer);
  }, [screen, phase, receipt]);

  useEffect(() => {
    if (result && (tailorSessionId ?? "restored") !== last.current) {
      last.current = tailorSessionId ?? "restored";
      go("ready");
    } else if (!result && last.current) {
      last.current = null;
      go("job");
    } else if (screen === "check" && phase === "idle" && view.error) go("job");
  }, [result, tailorSessionId, screen, phase, view.error]);

  function choose() {
    setPhase("idle");
    setReceipt(null);
    view.startNewJob();
    go("job");
  }
  return { screen, check, receipt, choose, proceed, busy: phase === "running", go };
}
