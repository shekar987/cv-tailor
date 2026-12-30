// The list a user sees first on Jobs, and the number above it. Today shows the same jobs.
type Row = { title: string; stamp: "Apply" | "Stretch" | null; older?: boolean };
export const internship = (row: Pick<Row, "title">) =>
  /\b(?:interns?|internships?|industrial placement|placement year)\b/i.test(row.title);
type Advert = {title:string; posted_at?:string|null; first_seen_at?:string; verdict:"Apply"|"Skip"};
export function listingAge(row: Pick<Advert,"posted_at"|"first_seen_at">, now=Date.now()) {
  const days = Math.max(0, Math.floor((now-Date.parse(row.posted_at ?? row.first_seen_at ?? ""))/86400000));
  return {days, older:days>60};
}

/** A job to win now: Apply, not an internship, not an advert over 60 days old. */
export function winnable(row: Row | Advert) {
  const {stamp, older} = "stamp" in row ? row : {stamp:row.verdict, older:listingAge(row).older};
  return stamp === "Apply" && !older && !internship(row);
}
