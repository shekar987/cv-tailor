// Jobs for someone without an account (JH-118): the same checks, in the same code, as the
// signed-in Jobs page, so the list does not change when they sign up.
import { placeOrder } from "../jobPlace.ts";
import type { RouteSupabase } from "../routeAuth";
import { EMPTY_ELIGIBILITY } from "../knockouts.ts";
import { withStartAnswers, yearsForChip } from "../startStep.ts";
import { rolesToSave } from "../targetRole.ts";
import type { Visitor } from "../visitor.ts";
import { winnable } from "./jobGroups.ts";
import { readJobs, type JobCard } from "./jobsBoard.ts";

export type VisitorJob = Pick<JobCard, "title" | "company" | "location" | "url" | "age" | "pay" | "skills" | "reason" | "sponsor">;
/** `win`: passes every check. `later`: passes, but is an internship or an old advert. `closest`: does not pass, with the reason. */
export type VisitorJobs = { total: number; kind: "win" | "later" | "closest"; jobs: VisitorJob[] };

const FEED = "public_job_feed";
const SHOWN = 3;

// Anyone can send any text here, and the server must not be kept busy by it: long runs of spaces
// become one, and a line longer than any CV has is read in parts. The words stay the same.
const LONG = 1000;
export const readable = (cv: string) => cv.replace(/[^\S\n]+/g, " ").replace(/ \n/g, "\n").replace(/\n{3,}/g, "\n\n").split("\n")
  .flatMap((line) => line.length <= LONG ? [line] : line.match(/[\s\S]{1,1000}(?= |$)|[\s\S]{1,1000}/g) ?? []).join("\n");

/** Their three answers, in the shape every check reads. */
export const visitorEligibility = (visitor: Visitor) =>
  withStartAnswers(EMPTY_ELIGIBILITY, { rightToWork: visitor.status, yearsExperience: yearsForChip(visitor.years) });

// Stands in for a database query about a person: any filters, then this one row or none.
function answer(row: object | null) {
  let one = false;
  const query: unknown = new Proxy(() => {}, {
    get: (_, name) => {
      if (name === "then") return (done: (result: object) => unknown) => Promise.resolve({ data: one ? row : row ? [row] : [], error: null, count: 0 }).then(done);
      return () => { if (name === "maybeSingle") one = true; return query; };
    },
  });
  return query;
}

/** Reads only the public job list. Every table about a person is answered from what this visitor
 *  just gave, so no user's row can be reached from here, whatever the code above it asks for. */
export function visitorDb(server: RouteSupabase, visitor: Visitor, order?: unknown): RouteSupabase {
  const given: Record<string, object> = {
    master_cvs: { text: readable(visitor.cv) },
    user_settings: {
      eligibility: visitorEligibility(visitor),
      variants: null,
      preferences: { jobOrder:placeOrder(order), targetRoles: rolesToSave(visitor.roles) },
    },
  };
  return {
    from: (table: string) => (table === FEED ? { select: (columns: string) => server.from(FEED).select(columns) } : answer(given[table] ?? null)),
  } as unknown as RouteSupabase;
}

export async function jobsForVisitor(server: RouteSupabase, visitor: Visitor, lookup: (company: string) => string | null, order?: unknown): Promise<VisitorJobs> {
  const { rows, total } = await readJobs(visitorDb(server, visitor, order), "visitor", new URLSearchParams(), lookup, SHOWN);
  const win = rows.filter(winnable);
  const later = rows.filter((row) => row.stamp === "Apply" && !winnable(row));
  const [kind, list] = win.length ? (["win", win] as const) : later.length ? (["later", later] as const)
    : (["closest", rows.filter((row) => row.stamp === "Stretch")] as const);
  return {
    total, kind,
    jobs: list.slice(0, SHOWN).map(({ title, company, location, url, age, pay, skills, reason, sponsor }) => ({ title, company, location, url, age, pay, skills, reason, sponsor })),
  };
}
