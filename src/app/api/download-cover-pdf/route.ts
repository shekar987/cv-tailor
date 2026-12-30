import { workplaceReferences } from "@/lib/letterReady";
import { NextRequest, NextResponse } from "next/server";
import { signedIn, unauthorized, readJsonBody, invalidBody, declaresMoreThan, payloadTooLarge } from "@/lib/routeAuth";
import { buildCoverLetterPdf } from "@/lib/buildCoverLetterPdf";
import { MAX_COVER_LETTER_CHARS, MAX_DOCUMENT_BODY_BYTES } from "@/lib/limits";
import { documentRules, retiredRefusal } from "@/lib/documentGuard";
import { extractPdfText, checkPdfTextLayer, countWords } from "@/lib/pdfTextCheck";

// 'nodejs' is already the Next 16 default; pinned because src/lib/pdfText.ts
// reads the embedded font files with fs at import time.
export const runtime = "nodejs";

// Same auth guard and request-body shape as /api/download-cover (the .docx
// route) — real-text replacement for the old client-side html2canvas
// rasterizer (src/lib/docxToPdf.ts, removed).
export async function POST(req: NextRequest) {
  try {
    const caller = await signedIn();
    if (!caller) return unauthorized();

    if (declaresMoreThan(req, MAX_DOCUMENT_BODY_BYTES)) return payloadTooLarge();

    const body = await readJsonBody(req);
    if (!body) return invalidBody();
    if (body.coverLetter !== undefined && typeof body.coverLetter !== "string") {
      return NextResponse.json({ error: "Cover letter must be text." }, { status: 400 });
    }
    const raw = (body.coverLetter ?? "") as string;
    if (raw.length > MAX_COVER_LETTER_CHARS) {
      return NextResponse.json({ error: "Cover letter is too long." }, { status: 400 });
    }
    const text = workplaceReferences(raw);
    // Wording this user has ruled out is never built (lib/retiredClaims).
    const { rules } = await documentRules(caller);
    const retired = retiredRefusal(text, rules);
    if (retired) return retired;

    const bytes = buildCoverLetterPdf(text);

    // Same text-layer check as the CV PDF (lib/pdfTextCheck): the letter's
    // words must come back out of the file, judged against the letter itself.
    const check = checkPdfTextLayer(await extractPdfText(bytes), { sourceWords: countWords(text) });
    if (!check.ok) {
      console.error("Cover letter PDF text-layer check failed:", check.problems.join("; "));
      return NextResponse.json(
        { error: `The PDF failed its text-layer check and was not sent: ${check.problems.join("; ")}. Use the Word download and report this.`, errorType: "pdf_text_layer" },
        { status: 500 }
      );
    }

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="cover-letter.pdf"',
      },
    });
  } catch (error) {
    console.error("Cover letter PDF download error:", error instanceof Error ? error.message : "Unknown error");
    return new Response(JSON.stringify({ error: "Failed to generate cover letter PDF" }), { status: 500 });
  }
}
