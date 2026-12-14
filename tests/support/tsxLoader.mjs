// node:test strips types from .ts files but cannot read JSX, so a test that
// renders a component (tests/confirmDialog) loads its .tsx through the
// TypeScript compiler the project already has: no new dependency. Only .tsx
// files are touched; everything else loads exactly as before.
// Used by `npm test` (`--import ./tests/support/tsxLoader.mjs`).
import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

// `@/` is the app's src alias (tsconfig paths). A rendered component such as
// DownloadButton imports through it; node:test has no tsconfig of its own.
function resolveSrcAlias(specifier) {
  if (!specifier.startsWith("@/")) return null;
  const base = fileURLToPath(new URL("../../src/" + specifier.slice(2), import.meta.url));
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}/index.ts`, `${base}/index.tsx`];
  for (const file of candidates) {
    if (existsSync(file)) return pathToFileURL(file).href;
  }
  return null;
}

registerHooks({
  // A component that links with next/link, and a route test that builds a NextRequest:
  // Node's ESM resolver needs the file name next's package does not export.
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/link" || specifier === "next/server") return nextResolve(`${specifier}.js`, context);
    const aliased = resolveSrcAlias(specifier);
    if (aliased) return { url: aliased, shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (!url.startsWith("file:") || !url.endsWith(".tsx")) return nextLoad(url, context);
    const source = readFileSync(fileURLToPath(url), "utf8");
    const { outputText } = ts.transpileModule(source, {
      fileName: fileURLToPath(url),
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        allowImportingTsExtensions: true,
        rewriteRelativeImportExtensions: false,
        verbatimModuleSyntax: false,
      },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
