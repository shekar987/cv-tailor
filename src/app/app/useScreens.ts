import { advertQuote } from "@/lib/advertTools";
import { flushSync } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { autoContinue, jobVerdict, unchecked, uncheckedReceipt, type Receipt } from "./Checking";
import type { TailorView } from "./useTailor";

type Screen = "job" | "check" | "ready";

export function useScreens(view: TailorView) {
  const [screen, setScreen] = useState<Screen>("job");
  const current = useRef<Screen>("job");
  const request = useRef(0);

  const go = useCallback((next: Screen, mode: "push" | "replace" | "pop" = "push") => {
    if (mode !== "pop") {
      const method = mode === "push" ? "pushState" : "replaceState";
      window.history[method]({ tailorScreen: next }, "", window.location.href);
    }
    current.current = next;
    const paint = () => {
      setScreen(next);
      window.scrollTo({ top: 0, behavior: "instant" });
    };
    if (!document.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      paint();
    } else {
      const move = document.startViewTransition(() => {
        if (current.current === next) flushSync(paint);
      });
      void move.ready.catch(() => {}); // A faster check can supersede the first animation.
    }
  }, []);

  const [phase, setPhase] = useState<"idle" | "checking" | "review" | "running">("idle");
  const [checkedText, setCheckedText] = useState("");
  const [saved, setReceipt] = useState<Receipt | null>(null);
  const receipt = checkedText === view.jobDescription ? saved : null;
  const last = useRef<string | null>(null);
  const starting = useRef(false);
  const attempted = useRef(false);
  const { tailorSessionId, result, loading } = view;

  useEffect(() => {
    const pop = (event: PopStateEvent) => {
      const target = event.state?.tailorScreen;
      request.current++;
      // Forward may restore a pending question, but only a fresh press can retry a run.
      if (target === "check" && attempted.current && !result && !loading) {
        setPhase("idle");
        go("job", "replace");
        return;
      }
      setPhase(target === "check" && receipt && !loading && !result ? "review" : "idle");
      go(target === "ready" || target === "check" ? target : "job", "pop");
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, [go, receipt, loading, result]);
  async function check() {
    const id = ++request.current;
    attempted.current = false;
    setCheckedText(view.jobDescription);
    setReceipt(null);
    go("check");
    setPhase("checking");
    const ok = await view.handlePreCheck();
    if (id !== request.current) return;
    if (ok === "continue") setReceipt(uncheckedReceipt(view));
    if (ok) setPhase("review");
    else {
      setPhase("idle");
      go("job", "replace");
    }
  }

  function transition(paint: () => void) {
    if (!document.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      paint();
      return;
    }
    const id = request.current;
    const move = document.startViewTransition(() => {
      if (request.current === id && current.current === "check") flushSync(paint);
    });
    void move.ready.catch(() => {});
    return move.updateCallbackDone;
  }

  async function proceed(skip = false) {
    if (starting.current || loading) return;
    starting.current = true;
    const id = request.current;
    try {
      await transition(() => {
        if (skip === true) view.skipGaps();
        setPhase("running");
      });
      if (request.current !== id || current.current !== "check") return;
      attempted.current = true;
      await view.runFullTailor(true);
    } finally {
      starting.current = false;
      setPhase("idle");
    }
  }

  // Capture the free check before a successful run clears its data.
  useEffect(() => {
    if (screen !== "check") return;
    if (checkedText !== view.jobDescription || (phase === "idle" && !receipt)) {
      request.current++;
      setPhase("idle");
      go("job", "replace");
    } else if (phase === "review" && !receipt) {
      const verdict = jobVerdict(view) ?? unchecked;
      if (view.gaps.length) void transition(() => setReceipt(verdict));
      else setReceipt(verdict);
    }
  }, [screen, phase, receipt, view, go, checkedText]);

  useEffect(() => {
    if (screen !== "check" || phase !== "review" || !autoContinue(receipt) || view.gaps.length || view.savingGap) return;
    const timer = window.setTimeout(() => void proceed(), 1000);
    return () => clearTimeout(timer);
  }, [screen, phase, receipt, view.gaps.length, view.savingGap]);

  useEffect(() => {
    if (result && (tailorSessionId ?? "restored") !== last.current) {
      last.current = tailorSessionId ?? "restored";
      if (current.current !== "job" || phase !== "running") {
        go("ready", view.workspaceReady && !receipt ? "replace" : "push");
      }
    } else if (!result && last.current) {
      last.current = null;
      go("job", "replace");
    } else if (screen === "check" && phase === "idle" && view.error) go("job", "replace");
  }, [result, tailorSessionId, screen, phase, view.error, view.workspaceReady, receipt, go]);

  function choose() {
    setPhase("idle");
    setReceipt(null);
    view.startNewJob();
    // Clearing a result already returns to the job screen in the effect above.
    if (!last.current) go("job", "replace");
  }
  const name = view.gaps[0];
  const question = screen === "check" && phase === "review" && receipt && name ? {
    name, number: view.answeredGaps + 1, total: view.answeredGaps + view.gaps.length,
    quote: advertQuote(view.jobDescription,name), saving:view.savingGap, error:view.gapError,
    answer:view.answerGap, skip:() => void proceed(true),
  } : undefined;
  return { screen, check, receipt, question, choose, proceed: () => void proceed(), busy: phase === "running" || loading, idle: phase === "idle", go };
}
