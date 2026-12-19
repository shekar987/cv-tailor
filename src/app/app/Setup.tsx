import Card from "@/components/ui/Card";
import Skeleton from "@/components/ui/Skeleton";
import { type TailorView } from "./useTailor";

export default function Setup({ view }: { view: TailorView }) {
  const { omittedCount, cvLoading, setupReadFailed, showWelcome, result, setShowWelcome } = view;
  return (<>
        {omittedCount > 0 && (
          <p className="limitNotice" role="status">
            We left out {omittedCount} {omittedCount === 1 ? "thing" : "things"} you didn&apos;t check. Add {omittedCount === 1 ? "it" : "them"} any time on <a href="/customize">My CV</a>.
          </p>
        )}

        {/* Master CV status — uploading/editing/replacing it lives on /customize now */}
        {cvLoading && (
          <Card>
            <div className="label">Main CV</div>
            <Skeleton lines={2} label="Loading your CV" />
          </Card>
        )}

        {setupReadFailed && (
          <p className="limitNotice" role="status">
            We couldn&apos;t check your saved details. <button type="button" className="inlineLink" onClick={() => window.location.reload()}>Reload to try again</button>
          </p>
        )}

        {/* Welcome banner — shown on ?welcome=1 until dismissed or the user tailors their first CV */}
        {showWelcome && !result && !cvLoading && !setupReadFailed && (
          <div className="limitNotice" role="status" data-welcome-banner>
            <div className="limitNotice__title">Step 3 of 3: Tailor for a real job</div>
            <div className="limitNotice__body">
              Paste a job description below and tailor your CV for it. This is what Jobhuntz does — your CV, matched to a real role, with nothing invented.
            </div>
            <div className="actions">
              <button type="button" className="inlineLink" onClick={() => setShowWelcome(false)}>
                Dismiss
              </button>
            </div>
          </div>
        )}

  </>);
}
