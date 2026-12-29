"use client";

// About seventy buttons change their own words: "Save" to "Saving…", "Copy" to "Copied". A screen reader does not
// read a button again by itself, and most of them are switched off while they work, so this line says it for all
// of them (JH-129). Mounted once, in the root layout. A text that is not on a button carries its own role="status".
import { useEffect, useState } from "react";

const NEWS = /(?:…|\.\.\.)$|^(?:Copied|Saved|Couldn['’]t)\b/;

/** What to say when a button's words have changed. Empty for the words it has at rest. */
export function buttonNews(label: string | null | undefined): string {
  const text = label?.trim() ?? "";
  return NEWS.test(text) ? text : "";
}

export default function ButtonStatus() {
  const [text, setText] = useState("");
  useEffect(() => {
    let last: Element | null = null;
    const watch = new MutationObserver((changes) => {
      for (const { target } of changes) {
        const button = (target instanceof Element ? target : target.parentElement)?.closest("button");
        if (button) { last = button; setText(buttonNews(button.textContent)); }
      }
      // It went away with its panel: "Saving…" must not stay behind.
      if (last && !last.isConnected) { last = null; setText(""); }
    });
    watch.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => watch.disconnect();
  }, []);
  return <span className="srOnly" role="status" data-button-status>{text}</span>;
}
