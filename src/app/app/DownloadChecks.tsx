import type { FactReport } from "@/lib/documentFacts";
import DraftLines from "../DraftLines";
import { advertAsks, readyLabel } from "@/lib/advertAsks";
import { useState, type ReactNode } from "react";

type Documents = { jd: string; cv: string; letter: string };

function Requests({ jd, cv, letter }: Documents) {
  const [notice, setNotice] = useState("");
  const asks = advertAsks(jd, cv, letter);
  if (!asks.length) return null;
  const ready = new Set(asks.filter(a => a.state === "ready").map(a => readyLabel(a.quote, cv, letter)));
  async function copy(quote: string) {
    try {
      await navigator.clipboard.writeText(quote);
      setNotice("Copied.");
    } catch {
      setNotice("Select the words and copy them yourself.");
    }
  }
  return <section className="advertAsks">
    <h2>The advert also asks for</h2>
    {asks.filter(a => a.state === "yours").map(({quote}) => <p key={quote}>
      “{quote}” <button type="button" className="inlineLink" aria-label={"Copy " + quote} onClick={() => void copy(quote)}>Copy</button>
    </p>)}
    {ready.size > 0 && <p>{[...ready].join(". ")}</p>}
    <span role="status">{notice}</span>
  </section>;
}

export default function DownloadChecks({ advert, groups, lines, letter, children, facts, confirmFact, remake }: {
  advert?: Documents;
  facts?: FactReport; confirmFact?: (key: string) => void;
  /** Shown while the CV is held: one way on that needs no editing. */
  remake?: ReactNode;
  groups: { items: string[] }[]; lines: string[]; letter: boolean; children?: ReactNode;
}) {
  const count = groups.reduce((sum, group) => sum + group.items.length, lines.length + Number(letter) + (facts?.issues.length ?? 0) + Number(!!facts?.notice));
  const requests = advert ? <Requests {...advert} /> : null;
  if (!count) return requests;
  return (
    <details className="decision" data-honesty-warning open>
      <summary>Check {count} {count === 1 ? "thing" : "things"} before you download</summary>
      {facts?.notice && <p>{facts.notice}</p>}
      {facts && <DraftLines fixHere issues={facts.issues} onConfirm={key => confirmFact?.(key)} />}
      {facts?.held && remake}
      {lines.length > 0 && <p><strong>Check unverified wording</strong></p>}
      {lines.map((line, index) => <p key={index}>{line}</p>)}
      {children}
      {requests}
    </details>
  );
}
