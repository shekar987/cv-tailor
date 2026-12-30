import { winnable } from "../../lib/agent/jobGroups.ts";
import type { ApplyJob } from "@/lib/applyReturn";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import type { Feed } from "@/lib/agent/feedStore";

type Advert = Pick<Feed["apply"][number], "title" | "url" | "company" | "location" | "verdict" | "reason" | "repost"> & { posted_at?: string | null; first_seen_at?: string };
export type DailyJobs = { total?: number; apply: Advert[]; skipped: Advert[]; closest?: boolean; message?: string };

function advert(item: Advert, opened?: (job: ApplyJob) => void, closest = false) {
  const days = item.posted_at ? Math.floor((Date.now() - Date.parse(item.posted_at)) / 86400000) : 0;
  return <p key={item.url} style={{ overflowWrap: "anywhere" }}>
    {closest && item.title + " · "}
    <a aria-label={closest ? `Open ${item.title} at ${item.company}` : undefined}
      onClick={() => opened?.({ company: item.company, title: item.title, jobUrl: item.url })} href={item.url} target="_blank" rel="noopener noreferrer">{closest ? "Open" : item.title}</a>
    {" · "}{item.company} · {item.location}<br />
    {item.repost && <>{item.repost}<br /></>}
    <strong>{item.verdict}</strong> — {item.reason}
    {days > 30 && <><br />Posted {days} days ago. Still listed by the employer.</>}
  </p>;
}

export default function JobFeed({data, onOpen}: {
  data: DailyJobs; onOpen?: (job: ApplyJob) => void;
}) {
  const count = data.total ?? data.apply.filter(winnable).length;
  if (count || data.total === 0 || data.apply.length) return <Card variant="ruled">
    <p>{count} {count === 1 ? "job" : "jobs"} you can win · <a className="inlineLink" href="/jobs">Choose jobs</a></p>
  </Card>;
  if (!data.message) return null;
  return <Card variant="ruled">
    <h2>Today’s jobs</h2>
      {data.closest ? <>
        <p>Nothing you can win today. The {data.skipped.length} closest:</p>
        {data.skipped.map(item => advert(item, onOpen, true))}
      </> : <p>{data.message}</p>}
      <Button type="button" onClick={() => document.getElementById("agent-urls")?.focus()}>Paste a job link</Button>
    {data.closest === undefined && data.skipped.length > 0 && <details>
      <summary style={{cursor:"pointer", paddingBlock:14}}>Why we skipped these jobs</summary>
      {data.skipped.map(item => advert(item, onOpen))}
    </details>}
  </Card>;
}
