import { useEffect, useState } from "react";
import { isJobLink } from "@/lib/startRouting";
import type { TailorView } from "./useTailor";

type Example = {title:string; company:string; description:string};
export function exampleText(job: Example) {
  return `${job.title}\n${job.company}\n\n${job.description}`;
}

function canTry(view: TailorView) {
  return view.workspaceReady && !view.cvLoading && !!view.masterCvText?.trim() && !view.contactBlock &&
    !view.result && !view.jobDescription.trim() && !view.importing && !view.loading && !view.gateLoading;
}

export function ExampleLink({view,example,choose}: {view:TailorView;example:Example|null;choose:(job:Example)=>void}) {
  if (!example || !canTry(view)) return null;
  return <p><button type="button" className="inlineLink" onClick={() => choose(example)}>
    No job in mind? Try a real one
  </button></p>;
}

export default function JobFields({ view, check }: { view: TailorView; check?: () => void }) {
  const { jobDescription, usage, masterCvText, cvLoading, contactBlock, error, gateError, importError } = view;
  const [pending, setPending] = useState(false);
  const [short, setShort] = useState(false);
  const [example,setExample] = useState<Example|null>(null);
  const eligible = canTry(view);
  useEffect(() => {
    if (!eligible || example) return;
    const controller = new AbortController();
    fetch("/api/agent/jobs?example=1",{signal:controller.signal,cache:"no-store"})
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (!controller.signal.aborted && data?.example?.description) setExample(data.example);
      }).catch(() => {});
    return () => controller.abort();
  }, [eligible,example]);

  function edit(text:string) {
    setShort(false);
    view.setError("");
    view.setGateError("");
    view.setImportError(null);
    view.changeJobDescription(text);
  }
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
        onChange={e => edit(e.target.value)} />
      <div className="tailor-row">
        <button type="button" className="tailor-primary" disabled={busy || !!profile} onClick={submit}>Make my CV</button>
        {left !== null && <small data-usage-free>{left} free CV{left === 1 ? "" : "s"} left</small>}
      </div>
      {!cvLoading && masterCvText?.trim() && !!view.masterCvUpdatedAt && Number.isFinite(view.masterCvUpdatedAt) &&
        <small>Using your CV saved on {new Date(view.masterCvUpdatedAt).toLocaleDateString("en-GB", {
          day:"numeric", month:"short", year:"numeric", timeZone:"Europe/London",
        })}</small>}
      <ExampleLink view={view} example={example} choose={job => {
        const description = exampleText(job);
        edit(description);
        view.setImportedJob({...job,description,location:"",applyUrl:"",source:"example"});
      }} />
      {example && jobDescription === exampleText(example) && <p role="status" style={{overflowWrap:"anywhere"}}>
        Example from {example.company}. Nothing is sent.
      </p>}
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
