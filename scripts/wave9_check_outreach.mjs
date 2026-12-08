import { checkOutreach } from '../src/lib/outreachCheck.ts';
import * as fs from 'fs';

const scratch = 'C:\\Users\\shekar\\.gemini\\antigravity\\brain\\56f31f60-6678-4610-964c-22b71c77056c\\scratch';
const masterText = fs.readFileSync('c:\\Users\\shekar\\Desktop\\shekar\\UKJI\\achievements.md', 'utf-8');
const slugs = ['Hacktron', 'Mistral', 'ScaleAI', 'Fleek', 'ArborEducation', 'WeBuildAI', 'Anima', 'CircuitHub'];
let okAll = true;
for (const s of slugs) {
  const text = fs.readFileSync(`${scratch}\\cl_${s}.txt`, 'utf-8');
  const res = checkOutreach({ kind: 'cover_letter', text, masterText });
  console.log(`${s}_CL -> ok=${res.ok} blocks=${res.blocks.length} warns=${res.warns.length}`, res.blocks, res.warns);
  if (!res.ok || res.blocks.length || res.warns.length) okAll = false;
}

const answers = {
  hacktron_proud: "Passing the Google Hiring Assessment on my first sitting in November 2026 alongside leading weekly Thursday demos and coordinating code reviews for my team in London.",
  hacktron_motivate: "Seeing a system move from fragile scripts to reproducible infrastructure with automated tests and clear security boundaries, where every engineering improvement translates cleanly into faster, safer production delivery.",
  hacktron_note: "Based in London, I bring 2+ years shipping Python, FastAPI, TypeScript, Next.js, PostgreSQL and Docker systems, and look forward to building security automation workflows with the Hacktron engineering team.",
};

for (const [k, text] of Object.entries(answers)) {
  const res = checkOutreach({ kind: 'message', text, masterText });
  console.log(`${k} -> ok=${res.ok} blocks=${res.blocks.length} warns=${res.warns.length}`, res.blocks, res.warns);
  if (!res.ok || res.blocks.length || res.warns.length) okAll = false;
}
process.exit(okAll ? 0 : 1);
