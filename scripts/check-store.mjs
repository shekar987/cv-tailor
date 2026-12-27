import JSZip from "jszip";
import ts from "typescript";
import assert from "node:assert/strict";

const scripts = ["background","content-board","content-site","panel","popup"].map(name=>name+".js");
const pages = ["panel.html","popup.html"];
const icons = [16,48,128].map(size=>"icons/icon-"+size+".png");
const expected = ["manifest.json",...scripts,...pages,...icons].sort();

// Every executable is a self-contained bundle. Network requests for JSON and PDF
// data are expected, but a runtime code loader has no place in this extension.
function bundled(name, source) {
  const tree=ts.createSourceFile(name,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  assert.equal(tree.parseDiagnostics.length,0,"Invalid JavaScript in "+name);
  function visit(node) {
    const call=ts.isCallExpression(node) || ts.isNewExpression(node);
    if (node.kind===ts.SyntaxKind.ImportKeyword || ts.isImportDeclaration(node) ||
        (ts.isExportDeclaration(node) && node.moduleSpecifier) ||
        (ts.isIdentifier(node) && /^(eval|Function|WebAssembly|importScripts|Worker|SharedWorker|worklet|addModule|innerHTML|outerHTML|insertAdjacentHTML)$/.test(node.text)) ||
        (ts.isStringLiteralLike(node) && /^(script|importScripts|eval|Function|javascript:)/i.test(node.text) && !/^scripting$/i.test(node.text)) ||
        (call && /^(?:setTimeout|setInterval)$/.test(node.expression.getText(tree)) && node.arguments?.[0] && ts.isStringLiteralLike(node.arguments[0])) ||
        (ts.isBinaryExpression(node) && node.operatorToken.kind===ts.SyntaxKind.EqualsToken && /\.(src|srcdoc)$/.test(node.left.getText(tree)))) {
      throw Error("Runtime code loading is not allowed in "+name+" at "+node.pos);
    }
    ts.forEachChild(node,visit);
  }
  visit(tree);
}

export async function checkStoreZip(bytes, manifestText) {
  const zip=await JSZip.loadAsync(bytes,{checkCRC32:true});
  for (const file of Object.values(zip.files)) {
    if (file.dir) assert.equal(file.name,"icons/");
    else assert.equal(file.unsafeOriginalName,file.name,"Unexpected archive path");
  }
  assert.deepEqual(Object.keys(zip.files).filter(n=>!zip.files[n].dir).sort(),expected,"Unexpected or missing store files");
  const read=name=>zip.file(name).async("string");
  const raw=await read("manifest.json");
  assert.equal(raw,manifestText,"Store manifest differs from the source");
  const manifest=JSON.parse(raw);
  assert.equal(manifest.manifest_version,3);
  assert.equal(manifest.background.service_worker,"background.js");
  assert.equal(manifest.action.default_popup,"popup.html");
  assert.equal(manifest.side_panel.default_path,"panel.html");
  assert.deepEqual(manifest.content_scripts.flatMap(item=>item.js),["content-site.js"]);
  assert.deepEqual(Object.values(manifest.icons),icons);
  assert.ok(manifest.name.length<=45 && manifest.description.length<=132);
  assert.doesNotMatch(raw,/unsafe-eval|unsafe-inline|https?:[^"]+\.(?:js|wasm)\b/i);
  for(const name of icons) {
    const data=await zip.file(name).async("nodebuffer");
    assert.equal(data.subarray(1,4).toString(),"PNG");
    const size=Number(name.match(/\d+/)[0]);
    assert.equal(data.readUInt32BE(16),size);
    assert.equal(data.readUInt32BE(20),size);
  }
  for(const name of pages) {
    const html=await read(name);
    const tags=html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? [];
    assert.equal(tags.length,1);
    assert.equal(tags[0],name==="panel.html"?'<script type="module" src="panel.js"></script>':'<script src="popup.js"></script>');
    assert.doesNotMatch(html.replace(tags[0],""),/<(?:script|object|embed|iframe|link)\b|\bon\w+\s*=|javascript:|@import|url\s*\(/i);
  }
  for(const name of scripts) {
    const source=await read(name);
    assert.ok(source.trim());
    assert.doesNotMatch(source,/sourceMappingURL/);
    bundled(name,source);
  }
  return manifest.version;
}
