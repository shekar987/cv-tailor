// Jobs for a visitor who has no account yet (JH-118). The CV text comes in, is compared with
// the public job list and is gone when the answer is sent: it is not stored and not logged.
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { declaresMoreThan, readJsonBody, invalidBody } from "@/lib/routeAuth";
import type { RouteSupabase } from "@/lib/routeAuth";
import { checkBurstLimit } from "@/lib/apiRateLimit";
import { jobsForVisitor } from "@/lib/agent/visitorJobs";
import { registerNote } from "@/lib/sponsorRegister";
import { asVisitor } from "@/lib/visitor";

export const runtime = "nodejs";
export const maxDuration = 15;

// 20,000 characters of CV, at worst six bytes each once written as JSON.
const MAX_BODY = 125_000;
// A campus or an office shares one address. A reload does not ask again: the page keeps the answer.
const EACH = { limit: 20, windowSeconds: 600 };
// Everyone together, so that a crowd of scripts cannot use up what the site runs on.
const TOGETHER = { limit: 400, windowSeconds: 3600 };
const FAILED = "We could not load jobs. Please try again.";
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: NextRequest) {
  const from = req.headers.get("sec-fetch-site");
  if (from && from !== "same-origin") return reply({ error: FAILED }, 403);
  if (declaresMoreThan(req, MAX_BODY)) return reply({ error: "That CV is too long." }, 413);
  // Before anything is counted, or empty requests would close this for everybody.
  const visitor = asVisitor(await readJsonBody(req));
  if (!visitor) return invalidBody();

  // The address is hashed before it is counted, and the count is gone after ten minutes.
  const address = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "";
  const mine = await checkBurstLimit(createHash("sha256").update("try:" + address).digest("hex").slice(0, 32), "try", EACH);
  const all = mine.ok ? await checkBurstLimit("everyone", "try", TOGETHER) : mine;
  if (!all.ok) {
    const minutes = Math.max(1, Math.ceil(all.retryAfterSeconds / 60));
    return NextResponse.json({ error: `Many people are trying this right now. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"}, or make a free account and see your jobs at once.`, busy: true },
      { status: 429, headers: { "Retry-After": String(all.retryAfterSeconds), "Cache-Control": "no-store" } });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return reply({ error: FAILED }, 503);
  try {
    const server = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    return reply(await jobsForVisitor(server as unknown as RouteSupabase, visitor, registerNote));
  } catch (error) {
    console.error("Try without an account failed:", error instanceof Error ? error.name : "unknown");
    return reply({ error: FAILED }, 503);
  }
}
