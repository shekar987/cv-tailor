import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { checkStoreZip } from "./check-store.mjs";

// Package the same production files exercised by the offline extension walkthrough.
await import("./build-extension.mjs");
const bytes=readFileSync("public/jobhuntz-extension.zip");
const version=await checkStoreZip(bytes,readFileSync("extension/manifest.json","utf8"));
mkdirSync("dist-store",{recursive:true});
const path="dist-store/jobhuntz-"+version+".zip";
writeFileSync(path,bytes);
console.log("Checked "+path);
