"use client";
import { letterIsComplete } from "@/lib/letterReady";
import { Suspense } from "react";
import FormAnswers from "../FormAnswers";
import TailorGamePopup from "../TailorGamePopup";
import AppHeader from "@/components/ui/AppHeader";

import { useTailor, JobQueryPrefill } from "./useTailor";
import Checking, { EvidenceCard } from "./Checking";
import { useScreens } from "./useScreens";
import Setup from "./Setup";
import JobFields from "./JobFields";
import RunOptions from "./RunOptions";
import JobChecks from "./JobChecks";
import RunErrors from "./RunErrors";
import Progress from "./Progress";
import ResultContext from "./ResultContext";
import RunWarnings from "./RunWarnings";
import Quality from "./Quality";
import Pitch from "./Pitch";
import Review from "./Review";
import Document from "./Document";
import ProjectTools from "./ProjectTools";
import LetterTools from "./LetterTools";
import CopyForReview from "./CopyForReview";
import ResultChecks from "./ResultChecks";
import Visibility from "./Visibility";
import Research from "./Research";

export default function TailorFlow() {
  const view = useTailor();
  const flow = useScreens(view);
  const { workspaceReady, cvLoading, setupReadFailed, handleImport, result, resultsRef, onPreviewBlur, onPreviewClick, onPreviewInput, eligibility, gameRun, closeGame, confirmDialog } = view;
  const receipt = view.resultJd?.trim() === view.jobDescription.trim() ? flow.receipt : null;
  const read = result?.gatesSummary?.read;
  const stamp = receipt?.stamp ?? (read === "skip" ? "Skip" : read === "long_shot" ? "Stretch" : read === "apply" ? "Apply" : null);
  return (
    <div className="page">
      <div className="container container--ruled">
        <Suspense fallback={null}>
          <JobQueryPrefill ready={workspaceReady && !cvLoading && !setupReadFailed} onJob={(url) => { void handleImport(url); }} />
        </Suspense>
        <AppHeader />
        <main id="content">
        {/* Outside the three screens: a status that appears together with its screen is not always read. */}
        <p className="srOnly" role="status">{flow.screen === "ready" && result ? (view.facts?.held ? "Check this CV first" : "Your CV is ready") : ""}</p>
        <div hidden={flow.screen !== "job"}>
          <JobFields view={view} check={flow.check} />
        <details className="tailor-more" data-job-options>
          <summary>More</summary>
          {result && <button className="inlineLink" onClick={() => flow.go("ready")}>View my CV</button>}
          <Setup view={view} />
          <RunOptions view={view} />
          <RunErrors view={view} />
          {view.gateError && <JobChecks view={{ ...view, gaps: [] }} />}
          <Research view={view} />
        </details>
        </div>
        <div hidden={flow.screen !== "check"}>
          {flow.receipt && !flow.busy && view.gaps?.slice(0,1).map(name => (
            <section className="gateNote" key={name} aria-live="polite">
              <p>This advert asks for {name}. Have you used it?</p>
              <div className="stackChips">
                {([["Used at work","production"],["Used in a project","project"],["Studied it","familiar"],["Not yet",null]] as const)
                  .map(([label,level]) => <button key={label} type="button" className="claimChip"
                    disabled={view.savingGap} onClick={() => view.answerGap(name,level)}>{label}</button>)}
              </div>
            </section>
          ))}
          {flow.idle && !view.loading ? (
            <section className="tailor-sheet">
              <Checking {...flow} busy />
              <div className="tailor-row">
                {result && <button className="tailor-primary" onClick={() => flow.go("ready")}>View my CV</button>}
              </div>
            </section>
          ) : <Checking {...flow} />}
          <details className="tailor-more">
            <summary>More</summary>
            <Progress view={view} />
            <JobChecks view={{ ...view, gaps: [] }} />
          </details>
        </div>
        {!cvLoading && result && (
          <section hidden={flow.screen !== "ready"} className="tailor-sheet ready" ref={resultsRef}>
            <div className="tailor-row">
              <h1>{view.facts?.held ? "Check this CV first" : "Your CV is ready"}</h1>
              <button type="button" className="inlineLink" onClick={flow.choose}>New job</button>
            </div>
            <p className="ready-status">{view.facts?.held ? "Some lines do not match your main CV." : letterIsComplete(result.coverLetter) ? "CV and cover letter ready" : result.coverLetter?.trim() ? "The cover letter needs another go." : "No cover letter yet"}</p>
            <RunWarnings view={view} />
            <Review view={view} />
            <div onBlur={onPreviewBlur} onClick={onPreviewClick} onInput={onPreviewInput}>
              <Document view={view} />
              <EvidenceCard compact stamp={stamp} items={receipt?.items.length ? receipt.items : result.evidence?.items} />
              <details className="tailor-more" key={view.tailorSessionId}>
                <summary>More for this job</summary>
                <button className="inlineLink" onClick={() => flow.go("job")}>Edit the job</button>
                <LetterTools view={view} />
                <details><summary>Form answers</summary><FormAnswers facts={eligibility} /></details>
                <details>
                  <summary>Checks</summary>
                  <CopyForReview view={view} />
                  <Quality view={view} />
                  <ProjectTools view={view} />
                  <ResultChecks view={view} />
                  <Visibility view={view} />
                </details>
                <details>
                  <summary>What the job asks for</summary>
                  <ResultContext view={view} />
                  <p style={{whiteSpace:"pre-wrap"}}>{view.resultJd}</p>
                </details>
                <section aria-label="Company research">
                  <Research view={view} onChoose={() => flow.go("job")} />
                  <Pitch view={view} />
                </section>
              </details>
            </div>
          </section>
        )}
        </main>
      </div>
      {gameRun?.open && (
        <TailorGamePopup
          key={gameRun.id}
          game={gameRun.game}
          startedAt={gameRun.startedAt}
          status={gameRun.status}
          error={gameRun.error}
          onClose={() => closeGame(false)}
          onViewResult={() => closeGame(true)}
        />
      )}
      {confirmDialog}
    </div>
  );
}
