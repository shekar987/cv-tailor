@AGENTS.md

# CV.Tailor — Claude Code Guide

## Project purpose

Jobhuntz (the codebase is still named `cv-tailor`; the product was renamed) is an honest CV tailoring tool for engineers. A user saves their master CV once on `/customize` (stored in their Supabase account), then pastes job descriptions on `/app` to get:

- A tailored CV (summary, skills, experience, projects) emphasising the most relevant real experience
- A cover letter matched to the company's tone and values
- A recruiter-search-visibility score — a deterministic keyword match against the role's terms — showing exactly which terms matched and which genuinely didn't. User-facing copy calls it "Recruiter search visibility" ("Search visibility" for short), never "ATS": the metric is how likely a recruiter searching their pipeline for the role's terms is to surface the CV, not a machine gate. Internal names (`atsScore`, `atsMatch`, CSS classes) keep the old word
- An application tracker (`/applications`) that snapshots each tailored CV they applied with, plus rows they add by hand — for an application made on another site, the CV file they actually sent can be uploaded to its row and is kept privately (`lib/sentCv`) — and a "What's working" view of which applications actually progress
- **Project links** (`/customize`, `lib/projectLinks`): each project's GitHub repository and live site printed under it on every tailored CV (preview, Word, PDF, tracker snapshot) as the address itself — read off the master CV / pool, or typed on /customize
- **Knockout gates** before any credit is spent: the free pre-check reads the eligibility conditions an application form screens on (right to work / sponsorship, clearance, years, location, degree, licences, contract type) off the JD and compares them with the user's own eligibility answers (`/customize`), giving one read per job — Apply / Long shot / Likely auto-rejected. Never guesses: an unanswered profile field is "unknown"
- **A claims registry** (`/customize`): each skill tagged production / project / learning; tailoring may describe a skill only at or below its level, a learning skill never appears, and every generated figure is checked against the master CV. Warns until the user confirms the registry, then blocks downloads until the flagged text is fixed
- **Quality read before sending** (`lib/quality.ts`): a page estimate from the download's own layout maths, content repeated across sections, bullets with no evidence, filler words — shown on `/app`, never blocking. **Positioning variants** (`/customize`, `lib/variants.ts`): one headline + lead skills per role family, picked per posting by role type, overridable per run. Prompt changes are measured with the evaluation harness in `eval/` (see *Evaluation harness*)

The core product promise: **nothing is invented**. Every claim in the output must trace back to the master CV verbatim. The tool will surface honest gaps rather than fabricate keywords to match a JD.

---

## Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16.2.7 (App Router) |
| UI | React 19.2.4 + TypeScript 5 |
| Styling | Vanilla CSS with design tokens in `src/app/globals.css`; Geist via `next/font`. (Tailwind was installed but never imported, so it generated nothing — removed.) |
| AI | Anthropic SDK (`@anthropic-ai/sdk`) via Claude by default; OpenRouter / Gemini adapters in `src/lib/claude.ts` for the owner account and for users' own keys |
| Word output | `docx` v9 |
| PDF output | `jspdf`, server-side, real text layer — draws directly from the same structured content that builds the .docx, no rasterization (see `src/lib/buildCvPdf.ts`, `src/lib/buildCoverLetterPdf.ts`, `src/lib/pdfText.ts`) |
| Auth & storage | Supabase (`@supabase/ssr@0.12.0` + `@supabase/supabase-js@2.108.2`) |

> **This is Next.js 16, not 13/14.** APIs, conventions, and file structure differ from training data. Read `node_modules/next/dist/docs/` before writing any Next.js code. Heed deprecation notices.

---

## The rest of this guide

This file is loaded in every session, so it holds only the rules. The long parts are separate files. **Do not read them whole.** Search for the file or the word you need, then read that part.

| File | Holds | When |
|---|---|---|
| `docs/map.md` | one line for each file in the code, with its reasons | before you open or add a file: `grep -n "visitor.ts" docs/map.md`. Update the line of a file you change |
| `docs/pipeline.md` | the way from advert to CV, prompts, models, research, prep, mock interview, `eval/` | before you touch any AI step |
| `docs/database.md` | tables, policies, quotas, rate limits | before you touch data |
| `docs/gotchas.md` | mistakes that cost hours | when something behaves strangely, and to add a new one |
| `docs/commands.md` | the longer browser and database checks | when a test below is not enough |

---

## Routes

- `/` — landing page
- `/app` — the tool itself (requires auth — redirected to login if unauthenticated)
- `/app/next` — What's next, the page after sign-in (requires auth, covered by the `/app` prefix)
- `/customize` — master CV, extracted details, section order (requires auth)
- `/settings` — account & usage plus API-key management (requires auth). OpenRouter is presented as the key that runs tailoring; Gemini as optional/not used for tailoring yet — keep that framing honest if the tailor route's Path C ever changes.
- `/applications` — application tracker (requires auth)
- `/applications/[id]/prep` — interview prep pack + practice mode for one tracked application (requires auth; covered by the `/applications` prefix in `PROTECTED_PREFIXES`, so deep links round-trip through login)
- `/applications/[id]/interview` — Stage 5 mock interview for one tracked application (requires auth; under the `/applications` prefix)
- `/auth/login` — email/password login **and** signup, plus OAuth, plus "Forgot password?" (`resetPasswordForEmail`). One page with a `mode` toggle; there is no separate `/auth/signup` route.
- `/auth/callback` — PKCE code exchange for OAuth, signup confirmation and password recovery (must match the Supabase redirect allowlist)
- `/auth/update-password` — where the recovery email lands (via the callback with `?next=`); sets the new password with `updateUser`. Requires a session, so it's in `PROTECTED_PREFIXES`, and it's the one `/auth/*` path `safeNextPath()` allows as a destination.
- `/auth/error` — auth error display

Every signed-in page renders `<AppHeader>` (`src/components/ui/AppHeader.tsx`): the sticky bar with the full nav and Sign out. After it comes `<main id="content">` with `<PageHead>` first (the page's `<h1>`). Don't hand-write a header.

Auth-gated pages are listed in `PROTECTED_PREFIXES` in `src/lib/supabase/proxy.ts`. Add new signed-in-only routes there so they redirect before render, rather than mounting and bouncing from the client.

---

## Auth & database

### Supabase clients — which to use where

| Context | Import | Why |
|---|---|---|
| Client Components | `createBrowserClient()` from `@/lib/supabase/client.ts` | Runs in browser, reads cookies directly |
| Server Components / Route Handlers | `createServerClient()` from `@/lib/supabase/server.ts` | Requires `await cookies()`; reads from request headers |
| Session-refresh middleware | `updateSession()` from `@/lib/supabase/proxy.ts` | Called by `src/proxy.ts`; refreshes session cookie on every request |

**The owner's provider dropdown** (unlimited accounts) sits on the first action row of /app, before the pre-check, and both `/api/analyze` (checked against `profiles.is_unlimited` server-side) and `/api/tailor` honour it. OpenRouter chosen with no `OPENROUTER_API_KEY` deployed runs on the user's own saved key; Vercel currently has no OpenRouter env key and its Gemini one is misnamed `Gemini_API_Key`, so "Claude" and "OpenRouter (own key)" are the two that work in production.

**Auth verification in Route Handlers: `signedIn()` from `lib/routeAuth`.** It is `getClaims()` — verifies the JWT locally (no network call) and returns `claims.sub` as the user ID; never `getSession()` in server contexts, which makes a network round-trip and can return stale data. The same module holds the rest of the route preamble (`readJsonBody`/`invalidBody`, `declaresMoreThan`/`payloadTooLarge`), so a route reads:

```ts
const caller = await signedIn();
if (!caller) return unauthorized();
const { supabase, userId } = caller;
const body = await readJsonBody(req);
if (!body) return invalidBody();
```

### Schema changes

- Migrations live in `supabase/migrations/*.sql` and are the source of truth for schema. Write the SQL file first, then apply it. The tables and functions created before this convention existed are documented in `supabase/schema.md`; `supabase/introspect.sql` dumps their live definitions so a baseline migration can be written from the real thing.
- Applied by hand in the Supabase SQL editor (this project does not run the CLI migration workflow). The Supabase MCP `apply_migration` / `execute_sql` tools hit the **live remote project** — use them only with explicit approval, and never for anything you haven't also checked into `supabase/migrations/`.
- Use `$func$` (not `$$`) as the PL/pgSQL delimiter — the SQL editor mangles plain `$$`.
- Every user-owned table gets RLS with `auth.uid() = user_id` on all four verbs, same as `applications` / `user_projects` / `user_skills`.
- PostgREST upsert `onConflict` cannot target a partial unique index — check-then-insert and catch `23505` as the backstop.

---

## Non-negotiable honesty rules

These are in `src/prompts/rules.ts` as `ABSOLUTE_RULES` and are injected into every prompt. They must never be weakened, removed, or worked around:

1. **No invention.** Never add skills, experiences, achievements, technologies, metrics, or dates not in the master CV.
2. **No "(Learning)" tags.** Omit a skill entirely rather than hedge it. Hedges are still lies.
3. **Strict output format.** Each step must produce its stated format — no prose wrapping JSON, no JSON wrapping prose.
4. **Faithful metrics.** Exact numbers only. Never round, combine, inflate, or invent figures.
5. **Adjacent skill framing — bounded.** You may surface a related genuine skill as the nearest match. You may NOT import JD terminology to describe work the candidate didn't do.
6. **Never graft JD vocabulary.** If the JD says "multi-tenant", "idempotent", "payment processing" — only use those words if the master CV shows exactly that work.
7. **Never merge projects.** Each project's tech and outcomes stay with that project. No cross-attribution.
8. **Job titles, employers, dates are immutable.** Verbatim from the master CV.
9. **The interview test.** If a claim couldn't be defended in an interview using only the master CV, don't make it.
10. **Evidence keeps its level and setting.** Project, university, coursework and research work is never presented as paid employment; exposure is not expertise, contributing is not owning, participating is not leading, supporting is not managing. AI/LLM work keeps its setting. (Added 29 Sep with the owner's approval.)
11. **No placeholders.** Never `[X%]`, `[NUMBER]`, `<N>`, "by X%", TBC or "add metric here" — where the master CV gives no figure, the result is stated without one. Backed in code by `lib/placeholders` (see the lib list).

These rules apply to prompts, to AI output validation, and to any code that post-processes AI output. The ATS scorer also follows them — it never recommends adding skills the candidate lacks.

---

## Patterns to follow

**All Claude calls go through `callClaude()`** in `lib/claude.ts`. Never call the Anthropic SDK directly in route files.

**`expectJson: true`** for any step that returns structured data. `callClaude` strips markdown fences and throws if JSON is invalid.

**Each parallel step must `.catch()`** to a sensible empty value so partial failures degrade gracefully:
```ts
callClaude({ ... }).catch(() => "")     // prose steps
callClaude({ ... }).catch(() => ({}))   // JSON steps
callClaude({ ... }).catch(() => null)   // nullable steps (atsScore)
```

**Rate limiting:** the DB quota RPC lives only in `/api/tailor` (the expensive endpoint); the Upstash burst gate wraps every route that calls Claude. Download routes don't spend Claude credits and need neither.

**Profile in request body, always.** The download routes receive `profile` in the POST body. They use it exclusively. If a field is missing, it renders blank. See the fallback-leakage trap below.

**No CV lives in the repo.** Every route receives `cvText` from the client; there is no hardcoded fallback CV (the owner's dev-fallback `src/prompts/masterCV.ts` was deleted on 2026-09-27 — test with a synthetic CV: `eval/pairs.json`, the harnesses' seeded CVs). Never add one back.

**`React.memo` on `CvPreview`** exists specifically to prevent `contentEditable` from being reset by parent re-renders (e.g. the user typing in the JD box). Don't remove it.

---

## Anti-patterns

**Don't add libraries for small problems.** If the standard library or a 10-line function solves it, use that.

**Don't swallow errors.** The top-level catch in each route logs the error and returns a structured error JSON. Inner `.catch()` on individual Promise.all steps return empty values only — they don't silently hide problems from the user.

**Don't add "just in case" features.** No feature flags, no hypothetical future paths, no `// might need this later` code.

**Push back on bad ideas.** If a requested change would weaken the honesty rules, introduce fallback leakage, or add complexity that doesn't serve users — say so explicitly before implementing.

**Don't add error handling for scenarios that can't happen.** Trust the TypeScript types and framework. Only validate at system boundaries (user input, Claude API response parsing).

---

## How to work on this project

**For anything non-trivial (new route, schema change, pipeline change, UI redesign):** understand → clarify → plan in plain English → get approval → build → verify. Don't write code while the requirement is still vague; ask the targeted question instead of assuming. For small, obvious fixes just do it.

**Look for existing code first.** Before adding a helper, a route, or a prompt, check `src/lib/`, `src/app/api/`, and `src/prompts/`. Most things you'd reach for already exist (`callClaude`, `checkBurstLimit`, `parseCvFile`, `pdfText`, the Supabase clients).

**Paid calls cost real money.** `/api/tailor` (since 26 Sep including one Sonnet call for the summary/letter fact check and at most one claims-repair call), `/api/analyze`, `/api/extract-profile`, `/api/research`, `/api/extras`, `/api/fix-claims` and `/api/prep` spend Claude credits on the owner's key (`/api/parse-cv` is burst-limited but makes no model call). When testing locally, one run is a test; a loop is a bill. Before repeatedly re-running a paid step to debug it, ask — and prefer testing prompt changes with `expectJson`/parsing logic isolated from the live call where you can.

**Self-improvement loop.** When you hit a failure that wasn't obvious from the code — a runtime quirk, a Supabase/PostgREST behaviour, a Next.js 16 difference, an OneDrive corruption — after fixing it, add a short entry to `docs/gotchas.md` and its title to *Known gotchas* below so the next session doesn't rediscover it. That is how every entry in that section got there.

**Don't rewrite this file's rules without asking.** Add gotchas and fix stale facts freely; changing the honesty rules, the "done" definition, or the security patterns needs the owner's say-so.

---

## Secrets & environment variables

- **Every secret lives in `.env.local`** (gitignored via `.env*` — verify this is still true before any commit). Never hardcode a key, token, or project ref in source — not temporarily, not in a comment.
- **Never log secret values.** `console.log("key:", apiKey)` is a security violation. Log presence (`!!process.env.X`) or a hint, never the value. (`user_api_keys.key_hint` exists precisely so the UI never needs the real key.)
- **Required secrets fail loudly, optional integrations fail open.** `ANTHROPIC_API_KEY` and the Supabase vars missing = throw at module top (`if (!x) throw new Error("X is not set")`). Optional infrastructure like Upstash follows the `apiRateLimit.ts` pattern instead: no-op with a one-time `console.warn`, because a monitoring/limiting outage must never take the app down.
- **When adding a new env var, do all four:** (1) add it to `.env.local` with a comment saying where to get it, (2) add it to the Vercel dashboard for **Production and Preview**, (3) add it to the list under *Commands* below, (4) tell the owner you did steps 1–3. A var present locally but missing in Vercel is the #1 cause of "works on my machine, 500s in prod".
- Third-party IDs (Supabase project ref, Upstash URL) are configuration, not code — env vars, never literals.

---

## Deploying

**Never push to `main` without explicit approval.** `main` auto-deploys to production on Vercel. After a change passes the "done" checklist locally, stop and wait for the owner to say "push it" / "deploy" / "ship it". Approval for one change does not carry over to the next.

Pre-deploy checklist:
- [ ] `npm run build` passes clean (delete `.next/` first if anything looks off — see gotchas)
- [ ] The "What done means" checklist below is satisfied — browser + Word + PDF verified
- [ ] Any new env vars are in the Vercel dashboard, not just `.env.local`
- [ ] Any new schema is in `supabase/migrations/` **and** applied to the live project
- [ ] New auth-gated pages are in `PROTECTED_PREFIXES`; new OAuth redirect URLs are in the Supabase allowlist
- [ ] Owner has explicitly approved the deploy

After deploying: confirm the Vercel deployment is `READY`, then smoke-test sign-in → tailor → Word download → PDF download on the production URL. If a step fails, read the Vercel build/runtime logs before touching code.

**When production breaks and local doesn't**, check in this order: (1) env var missing or misnamed in Vercel, (2) Supabase redirect allowlist / key name (`PUBLISHABLE_KEY`, not `ANON_KEY`), (3) a migration applied locally in the SQL editor but not to the project Vercel points at, (4) Edge vs Node runtime on a route that needs `Buffer`/cookies.

---

## MCP tools — prefer them over guessing

When these connectors are available in the session, use them instead of reasoning from memory or shelling out:

| Need | Tool |
|---|---|
| Next.js 16 / Supabase / Tailwind 4 API details | Context7 (`resolve-library-id` → `query-docs`) — complements `node_modules/next/dist/docs/` |
| Inspect live schema, RLS, indexes | Supabase `list_tables`, `execute_sql` (read-only queries) |
| Security/performance lint on the live DB | Supabase `get_advisors` — run after any schema change |
| Debug auth/DB errors in prod | Supabase `query_logs` |
| Apply a migration | Supabase `apply_migration` — **only with explicit approval**, and only for SQL already saved in `supabase/migrations/` |
| Check a deploy, read build/runtime errors | Vercel `list_deployments`, `get_deployment_build_logs`, `get_runtime_errors`, `get_runtime_logs` |

Anything that writes to the live database or triggers a deploy is an outward-facing action: say what you're about to do and get a yes first.

---

## UI & frontend rules

The app has a deliberate look — a dark, warm, amber-accented interface — and every design decision already lives as a token in `src/app/globals.css`. Use them; don't reinvent.

**Design system (13 Oct 2026, "the desk lamp over the dossier").** One idea on every screen: the charcoal + amber palette is a dark desk under ONE warm lamp (upper-left), and the product's output is paper, so the type system is a printed case file. In code: `--lp-lamp` is the lamp, drawn by the landing's hero shader (a pool stretched along the desk so its light reaches the paper; the CSS fallback is the same ellipse) and, as `--bg-gradient`, by the `html` background on the auth pages only (`html:has(main.authPage)`); every working screen is a flat `--bg` (a page you read figures off gets no glow); `--lp-desk` is the shader's desk tone; `--muted` / `--text-subtle` are warm greys derived from the amber hue (6.6:1 on `--surface`, measured — don't regress); radii are 4/6/8/10 (square-ish; pills stay round for stamps); `--tracking-folio` 0.12em is the folio numeral, `--tracking-hero` −0.035em the display line. The app bar is full-bleed and transparent at the top of the page, with an opaque plate that fades in over the first 64px of scroll (a scroll-driven animation; always on where unsupported or under reduced motion) — no glass anywhere; `.customizeLink.appBarMenuBtn` is hidden by a two-class selector because `.customizeLink` is declared later and once won the display back (the "Menu on desktop" bug). ONE container: `.container` is 1180 on every signed-in page so the bar, the title and the left edge never move; a reading page adds `.container--narrow` (Settings, /interviews, prep) and its content narrows to a 760 column LEFT-ALIGNED under the title (centring it moved the page's left edge 210px between tabs); /app fills the container and, at ≥1160px, `.results` is a grid — the document column with a sticky 340px `.resultsRail` holding the score card (the rail's rule is `.page .results`, because a later `.results { display: flex }` otherwise wins). Amber is spent only on the one action, a selection and an attention state: `.cta` is a flat amber fill (no gradient), a disabled primary is the same fill at half strength (`opacity: 0.5` — one kind of button, three states; an outlined disabled read as a second button kind), one filled button per screen (after a result it is "Download CV" since 14 Nov 2026, Chunk 28: a new user downloads first, then applies, then saves, so "I applied. Save to Applications" and the letter's download are outlined, and while the claims check holds the downloads "Fix it" is the filled one — `DownloadButton primary`, `.dlBtn--primary`; Prep's is Practice with the rest as `.linkBtn` text), links are text-colour with a grey underline and amber on hover, headings and eyebrows are never amber, display numerals (`.scoreValue`, `.fitTotal`, `.statTile__value`, the landing's steps) are 300-weight ledger figures in white (300 only at ≥34px). A box (`.inputCard`) means "this is the product"; settings-like content is a `.ruledCard`. Dashed means "not yet" (the pre-check gate), never a live panel. The whole pass was driven by a fresh-context design critic loop (screenshot → a new Fable critic with only the screenshots and the same prompt → fix → repeat; baseline 5/10); the harness (seeded throwaway account, every model route mocked, 12 screens a round, the honesty checks, frame-by-frame verification of the hero) lives in the session scratchpad's design-loop/, not the repo.

- **The 6 Nov audit's scale (Chunk 19).** `--r-sm` 6px for controls, `--r-md` 10px for cards, `--r-pill` 999px for badges only; type `--fs-xs` 12px (table headers ONLY), `--fs-sm` 13px (metadata — `--text-xs` is now 13px, which moved ~330 of the tracker's text nodes off 12px), `--fs-base` 14px (body and row text), `--fs-md` 16, `--fs-lg` 21, `--fs-xl` 34, `--fs-2xl` 42. Every control is at least 36px tall (44px under `(pointer: coarse)`) with the control radius: one block at the end of globals.css lists the classes (`.cta`, `.linkBtn`, `button.inlineLink`, `.stageTab`, `.appsSegBtn`, `.appsActionBtn`, the row's company / role edit buttons, `.calNav`, `.appBarInitial`, the phone Menu, Customise's section nav); a new kind of control joins that list. Breakpoints are 640 / 900 / 1160 only: each old one moved to the canonical size that keeps the NARROWER layout longer (860, 760, 720 → 900; 480 → 640; 1000 → 1160; min 1080 → 1160), so no desktop layout is squeezed into less room; What's next's rail stacks below 1160 with the month card kept at its rail width (its square days grew to 140px otherwise). Measure with a throwaway account: 0 buttons under 36px on /applications and /app/next (13 and 17 before)
- **Three border tokens, and they are not interchangeable** (each measured against the plane it sits on — re-measure before changing one): `--border` 1.2:1 on `--surface` is the QUIET hairline for dense grids (every tracker table cell) and dividers inside a card; `--border-card` 1.9:1 is the card/panel edge, and is what makes base → surface → floating visible at all (at the old 1.2:1 every card melted into the page); `--border-strong` 3.0:1 on `--bg` is every input's boundary, which is what meets WCAG 1.4.11 for non-text contrast, plus the sheet frame and drag states. Raising `--border` globally is the trap: it would turn a 10-column tracker row into a heavy grid.
- **Colors come from tokens only:** `--bg`, `--surface(-2/-3/-glass)`, `--border(-card/-strong)`, `--text` / `--text-subtle` / `--muted`, `--amber` / `--amber-bright` / `--amber-dim` / `--amber-border` / `--amber-ink`, `--success(-dim/-border)`, `--danger(-dim/-border)`, and the `--doc-*` palette for the white CV document. Never ad-hoc hex values in components or rules. If you need a new colour, add a token and derive it from the existing ones.
- **Type scale, radii, shadows, motion are tokens too:** `--text-xs…3xl`, `--leading-*`, `--tracking-*`, `--space-1…24`, `--radius-xs/sm/md/lg/pill`, `--shadow-xs/sm/md/lg/doc` (layered, not flat), `--surface-inset`, `--focus-ring`, `--ease`, `--duration-fast/--duration/--duration-slow`.
- **Fonts:** Geist via `next/font/google` in `layout.tsx`, applied through `--font-sans`. Don't add fonts through a `<link>` or CDN. There is no Tailwind in this project; it's plain CSS in `globals.css`.
- **Shared skins:** every text control (`textarea`, `.textInput`, `.authInput`, `.keyInput`, `.profileGrid input`, selects) shares one `:is()` field rule, and every button-like control shares one base with hover/active/disabled. Add a new control to those lists rather than writing a fresh skin.
- **Components first:** `<AppHeader>`, `<Card>`, `<Button>`, `<Input>`, `<Textarea>`, `<FormField>`, `<StatusText>`, `<Badge>`, `<EmptyState>`, `<Skeleton>` in `src/components/ui/`. Loading = `<Skeleton>`, not a "Loading…" sentence; empty = `<EmptyState>` inside a `<Card>`.
- **Animation:** only animate `transform` and `opacity`. Never `transition-all` (the codebase currently has zero — keep it that way). Use `var(--ease)` and `var(--duration)`.
- **Every clickable element** needs `hover`, `focus-visible`, and `active` states. No exceptions — this is a keyboard-heavy tool.
- **Everyone can use it (JH-129).** `tests/accessibleMarkup` reads the source of every page: names and labels, one `<h1>`, `<main id="content">`, `role="status"` for a text that changes by itself, `role="alert"` for an error, a focus mark that can be seen. `tests/paperContrast` measures every colour of the stylesheets: a text 4.5:1 on every ground of its look, the edge of a field 3:1. A link or a small button that stands alone goes into the finger list that ends `globals.css` (44px).
- **Depth is a layering system** (base → surface → floating), expressed with the shadow tokens and `--border`/`--border-strong`, not by everything sitting on one plane.
- **Reference image supplied?** Match its layout, spacing, typography, and colour exactly; don't "improve" it or add sections. No reference? Design from the tokens with the same restraint as the existing screens.
- **Verify visually, not just by compiling.** Run `npm run dev`, open the page, and look at it (the `/run` skill can drive the app and screenshot it). Compare against the reference or the neighbouring screens, fix mismatches, look again — at least two rounds. Be specific when comparing ("gap is 16px, should be 24px").
- **`CvPreview` / `CoverLetterPreview` are special.** They're `contentEditable`, wrapped in `React.memo`, and their DOM class names (`cvJobHeader` etc.) are parsed by `downloadWord()`. A "cosmetic" change there can silently break the Word/PDF output — re-run the download checks after touching them.

### Wording: plain words and one name per thing (12 Nov 2026, Chunk 25)

A first-time user with English as a second language met jargon and three names for one thing. Every string a person reads now follows these rules, and `docs/wording-audit.md` is the record (3,281 strings read by `scripts/wording-extract.mjs`, 539 changed). **Older passages of this file still quote the old names; the table is what the screen says now.**

- British English; short sentences; one idea per sentence; a button says what happens next; no idioms; no em dash in new text; a term that must stay is explained once in brackets.
- **One name per thing.** Never bring an old name back in new copy:

| Thing | The name on screen | Never |
|---|---|---|
| The user's own CV | main CV (the page: **My CV**, still `/customize`) | master CV, Customise |
| The job advert's text | job description ("the job" for the job itself) | posting, JD, job ad |
| The free allowance | free tailored CVs (3 in total) and the daily limit (3 a day); another feature "counts as 1 tailored CV" | credit, free tailors, Claude credits |
| The user's own key | your own API key (OpenRouter is explained once, in Settings; "OpenRouter key" only beside a Gemini key) | bring your own key, provider key |
| The action and its result | tailor (verb), tailored CV | a tailor, a run |
| The list | Applications, an application | tracker, row, sheet |
| Nav | Today · Jobs · Tailor · Apply · Applications; under More: Interviews · To do · Schedule; under Account: My CV · Settings | Auto-apply, Actions, What's next |
| Other | free check · Skill levels · Headlines · Project list · Read my CV again · Job check · Interview pack · Low chance · Not enough results yet · You need to reply · Hide for 1 day · No reply | pre-check, claims registry, positioning, pool, extraction, JD triage, prep pack, long shot, too few to judge, reply owed, snooze, ghosted |

- Kept on purpose: Recruiter search visibility (never "ATS"), Eligibility, Ready to submit, Wins, Knockout.
- Since 13 Nov 2026 (Chunk 26): the tab that holds ended applications reads "Rejected / closed" (never "Closed" alone as a tab name; the action is still "Move to Closed"), the red strip is "Do these today", and recording a result is "Log outcome".
- Since 15 Nov 2026 (Chunk 29): before sign-in the own-key route is "a free AI account" (the sign-up line, lib/authCopy SIGN_UP_INTRO, and the landing's cost section), because a jobseeker does not know what an API key is; signed in it stays "your own API key", and /app's provider notice joins the two once ("Connect your own free AI account in Settings (you paste in its API key once)"). tests/firstRunPath fails if the login page or the landing says "API key".
- Since 14 Nov 2026 (Chunk 28): "main CV" on the Tailor result's score card is a link to My CV (`/customize`; there is no `/my-cv` route). The API routes' own error sentences, the privacy page and the interview pack PDF say "main CV" too (Chunk 25 had left them). The scoring prompt still says "master CV" to the model, so lib/visibilityVerdict plainNames() renames the phrase in the model's annotations and edits where they are taken in. `grep -rn "master CV" src` now finds only comments, prompts, and the reasons handed back to a model for a rewrite (lib/claimRepair, lib/quality, lib/supportCheck, lib/jdCopyGuard). The 14 Nov audit's "Your master CV doesn't show CI/CD" was the screenshot script's own mock text, not the app's.
- Since 14 Nov 2026 (Chunk 27): the section that holds what is due is "Today" with its count; the follow-ups card says "Follow-up overdue (due 9 Nov)" or "Follow-ups due today" (never "dated today"); the fix card says "Applications missing a job description or CV"; Insights says "rejected / closed" for the tab's number and "the free check's advice" (never "eligibility read" or "count in the rate only").
- Internal names did not move: files, routes, CSS classes, data attributes, `STATUSES`, and `lib/tracker` `API_STATUS` (the sweeps' contract still answers "Ghosted"). Privacy and terms, the API routes' own error text, the generated documents and every prompt were left alone; a prompt still says "master CV" to the model.
- Tailor's first button is "Check this job (free)"; "Tailor my CV →" comes after the check. The usage line reads "Free tailored CVs: 3 of 3 left · Today: 3 of 3 left".
- Applications' two analytics cards are one **Insights** section, folded until 10 applications have a result (`lib/insights` `INSIGHTS_OPEN_AT`, `insightsOpenByDefault`, `insightsClosedLine`); it says how many it has and opens by hand.
- To check new copy: `node scripts/wording-extract.mjs <files>` lists every string with its line. It reads strings passed to `.push(...)` too (the first pass skipped them and missed three notices).

---

## Commands

```bash
npm run dev        # development server — http://localhost:3000
npm run build      # production build (also the full type check)
npm run typecheck  # tsc --noEmit — faster than a build when you only want types
npm run start      # production server (run after build)
npm run lint       # ESLint
npm test           # node:test unit suites in tests/ (explicit file list — see gotchas)
npm run test:roundtrip  # the CV contact-line round trip; runs automatically as `prebuild`, so a broken header fails every build
```

**Deploy:** push to `main` → Vercel auto-deploys. See *Deploying* above — never push without approval.

**Env vars (set in Vercel dashboard and `.env.local` for local dev):**

```
# Required — the app fails loudly without these
ANTHROPIC_API_KEY=sk-ant-...
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
# Required for /settings and for tailoring on a user's own key: AES-256-GCM key for
# user_api_keys.key_enc. 64 hex chars (32 bytes) — e.g. `openssl rand -hex 32`.
# Rotating it makes every saved key unreadable (users see "re-enter your key").
KEY_ENCRYPTION_SECRET=<64 hex chars>

# Optional — burst rate limiting (src/lib/apiRateLimit.ts). Absent = in-process fallback.
# Get from a free Upstash Redis DB → REST API section.
UPSTASH_REDIS_REST_URL=https://<...>.upstash.io
UPSTASH_REDIS_REST_TOKEN=...

# Optional — owner-account provider routing (src/lib/claude.ts, /api/tailor Path A)
LLM_PROVIDER=anthropic            # anthropic | openrouter | gemini (default anthropic)
OPENROUTER_API_KEY=sk-or-v1-...   # env key for the openrouter provider
OPENROUTER_MODEL=cohere/north-mini-code:free  # optional pin; unset = the chain cohere/north-mini-code:free → google/gemma-4-26b-a4b-it:free → openrouter/free
GEMINI_API_KEY=AIza...            # env key for the gemini provider
GEMINI_MODEL=gemini-2.5-flash

# Not read by the app. Present locally only for the smoke-test scripts (admin API for a
# throwaway user) — never reference it from src/.
SUPABASE_SECRET_KEY=sb_secret_...
```

The env var is `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (not the legacy `ANON_KEY` name). Its value starts `sb_publishable_...` — the new Supabase key format. The only server-side privilege escalation in the app goes through SECURITY DEFINER functions.

---

## Known gotchas

The full text of each is in `docs/gotchas.md`. Search it for the title when one of these comes near your work:

- A format style must reach every reader of the skills block — and a snapshot without sections is a tag, not a CV
- An edit that rewrites a CRLF file as LF shows the whole file changed
- A desktop table rule follows the cell into its phone card — and a cell's box never shows the overlap
- A first page must not look like the full record
- A worktree's node_modules junction is a door into the real node_modules
- /api/applications is a contract with the owner's sweeps
- Statuses change in two migrations, in this order, and applications has an updated_at trigger
- Uploads lost every hyperlink target — "Gmail" printed as the email for five days
- A mock that answers prose for every step hides whatever a step's output shape controls
- Stale `.next` cache
- An unclosed brace in globals.css nests every later rule — silently
- Chromium wraps a full-page capture taller than 8192px
- A site that opens in the browser can still fail in Node: the missing certificate chain
- A landing crop is only as wide as the page gives its element
- Fallback-leakage trap
- PDF must have a real text layer — never rasterize it
- The in-browser voice is too slow on integrated GPUs
- TalkingHead from npm is not the TalkingHead that works here
- Building avatars: a renamed skeleton is not a TalkingHead skeleton
- Word dates end at the text column, and the column moves with the density
- The @@JOB@@ marker system
- The **bold** contract
- Projects are keyed by index, not name
- Dynamic route segments: `params` is a Promise, and `.next/types` goes stale
- An exhausted provider account is a 400, not a 402
- OpenRouter's free router picks reasoning models — budget for the thinking
- SWC drops the space after a JSX expression that contains a template literal
- A worktree of this repo cannot build on a junctioned node_modules
- React Compiler: a const declared after the function that closes over it costs two lint errors
- A claims rewrite must see the full sentence, not the display excerpt
- Rate limiting is two layers, and one of them is optional
- OneDrive .next corruption
- A write after a confirmed close clears its Undo
- A stage history that can be corrected can also be used to walk round a rule
- A text-rewriting guard must act only on shapes it can be sure of
- A list must never carry a version a write can send
- Two neighbours with the same React key leave the old one on the page
- React hands a <details>' onToggle the toggles of every <details> inside it
- Append-only changes what every reader of the history may assume
- Preferences are written whole, and a failed read looks like "no settings"
- The preview's wire format must not go back into `result`
- Reading a preview must never blur what the user just clicked
- Vercel refuses request bodies over 4.5 MB
- pdf.js empties the buffer it reads
- A shell-quoted node -e mangles backslashes; a backreference became a control byte
- Supabase forbids direct DML on storage.objects from SQL
- A PostgREST bulk insert needs the same keys on every object
- A prep pack under four questions is not a pack
- A stopped `next start` can keep its port
- Supabase key format changed
- proxy.ts runs in the Node.js runtime — and must NOT declare it
- PostgREST resolves an RPC by its argument names
- Supabase function grants: revoking from PUBLIC alone is not enough
- Migrations are manual, so the code tolerates a missing column
- Testing the API without a browser
- Unit tests: node:test, explicit files, no `@/` in tested modules
- PostgREST answers 1000 rows per request, whatever `.limit()` says
- A page on a timer must throw when its read fails, except in a build
- A page's own openGraph replaces the site's whole card, picture included
- A link to `#something` on Tailor is a press on Back
- A token made of another token keeps the value of the place where it is written
- A 15k-character filter can't ride in a PostgREST URL
- Turbopack's CSS parser rejects `::highlight()`
- `lib/claims.ts` imports `./atsMatch.ts` with the extension
- Test Postgres permissions via PostgREST, not the SQL editor

---

## What "done" means

A change is done when it is **verified in the browser, the Word download, and the PDF download** — not just when it compiles.

Checklist:
- [ ] The preview renders correctly in the browser (check Experience job headers, project bullets, contact info)
- [ ] The Word download opens in Word/LibreOffice and formatting matches: bold job headers with date right-aligned, bullet points, section headings in navy
- [ ] The PDF download has a **real, selectable, extractable text layer** — never just "looks right." Confirm by selecting/copying text in a PDF viewer, or by extracting text back out programmatically (`unpdf`, already a dependency). This is non-negotiable: an earlier version of this app shipped a PDF pipeline that looked correct on screen but was actually a JPEG with no text layer, invisible to every ATS — see "PDF must have a real text layer" above.
- [ ] Inline edits (name, experience text, etc.) made in the contentEditable preview are preserved in both the Word and PDF downloads
- [ ] No content from one user bleeds into another user's output (profile fields, CV text)
- [ ] UI changes were looked at in the running app and compared against the reference / neighbouring screens (see *UI & frontend rules*) — not just compiled
- [ ] New env vars are documented under *Commands* and added to Vercel; new SQL is in `supabase/migrations/` and `supabase/schema.md` is updated
- [ ] Type check passes (`npm run typecheck`, and `npm run build` before a deploy)

TypeScript compiling and ESLint passing are necessary but not sufficient. Feature correctness means verifying the actual output — browser + Word + PDF. For the PDF specifically, "looks right on screen" is not sufficient either — extract the text and check it, every time.
