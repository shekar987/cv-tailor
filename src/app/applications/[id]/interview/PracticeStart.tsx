import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";

export default function PracticeStart({ startFree }: { startFree: () => void }) {
  return (
    <Card variant="ruled" className="interviewStart">
      <p className="cvHelp">Free practice. We check the shape of your answer (STAR), not whether it is right.</p>
      <p className="cvHelp">5 questions built from your job description and CV — no AI, no credits used.</p>
      <div className="actions">
        <Button onClick={startFree} data-free-practice-start>Start practice</Button>
      </div>
    </Card>
  );
}
