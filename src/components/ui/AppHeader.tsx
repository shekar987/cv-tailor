"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { clearAllWorkspaces } from "@/lib/workspace";
import { clearAllPrepProgress } from "@/lib/prepProgress";
import { clearAllGameCounts } from "@/lib/games/pick";
import Wordmark from "./Wordmark";
import Icon from "./Icon";
import FirstRunBanner from "@/components/FirstRunBanner";

// The one header for every signed-in page. Previously each page hand-wrote
// its own bar and they drifted: Sign out existed only on /app, Applications
// was linked only from /app, and three pages had no <h1>.
//
// JH-14: primary links (Today, Tailor, Applications, Interviews, My CV) with a
// "More" dropdown holding the power tools (To do, Schedule, Auto-apply) and a
// visible Settings link with the sliders icon on desktop. At phone width the
// whole list sits behind one Menu button as before.

const NAV_PRIMARY = [
  { href: "/today", label: "Today" },
  { href: "/app", label: "Tailor" },
  { href: "/applications", label: "Applications" },
  { href: "/interviews", label: "Interviews" },
  { href: "/customize", label: "My CV" },
];

const NAV_MORE = [
  { href: "/app/actions", label: "To do" },
  { href: "/app/next", label: "Schedule" },
  { href: "/agent", label: "Auto-apply" },
];

export default function AppHeader({
  title,
  tagline,
  actions,
  currentHref,
}: {
  title?: string;
  tagline?: React.ReactNode;
  // Which nav link is the current page: by default the address's own; null marks none
  // (Schedule while it is a new account's "Get started" page, Chunk 29).
  currentHref?: string | null;
  // The page's own buttons, right of the title (Applications).
  actions?: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  // At phone width the links become a menu behind one button (CSS hides the
  // list until `open`); a link click, Escape or Sign out closes it, and
  // Escape puts focus back on the button so a keyboard user is not stranded.
  const [open, setOpen] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  // The account menu: the same discipline, on the initial chip.
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const accountBtnRef = useRef<HTMLButtonElement>(null);
  // The More dropdown: desktop-only, same open/close discipline.
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);

  function closeMenu(refocus = false) {
    setOpen(false);
    if (refocus) menuBtnRef.current?.focus();
  }

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getSession().then(({ data: { session } }) => {
      setEmail(session?.user?.email ?? null);
    });
  }, []);

  useEffect(() => {
    if (!accountOpen) return;
    function onDown(e: MouseEvent) {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) setAccountOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setAccountOpen(false);
        accountBtnRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [accountOpen]);

  useEffect(() => {
    if (!moreOpen) return;
    function onDown(e: MouseEvent) {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMoreOpen(false);
        moreBtnRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    // Don't leave any tailored CV in this browser's storage after sign-out —
    // this account's or a previous one's.
    clearAllWorkspaces();
    clearAllPrepProgress();
    clearAllGameCounts();
    const supabase = createClient();
    await supabase.auth.signOut({ scope: "local" });
    setOpen(false);
    setAccountOpen(false);
    setMoreOpen(false);
    router.refresh();
    router.push("/auth/login");
  }

  // /app/next is its own section, not a page of Tailor.
  const isCurrent = (href: string) =>
    currentHref === null ? false : currentHref !== undefined ? currentHref === href : pathname === href || (href !== "/app" && pathname.startsWith(`${href}/`));
  const signOutLabel = signingOut ? "Signing out…" : "Sign out";

  return (
    <header className="appHeader">
      <div className="appBarSticky">
        <div
          className="appBar"
          onKeyDown={(e) => {
            if (e.key === "Escape" && open) {
              e.preventDefault();
              closeMenu(true);
            }
          }}
        >
          <Wordmark href="/app/next" className="wordmark" />
          <button
            ref={menuBtnRef}
            type="button"
            className="customizeLink appBarMenuBtn"
            aria-expanded={open}
            aria-controls="appBarNav"
            onClick={() => setOpen((v) => !v)}
            data-app-menu
          >
            {open ? "Close" : "Menu"}
          </button>
          {open && <div className="appBarScrim" onClick={() => closeMenu()} aria-hidden="true" />}
          <nav id="appBarNav" className={"appBarActions" + (open ? " open" : "")} aria-label="Main">
            {/* Primary links — always visible */}
            {NAV_PRIMARY.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="customizeLink"
                aria-current={isCurrent(item.href) ? "page" : undefined}
                onClick={() => closeMenu()}
              >
                {item.label}
              </Link>
            ))}
            {/* More dropdown — desktop only */}
            <div className="appBarMore appBarDesktopOnly" ref={moreRef}>
              <button
                ref={moreBtnRef}
                type="button"
                className="customizeLink"
                aria-expanded={moreOpen}
                aria-haspopup="menu"
                onClick={() => setMoreOpen((v) => !v)}
              >
                More
              </button>
              {moreOpen && (
                <div className="appBarMoreDrop" role="menu">
                  {NAV_MORE.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      className="dlItem"
                      role="menuitem"
                      aria-current={isCurrent(item.href) ? "page" : undefined}
                      onClick={() => { setMoreOpen(false); closeMenu(); }}
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
              )}
            </div>
            {/* Settings — desktop visible, icon + label */}
            <Link
              href="/settings"
              className="customizeLink appBarDesktopOnly appBarSettingsLink"
              aria-current={isCurrent("/settings") ? "page" : undefined}
              onClick={() => closeMenu()}
            >
              <Icon name="sliders" />
              Settings
            </Link>
            {/* Phone menu: More items, Settings, Sign out */}
            {NAV_MORE.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="customizeLink appBarPhoneOnly"
                aria-current={isCurrent(item.href) ? "page" : undefined}
                onClick={() => closeMenu()}
              >
                {item.label}
              </Link>
            ))}
            <Link href="/settings" className="customizeLink appBarPhoneOnly" aria-current={isCurrent("/settings") ? "page" : undefined} onClick={() => closeMenu()}>
              Settings
            </Link>
            <button type="button" onClick={handleSignOut} className="customizeLink appBarPhoneOnly" disabled={signingOut}>
              {signOutLabel}
            </button>
            <div className="appBarAccount" ref={accountRef}>
              <button
                ref={accountBtnRef}
                type="button"
                className="appBarInitial"
                aria-haspopup="menu"
                aria-expanded={accountOpen}
                aria-label={email ? `Account menu, signed in as ${email}` : "Account menu"}
                title={email ?? undefined}
                onClick={() => setAccountOpen((v) => !v)}
                data-account-menu
              >
                {email ? email[0].toUpperCase() : "·"}
              </button>
              {accountOpen && (
                <div className="appBarMenu" role="menu">
                  {email && <span className="appBarMenuEmail" title={email}>{email}</span>}
                  <button type="button" className="dlItem" role="menuitem" onClick={handleSignOut} disabled={signingOut}>
                    {signOutLabel}
                  </button>
                </div>
              )}
            </div>
          </nav>
        </div>
      </div>
      {(title || tagline) && (
        <div className={actions ? "pageHeadRow" : undefined}>
          <div className="pageHead">
            {title && <h1 className="pageTitle">{title}</h1>}
            {tagline && <p className="tagline">{tagline}</p>}
          </div>
          {actions && <div className="pageHeadActions">{actions}</div>}
        </div>
      )}
      {/* An account with no master CV: the first step, on every page that has no first-run state of its own. */}
      {pathname !== "/app" && <FirstRunBanner />}
    </header>
  );
}
