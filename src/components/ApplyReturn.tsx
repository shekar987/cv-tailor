"use client";

import { useEffect, useRef, useState } from "react";
import { watchApplyReturn, type ApplyJob, type Question } from "@/lib/applyReturn";

// Shared by views in this document only. No application data goes into browser storage.
const asked = new Set<string>();

export function useApplyReturn<T extends ApplyJob>(log: (job: T) => void) {
  const [question, setQuestion] = useState<Question<T> | null>(null);
  const tracker = useRef<ReturnType<typeof watchApplyReturn<T>> | null>(null);
  const latest = useRef(log);
  useEffect(() => { latest.current = log; }, [log]);
  useEffect(() => {
    const listener = watchApplyReturn<T>(document, asked, setQuestion);
    tracker.current = listener;
    return () => listener.dispose();
  }, []);
  return {
    opened: (job: T) => tracker.current?.opened(job, row => latest.current(row)),
    prompt: question && <ApplyQuestion company={question.job.company} answer={yes => {
      setQuestion(null);
      question.answer(yes);
    }} />,
  };
}

export function ApplyQuestion({ company, answer }: { company: string; answer: (yes: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby="apply-question" onCancel={() => answer(false)}
      style={{ margin: "auto", width: "min(24rem, 90vw)", padding: 20, border: "1px solid", borderRadius: 12, overflowWrap: "anywhere" }}>
      <h2 id="apply-question">Did you apply to {company}?</h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 16 }}>
        <button type="button" className="cta" onClick={() => answer(true)}>Yes, log it</button>
        <button type="button" className="inlineLink" onClick={() => answer(false)}>Not yet</button>
      </div>
    </dialog>
  );
}
