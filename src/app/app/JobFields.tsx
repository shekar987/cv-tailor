import { useEffect, useState } from "react";
import { isJobLink } from "@/lib/startRouting";
import type { TailorView } from "./useTailor";

export default function JobFields({ view, check }: { view: TailorView; check?: () => void }) {
  const { jobDescription, usage, masterCvText, cvLoading, contactBlock, error, gateError, importError } = view;
  const [pending, setPending] = useState(false);
  const [short, setShort] = useState(false);
  const busy = pending || view.loading || view.gateLoading || view.importing || cvLoading;
  const left = usage && !usage.unlimited ? Math.max(0, Math.min(usage.claudeLimit - usage.claudeUsed, usage.dailyLimit - usage.dailyUsed)) : null;
  const profile = !cvLoading && (!masterCvText || contactBlock);
  const issue = profile ? view.setupReadFailed ? "Could not load your CV." : contactBlock || "Add your CV first." : short ? "Paste the full job advert." :
    importError?.message || (error && view.errorType === "user_limit" ? "You reached your limit." : error) ||
    (gateError && "We could not check this job.");

  // Wait for an imported posting to replace its URL before reading the job.
  useEffect(() => {
    if (!pending) return;
    setPending(false);
    check?.();
  }, [pending, check]);

  async function submit() {
    if (busy || profile) return;
    const value = jobDescription.trim();
    if (isJobLink(value)) {
      if (!(await view.handleImport(value))) return;
    } else if (!value || !/\s/.test(value)) {
      setShort(true);
      return;
    }
    setPending(true);
  }

  return (
    <section className="tailor-sheet">
      <h1><label htmlFor="jd">Which job?</label></h1>
      <textarea id="jd" rows={7} value={jobDescription} disabled={busy}
        placeholder="Paste a link or job description"
        onChange={e => {
          setShort(false);
          view.setError("");
          view.setGateError("");
          view.setImportError(null);
          view.changeJobDescription(e.target.value);
        }} />
      <div className="tailor-row">
        <button type="button" className="tailor-primary" disabled={busy || !!profile} onClick={submit}>Make my CV</button>
        {left !== null && <small data-usage-free>{left} free CV{left === 1 ? "" : "s"} left</small>}
      </div>
      {issue && <p role="alert">{issue} {profile ? (view.setupReadFailed ? <a href="/app">Reload</a> :
        masterCvText ? <a href="/customize">My CV</a> : <a href="/start?setup=1">Add CV</a>) :
        gateError || error ? <button className="inlineLink" onClick={() => {
          const options = document.querySelector<HTMLDetailsElement>("[data-job-options]");
          if (options) options.open = true;
        }}>Options</button> :
        <a href="#jd">Edit job</a>}</p>}
    </section>
  );
}
