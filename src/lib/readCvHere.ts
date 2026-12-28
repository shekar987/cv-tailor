// Reads a CV file in the visitor's own browser (JH-118). The code that opens a PDF or a Word
// file is large, so the page never waits for it.
export async function readCvHere(file: File): Promise<string> {
  const { parseCvFile, CvParseError } = await import("./parseCv.ts");
  try {
    return (await parseCvFile(new Uint8Array(await file.arrayBuffer()), file.name)).text;
  } catch (error) {
    // An old browser cannot open every PDF, and then the file is not to blame.
    if (error instanceof CvParseError && error.code !== "unreadable") throw error;
    throw new CvParseError("We could not open that file in this browser. Paste your CV text, or make a free account and upload the file there.", "unreadable");
  }
}

/** Fetches the PDF reader while the visitor looks for their file: on a slow phone it is most of
 *  the wait. Not for someone who has asked their browser to save data. */
export function getReadyToRead(): void {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  void import("unpdf").then(({ getResolvedPDFJS }) => getResolvedPDFJS()).catch(() => { /* fetched again when needed */ });
}
