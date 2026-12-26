import Card from "@/components/ui/Card";
import Skeleton from "@/components/ui/Skeleton";
import { type TailorView } from "./useTailor";

export default function Setup({ view }: { view: TailorView }) {
  const { omittedCount, cvLoading, setupReadFailed } = view;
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
  </>);
}
