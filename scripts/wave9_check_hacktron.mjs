import { checkOutreach } from '../src/lib/outreachCheck.ts';
import * as fs from 'fs';

const scratch = 'C:\\Users\\shekar\\.gemini\\antigravity\\brain\\56f31f60-6678-4610-964c-22b71c77056c\\scratch';
const masterText = fs.readFileSync('c:\\Users\\shekar\\Desktop\\shekar\\UKJI\\achievements.md', 'utf-8');
const text = fs.readFileSync(`${scratch}\\cl_Hacktron.txt`, 'utf-8');
const res1 = checkOutreach({ kind: 'cover_letter', text, masterText });
console.log('Hacktron_CL ->', res1.ok, res1.blocks, res1.warns);

const note = "Based in London, I bring two years of commercial production experience at Brane Group alongside my MSc placement leading FraudGuard AI, and look forward to building security workflows with the Hacktron engineering team.";
const res2 = checkOutreach({ kind: 'message', text: note, masterText });
console.log('hacktron_note ->', res2.ok, res2.blocks, res2.warns);
process.exit((res1.ok && res2.ok && res1.warns.length === 0 && res2.warns.length === 0) ? 0 : 1);
