import { feedBoards, refreshFeed } from "@/lib/agent/feedStore";
import { secretClient } from "@/lib/supabase/secret";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(request: Request, { params }: { params: Promise<{ part: string }> }) {
  const secret = process.env.CRON_SECRET;
  if (!secret?.trim() || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response(null, { status: 401 });
  }
  const boards = feedBoards((await params).part);
  if (!boards.length) return new Response(null, { status: 404 });
  const server = secretClient();
  if (!server) return new Response(null, { status: 503 });
  const result = await refreshFeed(server, boards);
  return Response.json(result, { status: result.failed.length ? 502 : 200, headers: { "Cache-Control": "no-store" } });
}
