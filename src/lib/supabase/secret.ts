import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * The database with the server's own key, past the row rules. Only for a request where nobody is signed in:
 * the nightly job feed, the free try-out and a calendar app. Whoever calls it says which rows it may read.
 * Null when the key is not set.
 */
export function secretClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}
