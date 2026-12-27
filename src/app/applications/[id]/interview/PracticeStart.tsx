import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { WORDS_ONLY_LINE } from "@/lib/freePractice";

export default function PracticeStart({ startFree }: { startFree: () => void }) {
  return (
    <Card variant="ruled" className="interviewStart">
      <p className="cvHelp">{WORDS_ONLY_LINE}</p>
      <p className="cvHelp">5 questions built from your job description and CV — no AI, no credits used.</p>
      <div className="actions">
        <Button onClick={startFree} data-free-practice-start>Start practice</Button>
      </div>
    </Card>
  );
}
