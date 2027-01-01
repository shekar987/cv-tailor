import { useLayoutEffect, useRef, useState } from "react";
import ApplicationLabels from "@/components/ApplicationLabels";
import { followupMessage } from "@/lib/followupMessage";
import type { Need } from "@/lib/needsYou";
import { localIsoDate } from "@/lib/applicationSnapshot";
import { DEFAULT_TIMEZONE, formatWhen, shortDay } from "@/lib/planTime";
import { saveReminder } from "./reminders";

function Task({item, onSaved}: {item: Need; onSaved: (message: string) => void}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const text = useRef<HTMLTextAreaElement>(null);
  const reminder = item.stamp === "FOLLOW UP";
  const prepare = item.stamp === "PREPARE" && !item.test;
  const finish = item.test && item.when?.startsWith("Finish ");
  const reason = reminder ? "Follow up by" : item.unread ? "Unread test invite from" :
    finish ? "Test," : item.test ? "Test" : prepare ? item.booking : item.stamp === "REPLY" ? "Reply received" : "Deadline";
  const date = item.when ? (finish ? item.when.replace(/^Finish/, "finish") : item.when) : item.date.length === 10 ? shortDay(item.date) :
    formatWhen(Date.parse(item.date), DEFAULT_TIMEZONE) + " UK";
  const label = item.company + ", " + item.role;

  async function save(sent: boolean) {
    setSaving(true);
    setNotice("");
    try {
      const next = await saveReminder(item, sent, localIsoDate(new Date()));
      onSaved(sent ? `Contact with ${item.company} recorded.` : `Moved ${item.company} to ${shortDay(next!)}.`);
    } catch {
      setSaving(false);
      setNotice("Could not save this change. Please try again.");
    }
  }

  async function copy() {
    if (!text.current) return;
    try {
      await navigator.clipboard.writeText(text.current.value);
      setNotice("Copied.");
    } catch {
      text.current.select();
      setNotice("Could not copy. Copy the selected text yourself.");
    }
  }

  return <li className="td-task">
    <div>
      <strong>{item.company}</strong> · {item.role}
      <ApplicationLabels flags={item.flags} />
      <p className="td-where">{reason} {!item.unknownDate && <time dateTime={item.date}>{date}</time>}</p>
    </div>
    {reminder ? <div className="td-task-buttons">
      <button type="button" className="td-quiet" disabled={saving} onClick={() => void save(false)}>
        Not now<span className="srOnly"> for {label}</span>
      </button>
      <button type="button" className="td-tailor" disabled={saving} aria-expanded={editing}
        onClick={() => setEditing(!editing)}>Write it<span className="srOnly"> for {label}</span></button>
    </div> : <a className="td-tailor" href={prepare && item.prepHref ? item.prepHref : "/applications?need=" + encodeURIComponent(item.id)}>
      {prepare ? "Prepare" : "Open"}<span className="srOnly"> {label}</span>
    </a>}
    {reminder && <div className="td-draft" hidden={!editing}>
      <label>Follow up with {item.company}
        <textarea ref={text} rows={8} defaultValue={followupMessage(item)} />
      </label>
      <p>Jobhuntz never sends this message.</p>
      <div className="td-task-buttons">
        <button type="button" className="td-tailor" onClick={copy}>Copy</button>
        <button type="button" className="td-quiet" disabled={saving} onClick={() => void save(true)}>I sent it</button>
      </div>
    </div>}
    <div role="status">{saving ? "Saving…" : notice}</div>
  </li>;
}

export default function TodayTasks({items, remove}: {items: Need[]; remove: (id:string) => void}) {
  const [status, setStatus] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const removed = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (removed.current === null) return;
    const next = list.current?.children[removed.current]?.querySelector<HTMLElement>(".td-tailor");
    (next ?? heading.current)?.focus();
    removed.current = null;
  }, [items]);
  return <>
    {(items.length > 0 || status) && <section className="td-tasks" aria-labelledby="td-tasks-title">
      <h2 ref={heading} tabIndex={-1} id="td-tasks-title">Today · {items.length}</h2>
      <ul ref={list} className="td-list">
        {items.map((item,index) => <Task key={item.id} item={item} onSaved={message => {
          removed.current = index;
          setStatus(message);
          remove(item.id);
        }} />)}
      </ul>
    </section>}
    <div role="status">{status}</div>
  </>;
}
