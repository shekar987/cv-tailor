import { readFileSync } from "node:fs";

// Read the split page in rendering order for source-level contracts.
export function tailorSource() {
  const read = (name: string) =>
    readFileSync(new URL("../../src/app/app/" + name + ".tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  return [read("useTailor"), read("DownloadChecks"), read("TailorFlow").replace(/<(\w+) view=\{view\}[^\n]*?\/>/g, (_, name) => read(name))].join("\n");
}
