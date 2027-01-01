// A made-up server for the tests, behind fake-ssh.js. Its folders are $FAKE/far/home, /projects and /agents.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const git = (at, ...a) => execFileSync('git', ['-C', at, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export function makeFar(dir, { repos = ['game'] } = {}) {
  const far = path.join(dir, 'far'), home = path.join(far, 'home'), projects = path.join(far, 'projects'), write = (f, text, mode) => { const at = path.join(far, f); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, text, { mode }); };
  write('state.json', '{"live":true,"kill":true}'); for (const d of ['agents', 'projects', 'claude', 'tmp']) fs.mkdirSync(path.join(far, d), { recursive: true });
  // Like the real one: found through the login profile only. Node may be somewhere a login shell here does not look.
  write('home/.bash_profile', `export PATH='${path.join(home, 'bin')}:${path.dirname(process.execPath)}':"$PATH"\n`); write('home/bin/claude', `#!/bin/sh\nFAKE='${far}' exec '${process.execPath}' '${path.join(HERE, 'fake-claude.js')}' "$@"\n`, 0o755);
  fs.symlinkSync(path.join(far, 'claude'), path.join(home, '.claude'));
  write('home/.gitconfig', `[url "${far}/hub/"]\n\tinsteadOf = https://github.com/\n[protocol "file"]\n\tallow = always\n`);
  for (const r of repos) {
    const at = path.join(projects, r), bare = path.join(far, 'hub/me', `${r}.git`); fs.mkdirSync(at); execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]); git(at, 'init', '-q', '-b', 'main'); fs.writeFileSync(path.join(at, '.gitignore'), '.claude/worktrees/\n.env\n'); git(at, 'add', '.'); git(at, 'commit', '-qm', 'start');
    git(at, 'push', '-q', bare, 'main'); git(at, 'remote', 'add', 'origin', `https://github.com/me/${r}.git`); git(at, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  }
  process.env.OFFICE_SSH = path.join(HERE, 'fake-ssh.js');
  return {
    far, projects, config: { host: 'far', project: projects, projectsDir: projects },
    set: (flag, on = true) => (on ? fs.writeFileSync(path.join(far, flag), '') : fs.rmSync(path.join(far, flag), { force: true })),
    state: s => write('state.json', JSON.stringify({ live: true, kill: true, ...s })),
    calls: () => { try { return fs.readFileSync(path.join(far, 'calls'), 'utf8').trim().split('\n').map(l => JSON.parse(l)); } catch { return []; } },
    ssh: () => { try { return fs.readFileSync(path.join(far, 'ssh.calls'), 'utf8').trim().split('\n').map(l => JSON.parse(l)); } catch { return []; } },
    agent: id => JSON.parse(fs.readFileSync(path.join(far, 'agents', `${id}.json`))), file: id => path.join(far, 'claude/jobs', id, 'state.json'),
  };
}
