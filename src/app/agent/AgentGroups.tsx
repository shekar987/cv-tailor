import type { ReactNode } from "react";

const EMPTY = {
  check: "Nothing to check and send.",
  finish: "Nothing to finish yourself.",
  sent: "Nothing sent yet.",
} as const;

function Group({ id, title, empty, items }: { id: string; title: string; empty: string; items: ReactNode[] }) {
  return (
    <section className="ad-part ad-group" data-agent-group={id}>
      <h2>{title}</h2>
      {items.length ? items : <p className="ad-note">{empty}</p>}
    </section>
  );
}

export function AgentGroups({
  check, finish, sent,
}: {
  check: ReactNode[];
  finish: ReactNode[];
  sent: ReactNode[];
}) {
  return (
    <div className="ad-desk ad-groups" data-agent-groups>
      <Group id="check" title="Check and send" empty={EMPTY.check} items={check} />
      <Group id="finish" title="Finish yourself" empty={EMPTY.finish} items={finish} />
      <Group id="sent" title="Sent" empty={EMPTY.sent} items={sent} />
    </div>
  );
}
