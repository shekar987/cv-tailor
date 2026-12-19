import TailorProgressCard from "./CalmTailor";
import { type TailorView } from "./useTailor";

export default function Progress({ view }: { view: TailorView }) {
  const { loading, runResearchCompany, gameRun, elapsed, playGame } = view;
  return (<>
        {loading && (
          <TailorProgressCard
            researchCompany={runResearchCompany}
            startedAt={gameRun?.status === "running" ? gameRun.startedAt : Date.now()}
            elapsed={elapsed}
            onPlayGame={gameRun?.status === "running" ? playGame : undefined}
          />
        )}

  </>);
}
