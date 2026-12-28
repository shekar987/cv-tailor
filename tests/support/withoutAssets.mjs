// Fonts and stylesheets exist only in a build. This loads a real layout in plain Node with empty ones,
// so that a test can render a page inside it, and takes the stand-ins away afterwards.
import { registerHooks } from "node:module";

const names = ["Archivo", "Doto", "Familjen_Grotesk", "Inter", "JetBrains_Mono", "Newsreader"];
const font = `const font = () => ({ variable: "", className: "" }); export default font; export { ${names.map((name) => "font as " + name).join(", ")} };`;

export async function withoutAssets(load) {
  const hooks = registerHooks({
    resolve: (id, context, next) => (id.startsWith("next/font/") ? { url: "data:text/javascript," + encodeURIComponent(font), shortCircuit: true } : next(id, context)),
    load: (url, context, next) => (url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, context)),
  });
  try {
    return await load();
  } finally {
    hooks.deregister();
  }
}
