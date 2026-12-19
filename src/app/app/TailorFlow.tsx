"use client";
import { Suspense } from "react";
import FormAnswers from "../FormAnswers";
import TailorGamePopup from "../TailorGamePopup";
import AppHeader from "@/components/ui/AppHeader";

import { useTailor, JobQueryPrefill } from "./useTailor";
import Checking from "./Checking";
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
import ResultChecks from "./ResultChecks";
import Visibility from "./Visibility";
import Research from "./Research";

export default function TailorFlow() {
  const view = useTailor();
  const flow = useScreens(view);
  const { workspaceReady, cvLoading, setupReadFailed, handleImport, result, resultsRef, onPreviewBlur, onPreviewClick, onPreviewInput, eligibility, gameRun, closeGame, confirmDialog } = view;
  return (
    <main className="page">
      <div className="container container--ruled">
        <Suspense fallback={null}>
          <JobQueryPrefill ready={workspaceReady && !cvLoading && !setupReadFailed} onJob={(url) => { void handleImport(url); }} />
        </Suspense>
        <AppHeader />
        <div hidden={flow.screen !== "job"}>
          <JobFields view={view} check={flow.check} />
        <details className="tailor-more">
          <summary>More</summary>
          <Setup view={view} />
          <RunOptions view={view} />
          <RunErrors view={view} />
          <Research view={view} />
        </details>
        </div>
        <div hidden={flow.screen !== "check"}>
          <Checking {...flow} />
          <details className="tailor-more">
            <summary>More</summary>
            <JobChecks view={view} />
          </details>
        </div>
        <Progress view={view} />
        {!cvLoading && result && (
          <section hidden={flow.screen !== "ready"} className="tailor-sheet ready" ref={resultsRef}>
            <h1>Your CV is ready</h1>
            {result.coverLetter && <p className="ready-status">CV and cover letter ready</p>}
            <RunWarnings view={view} />
            <Review view={view} />
            <div onBlur={onPreviewBlur} onClick={onPreviewClick} onInput={onPreviewInput}>
              <Document view={view} />
              <details className="tailor-more" key={view.tailorSessionId}>
                <summary>More for this job</summary>
                <LetterTools view={view} />
                <FormAnswers facts={eligibility} />
                <ResultContext view={view} />
                <Quality view={view} />
                <Pitch view={view} />
                <ProjectTools view={view} />
                <ResultChecks view={view} />
                <Visibility view={view} />
              </details>
            </div>
          </section>
        )}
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
