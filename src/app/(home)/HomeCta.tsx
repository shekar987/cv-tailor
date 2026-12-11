"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export function DeletedNotice() {
  const [deleted, setDeleted] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (new URLSearchParams(window.location.search).get("deleted") === "1") {
        setDeleted(true);
        window.history.replaceState(null, "", "/");
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  if (!deleted) return null;
  return (
    <div className="limitNotice jh-home-notice" role="status" data-account-deleted>
      Your account and everything in it have been deleted. Thank you for trying Jobhuntz.
    </div>
  );
}

export default function HomeCta({ href }: { href: string }) {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let cancelled = false;
    try {
      createClient()
        .auth.getSession()
        .then(({ data }) => {
          if (!cancelled && data.session) setSignedIn(true);
        })
        .catch(() => {});
    } catch {
      // Missing configuration keeps the signed-out action.
    }
    return () => {
      cancelled = true;
    };
  }, []);

  if (signedIn) {
    return (
      <Link className="jh-btn jh-btn--primary" href="/app/next">
        Open the app
      </Link>
    );
  }

  return (
    <Link className="jh-btn jh-btn--primary" href={href}>
      Tailor my CV
    </Link>
  );
}
