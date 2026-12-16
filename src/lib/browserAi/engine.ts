import { CreateWebWorkerMLCEngine, MLCEngineInterface } from "@mlc-ai/web-llm";
import { BROWSER_AI_MODEL_ID } from "./capabilities.ts";

export type ProgressReport = { progress: number; text: string };

let enginePromise: Promise<MLCEngineInterface> | null = null;

export function getOrLoadEngine(
  onProgress: (report: ProgressReport) => void
): Promise<MLCEngineInterface> {
  if (enginePromise) return enginePromise;

  enginePromise = CreateWebWorkerMLCEngine(
    new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
    BROWSER_AI_MODEL_ID,
    {
      initProgressCallback: (report) =>
        onProgress({ progress: report.progress, text: report.text }),
    }
  ).catch((err) => {
    enginePromise = null;
    throw err;
  });

  return enginePromise;
}

export async function clearModelCache(): Promise<void> {
  enginePromise = null;
  if (typeof caches === "undefined") return;
  const keys = await caches.keys();
  await Promise.all(
    keys
      .filter((k) => k.toLowerCase().includes("webllm") || k.toLowerCase().includes("mlc"))
      .map((k) => caches.delete(k))
  );
}
