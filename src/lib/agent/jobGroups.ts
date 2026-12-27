// The list a user sees first on Jobs, and the number above it. Today shows the same jobs.
type Row = { title: string; stamp: "Apply" | "Stretch" | null; older?: boolean };
export const internship = (row: Pick<Row, "title">) =>
  /\b(?:interns?|internships?|industrial placement|placement year)\b/i.test(row.title);
/** A job to win now: Apply, not an internship, not an advert over 60 days old. */
export const winnable = (row: Row) => row.stamp === "Apply" && !row.older && !internship(row);
