import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import StatusText from "@/components/ui/StatusText";
import { FIT_LABELS } from "@/lib/visibilityVerdict";
import { type TailorView } from "./useTailor";

export default function Pitch({ view }: { view: TailorView }) {
  const { research, handleExtra, extrasLoading, pitchScript, talkingPoints, extrasError } = view;
  return (<>
            {/* High-fit extras — only when the research scored this company
                80+ AND a tailored result exists. Secondary buttons: amber on
                this view still belongs to Download. */}
            {research?.fitScore?.tier === "high" && research?.profile && (
              <Card>
                <div className="label">
                  High-fit extras for {research.profile.company_name || "this company"}
                </div>
                <p className="cvHelp">
                  Company research found a {FIT_LABELS.high.toLowerCase()} with your real CV, so it is worth doing more than the CV. Both are built only from your main CV and the research. Nothing is invented.
                </p>
                <div className="actions" style={{ marginTop: 0 }}>
                  <Button
                    variant="secondary"
                    onClick={() => handleExtra("pitch")}
                    disabled={extrasLoading !== ""}
                  >
                    {extrasLoading === "pitch" ? "Writing…" : pitchScript ? "Rewrite pitch script" : "60-second pitch script"}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => handleExtra("talking_points")}
                    disabled={extrasLoading !== ""}
                  >
                    {extrasLoading === "talking_points" ? "Preparing…" : talkingPoints ? "Redo talking points" : "Interview talking points"}
                  </Button>
                  {extrasError && <StatusText as="span" role="alert">{extrasError}</StatusText>}
                </div>
                {pitchScript && (
                  <div className="extraBlock">
                    <div className="gateLabel">Pitch script — 60-90 seconds, spoken</div>
                    <p className="extraText">{pitchScript}</p>
                  </div>
                )}
                {talkingPoints && (
                  <div className="extraBlock">
                    <div className="gateLabel">Interview talking points</div>
                    <p className="extraText">{talkingPoints}</p>
                    <p className="fitEvidence">Saved in the application&apos;s notes when you click Applied below.</p>
                  </div>
                )}
              </Card>
            )}

  </>);
}
