import { after } from "next/server";
import type { SignedIn } from "./routeAuth";
import { recordFirst, type FirstDates } from "./preferenceWrites";

export function firstCv({supabase,userId}: SignedIn, key: keyof FirstDates) {
  const when = new Date().toISOString();
  try {
    after(() => recordFirst(supabase,userId,key,when));
  } catch {
    // A request without a background task context still gets its result.
  }
}
