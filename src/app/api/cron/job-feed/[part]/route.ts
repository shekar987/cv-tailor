import { createClient } from "@supabase/supabase-js";
import { feedBoards, refreshFeed } from "@/lib/agent/feedStore";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(request: Request, { params }: { params: Promise<{ part: string }> }) {
  const secret = process.env.CRON_SECRET;
  if (!secret?.trim() || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response(null, { status: 401 });
  }
  const boards = feedBoards((await params).part);
  if (!boards.length) return new Response(null, { status: 404 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return new Response(null, { status: 503 });
  const server = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const result = await refreshFeed(server, boards);
  return Response.json(result, { status: result.failed.length ? 502 : 200, headers: { "Cache-Control": "no-store" } });
}
