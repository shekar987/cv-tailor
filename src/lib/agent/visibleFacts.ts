import type { RouteSupabase } from "../routeAuth";
import { advertPay, skillLine } from "../jobPlace.ts";
import { feedEvidence } from "./feedEvidence.ts";

type Facts = { location:string; pay:string; skills:string };

// Only for rows without a verdict read. Keep advert text server side.
export async function visibleFacts(db:RouteSupabase,userId:string,urls:string[],cv?:string) {
  const facts=new Map<string,Facts>();
  const unique=[...new Set(urls.filter(Boolean))];
  if(!unique.length) return facts;
  const {data:master}=cv!==undefined ? {data:{text:cv}} : await db.from("master_cvs").select("text").eq("user_id",userId).maybeSingle().throwOnError();
  const evidence=feedEvidence(master?.text ?? "",[],true);
  for(let i=0;i<unique.length;i+=30) {
    const {data}=await db.from("public_job_feed").select("url,title,location,description")
      .in("url",unique.slice(i,i+30)).throwOnError();
    for(const job of data) {
      const text=job.title+"\n"+job.description;
      facts.set(job.url,{location:job.location,pay:advertPay(text),skills:skillLine(evidence.shared(text))});
    }
  }
  return facts;
}
