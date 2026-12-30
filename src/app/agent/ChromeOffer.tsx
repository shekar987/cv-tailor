"use client";
import { useEffect, useState } from "react";

const key = "jobhuntz.chromeOffer.closed";

export function ChromeOffer({open, sent}: {open: () => void; sent: boolean}) {
  const [closed, setClosed] = useState(true);
  useEffect(() => {
    try { setClosed(localStorage.getItem(key) === "yes"); }
    catch { setClosed(false); }
  }, []);
  if (closed) return null;
  return <p className="ad-note">
    Want us to fill the forms?{" "}
    <button className="ad-quiet" type="button" onClick={open}>Add Jobhuntz to Chrome.</button>
    {sent && <button className="ad-quiet" type="button" onClick={() => {
      setClosed(true);
      try { localStorage.setItem(key,"yes"); } catch { /* Closed for this visit. */ }
    }}>Close</button>}
  </p>;
}
