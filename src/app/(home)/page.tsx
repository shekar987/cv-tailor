"use client";

import Link from "next/link";
import LandingNav from "./LandingNav";
import { createClient } from "@/lib/supabase/client";
import { useEffect, useRef, useState } from "react";
import LogoMark from "@/components/ui/LogoMark";
import { MAX_JD_CHARS } from "@/lib/limits";
import { rememberPendingJob } from "@/lib/startRouting";
import { verdictFontClass } from "../design/fonts.ts";
import VerdictBoard from "./VerdictBoard.tsx";
import "../design.css";

const SIGNUP_URL = "/auth/signup?next=%2Fstart%3Fsetup%3D1";

function WinStamp() {
  return (
    <span className="jh-stamp jh-stamp--apply hp-win-stamp">
      win.
    </span>
  );
}

export default function HomePage() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    const { data } = createClient().auth.onAuthStateChange((_, session) => setSignedIn(!!session));
    return () => data.subscription.unsubscribe();
  }, []);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const [missingJob, setMissingJob] = useState(false);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const job = inputRef.current?.value ?? "";
    if (!job.trim()) {
      setMissingJob(true);
      inputRef.current?.focus();
      return;
    }
    rememberPendingJob(job);
    window.location.href = signedIn ? "/app?welcome=1" : SIGNUP_URL;
  }

  return (
    <div
      data-look="verdict"
      className={`${verdictFontClass} hp-root`}
    >
      {/* ── Header ───────────────────────────────────────── */}
      <header className="hp-header">
        <LogoMark size={32} className="hp-mark" decorative />
        <span className="hp-wordmark">jobhuntz</span>
        <LandingNav signedIn={signedIn} signup="/try" />
      </header>

      {/* ── Main two-column layout ────────────────────────── */}
      <main className="hp-main" id="content">
        {/* Left / top column: pitch + form */}
        <div className="hp-pitch">
          <h1 className="hp-h1">
            <span className="hp-h1-text">Applies only where you <span className="hp-ending">can <WinStamp /></span></span>
          </h1>

          <p className="hp-sub">
            Add your CV. We find UK jobs you can win and write a CV and letter
            for each from your own lines. You press Apply.
          </p>

          {/* A plain link: it works before the page has finished loading. */}
          <a href={signedIn ? "/jobs" : "/try"} className="jh-btn jh-btn--primary hp-cta">
            {signedIn ? "See my jobs" : "Start free with my CV"}
          </a>

          <details className="hp-paste">
            <summary>Or paste a job</summary>
            <form className="hp-form jh-controls" onSubmit={handleSubmit} noValidate>
              <div className="hp-form-row">
                <label htmlFor="hp-job-link" className="hp-label">
                  Paste a job link or description
                </label>
                <textarea
                  ref={inputRef}
                  id="hp-job-link"
                  rows={2}
                  maxLength={MAX_JD_CHARS}
                  className="jh-input hp-job-input"
                  autoComplete="off"
                  aria-invalid={missingJob || undefined}
                  aria-describedby={missingJob ? "hp-job-error" : undefined}
                  onChange={event => { if (event.target.value.trim()) setMissingJob(false); }}
                />
              </div>
              <button type="submit" className="jh-btn jh-btn--secondary">
                Get the verdict
              </button>
              <div className="hp-feedback">
                {missingJob && <span id="hp-job-error" role="alert">Paste a job link or description first</span>}
              </div>
            </form>
          </details>
        </div>

        {/* Right / bottom column: example verdicts */}
        <div className="hp-board-col">
          <VerdictBoard />
        </div>
      </main>

      {/* ── Three steps ───────────────────────────────────── */}
      <section className="hp-steps" aria-label="How it works">
        <div className="hp-step">
          <span className="hp-step-num jh-meta">01</span>
          <h2 className="hp-step-title">Add your CV</h2>
          <p className="hp-step-body">
            PDF or Word, no account needed. Then two taps: your years in that
            job, and your right to work.
          </p>
        </div>

        <div className="hp-step">
          <span className="hp-step-num jh-meta">02</span>
          <h2 className="hp-step-title">See the jobs you can win</h2>
          <p className="hp-step-body">
            UK jobs, refreshed every night, each with its reason. A skip says
            why: seniority, clearance, sponsorship.
          </p>
        </div>

        <div className="hp-step">
          <span className="hp-step-num jh-meta">03</span>
          <h2 className="hp-step-title">Check, then press Apply</h2>
          <p className="hp-step-body">
            Read the CV and letter. Our Chrome extension fills the form.
            Nothing goes to an employer before you press.
          </p>
        </div>
      </section>

      {/* What it cannot do. Two outside votes, 28 Dec: say it here, before anyone signs up. */}
      <section className="hp-soon" aria-labelledby="hp-not-yet">
        <h2 id="hp-not-yet" className="hp-soon-title">Not yet</h2>
        <ul className="hp-soon-list">
          <li>Filling forms needs Chrome on a computer. You add our extension by hand, once.</li>
          <li>Workday and some other forms you fill yourself, with your answers beside the form.</li>
          <li>Most jobs in the list are software jobs.</li>
        </ul>
      </section>

      {/* ── Footer ────────────────────────────────────────── */}
      <footer className="hp-footer jh-note">
        <span className="hp-footer-brand">
          <LogoMark size={32} className="hp-mark" decorative />
          jobhuntz · made in London
        </span>
        <Link href="/check">Check any job</Link>
        <Link href="/graduate-jobs-licensed-sponsors">Jobs at licensed sponsors</Link>
        <Link href="/how-we-check">How we check</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
      </footer>
    </div>
  );
}
