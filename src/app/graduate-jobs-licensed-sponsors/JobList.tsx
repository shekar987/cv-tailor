"use client";

// The list under the title. It runs in the browser only for the tabs and for "Posted 3 days ago": every job is
// already in the page, so it reads the same without JavaScript, and a tab asks nobody for anything.
import { useSyncExternalStore, type MouseEvent } from "react";
import type { Kind, PublicJob, Says } from "../../lib/publicJobRules.ts";

type Tab = Kind | "all" | "internships";
const TABS: readonly (readonly [Tab, string])[] = [["all", "All"], ["software", "Software"], ["data", "Data"], ["business", "Business"], ["internships", "Internships"]];
const SAYS: Record<Says, string> = {
  yes: "The advert says it can sponsor",
  silent: "The advert does not say if it can sponsor",
  no: "The advert says no sponsorship",
};

/** What one tab shows. Adverts that say no wait in a closed list at the end, whatever kind of job they are. */
export function sections(jobs: PublicJob[], tab: Tab) {
  const shown = jobs.filter((job) => tab === "all" || (tab === "internships" ? job.placement : job.kind === tab));
  const part = (placement: boolean, says: Says) => ({ placement, says, jobs: shown.filter((job) => job.says === says && job.placement === placement) });
  return {
    groups: [part(false, "yes"), part(false, "silent"), part(true, "yes"), part(true, "silent")].filter((group) => group.jobs.length),
    refused: shown.filter((job) => job.says === "no"),
  };
}

/** One employer with twenty openings must not fill the page: after its third job, the rest wait behind one line. */
export function inTurn(jobs: PublicJob[]): { job: PublicJob; more: PublicJob[] }[] {
  return jobs.flatMap((job) => {
    const same = jobs.filter((other) => other.company === job.company), at = same.indexOf(job);
    if (same.length < 5 || at < 2) return [{ job, more: [] }];
    return at === 2 ? [{ job, more: same.slice(3) }] : [];
  });
}

// The page can be a day old when the first visitor of the morning opens it, so the browser counts the days again.
// The page itself counts them from the date in its title line.
const never = () => () => {};
const todayHere = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
function age(posted: string, today: string) {
  const days = Math.max(0, Math.round((Date.parse(today) - Date.parse(posted)) / 86_400_000));
  if (days > 60) return `Posted ${days} days ago, check that it is still open`;
  return days ? `Posted ${days} ${days === 1 ? "day" : "days"} ago` : "Posted today";
}

const CHOSEN = "jobs-tab";
function onTab(changed: () => void) {
  window.addEventListener("popstate", changed);
  window.addEventListener(CHOSEN, changed);
  return () => { window.removeEventListener("popstate", changed); window.removeEventListener(CHOSEN, changed); };
}
function tabHere(): Tab {
  const kind = new URLSearchParams(window.location.search).get("kind");
  return TABS.find(([id]) => id === kind)?.[0] ?? "all";
}
function choose(event: MouseEvent<HTMLAnchorElement>) {
  // Ctrl, a middle click or "open in a new tab" is the browser's business.
  if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  window.history.pushState(null, "", event.currentTarget.href);
  window.dispatchEvent(new Event(CHOSEN));
}

export default function JobList({ jobs, checked, path, initialKind }: { initialKind?:string; jobs: PublicJob[]; checked: string; path: string }) {
  const asked = useSyncExternalStore(onTab, tabHere, () => initialKind ?? "all");
  const today = useSyncExternalStore(never, todayHere, () => checked);
  const tabs = TABS.filter(([id]) => id === "all" || id === asked || jobs.some((job) => id==="internships" ? job.placement : job.kind === id));
  const tab = tabs.find(([id]) => id === asked)?.[0] ?? "all";
  const { groups, refused } = sections(jobs, tab);
  const count = groups.reduce((sum, group) => sum + group.jobs.length, 0);
  return (
    <div className="sjList">
      {(tabs.length > 2 || tabs.some(([id])=>id==="internships")) && <nav aria-label="Kind of job" className="sjTabs">
        {tabs.map(([id, label]) => <a key={id} href={id === "all" ? path : `${path}?kind=${id}`} aria-current={id === tab ? "page" : undefined} onClick={choose}>{label}</a>)}
      </nav>}
      <p className="srOnly" role="status">{count === 1 ? "1 job shown" : `${count} jobs shown`}</p>
      {tab === "internships" && !groups.length && !refused.length && <p>No internships on this list.</p>}
      {groups.map(({ placement, says, jobs: list }) => <section key={String(placement) + says} className="sjGroup">
        <h2><span className="sjBrief">{placement ? "Internships: " : ""}{says==="yes" ? "Sponsorship offered" : "Sponsorship unstated"}</span><span className="sjLong">{placement && <><strong>Internships and placements</strong><span className="srOnly">: </span></>}{SAYS[says]}</span></h2>
        <Rows jobs={list} today={today} />
      </section>)}
      {refused.length > 0 && <details className="sjGroup sjRefused">
        <summary>{refused.length} {groups.length > 0 && "more "}{refused.length === 1 ? "job" : "jobs"} not open to people who need a visa</summary>
        <Rows jobs={refused} today={today} />
      </details>}
    </div>
  );
}

function Rows({ jobs, today }: { jobs: PublicJob[]; today: string }) {
  return <ul className="sjRows">
    {inTurn(jobs).map(({ job, more }) => [
      <Row key={job.url} job={job} today={today} />,
      more.length > 0 && <li key={job.url + "+"} className="sjMore">
        <details>
          <summary>{more.length} more jobs at {job.company}</summary>
          <ul className="sjRows">{more.map((other) => <Row key={other.url} job={other} today={today} />)}</ul>
        </details>
      </li>,
    ])}
  </ul>;
}

function Row({ job, today }: { job: PublicJob; today: string }) {
  return <li className="sjRow">
    <p className="sjTitle">{job.title}</p>
    <p className="sjWhere"><strong>{job.company}</strong> · {job.place}</p>
    {job.posted && <p className="sjAge">{age(job.posted, today)}</p>}
    <a href={job.url} target="_blank" rel="noopener nofollow">See the job<span className="srOnly"> {job.title} at {job.company} (opens in a new tab)</span></a>
  </li>;
}
