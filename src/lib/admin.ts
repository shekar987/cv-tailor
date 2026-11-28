// Who may see caller names on tracker rows, and the "Agent: …" marks already
// stored in notes. ADMIN_EMAILS is a comma-separated list on the server
// (never NEXT_PUBLIC_: the browser must not receive it). Matching ignores case
// and surrounding space. An empty list means nobody, including a missing var.

/** The addresses in ADMIN_EMAILS, lower-cased, empties dropped. */
export function adminEmails(raw: string | undefined = process.env.ADMIN_EMAILS): string[] {
  return (raw ?? "")
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
}

/** True when this signed-in address is on the admin list. */
export function isAdminEmail(email: string | null | undefined, raw: string | undefined = process.env.ADMIN_EMAILS): boolean {
  const address = email?.trim().toLowerCase();
  if (!address) return false;
  return adminEmails(raw).includes(address);
}
