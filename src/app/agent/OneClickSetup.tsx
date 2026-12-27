"use client";

import { useEffect, useState } from "react";
import type { RuleLine } from "@/lib/agent/oneClickSend";

type Rules = { lines: RuleLine[]; missing: string[]; check?: string[]; saved: { key: string; value: string }[] };
const nameOf = (key: string) => ({ "@heard": "How did you hear about us?", "@diversity": "Equality questions" })[key] ?? key[0].toUpperCase() + key.slice(1);

/** Read once what we tell employers, say it is true, then one click on Apply may send. */
export function OneClickSetup({ on, notices, onSave, onForget }: {
  on: boolean;
  notices: boolean;
  onSave: (change: { oneClick: boolean; notices?: boolean; read?: boolean }) => Promise<void>;
  onForget: (key: string) => Promise<void>;
}) {
  const [rules, setRules] = useState<Rules | null>(null);
  const [failed, setFailed] = useState(false);
  const [read, setRead] = useState(false);
  const [accept, setAccept] = useState(notices);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/agent/jobs?rules=1", { signal: controller.signal, cache: "no-store" })
      .then(async response => { if (!response.ok) throw Error(); setFailed(false); setRules(await response.json()); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [round]);
  async function save(change: Parameters<typeof onSave>[0]) {
    setBusy(true);
    try { await onSave(change); } finally { setBusy(false); setRead(false); }
  }
  return (
    <section data-one-click-setup>
      <h3>Apply in one click</h3>
      <p className="ad-note">{on
        ? "This is on. When you press Apply, we fill the form and send it without showing it to you first."
        : "This is off. We fill each form and you press Send. Switch it on to send with the first click."}</p>
      <p className="ad-note">We always stop and ask you when a form has a new question, a legal, health or background check question, a declaration, or a check that a person is there.</p>
      {on && <button type="button" className="ad-quiet" disabled={busy} onClick={() => void save({ oneClick: false })}>Switch off</button>}
      {failed && <p className="ad-note" role="alert">We could not load your answers. <button type="button" className="ad-quiet" onClick={() => setRound(n => n + 1)}>Try again</button></p>}
      {rules && <>
        <details open={!on}>
          <summary>What we tell employers</summary>
          <dl className="ad-all ad-rules">{rules.lines.map(line => (
            <div key={line.label}><dt>{line.label} <a href={line.fix}>{line.value ? "Change" : "Add"}</a></dt><dd>{line.value ?? "Not saved. We ask you when a form needs it."}</dd></div>
          ))}
          {rules.saved.map(item => (
            <div key={item.key}><dt>{nameOf(item.key)} <button type="button" className="ad-quiet" onClick={() => void onForget(item.key).then(() => setRound(n => n + 1))}>Ask me again</button></dt><dd>{item.value}</dd></div>
          ))}</dl>
        </details>
        {!on && (rules.missing.length
          ? <p className="ad-note" role="status">Add these first: {rules.missing.join(", ")}.</p>
          : <form onSubmit={event => { event.preventDefault(); void save({ oneClick: true, notices: accept, read }); }}>
              {rules.check?.map(line => <p key={line} className="ad-reason" data-rule-check>{line} <a href="/customize#eligibility">Change my start date</a></p>)}
              <label className="ad-rule"><input type="checkbox" checked={read} onChange={event => setRead(event.target.checked)} />
                <span>I have read these answers and they are true.</span></label>
              <label className="ad-rule"><input type="checkbox" checked={accept} onChange={event => setAccept(event.target.checked)} />
                <span>Accept an employer’s privacy notice for me when the form needs it. Without this, those forms wait for you.</span></label>
              <button type="submit" className="ad-main" disabled={!read || busy}>Switch on one-click apply</button>
            </form>)}
      </>}
    </section>
  );
}
