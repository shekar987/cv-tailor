import Link from "next/link";
import { useState } from "react";
import Button from "@/components/ui/Button";
import type { interviewAgenda } from "@/lib/interviewAgenda";

type Booking = ReturnType<typeof interviewAgenda>["next"][number];
const steps = [
  "Read the invitation email first.",
  "Check how long it takes and leave an hour spare.",
  "Try the provider's free practice.",
];

function testLink(value?: string | null) {
  const text = value?.trim();
  if (!text || !/^https:\/\/[^/\s]/i.test(text) || /[\s\\<>"]/.test(text)) return;
  try {
    const url = new URL(text);
    if (!url.username && !url.password) return url.href;
  } catch { /* A venue or a malformed address is not a link. */ }
}

function TestSteps({ item }: { item: Booking }) {
  const key = "jh.test.steps." + item.id;
  const link = testLink(item.location);
  const [ticks, setTicks] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "[]");
      return steps.map((_, i) => saved?.[i] === true);
    } catch { return steps.map(() => false); }
  });

  function tick(index: number, checked: boolean) {
    const next = ticks.map((value, i) => i === index ? checked : value);
    setTicks(next);
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch { /* The ticks still work on this page. */ }
  }

  return <div className="testSteps">
    {steps.map((step, i) => <label key={step}>
      <input type="checkbox" checked={ticks[i]} onChange={e => tick(i, e.target.checked)} />
      {step}
    </label>)}
    {link && <div><a className="inlineLink" href={link} target="_blank" rel="noopener noreferrer">Open the test link</a>{" "}It may start the clock.</div>}
  </div>;
}

export function BookingAction({ item, later = false }: { item: Booking; later?: boolean }) {
  if (item.test) return later ? null : <TestSteps key={item.id} item={item} />;
  if (!item.application) return later ? null : <Button href="/applications">Choose a job to prepare</Button>;
  const href = `/applications/${item.application}/prep?from=interviews`;
  return later ? <Link href={href}>Prepare</Link> : <Button href={href}>Prepare</Button>;
}
