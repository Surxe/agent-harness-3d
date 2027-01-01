// What the shotgun lists and throws away. The dart needs a terminal, so it is in test/page/guns.test.js.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { git, makeFar } from './far.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
Object.assign(process.env, { OFFICE_CLAUDE: path.join(HERE, 'fake-claude.js'), OFFICE_GH: path.join(HERE, 'fake-gh.js'), GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'protocol.file.allow', GIT_CONFIG_VALUE_0: 'always' });
for (const k of ['OFFICE_PROJECT', 'OFFICE_TRASH_DIR', 'OFFICE_CONFIG']) delete process.env[k]; // A worker running this can inherit these.
const { fire, hire, list, losses } = await import('../src/core/workers.js'), { contents } = await import('../src/core/trash.js'), ledger = await import('../src/core/ledger.js');

let dir, repo; const prs = all => fs.writeFileSync(path.join(dir, 'prs.json'), JSON.stringify(all)), write = (...p) => { const text = p.pop(); fs.writeFileSync(path.join(...p), text); }, trees = () => git(repo, 'worktree', 'list').split('\n').length - 1;
function makeRepo(name) {
  const at = path.join(dir, 'projects', name), bare = path.join(dir, `${name}.git`); fs.mkdirSync(at, { recursive: true }); execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]); git(at, 'init', '-q', '-b', 'main');
  write(at, '.gitignore', '.env\n.claude/worktrees/\n'); write(at, 'a.txt', 'one\n'); git(at, 'add', '.'); git(at, 'commit', '-qm', 'start'); git(at, 'remote', 'add', 'origin', bare); git(at, 'push', '-q', 'origin', 'main'); return at;
}
// The fake Claude makes no trees, so this puts one where the real one would.
const treeOf = (w, at = repo) => { const t = path.join(at, '.claude/worktrees', w.name); git(at, 'worktree', 'add', '-q', '-b', `worktree-${w.name}`, t, 'origin/main'); return t; };
const commit = (at, msg) => { git(at, 'add', '.'); git(at, 'commit', '-q', '--allow-empty', '-m', msg); return git(at, 'rev-parse', 'HEAD'); };
const job = (id, data) => { const f = path.join(dir, 'claude/jobs', id, 'state.json'); write(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f)), ...data })); };
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'office-guns-'))); fs.mkdirSync(path.join(dir, 'agents'));
  Object.assign(process.env, { FAKE: dir, OFFICE_STATE_DIR: path.join(dir, 'state'), OFFICE_PROJECTS_DIR: path.join(dir, 'projects'), XDG_CONFIG_HOME: path.join(dir, 'config'), CLAUDE_CONFIG_DIR: path.join(dir, 'claude') });
  write(dir, 'state.json', '{"live":true}'); prs({}); repo = makeRepo('one'); process.env.OFFICE_PROJECT = repo;
});

test('a session that rests while Claude calls it working waits for you, and is not called interrupted', async () => {
  const w = await hire({ prompt: 'work' }), f = path.join(dir, 'agents', `${w.id}.json`); write(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f)), status: 'idle' })); job(w.id, { tempo: 'idle', detail: 'rows 5-6 done', needs: 'old question' }); const me = async () => (await list())[0];
  assert.deepEqual([(await me()).status, (await me()).waitingFor, (await me()).asking], ['needs', 'Waiting for you. Last: rows 5-6 done', null]); job(w.id, { inFlight: { tasks: 1 } }); assert.equal((await me()).status, 'working', 'it left something running');
});
test('one that finished while it says someone else is still working is finished, and one that was interrupted is not', async () => {
  const w = await hire({ prompt: 'hand over' }), me = async () => (await list())[0], [row] = (await import('../src/core/claude.js')).transcripts().values(); assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'agents', `${w.id}.json`))).state, 'working');
  assert.deepEqual([(await me()).status, (await me()).waitingFor, (await me()).doing], ['done', null, 'Doing: hand over']);
  const add = e => fs.appendFileSync(row, `${JSON.stringify(e)}\n`); add({ type: 'user', message: { content: 'and now this' } }); assert.equal((await me()).status, 'needs', 'a later turn has not ended');
  add({ type: 'user', message: { content: 'the line {"type":"system","subtype":"turn_duration"} in a message' } }); assert.equal((await me()).status, 'needs', 'quoting the line is not the line'); add({ type: 'assistant', message: { content: 'x'.repeat(600_000) } }); add({ type: 'system', subtype: 'turn_duration' }); assert.equal((await me()).status, 'done', 'also in a long conversation');
  add({ type: 'user', message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } }); assert.equal((await me()).status, 'needs'); job(w.id, { resumeSessionId: 'gone' }); assert.equal((await me()).status, 'needs', 'without its conversation nobody can tell');
});
test('everything that would be lost is listed, and listing changes nothing', async () => {
  const w = await hire({ prompt: 'work' }), t = treeOf(w); commit(t, 'first step'); commit(t, 'second step'); write(t, 'a.txt', 'two\n'); write(t, 'new é.txt', 'x'); write(t, '.env', 'KEY=1');
  const [l, ...more] = await losses(w.id); assert.equal(more.length, 0); assert.deepEqual([l.dir, l.branch, l.submodule, l.stays], [t, 'worktree-boris', false, null]);
  assert.deepEqual(l.files, { count: 2, some: [' M a.txt', '?? "new é.txt"'] }); assert.equal(l.commits.count, 2); assert.match(l.commits.some.join('\n'), /^\w+ second step\n\w+ first step$/); assert.ok(fs.existsSync(t)); assert.equal((await list())[0].status, 'working'); assert.ok(!ledger.read().get(w.id).leavingAt);
});
test('work that is safe elsewhere is not listed', async () => {
  const w = await hire({ prompt: 'work' }), t = treeOf(w), none = { count: 0, some: [] }; assert.deepEqual((await losses(w.id))[0].commits, none);
  git(repo, 'branch', 'step'); commit(t, 'pushed'); git(t, 'push', '-q', 'origin', 'HEAD'); assert.deepEqual((await losses(w.id))[0].commits, none, 'pushed');
  commit(t, 'on two branches'); git(repo, 'branch', 'copy', 'worktree-boris'); assert.deepEqual((await losses(w.id))[0].commits, none, 'on another branch'); git(repo, 'branch', '-D', 'copy'); assert.equal((await losses(w.id))[0].commits.count, 1);
  prs({ 'worktree-boris': [{ number: 2, state: 'MERGED', headRefOid: git(t, 'rev-parse', 'HEAD') }] }); assert.deepEqual((await losses(w.id))[0].commits, none, 'squash-merged');
});
test('a long list is cut short, and says how long it is', async () => { const w = await hire({ prompt: 'work' }), t = treeOf(w); for (let i = 0; i < 230; i++) write(t, `f${i}`, 'x'); const { files } = (await losses(w.id))[0]; assert.deepEqual([files.count, files.some.length], [230, 200]); });
test('a worker without a tree has nothing to lose', async () => { fs.mkdirSync(path.join(dir, 'plain')); const w = await hire({ project: path.join(dir, 'plain'), prompt: 'work' }); assert.deepEqual(await losses(w.id), []); assert.equal((await fire(w.id, undefined, [])).kept, null); });

test('the shotgun takes both trees with everything in them, and it can be brought back from the trash', async () => {
  const w = await hire({ prompt: 'work' }), t = treeOf(w), head = commit(t, 'only here'); write(t, 'new.txt', 'x'); write(t, '.env', 'KEY=1');
  const other = path.join(repo, '.claude/worktrees/other'); git(repo, 'worktree', 'add', '-q', '-b', 'feature', other, 'origin/main'); const there = commit(other, 'also only here'); job(w.id, { worktreePath: other });
  const listed = await losses(w.id); assert.deepEqual(listed.map(l => l.commits.count), [1, 1]); assert.deepEqual(await fire(w.id, undefined, listed.map(l => l.dir)), { id: w.id, kept: null });
  assert.equal(trees(), 0); assert.equal(git(repo, 'branch', '--format=%(refname:short)'), 'main'); assert.deepEqual(await list(), []); assert.ok(!fs.existsSync(path.join(dir, 'agents', `${w.id}.json`)));
  const all = await contents(), of = d => all.find(c => c.dir === d).entry; assert.deepEqual(['new.txt', '.env'].map(f => fs.readFileSync(path.join(of(t), 'tree', f), 'utf8')), ['x', 'KEY=1']);
  // In a fresh clone, so that nothing left over in this repo can help.
  const clone = path.join(dir, 'clone'); execFileSync('git', ['clone', '-q', path.join(dir, 'one.git'), clone]); for (const [d, h] of [[t, head], [other, there]]) { git(clone, 'fetch', '-q', path.join(of(d), 'commits.bundle'), 'HEAD'); assert.equal(git(clone, 'rev-parse', 'FETCH_HEAD'), h); }
});
test('the pistol still keeps unsaved work', async () => { const w = await hire({ prompt: 'work' }), t = treeOf(w); write(t, 'new.txt', 'x'); assert.match((await fire(w.id)).kept, /uncommitted changes/); assert.ok(fs.existsSync(t)); });
test('only trees that were shown are discarded', async () => {
  const w = await hire({ prompt: 'work' }), t = treeOf(w), other = path.join(repo, '.claude/worktrees/other'), shown = (await losses(w.id)).map(l => l.dir); git(repo, 'worktree', 'add', '-q', '-b', 'feature', other, 'origin/main'); write(other, 'new.txt', 'x'); job(w.id, { worktreePath: other });
  assert.match((await fire(w.id, undefined, shown)).kept, /uncommitted changes, in .*other$/); assert.ok(!fs.existsSync(t) && fs.existsSync(other));
});
test('nothing outside its own trees can be named', async () => { const w = await hire({ prompt: 'work' }), mine = treeOf(w), t = path.join(repo, '.claude/worktrees/stranger'); git(repo, 'worktree', 'add', '-q', '-b', 'stranger', t); write(t, 'new.txt', 'x'); assert.equal((await fire(w.id, undefined, [t, repo])).kept, null); assert.ok(fs.existsSync(t) && fs.existsSync(repo) && !fs.existsSync(mine)); });
test('a tree someone else uses, or locked on purpose, stays, and the list says so', async () => {
  const w = await hire({ prompt: 'work' }), t = treeOf(w), f = path.join(dir, 'agents/12345678.json'); write(t, 'new.txt', 'x'); write(f, JSON.stringify({ id: '12345678', pid: 1, cwd: t, state: 'working' })); assert.equal((await losses(w.id))[0].stays, 'another session is using it'); fs.rmSync(f);
  git(repo, 'worktree', 'lock', t, '--reason', 'mine'); assert.equal((await losses(w.id))[0].stays, 'locked: mine'); assert.match((await fire(w.id, undefined, [t])).kept, /locked: mine/); assert.ok(fs.existsSync(path.join(t, 'new.txt')));
});
test('the worker\'s own lock on its tree does not count', async () => {
  const w = await hire({ prompt: 'work' }), t = treeOf(w), f = path.join(dir, 'agents', `${w.id}.json`); write(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f)), pid: process.pid })); git(repo, 'worktree', 'lock', t, '--reason', `claude session boris (pid ${process.pid} start 1)`); assert.equal((await losses(w.id))[0].stays, null);
});
test('a submodule\'s own commits are listed, and go to the trash too', async () => {
  makeRepo('lib'); git(repo, 'submodule', '--quiet', 'add', path.join(dir, 'lib.git'), 'lib'); commit(repo, 'lib'); git(repo, 'push', '-q', 'origin', 'main'); const w = await hire({ prompt: 'work' }), t = treeOf(w), sub = path.join(t, 'lib'); git(t, 'submodule', '--quiet', 'update', '--init'); assert.equal((await losses(w.id))[0].submodule, false);
  const head = commit(sub, 'deep work'); assert.equal((await losses(w.id))[0].submodule, true); assert.equal((await fire(w.id, undefined, [t])).kept, null); assert.equal(trees(), 0); const [{ entry }] = await contents(); assert.match(git(dir, '--git-dir', path.join(entry, 'modules/lib'), '--work-tree', dir, 'log', '-1', '--format=%H %s', head), /deep work/);
});
test('when it cannot be moved it stays whole', async () => {
  const w = await hire({ prompt: 'work' }), t = treeOf(w); write(t, 'new.txt', 'x'); process.env.OFFICE_TRASH_DIR = path.join(dir, 'file/trash'); write(dir, 'file', ''); try { assert.ok((await fire(w.id, undefined, [t])).kept); } finally { delete process.env.OFFICE_TRASH_DIR; } assert.ok(fs.existsSync(path.join(t, 'new.txt'))); assert.equal(trees(), 1);
});

test('the same for a worker on a server', async () => {
  const s = makeFar(dir), game = path.join(s.projects, 'game'); fs.mkdirSync(path.join(dir, 'config/agent-office'), { recursive: true }); write(dir, 'config/agent-office/config.json', JSON.stringify({ server: s.config }));
  const w = await hire({ project: `far:${game}`, prompt: 'work' }), t = treeOf(w, game); commit(t, 'only there'); write(t, 'new.txt', 'x'); const [l] = await losses(w.id); assert.deepEqual([l.dir, l.files.some, l.commits.count, l.stays], [t, ['?? new.txt'], 1, null]);
  s.set('down'); await assert.rejects(losses(w.id), /far cannot be reached/); s.set('down', false); assert.deepEqual(await fire(w.id, undefined, [t]), { id: w.id, kept: null }); assert.ok(!fs.existsSync(t)); assert.equal(git(game, 'branch', '--list', 'worktree-*'), '');
  const [e] = fs.readdirSync(path.join(s.projects, '.office-trash')); assert.deepEqual(fs.readdirSync(path.join(s.projects, '.office-trash', e)).sort(), ['commits.bundle', 'info.json', 'tree']);
});
