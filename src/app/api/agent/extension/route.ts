import { NextRequest, NextResponse } from "next/server";
import { flagsForJob } from "@/lib/applicationFlags";
import { readApplicationFlags } from "@/lib/readApplicationFlags";
import { signedIn, unauthorized, readJsonBody, invalidBody } from "@/lib/routeAuth";
import { normalizeProfile } from "@/lib/profile";
import { normalizeEligibility } from "@/lib/knockouts";
import { displayFileName, MAX_SENT_CV_TEXT, SENT_CV_BUCKET, SENT_DOC_COLUMN, sentCvPath, type SentDoc } from "@/lib/sentCv";
import { extractPdfText } from "@/lib/pdfTextCheck";
import { decisionsFor, type ReviewDecision } from "../../../../../extension/src/lib/formReview";
import { normal, remember } from "../../../../../extension/src/lib/questions";
import { safeDraft } from "@/lib/agent/draftCheck";
import { formPerson, namesEmployer, savedAnswers, savedAsks } from "@/lib/agent/askFirst";
import { createHash } from "node:crypto";
import type { ApplyStatus } from "../../../../../extension/src/lib/types";
import { boardOf, PROTOCOL, queueState } from "@/lib/agent/oneClick";
import { clickCounts, livePress, oneClickStops, OLD_CV, UNCHECKED_CV } from "@/lib/agent/oneClickSend";
import { companyNamesMatch } from "@/lib/companyMatch";

import { claimRetry, readControls } from "@/lib/agent/controls";
import { readStoppedRun } from "@/lib/agent/stoppedRun";

import { previousApplication, recentApplications } from "@/lib/agent/recentApplications";
import { CHANGED, HAND, undoSent } from "@/lib/agent/undoSent";
import { trackerDetail } from "@/lib/agent/outcomes";

const reply = NextResponse.json;
const conflict = (error: string) => reply({ error }, { status: 409 });

export async function POST(req: NextRequest) {
  const caller = await signedIn();
  if (!caller) return unauthorized();
  const { supabase: db, userId } = caller;
  const body = await readJsonBody(req);
  if (!body || typeof body.jobId !== "string") return invalidBody();
  const { jobId, action } = body;
  const { data: job } = await db
    .from("apply_jobs")
    .select("*")
    .eq("user_id", userId)
    .eq("id", jobId)
    .maybeSingle();
  if (action === "undo_sent") {
    try {
      return job && await undoSent(db,userId,job) ? reply({ok:true}) : conflict(CHANGED);
    } catch {
      return reply({error:"Could not put it back. Try again."},{status:503});
    }
  }
  if (!job || (!boardOf(job.job_url) && action !== "sent")) return conflict("Unsupported job.");
  if (["prepare", "claim", "active"].includes(String(action))) {
    const flags = flagsForJob(job, await readApplicationFlags(db, userId));
    if (flags?.referralPending) return conflict("Referral pending");
  }
  const events = () =>
    db
      .from("apply_events")
      .select("data")
      .eq("user_id", userId)
      .eq("job_id", jobId)
      .order("ts", { ascending: false });

  // A sleeping computer may reconnect with an old list. Never give it this form to fill.
  if (["claim","active","file","one_click"].includes(String(action)) || action === "prepare") {
    const manual = await events().eq("step", "one_click_off").eq("message", HAND)
      .limit(1).maybeSingle().throwOnError();
    const hand = manual.data?.data;
    // Ordinary hand-opened forms still allow the user's reviewed Send. Undo retires that review.
    if (hand?.byHand && (hand.undoVersion || action !== "prepare" || !body.send))
      return conflict("You opened this form by hand.");
  }

  if (job.company && ["prepare", "claim", "active"].includes(String(action))) {
    const prior = previousApplication(job, await recentApplications(db, userId, 90));
    if (prior) {
      const choice = await events().eq("step", "apply_anyway").limit(1).maybeSingle().throwOnError();
      if (choice.data?.data?.applicationId !== prior.applicationId)
        return conflict(`You applied to ${job.company} on ${prior.date}. Choose Apply anyway first.`);
    }
  }
  const { data: files } = await events().eq("step", "tailored_cv").limit(1).maybeSingle();
  const cv = files?.data;
  if (!cv?.cvPath || !cv.cvFileName) return conflict("Wait for a tailored CV.");
  // Made before 27 December 2026: the name, and no email, projects or education.
  if (cv.whole !== true && ["prepare", "claim"].includes(String(action))) return conflict(`${job.company || "This job"}: ${OLD_CV}`);
  // Whatever put the job back on the queue, a CV with open lines waits for the user's ticks.
  if (cv.flaggedLines?.length && ["prepare", "claim"].includes(String(action))) {
    const { data: last } = await db.from("apply_events").select("step").eq("user_id", userId).eq("job_id", jobId)
      .in("step", ["tailored_cv", "honesty_hold", "cv_accepted"]).order("ts", { ascending: false }).limit(1).maybeSingle().throwOnError();
    if (last?.step !== "cv_accepted") return conflict(`${job.company || "This job"}: ${UNCHECKED_CV}`);
  }
  const download = async (path: string) => {
    if (!path?.startsWith(userId + "/" + jobId + "/") || path.includes("..")) return null;
    return (await db.storage.from(SENT_CV_BUCKET).download(path)).data;
  };
  const savedDecisions = async (): Promise<ReviewDecision[]> => {
    const { data } = await events().eq("step", "form_review").limit(1).maybeSingle().throwOnError();
    return data?.data?.decisions ?? [];
  };
  const lastReport = async () =>
    (await events().eq("step", "extension").limit(1).maybeSingle().throwOnError()).data?.data as ApplyStatus | undefined;
  // Our feed holds UK jobs only.
  const isUkJob = async () => !!(await db.from("public_job_feed").select("url").eq("url", job.job_url).limit(1).maybeSingle()).data;
  /** The CV and letter that went out, on the tracker row, where interview prep reads them. The row stands without them. */
  let created: { application: string; version: string; originalNotes: string } | undefined;
  const keepFiles = async (applicationId: string) => {
    for (const [doc, path, name] of [["cv", cv.cvPath, cv.cvFileName], ["cover_letter", cv.letterPath, cv.letterFileName]] as [SentDoc, string, string][]) {
      const file = await download(path);
      if (!file) continue;
      const to = sentCvPath(userId, applicationId, name, "pdf", Date.now(), doc);
      if ((await db.storage.from(SENT_CV_BUCKET).upload(to, file, { contentType: "application/pdf" })).error) continue;
      const text = (await extractPdfText(await file.arrayBuffer()).catch(() => "")).slice(0, MAX_SENT_CV_TEXT);
      const fileUpdate = db.from("applications").update({ ...(doc === "cv" && {cv_reference:name}), [SENT_DOC_COLUMN[doc]]: { version: 1, path: to, fileName: displayFileName(name, "pdf", doc), size: file.size,
        kind: "pdf", uploadedAt: new Date().toISOString(), text } }).eq("user_id", userId).eq("id", applicationId);
      if (created) {
        const {data} = await fileUpdate.eq("updated_at",created.version).select("updated_at").maybeSingle();
        if (!data) { created = undefined; return; }
        created.version = data.updated_at;
      } else await fileUpdate;
    }
  };
  /** One tracker row for each job, including retried deliveries. */
  let trackedId = job.application_id;
  const track = async (proof: (string | undefined)[], when?: string | null) => {
    if (job.application_id) {
      // Proof can arrive before or after the undo changes the queue. Only touch this job’s own session.
      const id = job.application_id;
      const session = "extension-" + jobId;
      for (let attempt = 0; attempt < 2; attempt++) {
        const {data: row} = await db.from("applications").select("status,notes,updated_at")
          .eq("user_id",userId).eq("id",id).eq("tailor_session_id",session).maybeSingle().throwOnError();
        const saved = row?.status === "saved";
        if (!row || (!saved && (action === "sent" || row.status !== "applied"))) return true;
        const lines = (row.notes ?? "").split("\n");
        const extra = proof.filter(line => line && !lines.includes(line));
        if (!saved && !extra.length) return true;
        const {date_applied, followup_date} = trackerDetail("", "", when ? Date.parse(when) : Date.now());
        const {data} = await db.from("applications").update({
          notes: [...lines,...extra].filter(Boolean).join("\n"),
          ...(saved && {status:"applied",date_applied,followup_date}),
        }).eq("user_id",userId).eq("id",id).eq("tailor_session_id",session)
          .eq("status",row.status).eq("updated_at",row.updated_at).select("id").maybeSingle().throwOnError();
        if (!data) continue; // Undo may have moved it to saved while we read the notes.
        // Late proof belongs to the original documents. Only a fresh manual send can replace them.
        if (saved && action === "sent") await keepFiles(id).catch(() => {});
        return true;
      }
      return false;
    }
    // The tracker enforces a unique session per user.
    const key = "extension-" + jobId;
    const lookup = () =>
      db.from("applications").select("id").eq("user_id", userId).eq("tailor_session_id", key).maybeSingle();
    let id = (await lookup()).data?.id;
    if (!id) {
      const { data: fit } = await events().eq("step", "fit_gate").limit(1).maybeSingle().throwOnError();
      const { detail, ...dates } = trackerDetail(fit?.data?.verdict ?? "unknown", boardOf(job.job_url) ?? "by hand",
        when ? Date.parse(when) : job.status === "submitted" && job.heartbeat_at ? Date.parse(job.heartbeat_at) : Date.now());
      const inserted = await db
        .from("applications")
        .insert({
          status: "applied",
          ...dates,
          user_id: userId,
          tailor_session_id: key,
          company_name: job.company || new URL(job.job_url).hostname,
          role: job.role || "Application",
          cv_reference: cv.cvFileName,
          source: "tailored",
          notes: [detail, job.job_url, ...proof].filter(Boolean).join("\n"),
        })
        .select("id,updated_at")
        .single();
      id = inserted.data?.id || (await lookup()).data?.id;
      if (!id) return false;
      if (inserted.data?.id) {
        if (action === "sent") created = {application:id, version:inserted.data.updated_at, originalNotes:detail+"\n"+job.job_url};
        await keepFiles(id).catch(() => {});
      }
    }
    if (action === "sent") { trackedId = id; return true; }
    await db.from("apply_jobs").update({ application_id: id }).eq("user_id", userId).eq("id", jobId).throwOnError();
    return true;
  };
  /** Submit was pressed for another job here, even when no confirmation came back. */
  const sentToEmployer = async () => {
    if (!job.company) return false;
    // Whatever its status now: a cancelled or retried job may still have gone out.
    const { data: others } = await db.from("apply_jobs").select("id,company").eq("user_id", userId).neq("id", jobId)
      .order("created_at", { ascending: false }).limit(1000).throwOnError();
    const same = others.filter(row => row.company && companyNamesMatch(row.company, job.company)).map(row => row.id);
    if (!same.length) return false;
    const { data: approved } = await db.from("apply_events").select("id").eq("user_id", userId).eq("step", "send_approved")
      .in("job_id", same.slice(0, 100)).limit(1).throwOnError();
    return !!approved.length;
  };
  if (action === "one_click") {
    if (!(await readControls(db, userId)).oneClick) return conflict("Apply in one click is off.");
    if (!["queued", "needs_human", "dry_run_done"].includes(job.status)) return conflict("This job is not ready.");
    await db.from("apply_events").insert({ job_id: jobId, user_id: userId, step: "one_click", message: "You pressed Apply" }).throwOnError();
    return reply({ ok: true });
  }
  if (action === "by_hand") {
    // The user opens this form to send it by hand. A press on Apply at the computer must not send it as well.
    await db.from("apply_events").insert({ job_id: jobId, user_id: userId, step: "one_click_off", message: HAND, data: { byHand: true } }).throwOnError();
    return reply({ ok: true });
  }
  if (action === "sent") {
    // On a phone the user sends a job that is only ready. Nothing goes out from here: this keeps what they did.
    // Or Chrome stopped in the middle, and the user knows from their email that it arrived.
    const stopped = await readStoppedRun(db, userId, job);
    if (!stopped && !["queued", "needs_human", "dry_run_done"].includes(job.status)) return conflict("This job is not waiting for you.");
    const said = stopped === "sending" ? "You told us that this was sent" : "You sent this yourself";
    if (!(await track([said + "."], stopped === "sending" ? job.claimed_at : null))) return reply({ error: "Tracker unavailable." }, { status: 503 });
    // Preserve the email check without returning control to the device that went quiet.
    const previous = job.status;
    const stoppedClaim = stopped ? {stopped,claimed_at:job.claimed_at,heartbeat_at:job.heartbeat_at} : {};
    const {data: saved} = await db.from("apply_jobs").update({status:"submitted",application_id:trackedId,
      heartbeat_at:new Date().toISOString()}).eq("user_id",userId).eq("id",jobId).eq("status",job.status)
      .eq("updated_at",job.updated_at).select("updated_at").maybeSingle().throwOnError();
    if (!saved) return conflict(CHANGED);
    const receipt = created && {...created,previous,...stoppedClaim,jobVersion:saved.updated_at};
    await db.from("apply_events").insert({job_id:jobId,user_id:userId,step:"sent_by_user",message:said,data:receipt ?? {}}).throwOnError();
    return reply({ok:true,undo:!!receipt});
  }
  if (action === "answers") {
    // Before a form is opened, its questions are the ones read with the advert. After, the ones it showed us.
    const early = job.status === "queued";
    const last = early ? undefined : await lastReport();
    if (!early && (job.status !== "needs_human" || last?.status !== "needs_you" || !last.review?.asks)) return invalidBody();
    const asks = last?.review?.asks ??
      savedAsks((await events().eq("step", "ask_first").limit(1).maybeSingle().throwOnError()).data?.data?.asks);
    const answers = decisionsFor(asks, body.answers);
    if (!answers) return invalidBody();
    const changed = new Set(answers.map(a => normal(a.question)));
    const decisions = [...(await savedDecisions()).filter(d => !changed.has(normal(d.question))), ...answers];
    const uk = await isUkJob();
    // An answer that names an employer, this one or another on the list, is not true of the next one.
    const { data: rows } = await db.from("apply_jobs").select("company").eq("user_id", userId).limit(500);
    const companies = Array.isArray(rows) ? [job.company, ...rows.map(row => row.company)] : null;
    const kept = answers.flatMap(a => {
      const ask = asks.find(item => item.label === a.question);
      const answer = remember(a.question, a.value, ask?.long, uk, !!ask?.options);
      return answer && (answer.key.startsWith("@") || (companies && !namesEmployer(a.value, companies))) ? [answer] : [];
    });
    await db.from("apply_events").insert([
      { job_id: jobId, user_id: userId, step: "form_review", message: "Answers saved for this job", data: { decisions } },
      ...kept.map(data => ({ job_id: jobId, user_id: userId, step: "approved_answer", message: "Answer saved for next time", data })),
    ]).throwOnError();
    return reply({ ok: true });
  }
  if (action !== "prepare") {
    const token = req.headers.get("x-jh-device");
    if (!token) return unauthorized();
    const { data: device } = await db
      .from("agent_devices")
      .select("id,token_hash,created_at")
      .eq("id", body.deviceId)
      .eq("user_id", userId)
      .eq("revoked", false)
      .maybeSingle();
    if (
      !device ||
      createHash("sha256").update(token).digest("hex") !== device.token_hash ||
      Date.now() - Date.parse(device.created_at) > 86400000
    )
      return unauthorized();
    // A real confirmation can arrive after the user has recorded the send themselves.
    const lateProof = body.result as ApplyStatus;
    if (action === "report" && (job.status === "submitted" || job.claimed_by !== device.id) &&
        lateProof?.jobId === jobId && queueState(lateProof, job.job_url) === "submitted") {
      // Mark the queue first so a concurrent undo cannot reopen a confirmed job.
      if (!job.confirmation_url) {
        await db.from("apply_jobs").update({status:"submitted", confirmation_url:lateProof.proofUrl,
          heartbeat_at:new Date().toISOString()}).eq("id",jobId).eq("user_id",userId)
          .is("confirmation_url",null).throwOnError();
      }
      if (!(await track([lateProof.proofText, lateProof.proofUrl]))) return reply({error:"Tracker unavailable."},{status:503});
      return reply({ok:true});
    }
    const { data: previous } = await events().in("step", ["extension", "retry_checked", "send_approved"]).limit(1).maybeSingle().throwOnError();
    if (action === "claim") {
      if (body.v !== PROTOCOL) return conflict("Update the Jobhuntz extension, then try again.");
      if ((await readControls(db, userId)).blocked) return conflict("Paused or daily limit reached.");
      // Sending needs the user's own press on the review, which "prepare" records.
      const send = body.send === true;
      if (send && previous?.data?.approved !== true) return conflict("Review this application before sending it.");
      const resume = send || (body.resume === true && previous?.data?.status === "needs_you");
      if (
        job.status !== (send ? "dry_run_done" : resume ? "needs_human" : "queued") ||
        ["check_needed", "submitted"].includes(previous?.data?.status)
      )
        return conflict("This job has already started.");
      const since = new Date().toISOString().slice(0, 10) + "T00:00:00Z";
      const { count, error } = await db
        .from("apply_events")
        .select("id", { head: true, count: "exact" })
        .eq("user_id", userId)
        .eq("step", "extension_start")
        .gte("ts", since);
      if (error || (!resume && (count ?? 10) >= 10)) return conflict("Daily limit reached. Try again tomorrow.");
      const { data: claimed } = await db
        .from("apply_jobs")
        .update({
          status: "processing",
          claimed_by: device.id,
          claimed_at: new Date().toISOString(),
          heartbeat_at: null,
          attempts: job.attempts + 1,
          last_error: null,
        })
        .eq("id", jobId)
        .eq("user_id", userId)
        .eq("status", job.status)
        .select("id")
        .maybeSingle();
      if (!claimed) return conflict("Already claimed.");
      if (!resume)
        await db
          .from("apply_events")
          .insert({ job_id: jobId, user_id: userId, step: "extension_start", message: "Filling" })
          .throwOnError();
      return reply({ ok: true, url: job.job_url });
    }
    if (job.claimed_by !== device.id) {
      return conflict("This device no longer holds the job.");
    }
    if (action === "active") {
      const policy = await readControls(db, userId);
      return reply({ ok: job.status === "processing" && claimRetry(job, false) === "live" && policy.active });
    }
    if (action === "file" && job.status === "processing") {
      const file = await download(body.letter ? cv.letterPath : cv.cvPath);
      return file
        ? new NextResponse(file, { headers: { "Content-Type": file.type, "Cache-Control": "no-store" } })
        : conflict("File unavailable.");
    }
    const result = body.result as ApplyStatus;
    if (action !== "report" || result?.jobId !== jobId) return invalidBody();
    const status = queueState(result, job.job_url);
    if (!status) return invalidBody();
    if (job.status !== "processing" && !(job.status === status && (await lastReport())?.status === result.status))
      return conflict("Job closed.");
    if (JSON.stringify(result).length > 200000) return invalidBody();
    const drafted = result.review?.asks?.filter(ask => ask.draft) ?? [];
    if (drafted.length) {
      const [master, settings, saved] = await Promise.all([
        db.from("master_cvs").select("text").eq("user_id", userId).maybeSingle(),
        db.from("user_settings").select("claims").eq("user_id", userId).maybeSingle(),
        db.from("apply_events").select("data").eq("user_id", userId).eq("step", "approved_answer").limit(500),
      ]);
      const own = (saved.data ?? []).map((e) => e.data.value);
      for (const ask of drafted)
        if (settings.error || !safeDraft(ask.draft!, master.data?.text ?? "", own, settings.data?.claims)) delete ask.draft;
    }
    const proof = status === "submitted";
    const message = proof
      ? result.proofText
      : result.error ||
        result.questions?.join(" · ") ||
        (result.status === "check_needed" ? "We pressed Submit but saw no confirmation" : "Filled and ready to send");
    if (job.status === "processing") {
      // Apply has said that this run stopped, so the user may have sent the form elsewhere. Going on needs a new press.
      if (await readStoppedRun(db, userId, job))
        await db.from("apply_events").insert({ job_id: jobId, user_id: userId, step: "one_click_off", message: "Apply needs a new press" }).throwOnError();
      await db
        .from("apply_events")
        .insert({ job_id: jobId, user_id: userId, step: "extension", message, data: result })
        .throwOnError();
      const { data: updated } = await db.rpc("update_job_status", {
        p_device_token: token,
        p_job_id: jobId,
        p_status: status,
        p_error: result.error ?? null,
        p_data: proof ? { confirmation_url: result.proofUrl } : {},
      });
      if (!updated) return conflict("Could not save status.");
    }
    if (proof && !(await track([result.proofText, result.proofUrl]))) return reply({ error: "Tracker unavailable." }, { status: 503 });
    return reply({ ok: true });
  }
  const send = body.send === true;
  const reviewed = send ? await lastReport() : undefined;
  if (send ? job.status !== "dry_run_done" || reviewed?.status !== "filled_dry_run" : !["queued", "needs_human"].includes(job.status))
    return conflict("This job is not ready.");
  // The press counts for the review the user was looking at, not a newer one.
  if (send && JSON.stringify(body.review) !== JSON.stringify(reviewed?.review))
    return conflict("This application changed. Check it again, then send.");
  const oneClick = body.oneClick === true;
  if (oneClick) {
    // The page asks; only the server decides. Any stop here leaves the job at "Check and send".
    const policy = await readControls(db, userId);
    if (!policy.oneClick) return conflict("Apply in one click is off. Check this application, then press Send.");
    if (send) {
      const { data: presses } = await db.from("apply_events").select("step,ts").eq("user_id", userId).eq("job_id", jobId)
        .in("step", ["one_click", "one_click_off"]).order("ts", { ascending: false }).limit(5).throwOnError();
      if (!clickCounts(livePress(presses))) return conflict("Check this application, then press Send.");
      const [stop] = oneClickStops(reviewed?.review, policy);
      if (stop) return conflict(stop);
      if (await sentToEmployer()) return conflict(`You already sent an application to ${job.company}. Check this one, then press Send.`);
    }
  }
  const [profile, settings, master, saved, letter, decisions, uk] = await Promise.all([
    db.from("cv_profiles").select("data").eq("user_id", userId).maybeSingle(),
    db.from("user_settings").select("eligibility,claims").eq("user_id", userId).maybeSingle(),
    db.from("master_cvs").select("text").eq("user_id", userId).maybeSingle(),
    db
      .from("apply_events")
      .select("data")
      .eq("user_id", userId)
      .eq("step", "approved_answer")
      .order("ts", { ascending: false })
      .limit(500),
    download(cv.letterPath),
    savedDecisions(),
    isUkJob(),
  ]);
  const p = normalizeProfile(profile.data?.data);
  if (!p?.name || settings.error || saved.error || master.error)
    return conflict("Check your profile and saved answers.");
  const consents = reviewed?.review?.consents ?? [];
  if (send) {
    await db.from("apply_events").insert({ job_id: jobId, user_id: userId, step: "send_approved",
      message: (oneClick ? "Sent by your one click on Apply" : "You pressed Send") +
        (consents.length ? (oneClick ? ". Accepted for you: " : " and accepted: ") + consents.map(item => `${item.label}: ${item.value}`).join(" · ").slice(0, 400) : ""),
      data: { approved: true, consents } }).throwOnError();
  }
  const answers = savedAnswers(saved.data ?? []);
  return reply(
    {
      jobId,
      jobUrl: job.job_url,
      userId,
      profile: formPerson(p),
      answers,
      decisions,
      uk,
      ...(send ? { send, consents, approved: reviewed?.review?.filled ?? [] } : {}),
      facts: normalizeEligibility(settings.data?.eligibility),
      cvLines: (master.data?.text ?? "").split("\n").filter(Boolean),
      cvName: cv.cvFileName,
      letterName: letter ? cv.letterFileName : undefined,
      coverLetterText: letter ? await extractPdfText(await letter.arrayBuffer()).catch(() => "") : "",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
