// The private calendar link from Settings: /api/calendar/<64-hex-chars>.ics
//
// A calendar app asks for it with no session and no cookie, so the token in the address is the only key.
// The database keeps its SHA-256 and nothing else. The row rules let nobody in without a session, which is
// why every link answered 404 until 2 Jan 2027: this route now reads with the server's own key, finds the one
// owner of that token and reads the open events of that owner only. A wrong or replaced token: 404.
//
// UIDs are stable (<event-id>@jobhuntz.app), so a calendar updates an event and never doubles it.
import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { secretClient } from "@/lib/supabase/secret";
import { buildIcs, type IcsEvent } from "@/lib/ics";
import { eventToIcs } from "@/lib/eventToIcs";
import { checkBurstLimit } from "@/lib/apiRateLimit";
import { isMissingPlanSchema } from "@/lib/planSchema";

const TOKEN_RE = /^[0-9a-f]{64}$/i;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token: rawToken } = await params;
    // Strip the ".ics" suffix the URL carries.
    const token = rawToken.replace(/\.ics$/i, "");

    if (!TOKEN_RE.test(token)) {
      return new NextResponse("Not found", { status: 404 });
    }

    // Rate-limit by token to protect the DB lookup.
    const limited = await checkBurstLimit(`cal:${token.slice(0, 16)}`, "calendar-feed", { limit: 10, windowSeconds: 3600 });
    if (!limited.ok) return new NextResponse("Too many requests", { status: 429 });

    const tokenHash = hashToken(token);

    const supabase = secretClient();
    if (!supabase) {
      console.error("calendar feed: SUPABASE_SECRET_KEY is not set");
      return new NextResponse("Not available now", { status: 503 });
    }

    const { data: feedRow, error: feedError } = await supabase
      .from("calendar_feeds")
      .select("user_id")
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (isMissingPlanSchema(feedError)) {
      return new NextResponse("Not found", { status: 404 });
    }
    if (feedError) {
      // Not 404: a calendar app takes that for "this calendar is gone".
      console.error("calendar feed lookup error:", feedError.message);
      return new NextResponse("Not available now", { status: 503 });
    }
    if (!feedRow) {
      return new NextResponse("Not found", { status: 404 });
    }

    const userId = feedRow.user_id;

    const { data: events, error: eventsError } = await supabase
      .from("application_events")
      .select("*")
      .eq("user_id", userId)
      .in("status", ["scheduled", "to_book"])
      .order("starts_at", { ascending: true, nullsFirst: false });

    if (eventsError) {
      console.error("calendar feed events error:", eventsError.message);
      return new NextResponse("Not available now", { status: 503 });
    }

    const baseUrl = new URL(req.url).origin;
    // "To book" has no day yet, and a calendar has no place for that.
    const icsEvents: IcsEvent[] = (events ?? []).filter((ev) => ev.starts_at || ev.due_at)
      .map((ev) => eventToIcs(ev as unknown as Record<string, unknown>, baseUrl));

    const icsContent = buildIcs(icsEvents);

    return new NextResponse(icsContent, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'attachment; filename="jobhuntz.ics"',
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (err) {
    console.error("calendar GET threw:", err instanceof Error ? err.message : "unknown");
    return new NextResponse("Not available now", { status: 503 });
  }
}
