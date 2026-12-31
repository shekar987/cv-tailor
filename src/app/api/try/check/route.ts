import type { NextRequest } from "next/server";
import { visitorCheck } from "@/lib/agent/visitorCheck";
import { asVisitor } from "@/lib/visitor";
import { readPublicJob } from "@/lib/readPublicJob";

export const runtime = "nodejs";
export const maxDuration = 30;

export function POST(req: NextRequest) {
  return readPublicJob(req, "try-check", asVisitor, visitorCheck);
}
