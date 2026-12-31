"use client";

// /try (JH-118): what the site does, before it asks for an account. The CV is read in this
// browser, two taps say what the visitor wants, and real jobs follow with their reasons.
// Four in ten people who made an account stopped at "Add your CV", so now the CV comes first.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Wordmark from "@/components/ui/Wordmark";
import CvUpload from "../CvUpload";
import StartView, { EMPTY_START_FIELDS } from "../start/StartView";
import {contactTown, placeOrder, type PlaceOrder} from "../../lib/jobPlace";
import type { VisitorJobs } from "../../lib/agent/visitorJobs";
import TryJobs, { said, type Check, type Found } from "./TryJobs";
import { carriedJob, carryJob, dropJob } from "@/lib/checkShare";
import { MAX_ADVERT_CHARS, MAX_CV_CHARS } from "@/lib/limits";
import { stripMarkdown } from "@/lib/markdownText";
import { getReadyToRead, readCvHere } from "@/lib/readCvHere";
import { guessRole } from "@/lib/targetRole";
import type { StartRightToWork, YearChipId } from "@/lib/startStep";
import { forgetVisitor, keepVisitor, keptVisitor, lockedCopy, offerVisitor, signInLink, signUpLink, type Visitor } from "@/lib/visitor";

const FAILED = "We could not load jobs. Check your connection and try again.";
const NOT_CHECKED = "We could not check that job. Check your connection and try again.";

/** What our server said, in words for the visitor. */
class Refused extends Error {}
async function jobsFor(visitor: Visitor, order: PlaceOrder, signal: AbortSignal): Promise<VisitorJobs> {
  const res = await fetch(order==="near"?"/api/try":"/api/try?order="+order, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(visitor), signal });
  const data = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(data?.jobs)) throw new Refused(data?.error || FAILED);
  return data;
}

export default function TryPage() {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [cv, setCv] = useState("");
  const [draft, setDraft] = useState("");
  const [pasting, setPasting] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [roles, setRoles] = useState<string[]>([]);
  const [years, setYears] = useState<YearChipId | null>(null);
  const [status, setStatus] = useState<StartRightToWork>("unknown");
  const [order,setOrder] = useState<PlaceOrder>("near");
  const [ordering, setOrdering] = useState(false);
  const [orderFailed, setOrderFailed] = useState("");
  const [found, setFound] = useState<Found>({ state: "looking" });
  const [check, setCheck] = useState<Check>({ state: "empty" });
  const [id, setId] = useState<string>();
  const town = useMemo(() => contactTown(cv), [cv]);
  // The advert from /check. Null: they came for the list. Empty: one job, not written yet.
  const pending = useRef<string | null>(null);
  const [carried, setCarried] = useState("");
  const main = useRef<HTMLElement>(null);
  const asked = useRef<AbortController | null>(null);
  const checking = useRef<AbortController | null>(null);

  // A new screen starts at its top, for the eye and for a screen reader.
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) { moved.current = true; return; }
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [step]);
  // "Try again" goes away when it is pressed, and with it the place the keyboard was at.
  // Only with the jobs: as the page opens, the first stop of the Tab key is the top of it.
  useEffect(() => {
    if (step === 3 && document.activeElement === document.body) main.current?.focus({ preventScroll: true });
  }, [found.state, step]);
  // An answer about one job is a new screen. The box, when it comes back or its text is refused, is where to type.
  const checked = useRef(check);
  useEffect(() => {
    const before = checked.current;
    checked.current = check;
    if (before === check || !moved.current) return;
    if (check.state === "checked") { window.scrollTo(0, 0); main.current?.focus({ preventScroll: true }); }
    else if (check.state === "empty" && (check.error || before.state === "checked")) document.getElementById("try-job")?.focus();
  }, [check]);

  useEffect(() => {
    if (step !== 1) return;
    const soon = setTimeout(getReadyToRead, 1200);
    return () => clearTimeout(soon);
  }, [step]);

  // Another order for the same person. The jobs on the screen stay until the new ones are here.
  async function reorder(visitor: Visitor, choice: PlaceOrder) {
    asked.current?.abort();
    const asking = new AbortController();
    asked.current = asking;
    setOrdering(true);
    setOrderFailed("");
    try {
      const data = await jobsFor(visitor, choice, asking.signal);
      if (asking.signal.aborted) return;
      try { sessionStorage.setItem("jh.try.order",choice); } catch { /* Still order the jobs on this visit. */ }
      setOrder(choice);
      // Signing out in another tab clears the CV. Do not write it back.
      if (keptVisitor()) keepVisitor(visitor, data, id);
      setFound({ state: "found", ...data });
    } catch (error) {
      if (!asking.signal.aborted) setOrderFailed(error instanceof Refused ? error.message : "We could not change the order. Try again.");
    } finally {
      if (asked.current === asking) setOrdering(false);
    }
  }

  async function find(visitor: Visitor) {
    let choice: PlaceOrder = "near";
    try { choice=placeOrder(sessionStorage.getItem("jh.try.order")); } catch { /* use default */ }
    setOrder(choice);
    setOrdering(false);
    setOrderFailed("");
    asked.current?.abort();
    noCheck();
    const asking = new AbortController();
    asked.current = asking;
    const mine = keepVisitor(visitor, undefined, id);
    setId(mine);
    setStep(3);
    if (pending.current !== null) {
      setFound({ state: "single" });
      return pending.current ? checkJob(pending.current, visitor) : undefined;
    }
    setFound({ state: "looking" });
    try {
      const data = await jobsFor(visitor, choice, asking.signal);
      if (asking.signal.aborted) return;
      keepVisitor(visitor, data, mine);
      setFound({ state: "found", ...data });
    } catch (error) {
      if (!asking.signal.aborted) setFound({ state: "failed", message: error instanceof Refused ? error.message : FAILED });
    }
  }

  function noCheck() {
    checking.current?.abort();
    setCheck({ state: "empty" });
  }

  // One job they found somewhere else. The text goes to our server with the CV and is not kept here.
  async function checkJob(job: string, visitor?: Visitor) {
    if (!visitor) {
      if (years === null || status === "unknown") return;
      visitor = { cv, roles, years, status };
    }
    checking.current?.abort();
    // One job at a time: what they typed is back in the box when it cannot be checked.
    if (pending.current !== null && job.trim()) { pending.current = job; carryJob(job); setCarried(job); }
    if (!job.trim()) return setCheck({ state: "empty", error: "Paste a job link or the job text first." });
    if (job.trim().length > MAX_ADVERT_CHARS) return setCheck({ state: "empty", error: "That text is too long. Paste only the job." });
    const asking = new AbortController();
    checking.current = asking;
    setCheck({ state: "checking" });
    try {
      const res = await fetch("/api/try/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ visitor, job }), signal: asking.signal });
      const data = await res.json().catch(() => null);
      if (asking.signal.aborted) return;
      setCheck(res.ok && data?.title ? { state: "checked", ...data } : { state: "empty", error: data?.error || NOT_CHECKED });
    } catch {
      if (!asking.signal.aborted) setCheck({ state: "empty", error: NOT_CHECKED });
    }
  }

  // Back from the sign-up page, or a reload: the same jobs, without asking for them again.
  useEffect(() => {
    let here = true;
    lockedCopy(); // an old one goes
    void Promise.resolve().then(() => {
      if (!here) return;
      // It stays in this tab until they leave it, so that a reload or Back does not lose it.
      pending.current = carriedJob();
      const kept = keptVisitor();
      if (!kept) return;
      const { visitor } = kept;
      try { setOrder(placeOrder(sessionStorage.getItem("jh.try.order"))); } catch { /* use default */ }
      setId(kept.id); setCv(visitor.cv); setRoles(visitor.roles); setYears(visitor.years); setStatus(visitor.status);
      if (pending.current !== null) {
        setStep(3);
        setFound({ state: "single" });
        if (pending.current) void checkJob(pending.current, visitor);
        return;
      }
      setFound(kept.found ? { state: "found", ...kept.found } : { state: "failed", message: FAILED });
      setStep(3);
    });
    return () => { here = false; asked.current?.abort(); checking.current?.abort(); };
  }, []);
  // The sign-up page may be opened in a new tab. While this one is open, it hands the CV over.
  useEffect(() => offerVisitor(), []);

  function takeText(raw: string) {
    const text = stripMarkdown(raw).trim();
    if (!text) return setError("Paste your CV first.");
    if (text.length > MAX_CV_CHARS) return setError("That CV is too long. Keep the parts that matter for the job you want.");
    const guess = guessRole(text);
    setError("");
    setCv(text);
    setRoles(guess ? [guess] : []);
    setStep(2);
  }

  function restart() {
    asked.current?.abort();
    noCheck();
    forgetVisitor();
    pending.current = null; dropJob();
    try { sessionStorage.removeItem("jh.try.order"); } catch { /* Nothing was kept. */ }
    setId(undefined);
    setCv(""); setDraft(""); setPasting(false); setRoles([]); setYears(null); setStatus("unknown"); setError("");
    setStep(1);
  }

  return (
    <div className="page tryPage">
      <div className="container container--narrow">
        <header className="tryHead">
          <Wordmark href="/" className="authWordmark authWordmarkLink" />
          <Link href={signInLink(id)}>Sign in</Link>
        </header>
        <main id="content" ref={main} tabIndex={-1}>
        <p className="srOnly" role="status">{step === 3 ? said(found, check) : ""}</p>
        {step === 3 ? (
          <TryJobs
            town={town} order={order} ordering={ordering} orderFailed={orderFailed}
            choose={choice=>{if (years!==null && status!=="unknown") void reorder({cv,roles,years,status},choice);}}
            found={found}
            check={check}
            signUp={id ? signUpLink(id) : "/auth/signup"}
            onRetry={() => { if (years !== null && status !== "unknown") void find({ cv, roles, years, status }); }}
            onChange={() => { noCheck(); setStep(2); }}
            onRestart={restart}
            onCheck={(job) => void checkJob(job)}
            carried={carried}
            onAnother={() => { if (pending.current !== null) { pending.current = ""; carryJob(""); setCarried(""); } noCheck(); }}
            onList={() => {
              pending.current = null; dropJob();
              if (years !== null && status !== "unknown") void find({ cv, roles, years, status });
            }}
          />
        ) : (
          <StartView
            visitor
            step={step}
            uploadBusy={reading}
            pasting={pasting}
            cvDraft={draft}
            error={error}
            upload={<CvUpload read={readCvHere} onBusyChange={setReading} onExtracted={takeText} />}
            fields={EMPTY_START_FIELDS}
            roles={roles}
            onRoles={setRoles}
            rightToWork={status}
            yearChip={years}
            onPaste={() => { setPasting(true); setError(""); }}
            onCvDraft={setDraft}
            onSaveText={() => takeText(draft)}
            onYearChip={setYears}
            onRightToWork={setStatus}
            onContinue={(_, answers) => { setRoles(answers.roles); void find({ cv, ...answers }); }}
          />
        )}
        {step === 1 && <p className="tryAgain"><Link href="/check">Check any job</Link></p>}
        </main>
      </div>
    </div>
  );
}
