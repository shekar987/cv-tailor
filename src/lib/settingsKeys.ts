// FT-6B: the Settings key screens and /api/keys exist for the admin account
// only. Everyone else never sees a key, and the route answers 404.
// Import-free apart from the admin list (tests/).

import { isAdminEmail } from "./admin.ts";

/** True only for an address on ADMIN_EMAILS. */
export function showSettingsKeys(email: string | null | undefined, raw?: string): boolean {
  return isAdminEmail(email, raw);
}

export const SETTINGS_TAGLINE_USER = "Your account and how much you have used.";

export const SETTINGS_TAGLINE_ADMIN =
  "Your account, how much you have used, and your own API key for after the 3 free tailored CVs.";

export function settingsTagline(showKeys: boolean): string {
  return showKeys ? SETTINGS_TAGLINE_ADMIN : SETTINGS_TAGLINE_USER;
}
