import { BOOKING_KINDS, type PanelEvent } from "@/lib/interviewsPanel";

export async function readBookings(): Promise<{ events: PanelEvent[]; partial: boolean }> {
  const response = await fetch("/api/events", { cache: "no-store" });
  if (!response.ok) throw new Error();
  const { events } = await response.json();
  if (!Array.isArray(events)) throw new Error();
  if (events.length < 1000) return { events, partial: false };

  // The mixed history feed can fill up with closed events. Read just the
  // signed-in user's open bookings under the same row-level policies.
  try {
    const { createClient } = await import("@/lib/supabase/client");
    const db = createClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user) throw new Error();
    const { data, error } = await db.from("application_events")
      .select("id,application_id,kind,title,status,starts_at,ends_at,due_at,date_only,created_at,location_or_link")
      .eq("user_id", user.id).in("status", ["scheduled", "to_book"])
      .in("kind", [...BOOKING_KINDS]).limit(1000);
    if (!error && data) return { events: data, partial: false };
  } catch { /* Keep known bookings visible if the second read fails. */ }
  return { events, partial: true };
}
