"use client";

import { useState } from "react";
import {
  SAMPLE_CARDS,
  isScanCard,
  type BoardCard,
  type VerdictCard,
} from "../../lib/landing/verdictSample.ts";

// Staggered animation delay so stamps thump in one after another.
function stampDelay(index: number): string {
  return `${index * 180}ms`;
}

function EvidencePanel({ card }: { card: VerdictCard }) {
  return (
    <div className="vb-because" role="region" aria-label="Why this verdict">
      {card.evidence && card.evidence.length > 0 && (
        <div className="vb-evidence">
          <span className="vb-evidence-label">From your CV (example)</span>
          {card.evidence.map((line, i) => (
            <code key={i} className="vb-evidence-line">
              {line}
            </code>
          ))}
        </div>
      )}
    </div>
  );
}

function CardItem({
  card,
  index,
}: {
  card: BoardCard;
  index: number;
}) {
  const [open, setOpen] = useState(false);

  if (isScanCard(card)) {
    return (
      <li className="vb-card vb-card--scanning jh-card" aria-label={`Reading ${card.title} at ${card.company}…`}>
        <span className="vb-scan-line" aria-hidden="true" />
        <div className="vb-card-body">
          <span className="vb-title">{card.title}</span>
          <span className="vb-company">{card.company}</span>
        </div>
        <span className="vb-scanning-label">Checking your CV…</span>
      </li>
    );
  }

  const isApply = card.verdict === "APPLY";
  const stampClass = isApply ? "jh-stamp jh-stamp--apply" : "jh-stamp jh-stamp--skip";
  const cardClass = isApply ? "vb-card vb-card--apply jh-card" : "vb-card vb-card--skip jh-card";

  return (
    <li className={cardClass}>
      <div className="vb-card-top">
        <div className="vb-card-body">
          <span className="vb-title">{card.title}</span>
          <span className="vb-company">
            {card.company}
            {card.location && (
              <span className="vb-location"> · {card.location}</span>
            )}
          </span>
          {card.tags.length > 0 && (
            <span className="vb-tags" aria-hidden="true">
              {card.tags.join(" · ")}
            </span>
          )}
        </div>
        {card.evidence?.length ? <button
          type="button"
          className={stampClass}
          style={{ animationDelay: stampDelay(index) }}
          aria-expanded={open}
          aria-label={`${card.verdict}: ${open ? "Hide" : "Show"} CV evidence for ${card.title}`}
          onClick={() => setOpen((v) => !v)}
        >
          {card.verdict}
        </button> : <span className={stampClass}>{card.verdict}</span>}
      </div>
      <p className="vb-reason">{card.reason}</p>
      {open && <EvidencePanel card={card} />}
    </li>
  );
}

export default function VerdictBoard() {
  return (
    <section className="vb" aria-label="Today's verdicts · example">
      <p className="vb-heading jh-meta">
        Today's verdicts{" "}
        <span className="vb-example-tag" aria-label="example data">
          example
        </span>
      </p>
      <ul className="vb-list" role="list">
        {SAMPLE_CARDS.map((card, i) => (
          <CardItem key={card.id} card={card} index={i} />
        ))}
      </ul>
    </section>
  );
}
