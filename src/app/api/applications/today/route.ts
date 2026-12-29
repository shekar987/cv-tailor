import { signedIn, unauthorized } from "@/lib/routeAuth";
import { readTodayRows } from "@/lib/todayRows";

export async function GET() {
  const caller = await signedIn();
  if (!caller) return unauthorized();
  const {supabase, userId} = caller;
  try {
    const applications = await readTodayRows(supabase, userId);
    let hasApplications = applications.length > 0;
    if (!hasApplications) {
      const {data,error} = await supabase.from("applications").select("id").eq("user_id",userId).limit(1);
      if (error) throw error;
      hasApplications = !!data?.length;
    }
    return Response.json({applications, hasApplications}, {headers:{"Cache-Control":"private, no-store"}});
  } catch {
    return Response.json({error:"Could not load your applications."}, {status:500});
  }
}
