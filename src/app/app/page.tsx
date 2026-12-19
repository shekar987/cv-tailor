"use client";
import { Suspense } from "react";
import FormAnswers from "../FormAnswers";
import TailorGamePopup from "../TailorGamePopup";
import AppHeader from "@/components/ui/AppHeader";
import Card from "@/components/ui/Card";
import { useTailor, JobQueryPrefill } from "./useTailor";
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
import ResultChecks from "./ResultChecks";
import Visibility from "./Visibility";
import Research from "./Research";

export default function Home() {
  const view = useTailor();
  const { workspaceReady, cvLoading, setupReadFailed, handleImport, result, resultsRef, onPreviewBlur, onPreviewClick, onPreviewInput, eligibility, gameRun, closeGame, confirmDialog } = view;
  return (
    <main className="page">
      <div className="container container--ruled">
        <Suspense fallback={null}>
          <JobQueryPrefill ready={workspaceReady && !cvLoading && !setupReadFailed} onJob={(url) => { void handleImport(url); }} />
        </Suspense>
        <AppHeader
          title="Tailor your CV"
          tagline="Paste a job description and get a CV written for that job. Everything in it comes from your main CV. Nothing is invented."
        />

        <Setup view={view} />
        {/* JD card — the job comes first; research is the optional step after it */}
        {!cvLoading && (
          <Card>
            <JobFields view={view} />
            <RunOptions view={view} />
            <JobChecks view={view} />
            <RunErrors view={view} />
          </Card>
        )}

        <Progress view={view} />
        {!cvLoading && result && (
          <section className="results riseIn" ref={resultsRef}>
            <div className="resultsMain">
            <ResultContext view={view} />
            <RunWarnings view={view} />
            <Quality view={view} />
            <Pitch view={view} />
            <Review view={view} />
            <div onBlur={onPreviewBlur} onClick={onPreviewClick} onInput={onPreviewInput}>
              <Document view={view} />
              {/* The answer bank for the application form (lib/answerBank), from the Eligibility answers. */}
              <FormAnswers facts={eligibility} />
              <ProjectTools view={view} />
              <LetterTools view={view} />
            </div>
            <ResultChecks view={view} />
            </div>
            <Visibility view={view} />
          </section>
        )}
        <Research view={view} />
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
    </main>
  );
}
