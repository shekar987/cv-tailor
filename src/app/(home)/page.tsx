import Link from "next/link";
import Wordmark from "@/components/ui/Wordmark";
import HomeCta, { DeletedNotice } from "./HomeCta";
import TraceDemo from "./TraceDemo";

const SIGNUP = "/auth/login?mode=signup&next=%2Fapp%2Fnext";

export default function HomePage() {
  return (
    <div className="jh-home-wrap">
      <DeletedNotice />
      <header className="jh-home-bar">
        <Wordmark />
      </header>
      <main className="jh-home-main">
        <h1 className="jh-display jh-home-title">Matched to the job. Nothing made up.</h1>
        <p className="jh-home-lead">
          Paste a job. Jobhuntz tailors your CV and cover letter using only what&apos;s already in your CV, and shows you where each line came from.
        </p>
        <div className="jh-home-cta">
          <HomeCta href={SIGNUP} />
          <p className="jh-note">You&apos;ll add your CV next. It takes about a minute.</p>
        </div>
        <TraceDemo />
        <ol className="jh-steps" aria-label="What you do">
          <li>Paste a job.</li>
          <li>See what matches and what isn&apos;t in your CV yet.</li>
          <li>Download your CV and letter, then apply.</li>
        </ol>
        <p className="jh-home-price">
          Free to start. No card.{" "}
          <a className="jh-text-link" href="#pricing">What&apos;s free</a>
        </p>
        <p id="pricing" className="jh-home-pricing">
          Your first 3 tailored CVs are free. After that, connect a free AI account for 3 a day.
        </p>
      </main>
      <footer className="jh-home-footer">
        <nav aria-label="Footer">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/auth/login">Sign in</Link>
        </nav>
      </footer>
    </div>
  );
}
