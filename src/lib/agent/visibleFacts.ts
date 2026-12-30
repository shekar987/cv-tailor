import type { RouteSupabase } from "../routeAuth";

type Facts = { location:string };

// Only for rows without a verdict read. Keep advert text server side.
export async function visibleFacts(db:RouteSupabase,urls:string[]) {
  const facts=new Map<string,Facts>();
  const unique=[...new Set(urls.filter(Boolean))];
  if(!unique.length) return facts;
  for(let i=0;i<unique.length;i+=30) {
    const {data}=await db.from("public_job_feed").select("url,location")
      .in("url",unique.slice(i,i+30)).throwOnError();
    for(const job of data) {
      facts.set(job.url,{location:job.location});
    }
  }
  return facts;
}
