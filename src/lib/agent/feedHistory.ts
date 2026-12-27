import type { RouteSupabase } from "../routeAuth";
import type { Board, Posting } from "./feed.ts";
import { sourcesEnabled } from "./extraBoards.ts";

type Place = Pick<Posting,"company"|"title"|"location">;
type Sight = Place & Pick<Posting,"posted_at"|"first_seen_at"> & {refreshed_at?:string};
type History = Place & {
  first_seen_at:string; last_seen_at:string; last_closed_at:string|null; times_posted:number;
};
const key = (job:Place) => JSON.stringify([job.company,job.title,job.location]);
const table = "public_job_history";

// Multiple posting IDs can describe one vacancy. Compare the latest published dates
// for the whole group, keeping the earliest known sighting when enabling history.
function group(rows: Sight[]) {
  const result = new Map<string,Sight>();
  for (const row of rows) {
    const old = result.get(key(row));
    if (!old) result.set(key(row), {...row});
    else {
      if (row.posted_at && (!old.posted_at || Date.parse(row.posted_at)>Date.parse(old.posted_at))) old.posted_at=row.posted_at;
      if (row.first_seen_at && (!old.first_seen_at || Date.parse(row.first_seen_at)<Date.parse(old.first_seen_at))) old.first_seen_at=row.first_seen_at;
    }
  }
  return result;
}

export function historyChanges(history:History[], previous:Sight[], current:Sight[], now:string) {
  const known = new Map(history.map(row=>[key(row),row]));
  const before = group(previous), after = group(current);
  const changes:History[] = [];
  for (const id of new Set([...before.keys(),...after.keys()])) {
    const old = before.get(id), active = after.get(id), record = known.get(id);
    const {company,title,location} = active ?? old!;
    const returned = record?.last_closed_at && Date.parse(record.last_closed_at)>=Date.parse(record.last_seen_at);
    const advanced = old?.posted_at && active?.posted_at && Date.parse(active.posted_at)>Date.parse(old.posted_at);
    changes.push({
      company,title,location,
      first_seen_at: record?.first_seen_at ?? old?.first_seen_at ?? now,
      last_seen_at: active ? now : record?.last_seen_at ?? old?.refreshed_at ?? now,
      last_closed_at: active ? record?.last_closed_at ?? null : now,
      times_posted: (record?.times_posted ?? 1) + (active && (returned || advanced) ? 1 : 0),
    });
  }
  return changes;
}

async function pages<T>(read:(start:number)=>PromiseLike<{data:T[]}>) {
  const rows:T[]=[];
  for (let start=0;;start+=500) {
    const {data}=await read(start);
    rows.push(...data);
    if (data.length<500) return rows;
  }
}

// The employer list has one board per company. Snapshot before replacing any dates.
export async function prepareHistory(db:RouteSupabase, board:Board, current:Sight[], now:string, signal:AbortSignal) {
  const [previous, history] = await Promise.all([
    pages<Sight>(i=>db.from("public_job_feed").select("company,title,location,posted_at,first_seen_at,refreshed_at")
      .eq("board",board.source).eq("slug",board.slug).order("external_id").range(i,i+499).abortSignal(signal).throwOnError()),
    pages<History>(i=>db.from(table).select("*").eq("company",board.company)
      .order("title").order("location").range(i,i+499).abortSignal(signal).throwOnError()),
  ]);
  const changes=historyChanges(history,previous,current,now);
  return async () => {
    for (let i=0;i<changes.length;i+=100) {
      await db.from(table).upsert(changes.slice(i,i+100),{onConflict:"company,title,location"})
        .abortSignal(signal).throwOnError();
    }
  };
}

export function repostLine(row:Pick<History,"times_posted"|"first_seen_at">) {
  if (row.times_posted<2) return;
  return "Posted before: first seen "+new Date(row.first_seen_at).toLocaleDateString("en-GB",{
    day:"numeric",month:"long",timeZone:"Europe/London",
  });
}

// Only annotate visible results, after all screening and ranking. The line is an
// extra: if the history cannot be read, the jobs still show without it.
export async function annotateReposts(db:RouteSupabase, rows:(Place & {repost?:string})[]) {
  if (!sourcesEnabled || !rows.length) return;
  const companies=[...new Set(rows.map(r=>r.company))];
  const labels=new Map<string,string|undefined>();
  try {
    for (let i=0;i<companies.length;i+=30) {
      const matches=await pages<History>(start=>db.from(table).select("*").in("company",companies.slice(i,i+30))
        .gt("times_posted",1).order("company").order("title").order("location").range(start,start+499).throwOnError());
      for (const row of matches) labels.set(key(row),repostLine(row));
    }
  } catch {
    console.warn("Job history unavailable");
    return;
  }
  for (const row of rows) {
    const label=labels.get(key(row));
    if (label) row.repost=label;
  }
}
