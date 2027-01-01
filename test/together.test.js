// One worker through everything in a row, with every setting on, because each step starts from what the one before wrote down.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'office-together-')));
for (const k of ['OFFICE_PROJECT', 'OFFICE_PROJECTS_DIR', 'OFFICE_TRASH_DIR', 'OFFICE_CONFIG']) delete process.env[k]; // A worker running this can inherit these.
Object.assign(process.env, {
  FAKE: dir, OFFICE_CLAUDE: path.join(HERE, 'fake-claude.js'), OFFICE_GH: path.join(HERE, 'fake-gh.js'), OFFICE_STATE_DIR: path.join(dir, 'state'), XDG_CONFIG_HOME: path.join(dir, 'config'), CLAUDE_CONFIG_DIR: path.join(dir, 'claude'),
  GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.${dir}/hub/.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/',
});
const { afterMerges, unfinished } = await import('../src/core/after.js'), { former, rehire } = await import('../src/core/rehire.js'), { survey, sweep, sweeps } = await import('../src/core/sweep.js');
const { contents } = await import('../src/core/trash.js'), { fire, hire, list, losses } = await import('../src/core/workers.js'), { merges } = await import('../src/shared/describe.js');

const git = (at, ...a) => execFileSync('git', ['-C', at, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (f, text, mode) => { const at = path.join(dir, f); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, typeof text === 'string' ? text : JSON.stringify(text), { mode }); return at; };
const ran = name => { try { return fs.readFileSync(path.join(dir, name), 'utf8').trim().split('\n'); } catch { return []; } };
const PR = 'https://github.com/me/one/pull/7', repo = path.join(dir, 'repos/one'), bare = path.join(dir, 'hub/me/one.git');
const me = async () => { const all = await list(); assert.equal(all.length, 1); return all[0]; };
const sits = (id, cwd) => { const f = path.join(dir, 'agents', `${id}.json`); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f)), cwd })); };
// The fake Claude makes no trees, so this puts one where the real one would, with the worker in it.
const tree = (w, branch) => { const t = path.join(repo, '.claude/worktrees', w.name); git(repo, 'worktree', 'add', '-q', '-b', branch, t, 'origin/main'); sits(w.id, t); return t; };

test('from a todo to a merge, a firing, and back again', async () => {
  for (const d of ['agents', 'hub/me', 'repos/one']) fs.mkdirSync(path.join(dir, d), { recursive: true }); write('state.json', { live: true });
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]); git(repo, 'init', '-q', '-b', 'main'); fs.writeFileSync(path.join(repo, '.gitignore'), '.claude/worktrees/\n.env\n'); git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'start'); git(repo, 'remote', 'add', 'origin', 'https://github.com/me/one.git'); git(repo, 'push', '-q', 'origin', 'main');
  write('todos.json', [{ id: 't-0001', text: 'finish the login page' }]); write('prs.json', {});
  const todo = write('bin/todo', `#!/bin/sh\n[ "$1" = done ] && { echo "$2" >> '${dir}/closed'; exit; }\nexec '${process.execPath}' '${path.join(HERE, 'fake-todo.js')}' "$@"\n`, 0o755), syncBox = write('bin/sync', `#!/bin/sh\necho "$1" >> '${dir}/synced'\necho "RESULT: synced"\n`, 0o755);
  write('config/agent-office/config.json', { project: repo, projectsDir: path.join(dir, 'repos'), sweep: true, merged: true, todo, syncBox }); assert.ok(sweeps());

  const w = await hire({ todos: ['t-0001'] }), t = tree(w, 'login'); fs.writeFileSync(path.join(t, '.env'), 'mine'); git(t, 'commit', '-q', '--allow-empty', '-m', 'login'); git(t, 'push', '-q', 'origin', 'login'); const head = git(t, 'rev-parse', 'HEAD');
  const job = path.join(dir, 'claude/jobs', w.id, 'state.json'); fs.writeFileSync(job, JSON.stringify({ ...JSON.parse(fs.readFileSync(job)), worktreePath: t, children: [{ kind: 'pr', href: PR }] }));
  const pr = state => { write('prs.json', { login: [{ number: 7, state, headRefOid: head }] }); write('views.json', { [PR]: { state, baseRefName: 'main', body: 'Login.\n\nCloses-todo: t-0001' } }); };

  pr('OPEN'); await afterMerges(); await sweep(); assert.ok(fs.existsSync(t)); assert.deepEqual([ran('closed'), ran('synced')], [[], []]); assert.equal(merges(await me()), null);

  git(repo, 'push', '-q', 'origin', 'login:main'); pr('MERGED'); await afterMerges(); assert.deepEqual([ran('closed'), ran('synced'), unfinished()], [['t-0001'], [repo], []]); assert.equal(git(repo, 'rev-parse', 'HEAD'), head);
  const [swept] = await sweep(); assert.ok(swept.gone, swept.why); assert.ok(!fs.existsSync(t)); assert.deepEqual(await survey(), []);
  const title = (await me()).title; assert.deepEqual([(await me()).desk, merges(await me())], [0, '#7 merged']); assert.ok(title);

  assert.equal((await fire(w.id)).kept, null); assert.deepEqual(await list(), []); assert.deepEqual((await former()).map(f => [f.name, f.title, f.why]), [[w.name, title, null]]);
  await rehire(w.id); let now = await me(); assert.deepEqual([now.name, now.title, now.desk, now.status, merges(now), now.todos], [w.name, title, 0, 'needs', '#7 merged', ['t-0001']]);

  const again = tree(now, 'more'); fs.writeFileSync(path.join(again, 'draft.txt'), 'x'); assert.match((await sweep())[0].why, /is not finished|uncommitted/); const [lost] = await losses(now.id); assert.deepEqual([lost.dir, lost.files.count], [again, 1]);
  assert.equal((await fire(now.id, undefined, [again])).kept, null); assert.ok(!fs.existsSync(again));
  const trash = await contents(); assert.deepEqual(trash.map(c => c.branch).sort(), ['login', 'more']); assert.equal(fs.readFileSync(path.join(trash.find(c => c.branch === 'login').entry, 'tree/.env'), 'utf8'), 'mine'); assert.ok(fs.existsSync(path.join(trash.find(c => c.branch === 'more').entry, 'tree/draft.txt')));
  await rehire(now.id); now = await me(); assert.deepEqual([now.name, now.title, now.status], [w.name, title, 'needs']);
  await afterMerges(); assert.deepEqual([ran('closed').length, ran('synced').length], [1, 1], 'a merge is finished up once');
  assert.equal(git(repo, 'status', '--porcelain'), ''); assert.equal(git(repo, 'worktree', 'list').split('\n').length, 1); fs.rmSync(dir, { recursive: true, force: true });
});
