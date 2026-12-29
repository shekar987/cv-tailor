// What the public routes for a visitor share (JH-118, JH-150): only from our own pages, never
// kept in a cache, and a limit on tries by a scrambled address. Nothing here stores or logs.
import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { checkBurstLimit } from "./apiRateLimit.ts";

// A campus or an office shares one address. A reload does not ask again: the page keeps the answer.
const EACH = { limit: 20, windowSeconds: 600 };
// Everyone together, so that a crowd of scripts cannot use up what the site runs on.
const TOGETHER = { limit: 400, windowSeconds: 3600 };

export const reply = (body: object, status = 200, headers: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

export function fromElsewhere(req: NextRequest): boolean {
  const from = req.headers.get("sec-fetch-site");
  return !!from && from !== "same-origin";
}

/** Counts this try, or answers that there were too many. Each route has a `bucket` of its own.
 *  Call it only for a whole request, or empty ones would close the route for everybody. */
export async function tooMany(req: NextRequest, bucket: string, or: string): Promise<NextResponse | null> {
  // The address is hashed before it is counted, and the count is gone after ten minutes.
  const address = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "";
  const mine = await checkBurstLimit(createHash("sha256").update("try:" + address).digest("hex").slice(0, 32), bucket, EACH);
  const all = mine.ok ? await checkBurstLimit("everyone", bucket, TOGETHER) : mine;
  if (all.ok) return null;
  const minutes = Math.max(1, Math.ceil(all.retryAfterSeconds / 60));
  return reply({ error: `Many people are trying this right now. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"}, or ${or}.`, busy: true },
    429, { "Retry-After": String(all.retryAfterSeconds) });
}
