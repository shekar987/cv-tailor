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

const SIGNUP_URL = "/auth/login?mode=signup&next=%2Fstart%3Fsetup%3D1";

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
        <LandingNav signedIn={signedIn} signup={SIGNUP_URL} />
      </header>

      {/* ── Main two-column layout ────────────────────────── */}
      <main className="hp-main">
        {/* Left / top column: pitch + form */}
        <div className="hp-pitch">
          <p className="hp-eyebrow jh-meta">For job seekers in the UK</p>

          <h1 className="hp-h1">
            <span className="hp-h1-text">Applies only where you <span className="hp-ending">can <WinStamp /></span></span>
          </h1>

          <p className="hp-sub">
            Paste a job. We tell you if you can win it, and why. Then we tailor
            your CV from your own lines. You press send.
          </p>

          {/* Job-link form */}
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
                placeholder="Job link or description"
                autoComplete="off"
                aria-invalid={missingJob || undefined}
                aria-describedby={missingJob ? "hp-job-error" : undefined}
                onChange={event => { if (event.target.value.trim()) setMissingJob(false); }}
              />
            </div>
            <button type="submit" className="jh-btn jh-btn--primary">
              Get the verdict
            </button>
            <div className="hp-feedback">
              {missingJob && <span id="hp-job-error" role="alert">Paste a job link or description first</span>}
            </div>
          </form>

          <p className="hp-free-note jh-note">
            Free to start. No card. Every line comes from your own CV.
          </p>
        </div>

        {/* Right / bottom column: example verdicts */}
        <div className="hp-board-col">
          <VerdictBoard />
        </div>
      </main>

      {/* ── Stats strip ───────────────────────────────────── */}
      <section className="hp-strip" aria-label="Example numbers">
        <ul className="hp-strip-list" role="list">
          <li className="hp-strip-item">
            <span
              className="jh-count"
              style={{ "--jh-count-to": 20 } as React.CSSProperties}
              aria-label="20"
            />
            <span className="hp-strip-label">jobs in</span>
          </li>
          <li className="hp-strip-item">
            <span
              className="jh-count"
              style={{ "--jh-count-to": 6 } as React.CSSProperties}
              aria-label="6"
            />
            <span className="hp-strip-label">you can win</span>
          </li>
          <li className="hp-strip-item">
            <span
              className="jh-count"
              style={{ "--jh-count-to": 6 } as React.CSSProperties}
              aria-label="6"
            />
            <span className="hp-strip-label">CVs from your own lines</span>
          </li>
          <li className="hp-strip-item">
            <span
              className="jh-count"
              style={{ "--jh-count-to": 1 } as React.CSSProperties}
              aria-label="1"
            />
            <span className="hp-strip-label">press to send each</span>
          </li>
        </ul>
        <p className="hp-strip-note jh-note">Example numbers, not results.</p>
      </section>

      {/* ── Three steps ───────────────────────────────────── */}
      <section className="hp-steps" aria-label="How it works">
        <div className="hp-step">
          <span className="hp-step-num jh-meta">01</span>
          <h2 className="hp-step-title">Paste a job</h2>
          <p className="hp-step-body">
            Paste a job description or link. We read it and check it against
            your CV.
          </p>
        </div>

        <div className="hp-step">
          <span className="hp-step-num jh-meta">02</span>
          <h2 className="hp-step-title">A verdict, with the reason</h2>
          <p className="hp-step-body">
            Apply or skip. Skips say why: seniority, clearance, sponsorship.
          </p>
        </div>

        <div className="hp-step">
          <span className="hp-step-num jh-meta">03</span>
          <h2 className="hp-step-title">Your CV, then you send</h2>
          <p className="hp-step-body">
            A CV per job, built only from your own lines. You press send.
          </p>
        </div>
      </section>

      <section className="hp-soon" aria-label="Coming soon">
        <h2 className="hp-soon-title">Coming soon</h2>
        <ul className="hp-soon-list">
          <li>
            Daily job feed
            <span className="hp-soon-tag">Coming soon</span>
          </li>
          <li>
            Chrome form filling
            <span className="hp-soon-tag">Coming soon</span>
          </li>
        </ul>
      </section>

      {/* ── Footer ────────────────────────────────────────── */}
      <footer className="hp-footer jh-note">
        <span className="hp-footer-brand">
          <LogoMark size={32} className="hp-mark" decorative />
          jobhuntz · made in London
        </span>
        <Link href="/how-we-check">How we check</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
      </footer>
    </div>
  );
}
