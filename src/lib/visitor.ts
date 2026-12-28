// What someone gives before they have an account (JH-118): the text of their CV and three
// answers. It stays in this browser tab, so that signing up asks for nothing twice, and it is
// used for two hours at most.
//
// It is kept under a random id, and only the sign-up link made here carries that id. Two people
// who share a computer can both be half way: neither may ever get the other's CV, so nothing is
// handed to "whoever signs in next", only to the link it belongs to. Once an email address is
// given, only the account with that address gets it: a link stays in the browser's history. And
// /start saves nothing of it before the person has seen whose it is.
import { MAX_CV_CHARS } from "./limits.ts";
import type { VisitorJobs } from "./agent/visitorJobs.ts";
import { YEAR_CHIPS, type StartRightToWork, type YearChipId } from "./startStep.ts";
import { MAX_ROLES, rolesToSave } from "./targetRole.ts";

export type Visitor = { cv: string; roles: string[]; years: YearChipId; status: Exclude<StartRightToWork, "unknown"> };
export type Kept = { id: string; visitor: Visitor; found?: VisitorJobs };

const KEY = "jh.visitor", LOCKED = "jh.visitor.locked", OWNER = "jh.visitor.for";
const KEPT_FOR = 2 * 3_600_000;
const ID = /^[a-z0-9]{16,40}$/;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const tab = (): Store => window.sessionStorage;
const browser = (): Store => window.localStorage;
const young = (at: unknown, now: number) => typeof at === "number" && now - at >= 0 && now - at < KEPT_FOR;

/** Checks a value that came from storage, another tab or a request. */
export function asVisitor(value: unknown): Visitor | null {
  if (!value || typeof value !== "object") return null;
  const { cv, roles, years, status } = value as Record<string, unknown>;
  if (typeof cv !== "string" || !cv.trim() || cv.length > MAX_CV_CHARS) return null;
  if (!Array.isArray(roles) || roles.length > MAX_ROLES || roles.some((role) => typeof role !== "string" || role.length > 80)) return null;
  if (!rolesToSave(roles).length) return null;
  const chip = YEAR_CHIPS.find((one) => one.id === years);
  if (!chip || (status !== "full" && status !== "time_limited" && status !== "needs_sponsorship")) return null;
  return { cv, roles: [...roles], years: chip.id, status };
}

/** Keeps this, with the jobs once they are found, and returns the id its sign-up link needs. */
export function keepVisitor(visitor: Visitor, found?: VisitorJobs, id = newId(), store?: Store, now = Date.now()): string {
  try {
    (store ?? tab()).setItem(KEY, JSON.stringify({ at: now, id, visitor, found }));
  } catch { /* A browser that blocks storage asks for the CV again after sign-up. */ }
  return id;
}
const newId = () => crypto.randomUUID().replaceAll("-", "");

/** What this tab keeps. With an id, only when it is that one. */
export function keptVisitor(id?: string, store?: Store, now = Date.now()): Kept | null {
  try {
    const from = store ?? tab();
    const raw = from.getItem(KEY);
    if (!raw) return null;
    const { at, id: own, visitor, found } = JSON.parse(raw) as Record<string, unknown>;
    const good = young(at, now) && typeof own === "string" && ID.test(own) ? asVisitor(visitor) : null;
    if (!good) { from.removeItem(KEY); return null; }
    if (id !== undefined && id !== own) return null;
    return { id: own as string, visitor: good, ...(found ? { found: found as VisitorJobs } : {}) };
  } catch {
    return null;
  }
}

export function forgetVisitor(store?: Store, box?: Store): void {
  try {
    (store ?? tab()).removeItem(KEY);
    (store ?? tab()).removeItem(OWNER);
    (box ?? browser()).removeItem(LOCKED);
  } catch { /* nothing was kept */ }
}

// ── A copy that only the link in the email opens ─────────────────────────────

// That link opens in a new tab, and a phone has often put this one to sleep by then. So while an
// email is on its way the browser keeps a copy for that link. It is locked with the id in the link
// and the email address: someone else at this computer finds letters nobody can read.
const lock = async (id: string) => crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id)), "AES-GCM", false, ["encrypt", "decrypt"]);
const toText = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
const toBytes = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

const owner = (email: string) => email.trim().toLowerCase();
const ownerIn = (store?: Store): string | null => { try { return (store ?? tab()).getItem(OWNER); } catch { return null; } };

export async function lockVisitor(id: string, email: string, store?: Store, box?: Store, now = Date.now()): Promise<boolean> {
  const kept = keptVisitor(id, store, now);
  if (!kept) return false;
  try {
    (store ?? tab()).setItem(OWNER, owner(email));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await lock(id + owner(email)), new TextEncoder().encode(JSON.stringify(kept.visitor)));
    (box ?? browser()).setItem(LOCKED, JSON.stringify({ at: now, iv: toText(iv), data: toText(new Uint8Array(data)) }));
    return true;
  } catch {
    return false;
  }
}

/** What is locked away, as it is. A copy that nobody came for in two hours goes. */
export function lockedCopy(box?: Store, now = Date.now()): { iv: string; data: string } | null {
  try {
    const raw = (box ?? browser()).getItem(LOCKED);
    const copy = raw ? (JSON.parse(raw) as { at: number; iv: string; data: string }) : null;
    if (copy && !young(copy.at, now)) { (box ?? browser()).removeItem(LOCKED); return null; }
    return copy;
  } catch {
    return null;
  }
}

async function unlockVisitor(id: string, email: string, box?: Store): Promise<Visitor | null> {
  try {
    const copy = lockedCopy(box);
    if (!copy) return null;
    const { iv, data } = copy;
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: toBytes(iv) }, await lock(id + owner(email)), toBytes(data));
    return asVisitor(JSON.parse(new TextDecoder().decode(plain)));
  } catch {
    return null; // Someone else's, or a browser that blocks storage.
  }
}

// ── The way to an account and back ───────────────────────────────────────────

const next = (id: string) => encodeURIComponent(`/start?setup=1&from=${id}`);
export const signUpLink = (id: string) => `/auth/signup?next=${next(id)}`;
export const signInLink = (id?: string) => (id ? `/auth/login?next=${next(id)}` : "/auth/login?next=%2Fjobs");
/** The id in an address made by the two above, or null. */
export function visitorId(search: string): string | null {
  const from = new URLSearchParams(search).get("from");
  return from && ID.test(from) ? from : null;
}

// The sign-up page can be opened in a new tab, and a tab cannot see what another one keeps. The
// first tab, while it is open, hands it over to the tab with its id.
type Channel = Pick<BroadcastChannel, "postMessage" | "close"> & { onmessage: ((event: MessageEvent) => void) | null };
const open = (): Channel | null => (typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(KEY));

/** Answers a new tab that asks for what this one keeps. Returns the way to stop. */
export function offerVisitor(channel = open(), store?: Store, box?: Store): () => void {
  if (!channel) return () => {};
  channel.onmessage = ({ data }) => {
    if (data?.say === "out") return forgetVisitor(store, box);
    const kept = typeof data?.id === "string" ? keptVisitor(data.id, store) : null, whose = ownerIn(store);
    if (kept && data.say === "saved") forgetVisitor(store, box);
    else if (kept && data.say === "ask" && (!whose || whose === data.email)) channel.postMessage({ say: "here", id: kept.id, visitor: kept.visitor });
  };
  return () => channel.close();
}

/**
 * What belongs to this id: from this tab, the locked copy or another open tab, and then kept here
 * too. With the email address of an account, only what may go to that account.
 */
export async function fetchVisitor(id: string, email = "", channel = open(), store?: Store, wait = 700, box?: Store): Promise<Visitor | null> {
  const whose = ownerIn(store);
  if (email && whose && whose !== owner(email)) { channel?.close(); return null; }
  const locked = email ? await unlockVisitor(id, email, box) : null;
  const here = keptVisitor(id, store)?.visitor ?? locked;
  if (here || !channel) {
    channel?.close();
    if (here === locked && locked) keepVisitor(locked, undefined, id, store);
    return here;
  }
  return new Promise((resolve) => {
    const done = (found: Visitor | null) => {
      clearTimeout(timer);
      channel.close();
      if (found) keepVisitor(found, undefined, id, store);
      resolve(found);
    };
    const timer = setTimeout(() => done(null), wait);
    channel.onmessage = ({ data }) => {
      const found = data?.say === "here" && data.id === id ? asVisitor(data.visitor) : null;
      if (found) done(found);
    };
    channel.postMessage({ say: "ask", id, email: owner(email) });
  });
}

/** Signing out leaves nothing of a visitor in any tab of this browser. */
export function forgetVisitors(channel = open(), store?: Store, box?: Store): void {
  forgetVisitor(store, box);
  channel?.postMessage({ say: "out" });
  channel?.close();
}

/** The account has it now, or does not want it: no tab keeps a copy. */
export function visitorSaved(id: string, channel = open(), store?: Store, box?: Store): void {
  if (keptVisitor(id, store)) forgetVisitor(store, box);
  channel?.postMessage({ say: "saved", id });
  channel?.close();
}
