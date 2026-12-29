# Known gotchas

Each one cost somebody hours. Look here first when something behaves strangely: `grep -n "^### " docs/gotchas.md`.

### A format style must reach every reader of the skills block — and a snapshot without sections is a tag, not a CV

CareerSet writes Technical Tools as a header line plus group lines ("Databases: PostgreSQL, Redis"). Every rule that found ONE "Technical Tools:" line — `capTechnicalTools`, `restoreAskedTools`, `demoteProjectTools`, claimRepair's list trims, `tailoredSectionsText` — silently no-ops on that shape, and the scored text carried the group labels as words ("Testing", "LLM"), which a registry can flag. So every reader takes a `SkillsShape` (`lib/skillsLines` parses both), `tailoredSectionsText(sections, shape)` drops the labels, and a new consumer of `skills` must take the shape too — defaulting to flat, so UKJI's path does not move. The second trap: a hand-added tracker row stores its style pick as `tailored_cv: { formatStyle }`, so a truthy `tailored_cv` no longer means "has a CV" — the panel's `panelCvData`, `hasSnapshot` and `lib/prepPack flattenTailoredCv` test for a section key, and anything new that reads the snapshot must do the same.

### An edit that rewrites a CRLF file as LF shows the whole file changed

Most of the repo is stored with LF, but some files (src/app/globals.css) are stored with CRLF. With core.autocrlf=true, git does not normalise a file whose stored version has CRLF, so a script that writes the file back with LF commits LF and the diff becomes every line (Chunk 19: 8,457 lines for a 145-line change, which conflicts with every concurrent branch). Before committing a scripted edit, check `git diff --numstat origin/main` for a file whose added and deleted counts are both near its length; restore it with the CRLF content and `git -c core.autocrlf=false add <file>`.

### A desktop table rule follows the cell into its phone card — and a cell's box never shows the overlap

Under 900px the tracker's sheet is a stack of cards (`.appsTable td { display: flex }`), but `.appsTable td { height: 44px }` still applied, so a Company field whose badges wrapped to four lines drew them over the Role field below (12 Nov 2026 walkthrough; the same rule's `.appsTable td > * { flex: 1 1 0 }` stretched the 8px gate dot into a bar). When adding a desktop rule to `.appsTable td`, say what it does on a card. And measure such a bug by what the cell HOLDS: a `td`'s own bounding box ends where the next one starts, so comparing cell boxes reports no overlap even while the text is drawn on top of the next field (scripts/e2e-first-run measures text rects and tap areas, and checks that the old rule fails). An inline link reaches its 36/44px target with negative margins, so its tap area can reach into the next field when the text does not.

### A first page must not look like the full record

/applications' first page leaves out the notes preview. A row without one read as "no notes", so its Notes box opened empty and editable, and a Save in the seconds before the full list arrived replaced the real notes (found by the 6 Nov review). A page row with notes carries `notes_more`, which keeps the box locked until the detail read brings the full text. The general rule: anything a page drops from a row must leave a flag saying it is not known, never look like "empty".

### A worktree's node_modules junction is a door into the real node_modules

The baseline worktree for an eval (see *A worktree of this repo cannot build on a junctioned node_modules*) carries `node_modules` as a directory junction into the main checkout. On 17 Oct a long-path-safe delete of the worktree — `robocopy <empty> <worktree> /MIR` — walked THROUGH the junction and purged most of the real `node_modules` (`.bin` emptied, eslint / jspdf / docx gone; `npm test` still passed because node:test needs nothing, which is how it went unnoticed for one step). robocopy follows junctions unless told `/XJ`; `git worktree remove --force` refuses the tree with "Filename too long" (the `.next` paths). Order for the next time: remove the junction FIRST with `cmd /c rmdir "<worktree>\node_modules"` (rmdir on a junction deletes the link, never the target) and confirm it is gone, then delete the tree with `robocopy <empty> <worktree> /MIR /XJ` or `Remove-Item -LiteralPath`, then `git worktree prune`. Recovery is `npm ci` from the lockfile.

### /api/applications is a contract with the owner's sweeps

Since 13 Nov 2026 (Chunk 26, the owner's brief): a 400 says what would have been taken, in the sentence and in fields a script can read. A `source` that is not allowed on /api/applications/log answers { error, field: "source", allowed: ["manual", "cold-email"] } (source says how the row was made; a job board's or an agent's name goes in append_note or logged_by); an append_note that is empty or over the limit answers { error, field: "append_note", max: 1000, length } on /log, PUT and PATCH (the bulk route says append_line); and company_name or role sent empty, or as "undefined", "null", "NaN" or "[object Object]", is refused with { error, field } on POST, PUT, /log and the cold-email route (lib/applicationFields isPlaceholderName), because on 13 Nov two sweep helpers with one name in one browser tab created a row for company "undefined", role "undefined". Nothing that was accepted before is refused now except those four words as a whole name. `error` is still the sentence, so a caller that reads only `error` is unaffected.

Since 12 Nov 2026 (Chunk 23, the owner's brief): move many rows in ONE call with `POST /api/applications/bulk` { ids, followup_date?, status?, append_line? } (each row goes through the PUT, so a screened row is still never ended there: that row answers 409 with pendingOutcomeUrl and the rest land); read a posting server side with `POST /api/applications/jd-from-url` { url, id?, replace? } (Gem, SmartRecruiters, Teamtailor and any page, not only the boards a browser may read; with an id it saves the JD, keeping a different existing one unless replace: true). `?lite=1&due_by=<date>` now returns exactly the rows the page's "Follow-ups due today" counts (lib/followupsDue): only Applied / Screening / Interview / Assessment rows, and never one with a pending rejection waiting, where it used to return every status but Rejected / Withdrawn / Ghosted. A notes write without if_updated_at still answers 409 stale_notes; its message now OPENS with "To add a line, send append_note instead of notes: PUT /api/applications {"id": "<id>", "append_note": "Follow-up sent"}" and the body carries `hint: { use: "append_note", … }` (12 Nov: 17 refused writes in one sweep batch).

Since 12 Nov 2026 (Chunk 22, the owner's brief), for a sweep: read with `GET /api/applications?lite=1` (seven fields a row — id, company_name, role, status, date_applied, followup_date, updated_at_minute — filtered in the database by `q` (company or role contains, case-insensitive, escaped: a comma, bracket, quote, % or _ is literal), `since` (date applied on or after), `status` (comma list, either spelling), `due_by` (follow-up on or before, Rejected / Withdrawn / Ghosted left out), `limit` (default 200, max 2000); `more` says if there is more); 104 ms against the full list's 644 ms on 1,190 seeded rows. `updated_at_minute` is cut to the minute ON PURPOSE: a version for if_updated_at must come from GET ?id= with the full notes (see "A list must never carry a version a write can send"). Send an `Idempotency-Key` header (a fresh UUID per intended write) on every POST / PUT / PATCH and on /api/applications/log: a retry after a timeout gets the first answer (`Idempotent-Replayed: true`) and writes nothing; the same key with a different body is a 422. Independently, the same `append_note` line on the same row within 10 minutes is skipped and answered `skipped: "duplicate_note"` (lib/notesWrite isRecentDuplicate; the rest of the write still lands). A "Ready to submit" row may be POSTed without date_applied; moving it to Applied, Screening, Interview, Assessment, Offer or Won dates it today (the response says `date_applied`); closing it unsent (Rejected / Withdrawn / Ghosted) leaves it undated; a set date can't be cleared except on Ready to submit. The full list and the detail read carry `date_applied: null` for such a row (the key is always there), so a sweep must not assume a string. The 409 duplicate catches a retried /log once the first insert has landed; a retry while the first is still running (parsing a PDF can take seconds) is caught only by the Idempotency-Key, so always send one. A replayed answer carries `notes: null` and file text "": read the row for them. Log a new application in one call with `POST /api/applications/log` (multipart; the CV and cover letter as files `cv` and `cover_letter`; 409 `duplicate` for the same company + role within 90 days unless `force=1`; a non-cold row must also send `cv_reference` as `<file>.pdf | AB:A`, or the call is 422 `cv_ab_tag_required`; `allow_untagged=1` saves it and answers `warning: "untagged_cv"`), and send `logged_by: "Claude sweep"` so the row carries the badge (POST /api/applications takes it too; /log defaults to "assistant"; the page's own rows say "you").

Since 10 Nov 2026 (Chunk 21, the owner's brief) a sweep adds to the notes with `append_note` and never sends them whole: a `notes` replace without `if_updated_at` (the row's updated_at from a fresh GET ?id=) answers 409 { error: "stale_notes" } and the whole write is refused, the status included, because twice that day a sweep wrote "new line + old notes" from the list's 120-character preview and two live rows lost their history. Every changed version is kept in notes_history (migration 20261110120000) for "Restore previous notes". The owner's sweep instructions must say so. Before that:

Since 6 Nov (Chunk 19) GET /api/applications also answers ONE PAGE when asked (`?stage=&limit=&cursor=`, lib/applicationRows readListMode: no notes preview, ≤ 200 rows, a keyset cursor checked to the character), but a GET with none of those parameters, or with `?all=1`, is the full list exactly as before, previews included: a sweep that started receiving 50 rows would miss every other row and double them. /applications paints from the page and loads `?all=1` beside it. scripts/smoke-tracker-paging checks both. The owner's sweeps call GET /api/applications, POST /api/applications, partial PUT with { id, status, notes, job_description } and POST /api/applications/cv with { id, file }, and read and write exactly "Applied", "Screening", "Interview", "Rejected", "Withdrawn", "Ready to submit". Since 4 Nov (Chunk 15, the owner's call) a PUT moving a row that reached screening or further to Rejected, Withdrawn or Ghosted answers 409, "Needs the user's confirmation; set pending_outcome instead." with pendingOutcomeUrl, and the whole write is refused, notes and JD included: a sweep records it with PATCH /api/applications/{id}/pending-outcome, and the user confirms. Moving such a row to Applied or Ready to submit answers 409 too (errorType needs_move_back_confirmation), or those two writes would walk round the rule. An open status on a row that has ended (Screening on a Rejected row, say), or a step back on a live row (Screening on an Interview row), answers 202 with `message` and `pending_outcome`: nothing in that write lands, the notes and JD included, and the user sees "New activity from <company> — Reopen?" or "— Move back to Screening?". A sweep's company-name match can hit the wrong row (the owner has two rows for one company), so a sweep can no longer reopen anything or overwrite a closed row's notes. The answer carries applied: false, so a sweep should treat 202 as recorded, not as saved; the lines its notes add are quoted in the banner and land on the row only if the user reopens it, and its job_description is dropped until it writes again. Writing the status a row already has still lands. So the API answers in lib/tracker API_STATUS whichever spelling is stored, and pages convert to the keys on load. A first draft of Chunk 11 returned the keys from GET, which would have broken every sweep's reads at merge, before any data migration: the fix came only because the owner named the contract. `node scripts/smoke-sweep-contract.mjs` tests it on a real database; run it after anything that touches the applications route.

### Statuses change in two migrations, in this order, and applications has an updated_at trigger

Chunk 11 renames stored statuses to lower-case keys. The running release cannot read them, so it cannot be one migration: 20261103120000 only adds (tables, columns, a CHECK accepting both spellings, the stage trigger) and is safe under the old code; then the deploy; then 20261103130000 rewrites the rows. The CHECK keeps accepting old labels after that as a second safety. The stage history is kept by a trigger so any writer is recorded. Since 5 Nov (migration 20261105120000, the owner's call) it is append-only, on a direct write too: a sweep writing Screening on an Interview row had been silently taking it off the interview count. So an entry says the row was once there, never that it is there now: an ending in the list is not the row's ending (read the status), and a mis-picked stage stays and counts until the user takes it off in the row's ⋯ menu ("Remove X: picked by mistake", migration 20261105130000, a dated note in the same write) (lib/tracker stagesAfterMove mirrors the trigger for an open page). A funnel counts only the stages it names, so an ending in the list is never counted, and a count never drops: lib/plan buildFunnel counts a withdrawn or moved-back row at every stage it reached, and only leaves it out of the shares. lib/applicationStage reachedTab refuses the Closed tab, since that one reads the status. Two traps: `applications_set_updated_at` fires on every update, so a bulk rewrite without disabling it would reset updated_at on every row (both migrations disable it around their UPDATE); and a filter on the stored column must match both spellings (lib/tracker stageTabValues), or the CSV export silently drops rows until the rewrite runs. Test migrations on a throwaway Postgres first: `@electric-sql/pglite` runs real RLS, triggers and CHECKs in process, with a stub `auth.uid()` reading a setting, no Docker needed.

### Uploads lost every hyperlink target — "Gmail" printed as the email for five days

From 17 to 22 Oct 2026 every generated CV printed "Gmail" in the header: the user's uploaded CV wrote its email as a link labelled "Gmail", lib/parseCv kept only text (unpdf text items; mammoth extractRawText), the extraction model stored the label, and nothing between Customize and the download checked it — the PDF text-layer gate only checked that the email STRING was in the file, and "Gmail" was. About 42 applications went out with no way to reply. Now: parseCv writes link targets over labels (lib/linkTargets), extraction recovers an address from the CV text, lib/contactCheck holds every generation, and tests/cvRoundTrip reads the built files' header back on every build. Both styles print contact addresses since then (UKJI used labels — a text-only parser lost every address behind them). No stored data was rewritten: a stored "Gmail" stays until the user fixes it, and /app and the routes refuse until then.

### A mock that answers prose for every step hides whatever a step's output shape controls

`scripts/mock-model.mjs` first answered one sentence to the experience prompt, so a mocked run had no job headers and a test for "a swap leaves the headers alone" passed on nothing. It now answers the experience step by id, with the roles it was given. When a test asserts on generated structure, require the structure to exist (`headers.length > 0`) as well as be unchanged.

### Stale `.next` cache

If you see impossible or inconsistent behavior after a refactor (routes not updating, old code running, build errors that don't match the source), delete `.next/` and rebuild:

```bash
rm -rf .next && npm run build
```

Next.js 16's caching is aggressive. When in doubt, nuke it first.

### An unclosed brace in globals.css nests every later rule — silently

A scripted edit replaced a one-line `.cstLayout { … }` rule with `.cstLayout { max-width: 990px;` (no closing brace) on 13 Oct. Nothing errored — the build passed, Turbopack said nothing — but with CSS nesting every rule after that line became a nested rule under `.cstLayout`, so the game popup lost `position: fixed`, the auth card lost its layout and the harness's click on "Back to my CV" landed off-screen. After any scripted change to globals.css, count the braces (comments stripped) and expect a final depth of 0; a marker-based splice throws on a missing marker but cannot see a missing brace. Two related traps: the repo's files are CRLF, so a script that matches on `\n` finds nothing (normalise, then write the original line ending back); and a `.container > *` max-width rule reaches the game popup, which is a fixed dialog rendered as a direct child of the container — exclude `[role="dialog"]`.

### Chromium wraps a full-page capture taller than 8192px

Playwright's `fullPage` screenshot of the phone landing (10,284 css px) came back with the hero drawn a second time after ~8,200px — two independent critics reported "the page repeats", and the DOM had one hero. Chromium's capture surface is 8192px; past it the content wraps. Capture a page that tall at a lower `deviceScaleFactor` (0.72 keeps the phone landing under the limit) or in pieces; measure `document.documentElement.scrollHeight` before trusting a PNG's height. Headless Edge also needs `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist` for WebGL2, and SwiftShader renders the hero shader at a few frames a second — the frame check reads the canvas's own `data-hero-frames` counter rather than expecting 60 distinct frames.

### A site that opens in the browser can still fail in Node: the missing certificate chain

tresvista.com answered 200 to curl and to every browser but failed the research route with "Couldn't reach that site. Check the URL" (13 Oct). Its server sends only its own certificate, issued under Let's Encrypt's new Generation Y intermediate (YE1 → ISRG Root YE, cross-signed by ISRG Root X2). Browsers, and Windows' Schannel behind curl, fetch the missing links themselves through the certificate's "CA Issuers" pointer; Node's OpenSSL does not, so fetch() throws `TypeError: fetch failed` with the real code (UNABLE_TO_VERIFY_LEAF_SIGNATURE) buried in `cause`. lib/fetchPage now repairs such chains the way the browser does (see its header for the trust rules — the one that matters: never add a self-signed certificate obtained from the network, because `ca` entries that are self-signed become trust anchors). Diagnose a "correct URL that won't research" with `openssl s_client -connect host:443 -servername host` (look for "unable to get local issuer certificate" and a chain of one) and Node's `tls.connect` with `getPeerCertificate(true)`; badssl.com's incomplete-chain / expired / wrong.host / self-signed hosts are the reference cases, and the scratchpad's tls-check.mjs runs them all.

### A landing crop is only as wide as the page gives its element

The landing's journey frames are 1:1 crops (the harness's recapture.mjs: a viewport chosen so the element is exactly 480px wide, then a 480px clip). When the prep page lost its outer card on 13 Oct, the question became 528px wide at the same viewport and the 480px clip cut every quoted line at its right edge ("improving rea") — two critics called it a studio-level fail before anyone noticed. After any layout change to a captured page, re-run the capture and LOOK at the four JPEGs; the viewport per capture is a layout fact, not a constant. Two more lessons from the same day: compose each frame at its crop's own height (a fixed 480×320 sheet left a band of the wrong colour under a crop that ended early — "empty space inside its own border"), and run the browser harnesses one at a time — a frame check left running in the background hung on a SwiftShader canvas screenshot and its twenty headless Edge processes starved the machine for forty minutes (a type-check took ten, page loads timed out); kill such processes by command line (`--headless`) and give every harness run a hard `timeout`.

### Fallback-leakage trap

The download routes (`/api/download`, `/api/download-cover`, `/api/download-pdf`, `/api/download-cover-pdf`) receive user data in the request body. They must **never** fall back to hardcoded owner data. The pattern to follow:

```ts
// CORRECT — missing fields render blank
const contactName = profile?.name || "";

// WRONG — leaks owner data onto other users' CVs
const contactName = profile?.name || OWNER_NAME_FALLBACK;
```

There is no hardcoded CV anywhere in the repo to fall back to (the owner's dev-fallback file was deleted on 2026-09-27) — keep it that way: a missing field renders blank, full stop.

### PDF must have a real text layer — never rasterize it

An earlier version of this app generated PDFs by rendering the .docx with
`docx-preview`, snapshotting it with `html2canvas` into a `<canvas>`, and
dropping that canvas into the PDF as a JPEG (`src/lib/docxToPdf.ts`, removed).
The only real content in that PDF was invisible link-annotation rectangles
layered on top of a picture — **there was no text layer at all**. Every ATS
that parses a resume for text saw nothing. This shipped to production and
broke real users' job applications before it was caught.

The fix (`src/lib/buildCvPdf.ts`, `src/lib/buildCoverLetterPdf.ts`,
`src/lib/pdfText.ts`) generates the PDF server-side with `jsPDF`, drawing real
text (`doc.text(...)`) directly from the same structured content that builds
the `.docx` in `src/app/api/download/route.ts` / `download-cover/route.ts` —
not by converting rendered HTML into text. Both PDF routes
(`/api/download-pdf`, `/api/download-cover-pdf`) mirror their `.docx`
counterparts function-for-function: same density calc from `cvDensity.ts`,
same section order, same job-header/bullet/skills parsing — just drawn with
jsPDF's text APIs instead of building `docx` `Paragraph`/`TextRun` objects.

Consequences for anyone touching this:

- **Never reintroduce html2canvas/docx-preview for PDF generation.** If a
  future "PDF doesn't match Word exactly" complaint tempts you toward
  rendering-and-rasterizing again, don't — that trade (visual fidelity for a
  dead text layer) is exactly the bug described above, and it costs users
  real job applications, not just a cosmetic mismatch.
- Font is NotoSans, embedded from `src/lib/fonts/` (a real, extractable
  Unicode font; `next.config.ts` traces the files into the deployment), not
  Calibri — Calibri isn't redistributable/embeddable, and text correctness
  matters far more than matching Word's exact typeface.
- Body text and bullets are justified by `pdfText.ts`'s own line layout, to
  match the .docx's `AlignmentType.JUSTIFIED`; the skills "Label:" lines stay
  left-aligned on both sides.
- **jsPDF drops glyphs the embedded font lacks SILENTLY.** NotoSans
  Regular/Bold has no "→": a real download printed "GitHub→Vercel" as
  "GitHubVercel" — content loss with no error. `fixGlyphs()` in `pdfText.ts`
  substitutes ASCII fallbacks at the drawing choke points; extend its map
  before assuming a new symbol renders. Relatedly, never assume a date
  format: real CVs write "07/2022 to 09/2024" as readily as "Jul 2022 –
  Present", and every header/date detector (CvPreview, contentBudget,
  projectDate) must accept en-dash, "to", month-name and MM/YYYY forms —
  an unrecognised format used to blank the preview's whole Experience
  section.
- **Every download now runs that extraction itself** (`lib/pdfTextCheck`, both PDF
  routes): a file whose text layer lacks the name, the email or the words is
  refused with a 500 and the reason, and the previews show it. Keep the check
  in front of the response; never move it behind a flag.
- **Any change to the PDF generators must be verified by actually extracting
  text back out of the generated PDF** (e.g. via `unpdf`, already a
  dependency, used elsewhere for parsing uploaded resumes) and confirming the
  real content comes back — not just that the code compiles or "looks right"
  visually. That check is what would have caught the original bug
  immediately, and its absence is why it shipped.

### The in-browser voice is too slow on integrated GPUs

Measured 29 Sep on the owner's laptop (Intel Gen-9, WebGPU, Edge): Kokoro via HeadTTS makes speech at ~0.35× real time (12–13 s for a 4.5 s sentence, fp32 and fp16 alike), WASM q8 ~0.1×, Node CPU fp32 0.5–0.9×; the "3× real time" figure needs a stronger GPU. Hence the adaptive voice: `suggestedVoice` never offers Kokoro on an Intel adapter, and `loadKokoroVoice` times a real sentence and falls back below 1.2×. HeadTTS's stock connect timeout (10 s after the last progress message) is too short for a first WebGPU compile — the vendored copy takes `connectTimeoutMs`.

### TalkingHead from npm is not the TalkingHead that works here

The npm 1.7.0 release lacks the meshopt decoder (compressed avatars fail to load) and its `import(moduleName)` for lip-sync modules breaks the Turbopack build (module-not-found on the whole page). The GitHub source (commit b3e277b) is vendored in `src/vendor/talkinghead` with that one import marked `webpackIgnore`/`turbopackIgnore`; the English lip-sync module is imported and registered by hand (`head.lipsync.en`). `three` stays on npm. `src/vendor/**` and `public/vendor/**` are lint-ignored.

### Building avatars: a renamed skeleton is not a TalkingHead skeleton

TalkingHead's poses are absolute local rotations recorded on a Mixamo rig, so a Rocketbox (3ds Max Biped) avatar needs Mixamo's bone FRAMES, not just its names. Biped's head bone points forward at the face: renamed only, the head pose tipped the face to the ceiling (30 Sep). `scripts/avatars/build_rocketbox.py` therefore gives the torso the reference rig's rest frames (aiming Spine2 at the neck instead leaned it 18° back and every pose hunched the chest), aims each limb bone at its child joint (so a posed arm hangs where the reference's does whatever the A-pose angle), points the eyes up with Z forward, reparents the clavicles to Spine2 and the thighs to Hips, and takes the rolls from TalkingHead's add-on. Compare frames by importing TalkingHead's `brunette.glb` in Blender and printing each bone's Y/Z axes. Four more traps, each found by looking at a render: the Rocketbox FBX carries an animation that keys the armature's 0.01 scale and 90° turn, which puts them back after `transform_apply` unless the animation data is cleared first; glTF reads a specular texture's ALPHA channel and Rocketbox's specular maps are RGB, so every surface rendered at full specular (pale plastic skin — the script turns them into roughness maps); TalkingHead's ACES tone mapping bleaches skin, so the stage switches to neutral; and TalkingHead's camera stands a fixed number of metres away, so scaling a figure up to 1 m hips (the add-on's own step) made Daniel 2 m tall and larger in frame than Emma — keep real size. `gltf-transform optimize` needs `--simplify false` (morph targets break) and `--flatten false --join false` (flattening removes the "Armature" node; TalkingHead only warns and falls back). Build from a short folder: Windows' 260-character limit breaks Blender extension installs.

### Word dates end at the text column, and the column moves with the density

The .docx right-aligns every date (experience, projects, education) with a right tab stop. Until 29 Sep that stop was a fixed 9026 twips — the text column only for 1-inch margins — while `lib/cvDensity` sets margins of 1080 / 900 / 810 / 720 twips, so every date in every Word download ended 0.5–1 inch short of the justified text (the PDF, which uses `cursor.contentWidth`, was exact). The stop is now `textColumnWidth(d)` = page width − both margins, and the "does the title fit beside the date" estimate uses the same width. Measure alignment from the file, not by eye: `word/document.xml`'s `w:tab w:pos` against `w:pgSz` − `w:pgMar`, and the PDF text items' right edges.

### The @@JOB@@ marker system

The experience section goes through a two-step rendering pipeline:

1. Claude outputs experience as plain text: `Role Title | Employer | June 2024 – Present`
2. `CvPreview` renders this as `<p class="cvJobHeader">` elements (role left, date right)
3. When the user clicks "Download Word", `CvPreview.downloadWord()` walks the live DOM and converts each `cvJobHeader` element into `@@JOB@@<role>@@<date>` — this captures any inline edits the user made
4. `/api/download` receives this string and `textToParagraphs()` parses the `@@JOB@@` markers into bold, tab-aligned Word paragraphs

**If you change the experience format or the DOM class names, you must update all three sides** — `CvPreview.collectPayload()` (the emitter), `textToParagraphs()` in the download route and `drawTextBlock()` in `buildCvPdf.ts` (the parsers). A mismatch will silently produce plain-text job headers in the output instead of the formatted bold version. The emitter strips a literal `@@` from role/date text so an inline edit can't corrupt the marker.

### The **bold** contract

`**span**` (multi-word allowed) is how bold travels between the pipeline and
the renderers. `lib/markdownText.ts#parseBoldSegments` is the ONE parser: the
preview renders spans as `<strong>` (renderInline) and `collectPayload()`
reads them back to `**…**` (readInline), while `buildRuns` (docx) and
`parseWords` (PDF) build real bold runs from the same segments. Touch any of
the three and keep them in lockstep — and never "clean" `**` out of a
renderer again: stripping it in the preview silently flattened bold for every
download, because the DOM read IS the wire. A markdown-formatted master CV is
a separate concern: that is cleaned once, at save time, by `stripMarkdown`
on /customize.

### Projects are keyed by index, not name

The projects AI step returns `{ "0": [...bullets], "1": [...] }`. The index corresponds to the order of `profile.projects` (extracted from the master CV). If a user's projects change order or count, old tailored project bullets will be mismatched. Saving a new master CV on `/customize` clears the tailored result in the workspace for that reason. In the preview, each project wrapper carries `data-proj-index` and `collectPayload()` matches on it — never on DOM position, which a stray `<div>` from contentEditable would shift. `normalizeProfile()` deliberately never filters projects out for the same reason.

### Dynamic route segments: `params` is a Promise, and `.next/types` goes stale

`/applications/[id]/prep` is the app's first dynamic segment. In Next 16 a page's `params` prop is a `Promise` — a client page reads it with `use(params)` from React, not by destructuring. After adding a new route, `npm run typecheck` can fail inside `.next/dev/types/validator.ts` with "Type '"/applications/[id]/prep"' is not assignable to type 'LayoutRoutes'": the dev server regenerated `.next/dev/types` but the last production build's `.next/types` predates the route. `npm run build` (or deleting `.next/`) regenerates it; the app source is fine.

### An exhausted provider account is a 400, not a 402

Anthropic reports a zero balance as a **400 `invalid_request_error`** — "Your
credit balance is too low to access the Anthropic API" — which reads like our
request was malformed. On 2026-09-24 the owner's balance hit zero and every
tailor on production answered a bare `500 {"error":"Tailoring failed"}`:
nothing told the user it wasn't their account, and nothing pointed at the
answer the app already has (their own free OpenRouter key in Settings).

`lib/providerErrors.ts#looksLikeBilling` (import-free, tested) recognises it
across all three adapters, `lib/claude.ts` throws `ProviderCreditError`, and
`/api/tailor` + `/api/analyze` answer **503 with `errorType: "provider_credit"`**
so `/app` can show the dedicated notice with a Settings button. Two things
matter if you touch this:

- **`swallowStep()` must re-throw it**, exactly as it does `ProviderRateLimitError`.
  Otherwise credit running out mid-run degrades to an empty section and the
  user gets a CV with a silently blank Skills or Experience block.
- **Keep the predicate narrow.** A provider 400 is normally OUR bug; only an
  explicit billing phrase or a 402 counts. Mislabelling a malformed request as
  "you're out of credit" sends the user to buy something they don't need.

The quota refund is what stops the user paying for it — verified for real
during that outage: `tailor_count` and `claude_tailors_used` both stayed 0
across two failed runs.

Since Prompt 8 (24 Sep) the 503 is the LAST resort: `lib/fallbackRoute`
retries the run once on the user's own OpenRouter key (or the deployment's,
on the unlimited path), and the pre-check and profile extraction do the
same, so a user who has saved the key never sees the notice at all — the
run just says it used OpenRouter.

### OpenRouter's free router picks reasoning models — budget for the thinking

The first fallback runs on the owner's key all died with "Model returned
invalid JSON after repair retry (0 chars)". `openrouter/free` routes to
reasoning models (cohere/north-mini-code, nex-n2.5) whose thinking counts
against `max_tokens`: at 2,000 the JD analyzer returned EMPTY content and
9,000 characters of `reasoning`. The adapter therefore uses a 6,000-token
floor (`OPENROUTER_MIN_TOKENS`), sends `reasoning: { enabled: false }`
(measured on the analyzer with cohere/north-mini-code: 5 s off, 44–77 s at
"low"/"minimal" effort, all valid JSON), still reads a JSON answer out of
`message.reasoning` when `content` is empty, retries once at double the
budget on a cut-off or empty answer, and pulls a balanced JSON value out of
surrounding prose before spending the repair call. The default model is a
chain (`OPENROUTER_MODEL_CHAIN`: cohere/north-mini-code → gemma-4-26b →
openrouter/free; the auto router alone landed on a 160–300 s model), each
call has a 150 s abort, every model-calling route declares `maxDuration =
300`, and a run on OpenRouter is **fast mode** (`fastMode` in the response):
the four polish retries — title, bullet lint, claims rewrite, letter
proper-noun rewrite — are skipped, every deterministic guard still runs,
and (since 30 Sep) so does the summary/letter fact check, on a deadline.
`OPENROUTER_MIN_TOKENS` floors every call at 6,000 tokens, so a "reduced
maxTokens" on that path changes nothing — send fewer sentences and set
`timeoutMs` instead (lib/claude), which also switches off the double-budget
retry.
Two limits the code cannot fix: an OpenRouter account with under $10 of
credit gets **50 free-model requests a day** (a tailor is ~10; the 429 body
says `free-models-per-day` and the app now says so — `openRouterLimitMessage`),
and most other free models answer 429 "temporarily rate-limited upstream"
most of the day.

### SWC drops the space after a JSX expression that contains a template literal

`{n === 1 ? "One said" : \`${n} said\`} something it doesn't` rendered "2 saidsomething" on 26 Sep, and two older quality lines ("One bullet carriesno number") had shipped the same way: when the text after an expression wraps onto a new line and the expression contains a template literal, the compiled child loses its leading space (the bundle showed `"something it doesn't show:"`; a plain-string expression before the same text kept it). Put the space in explicitly — `{…}{" "}` — whenever text follows such an expression.

### A worktree of this repo cannot build on a junctioned node_modules

To measure "before" on a deployed commit without disturbing the working tree, `git worktree add --detach <scratch dir> <sha>` plus a directory junction to the main `node_modules` fails in Turbopack ("Symlink [project]/node_modules is invalid, it points out of the filesystem root"). Setting `turbopack: { root: "C:/Users/shekar" }` in the WORKTREE's own `next.config.ts` (never committed) lets it build; run it with `next start -p 3101` and point the eval at it (`EVAL_BASE=http://localhost:3101`).

### React Compiler: a const declared after the function that closes over it costs two lint errors

`npm run lint` runs the React Compiler rules. A `const` computed in the
component body but declared BELOW a hoisted `async function` handler that
reads it (fine at runtime — the handler runs later) makes the compiler give
up on every manual `useMemo` above it ("Compilation Skipped: Existing
memoization could not be preserved", reported twice, with a misleading
"this dependency may be mutated later" pointing at an unrelated memo dep).
Declare run-derived values right after the state they read, above the
handlers (`runSectionOrder` in `app/page.tsx` is the example). The same error
appears when a value is put in an object or closure ABOVE a memo that depends on it,
even a plain number: `resolveCount(s, { pageTarget: onePageTarget })` above the
`quality` memo cost it (4 Nov), so that line sits below the memo. The lint
baseline is 17 problems (27 until the 27 Sep dedupe removed the `any`s in the two CV builders' pre-pass); a change that moves it is a change to look at.

### A claims rewrite must see the full sentence, not the display excerpt

`checkClaims()` violations carry `claim`, an `excerpt()` cut at 120 characters
for the notice. The tailor route used to hand that excerpt to `claimsFixPrompt`;
on the owner's summary (25 Sep) the cut fell before "RAG", the model was asked
to remove a skill it could not see, returned the line unchanged, and the
download stayed blocked after a paid run. The route now passes every full
sentence from `sentencesMentioning(text, skill)` plus how the skill is written
(`distinctiveTokens`, e.g. "RAG" for "RAG and knowledge retrieval"), and the
matcher folds "retrieval-augmented generation" to "rag" so a rewrite cannot
keep the skill spelled out. The block message beside Download says the fix is
an edit in the preview, re-checked in the browser for free — never another
tailor. (The matcher's light morphology also folds "ragged"/"rags" to "rag";
pre-existing and harmless on real CVs.)

### Rate limiting is two layers, and one of them is optional

The DB quota RPC (fail-closed, `/api/tailor` only) and the Upstash burst gate (fail-open, every Claude-spending route) are different things — see *Rate limiting — two layers*. If burst limiting "isn't working", the first check is whether `UPSTASH_REDIS_REST_URL`/`TOKEN` are set in that environment; a one-time `[apiRateLimit] … DISABLED` warning in the logs is the tell. The old in-memory per-IP limiter is gone — don't recreate it.

### OneDrive .next corruption

The project lives on OneDrive. OneDrive's sync process corrupts `.next/` — symptoms include impossible TypeScript errors, stale routes running after edits, or build outputs that don't match the source. Delete `.next/` and rebuild before investigating any such anomaly.

### A write after a confirmed close clears its Undo

A confirmed close stores `undo_snapshot`, and the trigger of migration 20261105120000 clears it on the NEXT change to the row, whoever makes it. PUT's append_note is normally a second UPDATE after the main write (the RPC append_application_note), so the first build of "Log outcome" (Chunk 26: a close and a note in one request) would have ended the row and then wiped its own Undo a few milliseconds later, with every unit test green. The route now writes the line INSIDE the close's own UPDATE (composed from the notes just read, guarded by that read's updated_at like every note the server composes, so an append landing in between is a 409 and not an overwrite) and keeps the stamped line as `undo_snapshot.note`; lib/closing undoWrite takes exactly that line back with the close, or a rejection logged on the wrong application would stay in its notes. Only a write that carries a snapshot does this: a sweep's status + append_note is unchanged. Anything new that writes to a row straight after a confirmed close must either join that write or accept that Undo is gone; scripts/smoke-log-outcome.mjs checks both on the real database.

### A stage history that can be corrected can also be used to walk round a rule

Until 5 Nov the stage trigger dropped later stages on a move back. The first Chunk 15 guard read stages_reached and refused only endings, so PUT "Applied" then PUT "Rejected" ended a screened row with no one's word and erased it from the count (found 4 Nov by review; every test passed). The history is append-only now, which closes that door at the source, but the lesson stands: any rule that reads a column must also hold the writes that change it. The same review found closed_at writable on its own: a guard on the status says nothing about the columns beside it, so lib/closing decideClosingWrite decides all of them in one place.

### A text-rewriting guard must act only on shapes it can be sure of

Chunk 17's guards cut words out of generated summaries and letters (lib/factGuard guardRoleStatus, lib/roleTitle stripAppliedFor) and judge suggestions (lib/suggestionCheck). Three fresh reviews in a row (5–6 Nov 2026) found 13, then 17, then 15 defects, most of them regressions introduced by the previous round's regex patches: each widened pattern ate a new kind of true text ("with two years' …", "at the BBC", "at J.P. Morgan"), and each narrowed one let a false claim through. A fourth review found 13 more, half regressions again, and what ended it was taking the surgery away: the placement guard now only DETECTS (a sentence that is nothing but the false claim goes, every other is kept as written and flagged for the user, and a phrase they want gone for good goes in their own retired-wording list), and the applied-for strip touches only the one shape the tailors wrote, at the end of a sentence. The rule: act only where the shape is unambiguous, and otherwise leave the text EXACTLY as it is and say so — never half a sentence, never a fact handed to the wrong subject. A fifth review (6 Nov) found 12 more, ten of them regressions of round four's narrowing; after it the loop stopped, because the branch was safer than live and every input was a test. What round five settled, for the next person tempted to widen a pattern: the sentence split never breaks after an abbreviation or an initial ("e.g. React", "Dr. Patel", "J. Sainsbury") in either guard; Education ends only at a heading naming another section ("UNIVERSITY OF BATH" and "Relevant modules:" are still Education); a role named only in a dated note in brackets is dated by the note; an intent exempts a claim only when nothing but a few governing words ("to spend", "on doing") stand between them; the gap read's second words of a product never include a common use ("SQL query optimisation" is asked), and a capital in a sentence-case term, or any non-practice word in a title-case one, is part of the name ("Docker Swarm orchestration", "Azure Data Factory"). A sixth review (of round five) found 9 more, 8 of them regressions again; the fixes this time lean each guard the SAFE way instead of narrowing it further: a suggestion that can't be ruled honest is held (it only moves to "Needs your evidence"), so "put it / mention it / name it" counts as claiming the quoted term again and a purpose stops at ", then / ideally / and"; a placement sentence that can't be ruled intent is flagged, never removed, and intent is now ruled out only by a past verb, "since", or a word hanging the claim on the past (from, after, during, skills, experience) rather than by an allow-list; the applied-for strip leaves a sentence exactly as written when what is left would be a fragment; dates written only in brackets date the role; in Education every heading ends it except one naming an institution or course part; the gap read never reads title-case words as a product name. Every reviewer's input is pinned in tests/chunk17Review*.test.ts; run them after any change to these files, and send a fresh reviewer the diff (not your reasoning) before merging one.

### A list must never carry a version a write can send

The first Chunk 21 build guarded notes replaces with `if_updated_at` and still left the 10 Nov wipe open (found by the fresh review): the tracker list sent `updated_at` on every row that reached screening (for the Live order), beside a 120-character `notes_preview`, so a sweep that read the list could send the preview back with a valid version and pass. The list now sends `updated_minute` (whole minutes; lib/applicationRows toListRow), and a version comes only from GET ?id=, which returns the full notes with it. Any new optimistic-concurrency field must come from the same read as the text it protects.

### Two neighbours with the same React key leave the old one on the page

A finished CV said "Kept 10, reworded 2, left out 0" twice (27 Dec 2026, the design audit; JH-127). `<WhatChanged key={previewKey}>` and `<CvPreview key={previewKey}>` were neighbours in app/Document. When the key goes from 1 to 2, React files the old children by key, the second "1" replaces the first in that list, and only the ones on the list are taken off the page. So each new CV left one more copy of the line, with buttons that worked on the old CV. React says so in the console ("Encountered two children with the same key"), in development only. When two neighbours must both start again, give each its own key (`changes-1`, `1`). tests/whatChanged checks this pair.

### React hands a <details>' onToggle the toggles of every <details> inside it

"Restore previous notes" is a <details> whose onToggle loads the versions, and each version is a <details> of its own. Opening a version reloaded the list (10 Nov, found by the browser test): React delivers the inner element's toggle to the outer handler, so the list re-rendered and the version just opened came back shut. A handler that acts on its own opening checks `e.target === e.currentTarget` first.

### Append-only changes what every reader of the history may assume

Making stages_reached append-only broke nothing at compile time and passed every test, and a fresh review on 5 Nov found the readers that had quietly relied on it shrinking: Submit on a row moved back to unsent answered 409 as a "move back", a row rejected then reopened showed under Closed with Include past stages on, a moved-back row counted as both "here now" and "went further", and a Pipeline count still fell when an Interview row was withdrawn, which the code had always done but the dialog now promised it wouldn't. When a stored list changes meaning, grep every reader and ask what each one assumed.

### Preferences are written whole, and a failed read looks like "no settings"

`user_settings.preferences` is one JSON value written whole, and `getUserSettings` used to answer a failed read with the same empty shape as a new user. So one flaky read followed by any toggle on Customize wrote defaults over the user's cards, pins, links and wording list (found 4 Nov reviewing Chunk 14). A failed read now sets `readFailed`, lib/cvStore refuses every settings write until a read succeeds, and Customize's updatePrefs starts from a ref holding the latest value, not the closure's. Keep both: the closure version also lost a toggle made during a save's await.

### The preview's wire format must not go back into `result`

`CvPreview.collectPayload()` answers experience as `@@JOB@@Role | Company@@Date`. Anything that writes the edited document back into `result` must convert it first (`editedSections()` on /app, as Fix it and Swap do): feed it straight in and the next read strips `@@` and the file prints "JOBSoftware Engineer". The same goes for the letter's date line, which comes back on every read.

### Reading a preview must never blur what the user just clicked

`CvPreview.collectPayload()` and `CoverLetterPreview.collectText()` blurred `document.activeElement` to commit an edit in progress. `/app` runs the claims re-check (`recheckClaims`, which calls both) a tick after focus LEAVES a preview — by then the active element is whatever the user clicked next, the JD box, so it was blurred ~17 ms after the click and every keystroke went to `<body>` (found 27 Sep through an intermittent editable-contract failure; a focus log showed `focusin TEXTAREA#jd` then `focusout TEXTAREA#jd → null`). Both now blur only an element INSIDE their own preview. That was not enough for the Tab key, which moves inside the preview: the re-check took the focus from the part just reached, so the first Tab into the CV ended on `<body>`. Since JH-129 the re-check reads with `keepFocus`, as the draft does.

### Vercel refuses request bodies over 4.5 MB

A serverless function on Vercel never sees a request body over 4.5 MB: the platform answers `413 FUNCTION_PAYLOAD_TOO_LARGE` in plain text first (found 27 Sep by a 6 MB upload test on production that answered 400 locally). Every CV upload therefore caps at `MAX_UPLOAD_BYTES` (4 MB, lib/limits) — the multipart wrapping still fits under the platform's cap, so every refusal is the app's own `UPLOAD_TOO_LARGE` — and both upload boxes (CvUpload, SentCvBlock) read a 413 as that same message instead of failing to parse it as JSON. Anything that uploads larger files must go browser → Storage directly (a signed upload URL), not through a route.

### pdf.js empties the buffer it reads

`lib/parseCv` hands a PDF's bytes to pdf.js (through `unpdf`), which transfers — detaches — the underlying ArrayBuffer: afterwards the caller's `Uint8Array` has length 0. `/api/parse-cv` never noticed (it only wants the text), but `/api/applications/cv` read the text and then uploaded the same bytes, so every PDF was stored as an empty file while `.txt` files were fine (27 Sep, caught only because the test compared the downloaded bytes). Parse a copy (`bytes.slice()`) whenever the bytes are needed after reading them.

### A shell-quoted node -e mangles backslashes; a backreference became a control byte

A `\1` in a regex written through `node -e '…'` inside a Bash command arrived in the file as the byte 0x01 (JS reads `"\1"` as a legacy octal escape), which the Read tool does not show and the Edit tool cannot match. Write regex-bearing lines with the Edit/Write tools, or build the backslash with `String.fromCharCode(92)`; grep the file with `cat -A` when a regex behaves impossibly.

### Supabase forbids direct DML on storage.objects from SQL

A SECURITY DEFINER function that ran `delete from storage.objects where …` raised "Direct deletion from storage tables is not allowed. Use the Storage API instead." on production (1 Oct, found by the post-deploy probe of /api/account/delete: every deletion answered 500, nothing was deleted). Remove files through the Storage API as the user (`supabase.storage.from(bucket).remove(paths)`, the bucket policies apply) and keep SQL to the public and auth tables — migration 20261001140000 is the fix.

### A PostgREST bulk insert needs the same keys on every object

Seeding tracker rows with one POST of an array answers `PGRST102 "All object keys must match"` when one row carries `followup_date` and another does not. Build every object from one key list (`null` for the absent ones) — the smoke harness's seeds do.

### A prep pack under four questions is not a pack

`normalizePrepPack` bounds a pack to 4–10 questions; a mocked `prep_pack` with three questions renders as "no pack yet" and a harness waiting for its question text times out. Fixtures carry four.

### A stopped `next start` can keep its port

Stopping the background shell that ran `npx next start -p 3100` can leave its `node … next start -p 3100` child alive. The restart then fails with `EADDRINUSE` while the OLD build keeps answering on the port — on 27 Sep it answered 404 for a route the new build had just added, which looked like a routing bug. Before restarting, find the listener (`Get-NetTCPConnection -LocalPort 3100 -State Listen` → `OwningProcess`, confirm its command line) and stop that process. Deleting `.next/` under a running server doesn't stop it either.

### Supabase key format changed

Supabase projects now issue `sb_publishable_...` (formerly "anon key") and `sb_secret_...` (formerly "service role key"). The env var in this project is `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — note it is NOT the legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY` name. If you see auth failures after a project reset or key rotation, check the env var name and value both.

### proxy.ts runs in the Node.js runtime — and must NOT declare it

In Next.js 16 the proxy file (`src/proxy.ts`, formerly middleware.ts) runs on the Node.js runtime by default, which is what `@supabase/ssr`'s cookie handling needs. **Do not add `export const runtime = 'nodejs'` to it** — per `node_modules/next/dist/docs/.../proxy.md`, setting the `runtime` option in a proxy file throws at build time. (An earlier version of this note said the opposite.) `next.config.ts` must not force Edge globally either.

### PostgREST resolves an RPC by its argument names

`POST /rest/v1/rpc/<fn>` with the wrong parameter set (or an empty body for a function that has parameters) returns `PGRST202 "Could not find the function"` — which looks exactly like the function not existing. When probing whether an RPC exists, send the real argument names (a zero UUID is safe for the counters: they answer `profile_not_found`/`forbidden` without touching anyone's quota).

### Supabase function grants: revoking from PUBLIC alone is not enough

On Supabase, a newly created function gets EXECUTE granted to `anon`,
`authenticated` and `service_role` **explicitly** via default privileges — not
only through the `PUBLIC` pseudo-role. `revoke ... from public` therefore
still leaves `anon` able to call the RPC over `/rest/v1/rpc/*`. Revoke
`from public, anon` by name (compare `20260830120000_quota_refunds.sql`,
which shipped without `anon` and needed `20260831150000` to close it —
`get_advisors` is what caught it).

Corollary in the other direction: a column-level SELECT revoke can break
WRITES. PostgREST's upsert (`resolution=merge-duplicates`) emits
`ON CONFLICT … DO UPDATE SET col = excluded.col` for every supplied column,
and Postgres requires SELECT privilege on any column read through
`excluded.*` — so revoking SELECT on a column the app upserts fails the whole
save with 42501, even though the app never reads that column back. Revoking
SELECT(key_enc) on `user_api_keys` broke `/api/keys` exactly this way
(`20260831140000`, withdrawn by `20260831160000`). Test grant changes with a
real authenticated request through PostgREST, not by reasoning about reads.

### Migrations are manual, so the code tolerates a missing column

`applications.tailored_cv` was added in a second migration. Until it's applied, PostgREST reports the column as `PGRST204` on writes and Postgres as `42703` on reads. `/api/applications` handles both: it inserts without the snapshot (returning a `warning` the UI shows) and reads the row without it. Follow that pattern for any future additive column — the alternative is a tracker that stops working entirely because one statement wasn't pasted into the SQL editor.

### Testing the API without a browser

`SUPABASE_SECRET_KEY` (in `.env.local`, never read by `src/`) lets a local script create a throwaway user through the auth admin API, sign in with the password grant, and build the `sb-<ref>-auth-token` cookie the way `@supabase/ssr` does (`"base64-"` + base64url JSON, chunked at 3180 chars into `.0`, `.1`…). With that cookie every route can be exercised end to end against `npm run dev`, including extracting text back out of the generated PDFs with `unpdf`. Skip the tailor/analyze/extract-profile bodies that would reach a model — test their guards only.

### Unit tests: node:test, explicit files, no `@/` in tested modules

`npm test` runs `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test tests/atsMatch.test.ts tests/companyMatch.test.ts` — Node's own runner with type stripping, no dependency but one (@electric-sql/pglite, devDependencies, which tests/safeNotesMigration uses to run a migration on a real Postgres). Three things bite: (1) the file list must be explicit — a directory or glob argument silently reports `tests 0` and passes; add every new suite to the script; (2) imports inside `tests/` need the `.ts` extension (`tsconfig` has `allowImportingTsExtensions` for this; legal because `noEmit` is on); (3) Node resolves no `@/` alias, so a module under test must import nothing through it — `lib/atsMatch.ts` and `lib/companyMatch.ts` are import-free on purpose. The warning flag silences the "module type not specified" reparse notice for a package without `"type"`.

### PostgREST answers 1000 rows per request, whatever `.limit()` says

Supabase's `max-rows` caps every request at 1000 silently: no error, no warning, just a short answer. On 2 Nov 2026 the owner reached 1,013 rows: the tracker, the CSV export (no limit set) and insights (`.limit(2000)`) all stopped at 1000, and a `.limit()` above the ceiling looked as if it protected against exactly this. Read through lib/applicationRows readApplicationPages. A list that grows with the user also meets Vercel's 4.5 MB response limit (see *Vercel refuses request bodies*), which is why the list carries no full text.

### A page on a timer must throw when its read fails, except in a build

A static page with `revalidate` is replaced by whatever the next run returns. Catch a database error there and return an empty list, and a full page becomes an empty one for the whole interval. Throw instead: Next (16.5) keeps the last good page, answers from it at once and tries again within 30 seconds. In a build there is no last page and a thrown error stops the release, so there the error becomes an empty list (`process.env.NEXT_PHASE === "phase-production-build"`), and the empty page asks for a shorter life with an `unstable_cache` of 600 seconds, because Next takes the lowest time on the page. Checked with `next start` and a stand-in database that was down, failing, hanging and empty, not on Vercel itself (JH-130, lib/publicJobs).

### A page's own openGraph replaces the site's whole card, picture included

`openGraph: { title }` on a page drops the root layout's image, address and site name, and `twitter` keeps the root's title. Without any card of its own a page carries the home page's `og:url`, so LinkedIn sends people to the home page. Give both blocks the title, the description and `images: "/opengraph-image"`, and `openGraph` its `url` (JH-130).

### A link to `#something` on Tailor is a press on Back

The browser fires `popstate` when only the hash of the address changes, and `useScreens` on `/app` listens to it. A plain `<a href="#content">` threw the user from the finished CV to the first screen. `SkipLink` keeps the `href` for what it says and moves the keyboard by script (JH-129). Do the same for any other link inside that page.

### A token made of another token keeps the value of the place where it is written

`--focus-ring: 0 0 0 2px var(--amber)` on `:root` is worked out there, so a paper page that sets its own `--amber` still got the ring of the dark look. Write such a token again where the look changes: the one list under `[data-look="verdict"]` in `design.css` (JH-129). That list is also the only place where the older names (`--amber`, `--danger`, `--muted`...) get their paper colour, but for the menu bar of Today and Jobs, which has a short list of its own in `today.css`. There were three copies, and two of them had no colour for an error: 1.9:1 on Applications and in Tailor.

### A 15k-character filter can't ride in a PostgREST URL

`.eq("job_description", jd)` puts the value in the query string, and a real JD blows the gateway's URL/header limits. Exact-match lookups on long text go through an RPC with the value in the POST body — `find_applications_by_jd` is SECURITY INVOKER so RLS still applies (plus an explicit `user_id = auth.uid()`). Same reason the research route posts URLs rather than filtering on them.

### Turbopack's CSS parser rejects `::highlight()`

A `::highlight(name) { … }` rule in `globals.css` makes `next build` print "Parsing CSS source code failed" as a warning. The claim-check highlight rule is therefore injected at runtime from `app/page.tsx` (a `<style>` element, created only when `CSS.highlights` exists). Keep it that way until Turbopack's parser learns the pseudo-element.

### `lib/claims.ts` imports `./atsMatch.ts` with the extension

Node's test runner needs the `.ts` extension on a relative import (`allowImportingTsExtensions` makes it legal), and Turbopack resolves the explicit path fine in `next build`. Keep tested modules importing each other only this way — an `@/` alias breaks `npm test`.

### Test Postgres permissions via PostgREST, not the SQL editor

`SET LOCAL ROLE authenticated` in the Supabase SQL editor does NOT replicate how PostgREST enforces the role. Column-level REVOKE tests run there will show the wrong result. The only authoritative test is a real browser request using the app's session cookie. Use DevTools → console with `createBrowserClient()` and attempt the operation directly.
