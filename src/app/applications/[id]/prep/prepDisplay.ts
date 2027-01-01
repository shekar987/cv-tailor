export function prepBack(from: string | string[] | undefined) {
  return from === "interviews"
    ? { href: "/interviews", label: "Back to interviews" }
    : { href: "/applications", label: "Back to applications" };
}

// undefined while loading, null if the read failed.
export function prepCost(usage: { unlimited: boolean } | null | undefined, again = false) {
  const showCost = usage !== undefined && !usage?.unlimited;
  if (again) return showCost
    ? "Making it again counts as 1 tailored CV and resets your ratings."
    : "Making it again resets your ratings.";
  return showCost
    ? "Counts as 1 tailored CV · saved with this application, so opening it again is free."
    : "Saved with this application, so opening it again is free.";
}
