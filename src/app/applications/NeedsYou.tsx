import { useState } from "react";
import type { Need } from "@/lib/needsYou";

const reason = { REPLY: "Received", "FOLLOW UP": "Due", PREPARE: "Booked", DEADLINE: "Due" };

export default function NeedsYou({ items, onOpen }: { items: Need[]; onOpen: (item: Need) => void }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  return <section className="needs" aria-labelledby="needs-title">
    <h2 id="needs-title">Needs you · {items.length}</h2>
    {(all ? items : items.slice(0, 5)).map(item => {
      const date = new Date(item.date).toLocaleDateString("en-GB", {
        day: "2-digit", month: "2-digit", year: "2-digit",
        timeZone: item.date.length === 10 ? "UTC" : undefined,
      });
      return <article className="need" data-need={item.stamp} key={item.id}>
        <div><strong>{item.company}</strong><span>{item.role}</span></div>
        <b>{item.stamp}</b>
        <time dateTime={item.date}>{reason[item.stamp]} {date}</time>
        {item.prepHref ? <a href={item.prepHref} aria-label={`Prepare for ${item.company}`}>Open</a> :
          <button onClick={() => onOpen(item)} aria-label={`Open ${item.company} — ${item.role}`}>Open</button>}
      </article>;
    })}
    {items.length > 5 && <button className="inlineLink" aria-expanded={all} onClick={() => setAll(!all)}>
      {all ? "Show less" : `Show all ${items.length}`}
    </button>}
  </section>;
}
