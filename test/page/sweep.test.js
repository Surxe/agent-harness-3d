// The office's own timer, with no browser. Here because it needs the built page.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { git as farGit, makeFar } from '../far.js';
import { until } from './office.js';

const HERE = path.dirname(fileURLToPath(import.meta.url)), dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'office-timer-'))), repo = path.join(dir, 'projects/one'), prs = {};
for (const k of ['OFFICE_TRASH_DIR', 'OFFICE_CONFIG', 'OFFICE_DIST']) delete process.env[k];
Object.assign(process.env, { FAKE: dir, OFFICE_CLAUDE: path.join(HERE, '../fake-claude.js'), OFFICE_GH: path.join(HERE, '../fake-gh.js'), OFFICE_STATE_DIR: path.join(dir, 'state'), OFFICE_PROJECTS_DIR: path.join(dir, 'projects'), OFFICE_PROJECT: repo, XDG_CONFIG_HOME: path.join(dir, 'config'), CLAUDE_CONFIG_DIR: path.join(dir, 'claude') });
const git = (at, ...a) => execFileSync('git', ['-C', at, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], { encoding: 'utf8' }).trim();
fs.mkdirSync(repo, { recursive: true }); fs.mkdirSync(path.join(dir, 'agents')); fs.writeFileSync(path.join(dir, 'state.json'), '{"live":true}'); git(repo, 'init', '-q', '-b', 'main'); git(repo, 'commit', '-q', '--allow-empty', '-m', 'start');
const merged = name => { const t = path.join(repo, '.claude/worktrees', name); git(repo, 'worktree', 'add', '-q', '-b', name, t); git(t, 'commit', '-q', '--allow-empty', '-m', name); prs[name] = [{ number: 1, state: 'MERGED', headRefOid: git(t, 'rev-parse', 'HEAD') }]; fs.writeFileSync(path.join(dir, 'prs.json'), JSON.stringify(prs)); return t; };
const setting = (sweep, more = {}) => { fs.mkdirSync(path.join(dir, 'config/agent-office'), { recursive: true }); fs.writeFileSync(path.join(dir, 'config/agent-office/config.json'), JSON.stringify({ sweep, ...more })); };
const { serve } = await import('../../src/server/index.js'), core = await import('../../src/core/workers.js');
let office; const logs = [], open = async () => { office = await serve({ port: 0, log: l => logs.push(l) }); }; after(async () => { await office?.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('without the setting, stray trees are left alone', async () => { const t = merged('first'); await open(); await office.close(); assert.ok(fs.existsSync(t)); });
test('with it, they go when the office opens', async () => { setting(true); await open(); await until(() => logs.some(l => /Trimmed: one\/first/.test(l)), 'the sweep'); assert.ok(!fs.existsSync(path.join(repo, '.claude/worktrees/first'))); });
test('firing a worker sweeps its repo again, without waiting an hour', async () => {
  const w = await core.hire({ project: repo, prompt: 'finish' }), t = merged('second'), { origin, searchParams } = new URL(office.link);
  const r = await fetch(`${origin}/api/fire`, { method: 'POST', body: JSON.stringify({ id: w.id }), headers: { origin, cookie: `office_${new URL(origin).port}=${searchParams.get('token')}` } }); assert.deepEqual(await r.json(), { id: w.id, kept: null });
  await until(() => !fs.existsSync(t), 'the second tree to go');
});
test('the office finds a merge by itself, and its tree goes without waiting an hour', async () => {
  await office.close(); const w = await core.hire({ project: repo, prompt: 'finish' }), url = 'https://github.com/me/gone/pull/5', todo = path.join(dir, 'todo'); fs.writeFileSync(todo, `#!/bin/sh\necho "$@" > ${dir}/closed\n`, { mode: 0o755 }); setting(true, { merged: true, todo });
  fs.writeFileSync(path.join(dir, 'claude/jobs', w.id, 'state.json'), JSON.stringify({ children: [{ kind: 'pr', href: url }] })); fs.writeFileSync(path.join(dir, 'views.json'), JSON.stringify({ [url]: { state: 'MERGED', baseRefName: 'main', body: 'Closes-todo: t-0042' } }));
  const t = path.join(repo, '.claude/worktrees/third'); merged('third'); fs.writeFileSync(path.join(t, 'note.txt'), 'x'); await open(); await until(() => fs.existsSync(path.join(dir, 'closed')), 'the todo to be closed'); assert.equal(fs.readFileSync(path.join(dir, 'closed'), 'utf8').trim(), 'done t-0042');
  await until(async () => (await core.list()).find(x => x.id === w.id).prs[0]?.settledAt, 'the merge to be settled'); assert.equal((await core.list()).find(x => x.id === w.id).status, 'done'); assert.ok(fs.existsSync(t));
});

test('with a server, its stray trees go too, and only with the setting', async () => {
  await office.close(); const s = makeFar(dir), game = path.join(s.projects, 'game'), at = path.join(game, '.claude/worktrees/there'); farGit(game, 'worktree', 'add', '-q', '-b', 'there', at); farGit(at, 'commit', '-q', '--allow-empty', '-m', 'there'); prs.there = [{ number: 1, state: 'MERGED', headRefOid: farGit(at, 'rev-parse', 'HEAD') }]; fs.writeFileSync(path.join(dir, 'prs.json'), JSON.stringify(prs));
  setting(false, { server: s.config }); await open(); await until(() => s.ssh().some(c => /office-visit-/.test(c.script)), 'the trash there to be looked at'); await new Promise(r => setTimeout(r, 1500)); assert.ok(fs.existsSync(at)); await office.close();
  s.set('silent'); setting(true, { server: s.config }); await open(); const t = merged('fourth'), w = await core.hire({ project: repo, prompt: 'finish' }), { origin, searchParams } = new URL(office.link);
  await fetch(`${origin}/api/fire`, { method: 'POST', body: JSON.stringify({ id: w.id }), headers: { origin, cookie: `office_${new URL(origin).port}=${searchParams.get('token')}` } }); await until(() => !fs.existsSync(t), 'the sweep here, while the server does not answer'); assert.ok(fs.existsSync(at));
  s.set('silent', false); await until(() => logs.some(l => /Trimmed: far:game\/there/.test(l)), 'the sweep there'); assert.ok(!fs.existsSync(at));
});
