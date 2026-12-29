import type { ReactNode } from "react";

const TITLES = { check: "Check and send", finish: "Finish yourself", sent: "Sent" } as const;
type Id = keyof typeof TITLES;

/** The lists of Apply, in this order. One with nothing in it takes no room; with nothing at all, one line says so. */
export function AgentGroups(lists: Record<Id, ReactNode[]>) {
  const full = (Object.keys(TITLES) as Id[]).filter(id => lists[id].length);
  return (
    <div className="ad-desk ad-groups" data-agent-groups>
      {(full.length ? full : ["check" as const]).map(id => (
        <section key={id} className="ad-part ad-group" data-agent-group={id}>
          <h2>{TITLES[id]}</h2>
          {full.length ? lists[id] : <p className="ad-note">Nothing here yet.</p>}
        </section>
      ))}
    </div>
  );
}
