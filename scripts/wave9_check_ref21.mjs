import { checkOutreach } from '../src/lib/outreachCheck.ts';
import * as fs from 'fs';
const t = fs.readFileSync('c:\\Users\\shekar\\Desktop\\shekar\\ChatGPT job sweep\\day-20261206\\referral-invites\\21_Hacktron_FabianFaessler.txt', 'utf8');
const m = fs.readFileSync('c:\\Users\\shekar\\Desktop\\shekar\\UKJI\\achievements.md', 'utf8');
const res = checkOutreach({ kind: 'linkedin_note', text: t, masterText: m });
console.log('21_Hacktron ->', res.ok, res.blocks, res.warns);
process.exit(res.ok ? 0 : 1);
