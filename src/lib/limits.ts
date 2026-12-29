// Input size limits shared by the API routes and the pages that pre-check
// them. One definition so the client counter, the route guard and the parser
// can never disagree.

export const MAX_JD_CHARS = 15_000;
export const MAX_CV_CHARS = 20_000;
// An advert pasted on /try, with what the job site puts around it (JH-150).
export const MAX_ADVERT_CHARS = 20_000;
// The largest file a CV upload takes (Customize and the tracker). Vercel
// refuses any request body over 4.5 MB before the route runs, with its own
// plain-text 413; at 4 MB the multipart wrapping still fits, so every refusal
// is the app's own and says why.
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const UPLOAD_TOO_LARGE = "That file is larger than 4MB. Upload a smaller file.";
export const MAX_COVER_LETTER_CHARS = 10_000;
// Raised from 2,000 on 10 Nov 2026 (Chunk 21): notes are append-only for the sweeps now, and a
// tailored row started at exactly 2,000 (the Applied notes), so no line could ever be added.
export const MAX_NOTES_CHARS = 10_000;
// What /app's Applied button writes into a new row's notes, leaving room for the sweeps' lines.
export const MAX_APPLIED_NOTES_CHARS = 2_000;
export const MAX_FEEDBACK_CHARS = 2_000;

// The four document routes take the whole preview in one JSON body. A real
// CV payload is a few tens of KB; anything past this is not a document.
export const MAX_DOCUMENT_BODY_BYTES = 512 * 1024;

// Free-tier quotas — enforced by /api/tailor's SECURITY DEFINER RPCs and
// displayed by the usage chip (/app), the account card (/settings) and the
// landing page. One definition so the UI can never promise a different
// number than the server enforces.
export const DAILY_TAILOR_LIMIT = 3;
export const CLAUDE_LIFETIME_LIMIT = 3;

// Advanced customization: the pasted pool of ALL the user's projects
// (master_cvs.projects_pool). Enforced by /api/tailor and the /customize panel.
export const MAX_POOL_CHARS = 15_000;

// Stage 4: an interview prep pack (applications.prep_pack) after normalization.
// The per-field caps in lib/prepPack.ts keep a full 10-question pack well
// under this; the routes check the serialized size once as a backstop.
export const MAX_PREP_PACK_JSON = 80_000;

// Brief 2: per-user settings sent along in request bodies (user_settings).
// The eligibility profile is a handful of enums and short lists; the claims
// registry is up to 80 skills. Checked as serialized JSON on the server.
export const MAX_ELIGIBILITY_JSON = 4_000;
export const MAX_CLAIMS_JSON = 12_000;

// A posting under this many characters is usually a fragment - eligibility
// conditions sit at the bottom of real ads. The pre-check warns; it never
// blocks (the number itself lives with the detector in lib/knockouts.ts).
export const JD_PARTIAL_NOTICE =
  "This looks like only part of a job description (under 1,500 characters). The requirements are usually at the bottom of the advert. Tailoring from part of one gives a general CV. Paste the whole job description before you use a tailored CV.";

export const JD_TOO_LONG = "Job description is too long (max ~15,000 characters).";
export const CV_TOO_LONG = "CV is too long (max ~5 pages / 20,000 characters).";
export const POOL_TOO_LONG = "Project list is too long (max ~15,000 characters).";
