import Link from "next/link";
import Button from "@/components/ui/Button";
import StatusText from "@/components/ui/StatusText";
import { formatDate } from "@/lib/formatDate";

export default function SavedTools({ cvSavedAt, confirmReplace, setConfirmReplace, handleClearCv, handleEditCv }: {
  cvSavedAt: number | null;
  confirmReplace: boolean;
  setConfirmReplace: (value: boolean) => void;
  handleClearCv: () => void;
  handleEditCv: () => void;
}) {
  return <>
    <div className="cvSavedRow">
      <div>
        <div className="cvSavedLabel">✓ Main CV saved</div>
        {cvSavedAt && (
          <div className="cvSavedMeta">Last updated {formatDate(cvSavedAt)}</div>
        )}
      </div>
      <div className="cvSavedActions">
        {confirmReplace ? (
          <>
            <StatusText as="span">Delete your main CV and the details we read from it? Your project list is kept.</StatusText>
            <Button variant="ghost" className="keyRemove" onClick={handleClearCv}>
              Yes, replace
            </Button>
            <Button variant="ghost" onClick={() => setConfirmReplace(false)}>Keep it</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={handleEditCv}>Edit</Button>
            <Button variant="ghost" onClick={() => setConfirmReplace(true)}>Replace</Button>
          </>
        )}
      </div>
    </div>
    <p className="cvSavedMeta profileFactsLink">
      <Link href="/profile" className="inlineLink" data-profile-facts-link>Your profile facts →</Link>{" "}
      the numbers and skills behind every tailored CV, each traced to a line of this CV.
    </p>
  </>;
}
