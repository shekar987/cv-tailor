"use client";

import { useState } from "react";
import { estimatePages } from "@/lib/quality";
import {
  headersMatchNote,
  pageLimitNote,
  putBackInPreview,
  undoPutBackInPreview,
  whatChangedGroups,
  whatChangedLine,
  type LeftOutItem,
  type WhatChangedSource,
} from "@/lib/whatChanged";
import { type TailorView } from "./useTailor";

export default function WhatChanged({ view, defaultOpen = false }: { view: TailorView; defaultOpen?: boolean }) {
  const { result, previewRef, onePageTarget, displayProfile, editedSections, recheckLatest } = view;
  const src = sourceOf(result?.bulletChanges);
  const line = whatChangedLine(src);
  const groups = whatChangedGroups(src);
  // Said from the day the CV was made. Not beside a line that does not match today.
  const { facts } = view;
  const dates = facts && (facts.issues.length || facts.changed.length || facts.notice) ? null : headersMatchNote(src?.headers);
  const [open, setOpen] = useState(defaultOpen);
  const [restored, setRestored] = useState<string[]>([]);
  const [lost, setLost] = useState(false);
  const [limitNote, setLimitNote] = useState<string | null>(null);

  if (!result || !line || !groups) return null;

  function refreshLimit() {
    const sections = editedSections();
    const pages = estimatePages(
      { summary: sections.summary, skills: sections.skills, experience: sections.experience, projects: sections.projects },
      displayProfile,
      onePageTarget,
    );
    setLimitNote(pageLimitNote(pages, onePageTarget));
  }

  function putBack(item: LeftOutItem) {
    const root = previewRef.current?.getRoot();
    if (!root) return;
    const placed = putBackInPreview(root, item);
    setLost(!placed);
    if (!placed) return;
    setRestored((ids) => (ids.includes(item.id) ? ids : [...ids, item.id]));
    refreshLimit();
    void recheckLatest();
  }

  function undo(item: LeftOutItem) {
    const root = previewRef.current?.getRoot();
    if (!root) return;
    if (!undoPutBackInPreview(root, item)) return;
    setRestored((ids) => ids.filter((id) => id !== item.id));
    refreshLimit();
    void recheckLatest();
  }

  return (
    <div className="whatChanged" data-what-changed>
      {dates && <p className="whatChanged__dates" data-headers-match>{dates}</p>}
      <details
        className="whatChanged__box"
        open={open}
        onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
      >
        <summary className="whatChanged__line">{line}</summary>
        <div className="whatChanged__groups">
          {groups.map((group) => (
            <section key={group.id} className="whatChanged__group" data-group={group.id}>
              <h2 className={group.id === "leftOut" || group.id === "notYours" ? "whatChanged__title whatChanged__title--stamp" : "whatChanged__title"}>
                {group.title}
              </h2>
              {group.items.length === 0 ? (
                <p className="whatChanged__empty">None</p>
              ) : (
                <ul className="whatChanged__list">
                  {group.items.map((item, i) => (
                    <li key={`${group.id}-${i}`}>
                      {item.kind === "leftOut" ? (
                        <>
                          <p className="whatChanged__role">{item.role}</p>
                          <p>{item.text}</p>
                          {restored.includes(item.id) ? (
                            <button type="button" className="whatChanged__btn" data-undo-put-back={item.id} onClick={() => undo(item)}>
                              Undo
                            </button>
                          ) : (
                            <button type="button" className="whatChanged__btn" data-put-back={item.id} onClick={() => putBack(item)}>
                              Put it back
                            </button>
                          )}
                        </>
                      ) : item.kind === "reworded" ? (
                        <>
                          <p className="whatChanged__role">{item.role}</p>
                          <p className="whatChanged__old">{item.oldWords}</p>
                          <p className="whatChanged__new">{item.newWords}</p>
                        </>
                      ) : (
                        <>
                          <p className="whatChanged__role">{item.role}</p>
                          <p>{item.text}</p>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      </details>
      {lost && <p className="whatChanged__limit" role="status">We could not find that section in the CV below. Copy the line and paste it where you want it.</p>}
      {limitNote && <p className="whatChanged__limit" data-page-limit role="status">{limitNote}</p>}
    </div>
  );
}

function sourceOf(raw: unknown): WhatChangedSource | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as WhatChangedSource;
  return { experience: b.experience ?? null, projects: Array.isArray(b.projects) ? b.projects : [], headers: b.headers };
}
