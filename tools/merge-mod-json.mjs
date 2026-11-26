import { readFileSync, realpathSync, writeFileSync } from 'node:fs';

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));

export function mergeModJson(shipped, added) {
  return { ...shipped, ...added, palette: [...(shipped.palette ?? []), ...(added.palette ?? [])] };
}

// argv[1] is the path as typed; import.meta.filename is the real path (they differ under a symlink such as /var).
if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const [shipped, added, out] = process.argv.slice(2);
  if (!shipped || !added || !out) throw new Error('usage: node tools/merge-mod-json.mjs <shipped mod.json> <additions> <out>');
  writeFileSync(out, `${JSON.stringify(mergeModJson(read(shipped), read(added)), null, 2)}\n`);
}
