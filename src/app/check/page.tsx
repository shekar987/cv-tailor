"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import Wordmark from "@/components/ui/Wordmark";
import { boardLink, carriedJob, carryJob, dropJob, shareText } from "@/lib/checkShare";
import { rememberPendingJob } from "@/lib/startRouting";
import { createClient } from "@/lib/supabase/client";
import type { PublicCheck } from "@/lib/advertRules";

const EXAMPLE = `Software Engineer at Oakline
Leeds, UK
Build tools for independent shops to manage their orders. You will work with our small team to improve the checkout and help shop staff solve problems.
Requirements
We cannot offer visa sponsorship.
You must have 2 years of experience in software development.
A degree in computer science is useful but not required.`;
const FAILED = "We could not check that job. Please try again.";

export default function CheckPage() {
  const [job, setJob] = useState("");
  const [result, setResult] = useState<PublicCheck>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [signedIn, setSignedIn] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const count = result?.rows.length ?? 0;
  const stamp = count === 0 ? "NO RULES FOUND" : count === 1 ? "1 RULE" : count + " RULES";

  useEffect(() => {
    // Back from /try: the advert they took along is in the box again.
    void Promise.resolve().then(() => setJob(boardLink(new URLSearchParams(window.location.search).get("job")) || carriedJob() || ""));
    // /try is for people without an account. With one, the advert goes to Tailor.
    const { data } = createClient().auth.onAuthStateChange((_, session) => setSignedIn(!!session));
    return () => data.subscription.unsubscribe();
  }, []);

  async function check(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (!job.trim()) {
      setError("Paste a job link or the job text first.");
      box.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/check", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job }),
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data?.rows)) setError(data?.error || FAILED);
      else setResult(data);
    } catch {
      setError(FAILED);
    } finally {
      setBusy(false);
      requestAnimationFrame(() => {
        if (box.current) box.current.focus();
        else { window.scrollTo(0, 0); heading.current?.focus({ preventScroll: true }); }
      });
    }
  }

  async function share() {
    if (!result) return;
    const text = shareText(result, job);
    setNotice("");
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setNotice("Copied");
      }
    } catch (e) {
      if (!(e instanceof Error && e.name === "AbortError")) setNotice("Could not share. Please try again.");
    }
  }

  function another() {
    dropJob();
    setJob(""); setResult(undefined); setNotice("");
    if (window.location.search) history.replaceState(history.state, "", "/check");
    requestAnimationFrame(() => box.current?.focus());
  }

  return <div className="page tryPage">
    <div className="container container--narrow">
      <header className="tryHead">
        <Wordmark href="/" className="authWordmark authWordmarkLink" />
        {signedIn ? <Link href="/today">Open Jobhuntz</Link> : <Link href="/auth/login">Sign in</Link>}
      </header>
      <main id="content">
        <div className="tryJobs checkJob">
          <p className="srOnly" role="status">{busy ? "Checking this job" : result ? result.title + ". " + stamp : ""}</p>
          {!result ? <>
            <h1 className="pageTitle">Check any job</h1>
            <p className="tagline">Paste a UK job advert. See the rules that can stop you before you apply.</p>
            <form className="tryCheck" onSubmit={check}>
              <label htmlFor="advert">Job link or advert</label>
              <textarea ref={box} id="advert" rows={6} value={job} readOnly={busy}
                aria-invalid={error ? true : undefined} aria-describedby={error ? "job-error" : undefined}
                onChange={e => { setJob(e.target.value); setError(""); }} />
              {error && <p className="error" id="job-error" role="alert">{error}</p>}
              <Button type="submit" aria-disabled={busy || undefined}>{busy ? "Checking…" : "Check this job"}</Button>
              <div className="tryAgain"><button type="button" disabled={busy} onClick={() => {
                setJob(EXAMPLE); setError(""); box.current?.focus();
              }}>Show me an example</button></div>
            </form>
          </> : <>
            <h1 className="pageTitle" ref={heading} tabIndex={-1}>{result.title}</h1>
            {result.company && <p className="tryRead">{result.company}</p>}
            <span className="tryStamp">{stamp}</span>
            {count ? <ul className="checkRules">{result.rows.map(row =>
              <li key={row.topic}><strong>{row.label}</strong>“{row.quote}”</li>)}</ul>
              : <p className="tryLine">We found no such rule in the text. The application form can still ask.</p>}
            {!!result.silent.length && <p className="checkSilent">The advert does not mention {result.silent.join(" or ")}.</p>}
            {signedIn ? <Button href="/app?welcome=1" block onClick={() => rememberPendingJob(job)}>See if my CV fits</Button>
              : <Button href="/try" block onClick={() => carryJob(job)}>See if my CV fits</Button>}
            <div className="tryAgain">
              <button type="button" onClick={share}>Share</button>
              <button type="button" onClick={another}>Check another</button>
              <span role="status">{notice}</span>
            </div>
          </>}
        </div>
      </main>
    </div>
  </div>;
}
