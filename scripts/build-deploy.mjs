// Copies public/ to .deploy/ and stamps every local asset tag in index.html (?v=...) with a hash of that
// file's contents, so a browser re-fetches a file exactly when it changed and never serves a stale copy.
// The source index.html is left untouched; only the copy is rewritten.
import { cpSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const SRC = 'public', OUT = '.deploy';
rmSync(OUT, { recursive: true, force: true });
cpSync(SRC, OUT, { recursive: true });

const indexPath = join(OUT, 'index.html');
let html = readFileSync(indexPath, 'utf8');
let n = 0;
html = html.replace(/((?:href|src)=")(\/[^"?#]+)\?v=[^"]*(")/g, (m, a, path, c) => {
  const file = join(SRC, path);
  if (!existsSync(file)) return m;
  const h = createHash('sha1').update(readFileSync(file)).digest('hex').slice(0, 8);
  n++;
  return `${a}${path}?v=${h}${c}`;
});
writeFileSync(indexPath, html);
console.log(`stamped ${n} asset tags into ${indexPath}`);
