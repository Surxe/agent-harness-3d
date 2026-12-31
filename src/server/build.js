// Builds the page into dist/. Only files that really changed are replaced, and each in one step, so a running
// office never serves half a file and open pages reload only when there is something new.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { DIST } from './dist.js';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web');
export async function build() {
  const out = await esbuild.build({ entryPoints: [path.join(WEB, 'main.js')], bundle: true, minify: true, format: 'esm', outfile: path.join(DIST, 'main.js'), write: false, logLevel: 'silent' });
  const files = [...out.outputFiles.map(f => [path.basename(f.path), Buffer.from(f.contents)]), ...['style.css', 'index.html'].map(f => [f, fs.readFileSync(path.join(WEB, f))])];
  fs.mkdirSync(DIST, { recursive: true });
  for (const [name, data] of files) {
    const to = path.join(DIST, name); if (fs.existsSync(to) && fs.readFileSync(to).equals(data)) continue;
    const next = path.join(path.dirname(DIST), `.${name}.${process.pid}`); fs.writeFileSync(next, data); fs.renameSync(next, to);
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) build().catch(e => { console.error(e.message); process.exitCode = 1; });
