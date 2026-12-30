import { visibleFacts } from "@/lib/agent/visibleFacts";
import { NextRequest, NextResponse } from "next/server";
import { signedIn, unauthorized } from "@/lib/routeAuth";
import { readJobs, boardCapacity } from "@/lib/agent/jobsBoard";
import { registerNote } from "@/lib/sponsorRegister";

export async function GET(request: NextRequest) {
  const caller = await signedIn();
  if (!caller) return unauthorized();
  const {supabase, userId} = caller;
  const params = request.nextUrl.searchParams;
  try {
    const [page, capacity] = await Promise.all([
      readJobs(supabase, userId, params, registerNote),
      params.has("today") ? undefined : boardCapacity(supabase, userId),
    ]);
    if (params.get("tab")==="all") {
      const facts=await visibleFacts(supabase,userId,page.rows.map(row=>row.url)).catch(()=>null);
      for (const row of page.rows) Object.assign(row,facts?.get(row.url));
    }
    return NextResponse.json({...page, ...capacity}, {headers: {"Cache-Control":"private, no-store"}});
  } catch {
    return NextResponse.json({error:"We could not load jobs. Please try again."},{status:503});
  }
}
