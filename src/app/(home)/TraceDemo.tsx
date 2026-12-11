"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MOTION_MS } from "@/lib/design/tokens";
import {
  cvLineNumber,
  linkForRequirement,
  traceSample,
} from "@/lib/landing/traceSample";

const STEP_MS = MOTION_MS.linkDraw;

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Already on screen, or brought there by a scroll. A sliver is enough. */
function isInView(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  const view = window.innerHeight || document.documentElement.clientHeight;
  const visible = Math.min(rect.bottom, view) - Math.max(rect.top, 0);
  return visible >= 80;
}

function requirementState(index: number, shown: number, done: boolean, miss: boolean): string {
  if (shown <= index) return "idle";
  if (miss) return "miss";
  if (!done && shown === index + 1) return "current";
  return "linked";
}

export default function TraceDemo() {
  const rootRef = useRef<HTMLElement>(null);
  const timers = useRef<number[]>([]);
  const [shown, setShown] = useState(0);
  const [done, setDone] = useState(false);

  const stop = useCallback(() => {
    for (const id of timers.current) window.clearTimeout(id);
    timers.current = [];
  }, []);

  const play = useCallback(() => {
    if (prefersReducedMotion()) return;
    stop();
    setShown(0);
    setDone(false);
    const count = traceSample.requirements.length;
    for (let step = 1; step <= count; step += 1) {
      const at = step;
      timers.current.push(window.setTimeout(() => setShown(at), STEP_MS * (step - 1)));
    }
    timers.current.push(window.setTimeout(() => setDone(true), STEP_MS * count));
  }, [stop]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      if (!media.matches) return;
      stop();
      setShown(traceSample.requirements.length);
      setDone(true);
    };
    apply();
    media.addEventListener("change", apply);
    return () => {
      media.removeEventListener("change", apply);
      stop();
    };
  }, [stop]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || prefersReducedMotion()) return;
    let started = false;
    let observer: IntersectionObserver | null = null;
    const start = () => {
      if (started || prefersReducedMotion() || !isInView(root)) return;
      started = true;
      play();
      observer?.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
    const onScroll = () => start();
    observer = new IntersectionObserver(() => start(), { threshold: [0, 0.2, 0.5] });
    observer.observe(root);
    window.addEventListener("scroll", onScroll, { passive: true });
    start();
    return () => {
      observer?.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, [play]);

  const revealed = (index: number) => (shown > index ? "true" : "false");

  return (
    <section
      ref={rootRef}
      className="trace-demo"
      data-look="trace"
      aria-labelledby="trace-example-title"
    >
      <h2 id="trace-example-title" className="jh-home-example">Example</h2>
      <div className="trace-stage">
        <p className="trace-h trace-h-job">{traceSample.jobLabel}</p>
        <ol className="trace-reqs">
          {traceSample.requirements.map((requirement, index) => {
            const link = linkForRequirement(index);
            const miss = index === traceSample.miss;
            const state = requirementState(index, shown, done, miss);
            return (
              <li
                key={requirement}
                className="jh-trace-req trace-req"
                data-state={state}
                data-link={link ? String(cvLineNumber(link.cvLine)) : undefined}
                data-miss={miss ? "true" : undefined}
              >
                <span className="trace-req-text">{requirement}</span>
                {link && (
                  <span className="trace-tag" data-on={revealed(index)}>
                    ↓ line {cvLineNumber(link.cvLine)}
                  </span>
                )}
                {miss && (
                  <span className="jh-chip jh-chip--miss trace-chip" data-on={revealed(index)}>
                    Not in your CV yet
                  </span>
                )}
                {link && (
                  <span className="srOnly">Matches example CV line {cvLineNumber(link.cvLine)}.</span>
                )}
              </li>
            );
          })}
        </ol>
        <div className="trace-rails" aria-hidden="true">
          {traceSample.requirements.map((_, index) => {
            const link = linkForRequirement(index);
            const drawn = shown > index;
            return (
              <div className="trace-rail" key={index}>
                {link && (
                  <span className={drawn ? "jh-link-line is-drawn" : "jh-link-line"} />
                )}
              </div>
            );
          })}
        </div>
        <p className="trace-h trace-h-cv">{traceSample.cvLabel}</p>
        <ol className="trace-cvs">
          {traceSample.cvLines.map((line, index) => {
            const link = traceSample.links.find((item) => item.cvLine === index);
            const state = link ? requirementState(link.requirement, shown, done, false) : "idle";
            return (
              <li key={line} className="jh-trace-cv trace-cvline" data-state={state}>
                {line}
              </li>
            );
          })}
        </ol>
      </div>
      <p className="trace-ready" data-on={done ? "true" : "false"}>
        CV ready · Cover letter ready · Apply
      </p>
      <button
        type="button"
        className="jh-btn jh-btn--quiet trace-replay"
        data-on={done ? "true" : "false"}
        onClick={play}
      >
        Play again
      </button>
    </section>
  );
}
