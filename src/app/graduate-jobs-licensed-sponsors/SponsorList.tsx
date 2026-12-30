import { unstable_cache } from "next/cache";
import Link from "next/link";
import Wordmark from "@/components/ui/Wordmark";
import { formatDate } from "@/lib/formatDate";
import { publicJobs } from "@/lib/publicJobs";
import { registerDate } from "@/lib/sponsorRegister";
import JobList from "./JobList";
import { publicCounts } from "@/lib/publicJobRules";

const PATH = "/graduate-jobs-licensed-sponsors";
// Next keeps a page for the shortest time that anything on it asks for. An empty page asks for ten minutes, so a
// release that could not read the list does not stay empty for three hours.
const tryAgainSoon = unstable_cache(async () => true, ["public-jobs-empty"], { revalidate: 600 });

export async function listProps() {
  const { jobs, checked } = await publicJobs();
  if (!checked) await tryAgainSoon();
  return {jobs, checked};
}

export default function SponsorList({jobs,checked,kind}:Awaited<ReturnType<typeof listProps>> & {kind?:string}) {
  const { total, statement } = publicCounts(jobs);
  const register = registerDate();
  return (
    <div className="page sjPage">
      <div className="sj">
        <header className="tryHead">
          <Wordmark href="/" className="authWordmark authWordmarkLink" />
          <Link href="/auth/login?next=%2Ftoday">Sign in</Link>
        </header>
        <main id="content">
        <div className="sjTop">
          <h1>UK graduate and junior jobs at licensed sponsors</h1>
          {checked ? <p className="sjLine">
            <strong className="sjDay">{total}, checked <span><time dateTime={checked}>{formatDate(checked, { year: false })}</time>.</span></strong>{" "}
            {statement}
          </p> : <p className="sjLine"><strong>Today&apos;s list is not ready yet.</strong></p>}
          <div className="sjAct">
            <Link href="/try" className="jh-btn jh-btn--primary sjCta">See which jobs fit my CV</Link>
            {checked && <p>A licence does not promise a visa. Ask the employer.</p>}
          </div>
        </div>
        {checked && <JobList jobs={jobs} checked={checked} path={PATH} initialKind={kind} />}
        <footer className="sjFoot">
          <p>
            Contains public sector information licensed under the Open Government Licence v3.0.
            {register && ` Our copy of the sponsor register is from ${register}.`}
          </p>
          <nav aria-label="Site">
            <Link href="/">Home</Link>
            <Link href="/how-we-check">How we check</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
          </nav>
        </footer>
        </main>
      </div>
    </div>
  );
}
