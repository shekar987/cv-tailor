import { addDays } from "./planTime.ts";
import { normalizeStatus } from "./tracker.ts";

type Confirmed = { id: string; status: string; role: string; notes: string | null; date_applied: string };

function family(title: string) {
  const families = [
    ["frontend", /front[- ]?end|react|web developer/i],
    ["backend", /back[- ]?end|server.side/i],
    ["full stack", /full[- ]?stack/i],
    ["data", /data|analytics|machine learning|\bAI\b/i],
    ["platform", /devops|cloud|platform|infrastructure|reliability/i],
    ["testing", /test|quality assurance|\bQA\b/i],
    ["mobile", /mobile|android|iOS/i],
    ["software", /software|developer|programmer/i],
  ] as const;
  return families.find(([, pattern]) => pattern.test(title))?.[0] ?? "other";
}

function rates(rows: Confirmed[]) {
  const statuses = rows.map(r => normalizeStatus(r.status));
  const sent = rows.length;
  // A recorded rejection is a response. Never infer an interview from a later stage.
  const replies = statuses.filter(s => s && ["screening","assessment","interview","rejected","offer","accepted"].includes(s)).length;
  const interviews = statuses.filter(s => s === "interview").length;
  const rejections = statuses.filter(s => s === "rejected").length;
  const rate = (n: number) => sent ? 10 * n / sent : 0;
  return { sent, replies, interviews, rejections,
    perTen: { replies: rate(replies), interviews: rate(interviews), rejections: rate(rejections) } };
}

export function autoApplyStats(confirmed: Confirmed[], today: string) {
  const start = addDays(today, -29);
  const rows = [...new Map(confirmed.map(row => [row.id, row])).values()]
    .filter(row => row.date_applied >= start && row.date_applied <= today);
  function split(key: (r: Confirmed) => string) {
    const groups = new Map<string, Confirmed[]>();
    for (const row of rows) {
      const label = key(row);
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label)!.push(row);
    }
    return Object.fromEntries([...groups].map(([label, group]) => [label, rates(group)]));
  }
  const detail = (row: Confirmed) => /^Auto-apply · (strong|stretch|skip|unknown) · ([a-z]+)$/m.exec(row.notes ?? "");
  return {
    total: rates(rows),
    byFit: split(row => detail(row)?.[1] ?? "unknown"),
    byBoard: split(row => detail(row)?.[2] ?? "unknown"),
    byFamily: split(row => family(row.role)),
  };
}

export function summary({ sent, replies }: { sent: number; replies: number }) {
  if (sent < 10) return "Not enough sent yet";
  return replies + (replies === 1 ? " reply" : " replies") + " from " + sent + " sent";
}

export function stretchHold(group?: { sent: number; replies: number }) {
  return !!group && group.sent >= 10 && group.replies === 0;
}
