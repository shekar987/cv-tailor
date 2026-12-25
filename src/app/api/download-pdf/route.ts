import { firstCv } from "@/lib/firstCv";
import { NextRequest, NextResponse } from "next/server";
import { signedIn, unauthorized, readJsonBody, invalidBody, declaresMoreThan, payloadTooLarge } from "@/lib/routeAuth";
import { buildCvPdf } from "@/lib/buildCvPdf";
import { normalizeProfile } from "@/lib/profile";
import { MAX_DOCUMENT_BODY_BYTES } from "@/lib/limits";
import { extractPdfText, checkPdfTextLayer, countWords } from "@/lib/pdfTextCheck";
import { contactRefusal } from "@/lib/contactRefusal";
import { cleanTechLines, cvBodyText, documentRules, retiredRefusal } from "@/lib/documentGuard";
import { applyRetiredToProfile } from "@/lib/retiredClaims";
import { projectLabels, withProjectLabels } from "@/lib/projectLabels";

// 'nodejs' is already the Next 16 default; pinned because src/lib/pdfText.ts
// reads the embedded font files with fs at import time.
export const runtime = "nodejs";

// Same auth guard and request-body shape as /api/download (the .docx route) —
// this is the real-text replacement for the old client-side html2canvas
// rasterizer (src/lib/docxToPdf.ts, removed), which produced image-only
// PDFs with no text layer at all.
export async function POST(req: NextRequest) {
  try {
    const caller = await signedIn();
    if (!caller) return unauthorized();

    // jsPDF lays the document out synchronously; refuse oversized bodies from
    // the header before reading them into memory.
    if (declaresMoreThan(req, MAX_DOCUMENT_BODY_BYTES)) return payloadTooLarge();

    const body = await readJsonBody(req);
    if (!body) return invalidBody();

    const text = (v: unknown) => (typeof v === "string" ? v : "");
    const profile = normalizeProfile(body.profile);
    // A CV whose email is "Gmail" is never built (lib/contactCheck).
    const refused = contactRefusal(profile);
    if (refused) return refused;
    // Wording this user has ruled out is never built (lib/retiredClaims), and a
    // project keeps the label their own CV gives it (lib/projectLabels).
    const { rules, masterCv } = await documentRules(caller);
    const retired = retiredRefusal(cvBodyText(body), rules);
    if (retired) return retired;
    const projects = body.projects && typeof body.projects === "object" ? (body.projects as Record<string, string[]>) : {};
    const bytes = buildCvPdf({
      summary: text(body.summary),
      skills: text(body.skills),
      experience: text(body.experience),
      projects,
      projectsMeta: withProjectLabels(cleanTechLines(Array.isArray(body.projectsMeta) ? body.projectsMeta : [], rules), projectLabels(masterCv)),
      profile: applyRetiredToProfile(profile, rules),
      sectionOrder: body.sectionOrder,
      targetPages: body.targetPages === 1 ? 1 : 2,
      formatStyle: body.formatStyle,
    });

    // Text-layer check (lib/pdfTextCheck): read the text back out of the
    // bytes just built, the way an ATS parser would, and refuse to send a
    // file that does not carry the name, the email and the document's words.
    // A rasterised PDF shipped once; this is what would have caught it.
    const sourceWords = countWords([text(body.summary), text(body.skills), text(body.experience), Object.values(projects).flat().filter((b) => typeof b === "string").join("\n")].join("\n"));
    const check = checkPdfTextLayer(await extractPdfText(bytes), { name: profile.name, email: String(profile.email || ""), sourceWords });
    if (!check.ok) {
      console.error("PDF text-layer check failed:", check.problems.join("; "));
      return NextResponse.json(
        { error: `The PDF failed its text-layer check and was not sent: ${check.problems.join("; ")}. Use the Word download and report this.`, errorType: "pdf_text_layer" },
        { status: 500 }
      );
    }

    // The client names the saved file (see saveBlob in CvPreview); this header
    // is a safe constant so no profile text ever reaches a response header.
    firstCv(caller,"first_download_at");
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="CV.pdf"',
      },
    });
  } catch (error) {
    console.error("PDF download error:", error instanceof Error ? error.message : "Unknown error");
    return new Response(JSON.stringify({ error: "Failed to generate PDF" }), { status: 500 });
  }
}
