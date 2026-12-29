import type { ReactNode } from "react";
import FirstRunBanner from "@/components/FirstRunBanner";

// The title of a signed-in page, the line under it and the page's own buttons. It is the first thing inside
// <main id="content"> (JH-129; it was part of AppHeader), so that "Skip to the content", and a screen reader that
// goes to the main part, land on the title and not after it.
export default function PageHead({ title, tagline, actions }: {
  /** Not known yet while Schedule loads: the title waits rather than show the wrong one. */
  title?: string;
  tagline?: ReactNode;
  /** The page's own buttons, right of the title (Applications). */
  actions?: ReactNode;
}) {
  return (
    <div className="pageTop">
      {title && <div className={actions ? "pageHeadRow" : undefined}>
        <div className="pageHead">
          <h1 className="pageTitle">{title}</h1>
          {tagline && <p className="tagline">{tagline}</p>}
        </div>
        {actions && <div className="pageHeadActions">{actions}</div>}
      </div>}
      {/* An account with no main CV: the first step, on every page that has no first-run state of its own. */}
      <FirstRunBanner />
    </div>
  );
}
