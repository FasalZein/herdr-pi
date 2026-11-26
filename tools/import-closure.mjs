import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const RELATIVE_IMPORT = /^\s*(?:import|export)\b[^'"]*?\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]|^\s*import\s*['"](\.{1,2}\/[^'"]+)['"]/gm;

export const relativeImports = (text) => [...text.matchAll(RELATIVE_IMPORT)].map((m) => m[1] ?? m[2]);

export function importClosure(root, entry) {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(join(root, file), 'utf8');
    for (const spec of relativeImports(text)) visit(normalize(join(dirname(file), spec)));
  };
  visit(normalize(entry));
  return [...seen].sort();
}

// argv[1] is the path as typed; import.meta.filename is the real path (they differ under a symlink such as /var).
if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const [root, entry] = process.argv.slice(2);
  if (!root || !entry) throw new Error('usage: node tools/import-closure.mjs <root> <entry relative to root>');
  for (const file of importClosure(root, entry)) process.stdout.write(`${file}\n`);
}
