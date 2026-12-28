"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { getUsage, type Usage } from "@/lib/usage";
import { describeRouting } from "@/lib/routingText";
import { settingsTagline } from "@/lib/settingsKeys";
import { DELETE_CONFIRM_PHRASE } from "@/lib/account";
import { saveBlob } from "@/lib/saveBlob";
import { clearAllWorkspaces } from "@/lib/workspace";
import { clearAllPrepProgress } from "@/lib/prepProgress";
import { forgetVisitors } from "@/lib/visitor";
import { clearAllGameCounts } from "@/lib/games/pick";
import Link from "next/link";
import AppHeader from "@/components/ui/AppHeader";
import PageHead from "@/components/ui/PageHead";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Badge from "@/components/ui/Badge";
import Folio from "@/components/ui/Folio";
import Skeleton from "@/components/ui/Skeleton";
import StatusText from "@/components/ui/StatusText";
import { getUserSettings, savePreferences } from "@/lib/cvStore";
import { normalizePreferences, type Preferences } from "@/lib/preferences";
import { engineLabel, formatGbp, type TailoringEngine } from "@/lib/tailorJobs";

// The key tagline is settingsTagline(true), shown only after GET /api/keys
// says this account is the admin. Everyone else keeps the user line.

type Provider = "gemini" | "openrouter";
type SlotStatus = "idle" | "saving" | "error";
type SavedKey = { hint: string; updatedAt: string };

// OpenRouter first: it is the key that actually runs tailoring (the tailor
// route's own-key path is OpenRouter-only). Gemini stays as an optional,
// visually muted slot so an already-saved key remains manageable, labelled
// honestly as not used for tailoring yet.
const SLOTS: {
  label: string;
  role: string;
  caveat: string;
  muted: boolean;
  provider: Provider;
  providerDisplay: string;
  howToSteps: string[];
  linkUrl: string;
  linkText: string;
}[] = [
  {
    label: "OpenRouter",
    role: "OpenRouter is a service that gives free access to AI models. Jobhuntz uses your key from it after your 3 free tailored CVs. A free OpenRouter account is enough.",
    caveat:
      "Note: free OpenRouter models may use what you send for training. If that matters for your CV, check the privacy settings in your OpenRouter account.",
    muted: false,
    provider: "openrouter",
    providerDisplay: "OpenRouter",
    howToSteps: [
      "Go to openrouter.ai and sign in (or create a free account)",
      'Click your avatar in the top-right → "Keys"',
      'Click "Create key", give it a name (e.g. "Jobhuntz")',
      "Copy the key — it starts with sk-or-v1-",
      "Paste it in the field below",
    ],
    linkUrl: "https://openrouter.ai/keys",
    linkText: "Open OpenRouter →",
  },
  {
    label: "Google Gemini",
    role: "Optional. Jobhuntz does not use it for tailoring yet. Gemini's free plan allows 5 requests a minute and one CV needs 8, so it cannot finish.",
    caveat: "",
    muted: true,
    provider: "gemini",
    providerDisplay: "Google AI Studio (Gemini)",
    howToSteps: [
      "Open Google AI Studio at aistudio.google.com/app/apikey",
      "Sign in with your Google account",
      'Click "Create API key" and select a project (or create one)',
      "Copy the key — it typically starts with AIza… or AQ…",
      "Paste it in the field below",
    ],
    linkUrl: "https://aistudio.google.com/app/apikey",
    linkText: "Open Google AI Studio →",
  },
];

// "resets in 3h 20m" for the daily window; "" when unknown or already reset.
function resetsIn(iso: string | null): string {
  if (!iso) return "";
  const ms = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const h = Math.floor(ms / 3_600_000);
  const m = Math.max(Math.round((ms % 3_600_000) / 60_000), 1);
  return h > 0 ? `resets in ${h}h ${m}m` : `resets in ${m}m`;
}

export default function SettingsPage() {
  const router = useRouter();
  const [loaded, setLoaded] = useState(false);
  const [email, setEmail] = useState("");
  // undefined = still loading; null = unavailable (the numbers hide, the page works)
  const [usage, setUsage] = useState<Usage | null | undefined>(undefined);
  const [savedKeys, setSavedKeys] = useState<Record<Provider, SavedKey | null>>({
    gemini: null,
    openrouter: null,
  });
  // False until GET /api/keys returns 200. A 404 (every non-admin) leaves the
  // key cards unmounted, so the words never render.
  const [showKeys, setShowKeys] = useState(false);
  const [inputValues, setInputValues] = useState<Record<Provider, string>>({
    gemini: "",
    openrouter: "",
  });
  const [showInput, setShowInput] = useState<Record<Provider, boolean>>({
    gemini: false,
    openrouter: false,
  });
  const [status, setStatus] = useState<Record<Provider, SlotStatus>>({
    gemini: "idle",
    openrouter: "idle",
  });
  const [slotErrors, setSlotErrors] = useState<Record<Provider, string>>({
    gemini: "",
    openrouter: "",
  });
  // A failed read must not masquerade as "no keys saved" — that invites the
  // user to overwrite a key they already have.
  const [pageError, setPageError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<Provider | null>(null);
  // Your data: the JSON export and account deletion (typed confirmation,
  // /api/account/*). One flag per action so an export never relabels Delete.
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTyped, setDeleteTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  // Calendar feed (Chunk JH-2B). The URL is shown only at generation time and
  // cleared on the next render; a reload shows "Feed active" with no URL.
  const [calFeedActive, setCalFeedActive] = useState<boolean | null>(null);
  const [calFeedUrl, setCalFeedUrl] = useState<string | null>(null);
  const [calGenerating, setCalGenerating] = useState(false);
  const [calError, setCalError] = useState("");
  const [calCopied, setCalCopied] = useState(false);

  // Tailoring engine (Chunk TL-1). The whole Preferences object is held so a
  // save writes it back WHOLE without wiping other switches; null until a read
  // succeeds (a failed read must not overwrite with defaults).
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [prefsReadFailed, setPrefsReadFailed] = useState(false);
  const [engineSaving, setEngineSaving] = useState(false);
  const [engineError, setEngineError] = useState("");
  const [savedGbp, setSavedGbp] = useState<number | null>(null);
  // FT-9: Laptop AI toggle state.
  const [laptopAiSaving, setLaptopAiSaving] = useState(false);
  const [laptopAiError, setLaptopAiError] = useState("");

  async function generateCalFeed() {
    if (calGenerating) return;
    setCalGenerating(true);
    setCalError("");
    setCalFeedUrl(null);
    setCalCopied(false);
    try {
      const res = await fetch("/api/calendar/token", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCalError(data.error || "Could not generate a feed URL. Try again.");
        return;
      }
      setCalFeedUrl(data.url ?? null);
      setCalFeedActive(true);
    } catch {
      setCalError("Connection error. Please try again.");
    } finally {
      setCalGenerating(false);
    }
  }

  async function setEngine(engine: TailoringEngine) {
    if (!prefs || engineSaving || prefs.tailoringEngine === engine) return;
    const next: Preferences = { ...prefs, tailoringEngine: engine };
    setPrefs(next);
    setEngineSaving(true);
    setEngineError("");
    try {
      const res = await savePreferences({tailoringEngine:engine});
      if (!res.ok) setEngineError("Couldn't save that — try again.");
    } catch {
      setEngineError("Couldn't save that — try again.");
    } finally {
      setEngineSaving(false);
    }
  }

  async function setLaptopAi(enabled: boolean) {
    if (!prefs || laptopAiSaving) return;
    const next: Preferences = { ...prefs, useLaptopAi: enabled };
    setPrefs(next);
    setLaptopAiSaving(true);
    setLaptopAiError("");
    try {
      const res = await savePreferences({useLaptopAi:enabled});
      if (!res.ok) setLaptopAiError("Couldn't save that — try again.");
    } catch {
      setLaptopAiError("Couldn't save that — try again.");
    } finally {
      setLaptopAiSaving(false);
    }
  }

  async function exportData() {
    setExporting(true);
    setExportError("");
    try {
      const res = await fetch("/api/account/export");
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setExportError(res.status === 401 ? "Your session has expired — sign in again." : data.error || "Could not export your data.");
        return;
      }
      const name = res.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] || "jobhuntz-data.json";
      saveBlob(await res.blob(), name);
    } catch {
      setExportError("Connection error. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  async function deleteAccount() {
    if (deleteTyped.trim().toLowerCase() !== DELETE_CONFIRM_PHRASE || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      const res = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: deleteTyped.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDeleteError(data.error || "Could not delete your account.");
        setDeleting(false);
        return;
      }
      // Gone on the server; leave nothing of it in this browser either.
      clearAllWorkspaces();
      clearAllPrepProgress();
      clearAllGameCounts();
      forgetVisitors();
      const supabase = createClient();
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
      router.replace("/?deleted=1");
    } catch {
      setDeleteError("Connection error. Your account is unchanged.");
      setDeleting(false);
    }
  }

  useEffect(() => {
    async function init() {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        router.replace("/auth/login?next=/settings");
        return;
      }
      setEmail(session.user.email ?? "");
      // Fire-and-forget: null just hides the usage numbers.
      getUsage().then(setUsage);

      // Admin only. A non-admin gets 404 and the key cards stay unmounted.
      // Hints only — the route never returns a key. A failed read leaves the
      // cards hidden rather than inventing an empty key screen.
      try {
        const keysRes = await fetch("/api/keys");
        if (keysRes.ok) {
          const payload = await keysRes.json().catch(() => ({}));
          const rows = Array.isArray(payload.keys) ? payload.keys : [];
          const map: Record<Provider, SavedKey | null> = { gemini: null, openrouter: null };
          for (const row of rows) {
            if (row && (row.provider === "gemini" || row.provider === "openrouter")) {
              map[row.provider as Provider] = { hint: row.key_hint, updatedAt: row.updated_at };
            }
          }
          setSavedKeys(map);
          setShowKeys(true);
        }
      } catch {
        setShowKeys(false);
      }

      // Calendar feed status (Chunk JH-2B). A failed read just leaves calFeedActive null
      // (the button still works, we just don't know the current state yet).
      fetch("/api/calendar/token")
        .then((r) => r.json())
        .then((d) => typeof d.active === "boolean" && setCalFeedActive(d.active))
        .catch(() => {});

      // Tailoring engine + the £-saved counter. A failed read leaves prefs null
      // so the toggle stays locked rather than overwriting stored preferences.
      getUserSettings()
        .then((s) => {
          if (s.readFailed) setPrefsReadFailed(true);
          else setPrefs(normalizePreferences(s.preferences));
        })
        .catch(() => setPrefsReadFailed(true));
      fetch("/api/tailor-jobs")
        .then((r) => r.json())
        .then((d) => typeof d.savedGbp === "number" && setSavedGbp(d.savedGbp))
        .catch(() => {});

      setLoaded(true);
    }
    init();
  }, [router]);

  async function handleSave(provider: Provider) {
    const key = inputValues[provider].trim();
    if (!key) return;

    setStatus(s => ({ ...s, [provider]: "saving" }));
    setSlotErrors(e => ({ ...e, [provider]: "" }));

    try {
      const res = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // key value goes in the request body; never logged or displayed
        body: JSON.stringify({ provider, key }),
      });
      const data = await res.json();

      if (!res.ok) {
        setStatus(s => ({ ...s, [provider]: "error" }));
        setSlotErrors(e => ({ ...e, [provider]: data.error || "Failed to save key." }));
        return;
      }

      setSavedKeys(s => ({ ...s, [provider]: { hint: data.key_hint, updatedAt: data.updated_at } }));
      setInputValues(v => ({ ...v, [provider]: "" }));
      setShowInput(si => ({ ...si, [provider]: false }));
      setStatus(s => ({ ...s, [provider]: "idle" }));
    } catch {
      setStatus(s => ({ ...s, [provider]: "error" }));
      setSlotErrors(e => ({ ...e, [provider]: "Connection error. Please try again." }));
    }
  }

  async function handleRemove(provider: Provider) {
    setConfirmRemove(null);
    setStatus(s => ({ ...s, [provider]: "saving" }));
    setSlotErrors(e => ({ ...e, [provider]: "" }));

    try {
      const res = await fetch(`/api/keys?provider=${provider}`, { method: "DELETE" });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setStatus(s => ({ ...s, [provider]: "error" }));
        setSlotErrors(e => ({ ...e, [provider]: data.error || "Failed to remove key." }));
        return;
      }

      setSavedKeys(s => ({ ...s, [provider]: null }));
      setShowInput(si => ({ ...si, [provider]: false }));
      setInputValues(v => ({ ...v, [provider]: "" }));
      setStatus(s => ({ ...s, [provider]: "idle" }));
    } catch {
      setStatus(s => ({ ...s, [provider]: "error" }));
      setSlotErrors(e => ({ ...e, [provider]: "Connection error. Please try again." }));
    }
  }

  function cancelReplace(provider: Provider) {
    setShowInput(si => ({ ...si, [provider]: false }));
    setInputValues(v => ({ ...v, [provider]: "" }));
    setSlotErrors(e => ({ ...e, [provider]: "" }));
    setStatus(st => ({ ...st, [provider]: "idle" }));
  }

  if (!loaded) {
    return (
      <div className="page">
        <div className="container container--narrow">
          <AppHeader />
          <main id="content">
          <PageHead title="Settings" tagline={settingsTagline(false)} />
          <div className="keyList">
            <Card variant="ruled"><Skeleton lines={2} label="Loading your account" /></Card>
          </div>
          </main>
        </div>
      </div>
    );
  }

  // What actually runs a tailor for this account right now — the honest
  // routing summary the two key cards used to leave implicit.
  const hasOpenRouter = savedKeys.openrouter !== null;
  // The daily cap, the free credits and which provider the next run takes,
  // in the order the route decides them (lib/routingText).
  const routing = describeRouting(usage ?? null, hasOpenRouter);

  return (
    <div className="page">
      <div className="container container--narrow">
        <AppHeader />
        <main id="content">
        <PageHead title="Settings" tagline={settingsTagline(showKeys)} />

        {pageError && <p role="alert" className="keyError">{pageError}</p>}

        <div className="keyList">
          <Card variant="ruled">
            <div className="keyCardHeader">
              <span className="keyLabel"><Folio n={1} />Account &amp; usage</span>
              {email && <span className="keyEmail">{email}</span>}
            </div>
            {usage === undefined ? (
              <Skeleton lines={2} label="Loading your usage" />
            ) : (
              <ul className="usageList">
                {usage && !usage.unlimited && (
                  <>
                    <li>
                      Free tailored CVs:{" "}
                      <strong>{Math.max(usage.claudeLimit - usage.claudeUsed, 0)} of {usage.claudeLimit}</strong> left ({usage.claudeLimit} in total)
                    </li>
                    <li>
                      Today:{" "}
                      <strong>{Math.max(usage.dailyLimit - usage.dailyUsed, 0)} of {usage.dailyLimit}</strong> left
                      {resetsIn(usage.resetAt) && <> ({resetsIn(usage.resetAt)})</>}
                    </li>
                  </>
                )}
                <li data-routing={routing.next}>
                  {routing.headline} {routing.detail}
                </li>
              </ul>
            )}
          </Card>

          <Card variant="ruled" data-tailoring-engine>
            <div className="keyCardHeader">
              <span className="keyLabel"><Folio n={2} />Tailoring engine</span>
            </div>
            <p className="keyRole">
              Choose what writes your tailored CVs. Premium uses the 3 included AI CVs. After that, every CV is free
              with Smart Match. Local runs a free open-weight model on your own PC for £0 per CV — it needs the worker
              set up on the Apply page.
            </p>
            {prefsReadFailed ? (
              <StatusText role="alert">Couldn&apos;t load your settings. Refresh to change the engine.</StatusText>
            ) : !prefs ? (
              <Skeleton lines={2} label="Loading your engine choice" />
            ) : (
              <>
                <fieldset className="engineChoice" disabled={engineSaving}>
                  <legend className="srOnly">Tailoring engine</legend>
                  {(["premium", "local"] as TailoringEngine[]).map((opt) => (
                    <label key={opt} className="engineOption" data-engine-option={opt} data-selected={prefs.tailoringEngine === opt}>
                      <input
                        type="radio"
                        name="tailoring-engine"
                        checked={prefs.tailoringEngine === opt}
                        onChange={() => setEngine(opt)}
                      />
                      <span>{engineLabel(opt)}</span>
                    </label>
                  ))}
                </fieldset>
                {engineError && <StatusText role="alert">{engineError}</StatusText>}
                <p className="keyRole" data-saved-counter>
                  {savedGbp && savedGbp > 0
                    ? `Saved with local tailoring so far: ${formatGbp(savedGbp)}.`
                    : "Local runs so far have saved £0.00 — run one from the Tailor page to start the counter."}
                </p>
              </>
            )}
          </Card>

          {showKeys && SLOTS.map((slot, i) => {
            const saved = savedKeys[slot.provider];
            if (slot.provider === "gemini" && !saved) return null;
            const isBusy = status[slot.provider] === "saving";
            const err = slotErrors[slot.provider];
            const isReplacing = showInput[slot.provider];
            const showInputField = !saved || isReplacing;

            return (
              <Card variant="ruled" key={slot.provider} className={slot.muted ? "keyCardMuted" : undefined}>
                {/* Card header — provider name + masked badge */}
                <div className="keyCardHeader">
                  <span className="keyLabel"><Folio n={3 + i} />{slot.label}</span>
                  {saved && !isReplacing && (
                    <Badge variant="pill">✓ Saved ••••{saved.hint}</Badge>
                  )}
                </div>

                {/* What this key actually does for the account — no mystery slots */}
                <p className="keyRole">{slot.role}</p>

                {/* Collapsible how-to */}
                <details className="keyDetails">
                  <summary className="keySummary">
                    How to get this key ({slot.providerDisplay}) →
                  </summary>
                  <div className="keyHowTo">
                    <ol className="howToList">
                      {slot.howToSteps.map((step, i) => (
                        <li key={i} className="howToItem">{step}</li>
                      ))}
                    </ol>
                    <a
                      href={slot.linkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="howToLink"
                    >
                      {slot.linkText}
                    </a>
                  </div>
                </details>

                {/* Key input — visible when no key saved yet, or during Replace */}
                {showInputField && (
                  <div className="keyInputRow">
                    <Input
                      variant="key"
                      type="password"
                      value={inputValues[slot.provider]}
                      onChange={e =>
                        setInputValues(v => ({ ...v, [slot.provider]: e.target.value }))
                      }
                      onKeyDown={e => { if (e.key === "Enter") handleSave(slot.provider); }}
                      placeholder="Paste your key here…"
                      disabled={isBusy}
                      autoComplete="off"
                      spellCheck={false}
                      aria-label={`${slot.providerDisplay} API key`}
                    />
                    <div className="actions">
                      <Button
                        onClick={() => handleSave(slot.provider)}
                        disabled={isBusy || !inputValues[slot.provider].trim()}
                      >
                        {isBusy ? "Saving…" : "Save key"}
                      </Button>
                      {isReplacing && (
                        <Button
                          onClick={() => cancelReplace(slot.provider)}
                          disabled={isBusy}
                          variant="ghost"
                        >
                          Cancel
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                {/* Replace / Remove actions — only when key is saved and not replacing */}
                {saved && !isReplacing && (
                  <div className="actions">
                    {confirmRemove === slot.provider ? (
                      <>
                        {/* Two-step: this button sits beside Replace, and a
                            removed key can't be recovered. */}
                        <StatusText as="span">Remove this key?</StatusText>
                        <Button
                          onClick={() => handleRemove(slot.provider)}
                          disabled={isBusy}
                          variant="ghost"
                          className="keyRemove"
                        >
                          {isBusy ? "Removing…" : "Yes, remove"}
                        </Button>
                        <Button onClick={() => setConfirmRemove(null)} disabled={isBusy} variant="ghost">
                          Keep it
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          onClick={() => setShowInput(si => ({ ...si, [slot.provider]: true }))}
                          disabled={isBusy}
                          variant="secondary"
                        >
                          Replace
                        </Button>
                        <Button
                          onClick={() => setConfirmRemove(slot.provider)}
                          disabled={isBusy}
                          variant="ghost"
                          className="keyRemove"
                        >
                          Remove
                        </Button>
                      </>
                    )}
                  </div>
                )}

                {/* Per-slot error */}
                {err && (
                  <p role="alert" className="keyError">{err}</p>
                )}

                {slot.caveat && <p className="keyCaveat">{slot.caveat}</p>}
              </Card>
            );
          })}

          <Card variant="ruled" data-cal-feed>
            <div className="keyCardHeader">
              <span className="keyLabel"><Folio n={3 + SLOTS.length} />Add to Google Calendar</span>
            </div>
            <p className="keyRole">
              Subscribe to your schedule in Google Calendar (or any calendar app) so deadlines and
              interviews appear alongside your other events. The feed updates automatically.
            </p>
            {calFeedUrl ? (
              <div className="calFeedBlock">
                <p className="keyCaveat">Copy this URL now — it will not be shown again. Anyone with it can read your schedule.</p>
                <div className="keyInputRow">
                  <input
                    readOnly
                    className="textInput keyInput"
                    value={calFeedUrl}
                    aria-label="Your private calendar feed URL"
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      await navigator.clipboard.writeText(calFeedUrl).catch(() => {});
                      setCalCopied(true);
                      setTimeout(() => setCalCopied(false), 2500);
                    }}
                  >
                    {calCopied ? "Copied ✓" : "Copy"}
                  </Button>
                </div>
                <ol className="howToList" style={{ marginTop: "0.75rem" }}>
                  <li>Open Google Calendar → Other calendars → From URL</li>
                  <li>Paste the URL above</li>
                  <li>Click Add calendar — it may take up to 24 hours to sync for the first time</li>
                </ol>
              </div>
            ) : calFeedActive ? (
              <p className="keyCaveat">Feed active. Regenerate to get a new URL (the old one stops working immediately).</p>
            ) : calFeedActive === null ? (
              <p className="keyCaveat" role="status">Checking…</p>
            ) : null}
            <div className="actions">
              <Button
                variant="secondary"
                onClick={generateCalFeed}
                disabled={calGenerating}
                data-cal-generate
              >
                {calGenerating ? "Generating…" : calFeedActive ? "Regenerate feed URL" : "Get feed URL"}
              </Button>
            </div>
            {calError && <StatusText role="alert">{calError}</StatusText>}
          </Card>

          <Card variant="ruled" data-laptop-ai>
            <div className="keyCardHeader">
              <span className="keyLabel"><Folio n={3 + SLOTS.length + 1} />Laptop AI</span>
            </div>
            <p className="keyCaveat">
              After tailoring, a &ldquo;Polish on this laptop (free, private)&rdquo; button appears on the Tailor page on
              desktop computers with a WebGPU graphics card. It downloads a small AI model (~640 MB, one time) and uses it
              to rephrase up to three bullet points toward the job&apos;s keywords. The model runs entirely on your computer
              &mdash; nothing is sent to any server.
            </p>
            {prefsReadFailed ? (
              <StatusText role="alert">Couldn&apos;t load your settings. Refresh to change this.</StatusText>
            ) : !prefs ? (
              <Skeleton lines={1} label="Loading laptop AI setting" />
            ) : (
              <>
                <label className="label" style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={prefs.useLaptopAi ?? true}
                    disabled={laptopAiSaving}
                    onChange={(e) => setLaptopAi(e.target.checked)}
                    data-laptop-ai-toggle
                  />
                  Show the &ldquo;Polish on this laptop&rdquo; button when WebGPU is available
                </label>
                {laptopAiError && <StatusText role="alert">{laptopAiError}</StatusText>}
                <div className="actions" style={{ marginTop: "0.75rem" }}>
                  <Button
                    variant="secondary"
                    disabled={!prefs}
                    onClick={async () => {
                      const { clearModelCache } = await import("@/lib/browserAi/engine");
                      await clearModelCache();
                    }}
                    data-laptop-ai-clear-cache
                  >
                    Clear cached model
                  </Button>
                </div>
              </>
            )}
          </Card>

          <Card variant="ruled" data-your-data>
            <div className="keyCardHeader">
              <span className="keyLabel"><Folio n={3 + SLOTS.length + 2} />Your data</span>
            </div>
            <p className="keyCaveat">
              Everything in your account as one JSON file: CV, answers, applications, interview packs and interview transcripts. Or delete it all for good. What is stored and who processes it is in the <Link href="/privacy" className="inlineLink">privacy notice</Link>;
              the <Link href="/terms" className="inlineLink">terms of use</Link> say what you agree to.
            </p>
            <div className="actions">
              <Button variant="secondary" onClick={exportData} disabled={exporting} data-export-data>
                {exporting ? "Preparing…" : "Download everything (JSON)"}
              </Button>
              {!deleteOpen && (
                <button type="button" className="customizeLink" onClick={() => setDeleteOpen(true)} data-delete-open>
                  Delete my account
                </button>
              )}
            </div>
            {exportError && <StatusText role="alert">{exportError}</StatusText>}
            {deleteOpen && (
              <div className="limitNotice" role="region" aria-label="Delete account" data-delete-account>
                <p>
                  <strong>This cannot be undone.</strong> Your account, your CV, every application, every uploaded file, every interview pack and interview transcript are deleted immediately. Download your data first if you want to keep it.
                </p>
                <label className="label" htmlFor="deleteConfirm">Type <em>{DELETE_CONFIRM_PHRASE}</em> to confirm</label>
                <Input
                  id="deleteConfirm"
                  value={deleteTyped}
                  onChange={(e) => setDeleteTyped(e.target.value)}
                  placeholder={DELETE_CONFIRM_PHRASE}
                  autoComplete="off"
                  disabled={deleting}
                />
                <div className="actions">
                  <Button
                    variant="danger"
                    onClick={deleteAccount}
                    disabled={deleting || deleteTyped.trim().toLowerCase() !== DELETE_CONFIRM_PHRASE}
                    data-delete-confirm
                  >
                    {deleting ? "Deleting…" : "Delete my account permanently"}
                  </Button>
                  <button type="button" className="inlineLink" onClick={() => { setDeleteOpen(false); setDeleteTyped(""); setDeleteError(""); }} disabled={deleting}>
                    Keep my account
                  </button>
                </div>
                {deleteError && <StatusText role="alert">{deleteError}</StatusText>}
              </div>
            )}
          </Card>
        </div>
        </main>
      </div>
    </div>
  );
}
