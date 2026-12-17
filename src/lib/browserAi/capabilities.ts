/** Desktop WebGPU availability check for the browser AI polish feature. */

export const BROWSER_AI_MODEL_ID = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
/** Estimated one-time download size in MB (model weights + wasm runtime). */
export const BROWSER_AI_MODEL_DOWNLOAD_MB = 640;

/** True only on desktop Chrome/Edge with WebGPU available. Never true on server. */
export async function checkWebGpuCapable(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (typeof navigator === "undefined") return false;
  // coarse pointer = touch device (phone/tablet)
  if (window.matchMedia("(pointer: coarse)").matches) return false;
  if (!("gpu" in navigator)) return false;
  try {
    const adapter = await (navigator as unknown as { gpu: { requestAdapter(): Promise<unknown> } }).gpu.requestAdapter();
    return adapter !== null;
  } catch {
    return false;
  }
}
