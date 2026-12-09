"use client";

// The calm tailor page (JH-16): company research stays folded until asked,
// tailoring shows this progress card instead of opening a game, and the
// checks that passed fold into one disclosure. Blocking notices stay outside.

import { Children, useEffect, useState, type ReactNode } from "react";
import Button from "@/components/ui/Button";
import { progressAt } from "@/lib/games/pick";

export const RESEARCH_LABEL = "Optional: research this company (uses 1 tailored CV)";

// Collapsed until the user opens it. Uncontrolled, so a typed URL and a
// result they just asked for stay open across the re-render.
export function ResearchDisclosure({ children }: { children: ReactNode }) {
  return (
    <details className="researchDisclosure" data-company-research>
      <summary>{RESEARCH_LABEL}</summary>
      <div className="researchDisclosure__body">{children}</div>
    </details>
  );
}

export const CHECKS_PASSED_LABEL = "Checks passed (details)";

// One collapsed block for the notices that do not hold a download. Renders
// nothing when every child is empty, so a clean run shows no extra row.
export function ChecksPassed({ children }: { children: ReactNode }) {
  const items = Children.toArray(children);
  if (items.length === 0) return null;
  return (
    <details className="checksPassed" data-checks-passed>
      <summary>{CHECKS_PASSED_LABEL}</summary>
      <div className="checksPassed__body">{items}</div>
    </details>
  );
}

export const PLAY_GAME_LABEL = "Play a mini-game while you wait";

export function tailorSteps(researchCompany: string | null): string[] {
  return [
    "Analysing the job description",
    researchCompany ? `Using your research for ${researchCompany}` : "Researching the company",
    "Tailoring summary, skills, experience, projects",
    "Writing your cover letter",
    "Scoring recruiter search visibility",
  ];
}

// Inline progress for the real run. This card never opens the game; the
// page does that only from the button below.
export default function TailorProgressCard({
  researchCompany,
  startedAt,
  elapsed,
  onPlayGame,
}: {
  researchCompany: string | null;
  startedAt: number;
  elapsed: number;
  onPlayGame?: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);
  const progress = progressAt(Math.max(0, now - startedAt));
  const percent = Math.round(progress * 100);
  return (
    <section className="loading tailorProgress" data-tailor-progress aria-busy="true" aria-live="polite">
      <div className="pulse" aria-hidden="true" />
      <div className="loadingBody">
        <div
          className="tailorProgress__bar"
          role="progressbar"
          aria-label="Tailoring progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span className="tailorProgress__barFill" style={{ transform: `scaleX(${progress})` }} />
        </div>
        <ul>
          {tailorSteps(researchCompany).map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ul>
        <p className="loadingMeta">{elapsed}s. This usually takes under a minute.</p>
        {onPlayGame && (
          <Button type="button" variant="secondary" onClick={onPlayGame} data-play-game>
            {PLAY_GAME_LABEL}
          </Button>
        )}
      </div>
    </section>
  );
}
