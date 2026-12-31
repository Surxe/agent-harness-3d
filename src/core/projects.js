import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function git(cwd, ...args) {
  return new Promise((resolve, reject) =>
    execFile('git', ['-C', cwd, ...args], { timeout: 15_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (err, out, stderr) => (err ? reject(new Error(stderr.trim() || err.message)) : resolve(out.trim()))));
}

// The main checkout a folder belongs to, so a worker hired from inside a tree gets a sibling tree.
export async function resolveProject(dir) {
  const real = fs.realpathSync(dir);
  try {
    const common = await git(real, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    return { path: path.basename(common) === '.git' ? path.dirname(common) : real, git: true };
  } catch { return { path: real, git: false }; }
}

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const defaultProject = async () => (await resolveProject(process.env.OFFICE_PROJECT ?? HERE)).path;

export async function listProjects() {
  const first = await defaultProject(), root = process.env.OFFICE_PROJECTS_DIR ?? path.dirname(first);
  const found = fs.readdirSync(root).map(n => path.join(root, n)).filter(p => fs.existsSync(path.join(p, '.git')) && p !== first);
  return [first, ...found.sort((a, b) => a.localeCompare(b))];
}
