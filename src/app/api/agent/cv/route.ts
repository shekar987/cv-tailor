// The CV and letter for one job on the Apply page: read them, or swap in your own PDF.
import { NextRequest, NextResponse } from "next/server";
import { declaresMoreThan, invalidBody, payloadTooLarge, signedIn, unauthorized } from "@/lib/routeAuth";
import { validPdf } from "@/lib/agent/oneClick";
import { extractLetterText, extractPdfText } from "@/lib/pdfTextCheck";
import { SENT_CV_BUCKET } from "@/lib/sentCv";
import { needsCheck } from "@/lib/agent/controls";

export const runtime = "nodejs";
const MOST = 5 * 1024 * 1024;
const refuse = (error: string, status = 409) => NextResponse.json({ error }, { status });

async function lastCv(db: NonNullable<Awaited<ReturnType<typeof signedIn>>>["supabase"], userId: string, jobId: string) {
  const { data } = await db.from("apply_events").select("data").eq("user_id", userId).eq("job_id", jobId).eq("step", "tailored_cv")
    .order("ts", { ascending: false }).limit(1).maybeSingle().throwOnError();
  return data?.data as { cvPath?: string; cvFileName?: string; letterPath?: string; letterFileName?: string; flaggedLines?: string[]; whole?: boolean } | undefined;
}

export async function GET(req: NextRequest) {
  const caller = await signedIn();
  if (!caller) return unauthorized();
  const { supabase, userId } = caller;
  const jobId = req.nextUrl.searchParams.get("job") ?? "";
  const letter = req.nextUrl.searchParams.get("doc") === "letter";
  const cv = jobId ? await lastCv(supabase, userId, jobId) : undefined;
  const path = letter ? cv?.letterPath : cv?.cvPath;
  if (!path?.startsWith(`${userId}/${jobId}/`) || path.includes("..")) return refuse("That file is not here.", 404);
  const { data: file } = await supabase.storage.from(SENT_CV_BUCKET).download(path);
  if (!file) return refuse("That file is not here.", 404);
  if (letter && req.nextUrl.searchParams.get("text")==="1") {
    const text = await extractLetterText(await file.arrayBuffer()).catch(() => "");
    return new NextResponse(text, { headers: { "Content-Type":"text/plain; charset=utf-8",
      "Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff" } });
  }
  const name = ((letter ? cv?.letterFileName : cv?.cvFileName) || "CV.pdf").replace(/[^A-Za-z0-9._ -]/g, "_");
  return new NextResponse(file, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name}"`,
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

export async function POST(req: NextRequest) {
  const caller = await signedIn();
  if (!caller) return unauthorized();
  if (declaresMoreThan(req, MOST + 100_000)) return payloadTooLarge();
  const { supabase, userId } = caller;
  const form = await req.formData().catch(() => null);
  const jobId = form?.get("job"), file = form?.get("file");
  if (typeof jobId !== "string" || !jobId || !(file instanceof File)) return invalidBody();
  if (file.size > MOST) return payloadTooLarge();
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!validPdf(bytes, "application/pdf")) return refuse("Choose a PDF file.", 400);
  // Employers' systems read the text. A scan or a picture would arrive empty.
  const text = await extractPdfText(bytes.slice().buffer).catch(() => "");
  if (text.replace(/\s+/g, "").length < 200) return refuse("We cannot read any text in that PDF, and an employer’s system could not either. Save it from Word as a PDF, not as a scan.", 400);

  const { data: job } = await supabase.from("apply_jobs").select("id,status,company,role").eq("user_id", userId).eq("id", jobId)
    .in("status", ["needs_review", "queued", "needs_human", "dry_run_done"]).maybeSingle().throwOnError();
  if (!job) return refuse("This job cannot get a new CV now.");
  if (job.status === "needs_human") {
    const { data: last } = await supabase.from("apply_events").select("step,data").eq("user_id", userId).eq("job_id", jobId)
      .in("step", ["extension", "submit_unconfirmed", "captcha_after_submit"]).order("ts", { ascending: false }).limit(1).maybeSingle().throwOnError();
    if (needsCheck(last?.step, last?.data?.status)) return refuse("This job cannot get a new CV now.");
  }
  const back = () => supabase.from("apply_jobs").update({ status: job.status }).eq("user_id", userId).eq("id", jobId).eq("status", "needs_review");
  // Off the queue first, so nothing can send the job while its file changes.
  const { data: held } = await supabase.from("apply_jobs").update({ status: "needs_review", last_error: null }).eq("user_id", userId).eq("id", jobId)
    .eq("status", job.status).select("id").maybeSingle().throwOnError();
  if (!held) return refuse("This job changed. Refresh the page.");
  const before = await lastCv(supabase, userId, jobId);
  const stem = file.name.replace(/\.pdf$/i, "").normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "CV";
  const name = `${stem}.pdf`;
  // Its own place each time: this bucket never lets a file be overwritten.
  const path = `${userId}/${jobId}/${Date.now()}-${name}`;
  const { error } = await supabase.storage.from(SENT_CV_BUCKET).upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (error) { await back(); return refuse("Could not save that file. Try again.", 503); }
  // The letter was written with the old CV. It stays only if nothing in that pair was waiting for a check.
  const letter = before?.whole === true && !before.flaggedLines?.length && before.letterPath
    ? { letterPath: before.letterPath, letterFileName: before.letterFileName } : {};
  await supabase.from("apply_events").insert([
    { user_id: userId, job_id: jobId, level: "info", step: "one_click_off", message: "Apply needs a new press", data: {} },
    { user_id: userId, job_id: jobId, level: "info", step: "tailored_cv", message: "Your own CV attached",
      data: { source: "own", cvFileName: name, cvPath: path, ...letter, company: job.company, role: job.role, flaggedLines: [], whole: true } },
  ]).throwOnError();
  const { data: updated } = await supabase.from("apply_jobs").update({ status: "queued" }).eq("user_id", userId).eq("id", jobId)
    .eq("status", "needs_review").select("id").maybeSingle().throwOnError();
  return updated ? NextResponse.json({ ok: true, name }) : refuse("This job changed. Refresh the page.");
}
