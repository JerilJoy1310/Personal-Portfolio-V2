// Writes the classic résumé (from src/content.js) into index.html so it is readable
// without JavaScript and by search engines. Run after editing content:
//   node scripts/render-classic.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { content } from '../src/content.js';
import { classicHtml } from '../src/ui/templates.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const file = join(root, 'index.html');
const html = await readFile(file, 'utf8');
const start = '<!-- classic:start -->';
const end = '<!-- classic:end -->';
const a = html.indexOf(start), b = html.indexOf(end);
if (a < 0 || b < a) throw new Error('classic markers not found in index.html');
const out = `${html.slice(0, a + start.length)}\n${classicHtml(content)}\n    ${html.slice(b)}`;
await writeFile(file, out);
console.log(`Classic view updated (${content.experience.length} roles, ${content.projects.length} projects, ${content.certifications.length} certifications).`);
