import type { ApplyJob } from "@/lib/applyReturn";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import type { Feed } from "@/lib/agent/feedStore";

type Advert = Pick<Feed["apply"][number], "title" | "url" | "company" | "location" | "verdict" | "reason"> & { posted_at?: string | null };
export type DailyJobs = { apply: Advert[]; skipped: Advert[]; closest?: boolean; message?: string };

function advert(item: Advert, opened?: (job: ApplyJob) => void, closest = false) {
  const days = item.posted_at ? Math.floor((Date.now() - Date.parse(item.posted_at)) / 86400000) : 0;
  return <p key={item.url} style={{ overflowWrap: "anywhere" }}>
    {closest && item.title + " · "}
    <a aria-label={closest ? `Open ${item.title} at ${item.company}` : undefined}
      onClick={() => opened?.({ company: item.company, title: item.title, jobUrl: item.url })} href={item.url} target="_blank" rel="noopener noreferrer">{closest ? "Open" : item.title}</a>
    {" · "}{item.company} · {item.location}<br />
    <strong>{item.verdict}</strong> — {item.reason}
    {days > 30 && <><br />Posted {days} days ago. Still listed by the employer.</>}
  </p>;
}

export default function JobFeed({data, preparing, disabled, onFill, onOpen}: {
  data: DailyJobs; preparing: boolean; disabled: boolean; onFill: () => void; onOpen?: (job: ApplyJob) => void;
}) {
  if (preparing) return <Card variant="ruled" role="status">Making a CV for each job…</Card>;
  if (!data.apply.length && !data.message) return null;
  return <Card variant="ruled">
    <h2>Today’s jobs</h2>
    {data.apply.length ? <>
      {data.apply.map(item => advert(item, onOpen))}
      <p className="cvHelp">Each gets its own CV and a filled form. Nothing is sent until you press Send.</p>
      <Button type="button" disabled={disabled} onClick={onFill}>Apply to {data.apply.length === 1 ? "this job" : `these ${data.apply.length}`}</Button>
    </> : <>
      {data.closest ? <>
        <p>Nothing you can win today. The {data.skipped.length} closest:</p>
        {data.skipped.map(item => advert(item, onOpen, true))}
      </> : <p>{data.message}</p>}
      <Button type="button" onClick={() => document.getElementById("agent-urls")?.focus()}>Paste a job link</Button>
    </>}
    {data.closest === undefined && data.skipped.length > 0 && <details>
      <summary style={{cursor:"pointer", paddingBlock:14}}>Why we skipped these jobs</summary>
      {data.skipped.map(item => advert(item, onOpen))}
    </details>}
  </Card>;
}
