// The built page, and a name for the version of it that is on disk.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DIST = process.env.OFFICE_DIST ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist');
export function buildId() {
  try { return fs.readdirSync(DIST).sort().map(f => { const s = fs.statSync(path.join(DIST, f)); return `${s.size.toString(36)}.${Math.round(s.mtimeMs).toString(36)}`; }).join('-'); } catch { return 'none'; }
}
