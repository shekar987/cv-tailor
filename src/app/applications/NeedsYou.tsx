import { useState, type ReactNode } from "react";
import type { Need } from "@/lib/needsYou";

const reason = { REPLY: "Received", "FOLLOW UP": "Due", PREPARE: "Booked", DEADLINE: "Due" };

export default function NeedsYou({ items, later, onOpen, children }: { later: Need[]; children?: ReactNode; items: Need[]; onOpen: (item: Need) => void }) {
  const [showLater, setShowLater] = useState(false);
  function renderItem(item: Need) {
    const test = item.test && !item.unread;
    const timed = item.date.length > 10 && item.urgent;
    const date = new Date(item.date).toLocaleString("en-GB", {
      weekday: item.urgent ? "short" : undefined, day: "numeric", month: "short",
      year: item.urgent ? undefined : "numeric",
      timeZone: item.date.length === 10 ? "UTC" : "Europe/London",
      ...(timed ? { hour: "2-digit", minute: "2-digit" } : {}),
    });
    return <article className="need" data-need={item.stamp} key={item.id}>
      <div><strong>{item.company}</strong><span>{item.role}</span></div>
      <b data-urgent={item.urgent}>{item.stamp === "REPLY" ? "Replied: your move" : item.again ? "WRITE AGAIN" : item.stamp}</b>
      {!(item.stamp === "REPLY" && item.date.length === 10) && <time dateTime={item.date}>{test && item.when ? item.when : <>{reason[item.stamp]} {date}{timed && " UK"}</>}</time>}
      {!test && item.prepHref ? <a href={item.prepHref} aria-label={`Prepare for ${item.company}`}>Open</a> :
        <button onClick={() => onOpen(item)} aria-label={`Open ${item.company} — ${item.role}`}>Open</button>}
    </article>;
  }
  return <section className="needs" aria-labelledby="needs-title">
    <h2 id="needs-title">Today · {items.length}</h2>
    {items.map(renderItem)}
    {later.length > 0 && <details className="olderNeeds" onToggle={event => setShowLater(event.currentTarget.open)}>
      <summary>Later ({later.length})</summary>
      {showLater && <>{children}{later.map(renderItem)}</>}
    </details>}
  </section>;
}
