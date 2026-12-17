import { NextRequest, NextResponse } from "next/server";
import { signedIn, unauthorized, readJsonBody, invalidBody } from "@/lib/routeAuth";
import { normalizeProfile } from "@/lib/profile";
import { normalizeEligibility } from "@/lib/knockouts";
import { SENT_CV_BUCKET } from "@/lib/sentCv";
import { extractPdfText } from "@/lib/pdfTextCheck";
import { boardOf } from "@/lib/agent/oneClick";

const reply = NextResponse.json;
const conflict = (error: string) => reply({ error }, {status:409});

export async function POST(req: NextRequest) {
  const caller = await signedIn();
  if (!caller) return unauthorized();
  const {supabase: db, userId} = caller;
  const body = await readJsonBody(req);
  if (!body || typeof body.jobId !== "string") return invalidBody();
  const { jobId, action } = body;
  const {data:job} = await db.from("apply_jobs").select("*").eq("user_id",userId).eq("id",jobId).maybeSingle();
  if (!job || !boardOf(job.job_url)) return conflict("Unsupported job.");
  const events = () => db.from("apply_events").select("data").eq("user_id",userId).eq("job_id",jobId).order("ts",{ascending:false});

  const {data:files} = await events().eq("step","tailored_cv").limit(1).maybeSingle();
  const cv = files?.data;
  if (!cv?.cvPath || !cv.cvFileName) return conflict("Wait for a tailored CV.");
  const download = async (path:string) => {
    if (!path?.startsWith(userId+"/"+jobId+"/") || path.includes("..")) return null;
    return (await db.storage.from(SENT_CV_BUCKET).download(path)).data;
  };
  if (action !== "prepare" || !["queued","needs_human"].includes(job.status)) return conflict("This job is not ready.");
  const [profile,settings,master,saved,letter] = await Promise.all([
    db.from("cv_profiles").select("data").eq("user_id",userId).maybeSingle(),
    db.from("user_settings").select("eligibility,claims").eq("user_id",userId).maybeSingle(),
    db.from("master_cvs").select("text").eq("user_id",userId).maybeSingle(),
    db.from("apply_events").select("data").eq("user_id",userId).eq("step","approved_answer").order("ts",{ascending:false}).limit(500),
    download(cv.letterPath)
  ]);
  const p = normalizeProfile(profile.data?.data);
  if(!p?.name || settings.error || saved.error || master.error) return conflict("Check your profile and saved answers.");
  const [firstName,...rest] = p.name.trim().split(/\s+/);
  const answers = Object.fromEntries((saved.data??[]).reverse().map(e=>[e.data.key,e.data.value]));
  return reply({
    jobId,jobUrl:job.job_url, userId,
    profile:{firstName,lastName:rest.join(" "),email:p.email,phone:p.phone,location:p.location,
      linkedin:p.linkedin,github:p.github,website:p.website},
    answers, facts: normalizeEligibility(settings.data?.eligibility),
    cvLines:(master.data?.text??"").split("\n").filter(Boolean),
    cvName:cv.cvFileName,letterName:letter ? cv.letterFileName : undefined,
    coverLetterText:letter ? await extractPdfText(await letter.arrayBuffer()).catch(()=>"") : "",
  }, {headers:{"Cache-Control":"no-store"}});
}
