// Jobs for a visitor who has no account yet (JH-118). The CV text comes in, is compared with
// the public job list and is gone when the answer is sent: it is not stored and not logged.
import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { declaresMoreThan, readJsonBody, invalidBody } from "@/lib/routeAuth";
import type { RouteSupabase } from "@/lib/routeAuth";
import { jobsForVisitor } from "@/lib/agent/visitorJobs";
import { registerNote } from "@/lib/sponsorRegister";
import { asVisitor } from "@/lib/visitor";
import { fromElsewhere, reply, tooMany } from "@/lib/visitorRoute";

export const runtime = "nodejs";
export const maxDuration = 15;

// 20,000 characters of CV, at worst six bytes each once written as JSON.
const MAX_BODY = 125_000;
const FAILED = "We could not load jobs. Please try again.";

export async function POST(req: NextRequest) {
  if (fromElsewhere(req)) return reply({ error: FAILED }, 403);
  if (declaresMoreThan(req, MAX_BODY)) return reply({ error: "That CV is too long." }, 413);
  const visitor = asVisitor(await readJsonBody(req));
  if (!visitor) return invalidBody();
  const busy = await tooMany(req, "try", "make a free account and see your jobs at once");
  if (busy) return busy;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return reply({ error: FAILED }, 503);
  try {
    const server = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    return reply(await jobsForVisitor(server as unknown as RouteSupabase, visitor, registerNote, req.nextUrl.searchParams.get("order")));
  } catch (error) {
    console.error("Try without an account failed:", error instanceof Error ? error.name : "unknown");
    return reply({ error: FAILED }, 503);
  }
}
