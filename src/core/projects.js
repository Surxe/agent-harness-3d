import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, configFile } from './config.js';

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

// Where to hire by default. An environment variable wins, then this machine's config, then the office's own repo.
export async function defaultProject() {
  const dir = process.env.OFFICE_PROJECT ?? config().project;
  if (dir && !fs.existsSync(dir)) throw new Error(`The default project ${dir} does not exist. Check ${configFile()}`);
  return (await resolveProject(dir ?? HERE)).path;
}

export const projectsDir = async () => process.env.OFFICE_PROJECTS_DIR ?? config().projectsDir ?? path.dirname(await defaultProject());

// The default first, then every git repo in the projects folder.
export async function listProjects() {
  const first = await defaultProject(), root = await projectsDir();
  const found = fs.readdirSync(root).map(n => path.join(root, n)).filter(p => fs.existsSync(path.join(p, '.git')) && p !== first);
  return [first, ...found.sort((a, b) => a.localeCompare(b))];
}
