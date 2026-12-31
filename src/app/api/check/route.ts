import type { NextRequest } from "next/server";
import { checkAdvert } from "@/lib/advertRules";
import { readPublicJob } from "@/lib/readPublicJob";

export const runtime = "nodejs";
export const maxDuration = 30;

export function POST(req: NextRequest) {
  return readPublicJob(req, "check", () => true, (_, advert) => checkAdvert(advert));
}
