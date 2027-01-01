import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
Object.assign(process.env, { OFFICE_CLAUDE: path.join(HERE, 'fake-claude.js'), OFFICE_GH: path.join(HERE, 'fake-gh.js'), GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'protocol.file.allow', GIT_CONFIG_VALUE_0: 'always' });
for (const k of ['OFFICE_PROJECT', 'OFFICE_TRASH_DIR', 'OFFICE_CONFIG']) delete process.env[k]; // A worker running this can inherit these.
const { survey, sweep } = await import('../src/core/sweep.js'), { contents, purge } = await import('../src/core/trash.js');
const { canJoin, record } = await import('../src/core/ledger.js');
const { removeTree } = await import('../src/core/trees.js'), { fire, hire } = await import('../src/core/workers.js');

let dir, repo, prs;
const git = (at, ...a) => execFileSync('git', ['-C', at, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const agents = list => fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ nextId: 'aaaaaaaa', agents: list }));
const pr = (branch, ...list) => { prs[branch] = list; fs.writeFileSync(path.join(dir, 'prs.json'), JSON.stringify(prs)); };
function makeRepo(name) {
  const at = path.join(dir, 'projects', name), bare = path.join(dir, `${name}.git`); fs.mkdirSync(at, { recursive: true }); git(at, 'init', '-q', '-b', 'main'); execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  fs.writeFileSync(path.join(at, '.gitignore'), '.env\n.claude/worktrees/\n'); git(at, 'add', '.'); git(at, 'commit', '-qm', 'start'); git(at, 'remote', 'add', 'origin', bare); git(at, 'push', '-q', 'origin', 'main'); return at;
}
const commit = (at, msg = 'work') => { git(at, 'commit', '-q', '--allow-empty', '-m', msg); return git(at, 'rev-parse', 'HEAD'); };
// A tree whose work was squash-merged: GitHub has the commit, this clone has no other trace of it.
function merged(name = 'done', at = repo) { const t = path.join(at, '.claude/worktrees', name); git(at, 'worktree', 'add', '-q', '-b', name, t); const head = commit(t); pr(name, { number: 7, state: 'MERGED', headRefOid: head }); return t; }
const why = async () => (await survey())[0]?.why;
const stays = async (t, re) => { assert.match(await why(), re); const [r] = await sweep(); assert.ok(!r.gone); assert.match(r.why, re); assert.ok(fs.existsSync(t)); assert.match(git(repo, 'worktree', 'list'), new RegExp(path.basename(t))); };

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'office-sweep-'))); prs = {};
  Object.assign(process.env, { FAKE: dir, OFFICE_STATE_DIR: path.join(dir, 'state'), OFFICE_PROJECTS_DIR: path.join(dir, 'projects'), XDG_CONFIG_HOME: path.join(dir, 'config'), CLAUDE_CONFIG_DIR: path.join(dir, 'claude') });
  repo = makeRepo('one'); process.env.OFFICE_PROJECT = repo; agents([]); pr('none');
});

test('a merged tree goes to the trash, with its ignored files, and git forgets it and its branch', async () => {
  const t = merged(), head = git(t, 'rev-parse', 'HEAD'); fs.writeFileSync(path.join(t, '.env'), 'secret');
  assert.equal(await why(), null); assert.ok(fs.existsSync(t), 'looking changes nothing');
  assert.ok((await sweep())[0].gone); assert.ok(!fs.existsSync(t)); assert.equal(git(repo, 'branch', '--list', 'done'), ''); assert.equal(git(repo, 'worktree', 'list').split('\n').length, 1);
  const [item] = await contents(); assert.equal(fs.readFileSync(path.join(item.entry, 'tree/.env'), 'utf8'), 'secret'); assert.deepEqual([item.repo, item.dir, item.branch, item.head], [repo, t, 'done', head]);
  assert.equal(path.dirname(item.entry), path.join(dir, 'projects/.office-trash')); assert.deepEqual(await survey(), []);
});
test('every repo is swept', async () => { merged(); merged('two-done', makeRepo('two')); assert.deepEqual((await sweep()).filter(t => t.gone).map(t => t.name).sort(), ['one/done', 'two/two-done']); });
test('a tree without a merged pull request stays', async () => {
  const t = merged(); pr('done'); await stays(t, /no pull request for done/);
  pr('done', { number: 7, state: 'OPEN', headRefOid: git(t, 'rev-parse', 'HEAD') }); await stays(t, /#7 is open/);
  pr('done', { number: 7, state: 'CLOSED', headRefOid: git(t, 'rev-parse', 'HEAD') }); await stays(t, /#7 was closed without merging/);
});
test('a second, open pull request from the same branch keeps it', async () => { const t = merged(), h = git(t, 'rev-parse', 'HEAD'); pr('done', { number: 7, state: 'MERGED', headRefOid: h }, { number: 8, state: 'OPEN', headRefOid: h }); await stays(t, /#8 is open/); });
test('commits made after the merge keep it', async () => { const t = merged(); commit(t, 'more'); await stays(t, /not the ones merged in #7/); });
test('a tree that is not on a branch stays', async () => { const t = merged(); git(t, 'checkout', '-q', '--detach'); await stays(t, /not on a branch/); });
test('it stays when GitHub cannot be asked', async () => { const t = merged(); fs.rmSync(path.join(dir, 'prs.json')); await stays(t, /GitHub could not be asked: error connecting/); });
test('uncommitted and untracked files keep it, even when git is told not to show them', async () => {
  const t = merged(); git(repo, 'config', 'status.showUntrackedFiles', 'no'); fs.writeFileSync(path.join(t, 'note.txt'), 'x'); await stays(t, /uncommitted/);
  fs.rmSync(path.join(t, 'note.txt')); fs.appendFileSync(path.join(t, '.gitignore'), 'x\n'); await stays(t, /uncommitted/);
});
test('a lock keeps it, unless Claude left it behind', async () => {
  const t = merged(); git(repo, 'worktree', 'lock', t, '--reason', 'mine'); await stays(t, /locked: mine/); git(repo, 'worktree', 'unlock', t);
  git(repo, 'worktree', 'lock', t); await stays(t, /^locked$/); git(repo, 'worktree', 'unlock', t);
  git(repo, 'worktree', 'lock', t, '--reason', `claude session x (pid ${process.pid} start 1)`); await stays(t, /a session is running/); git(repo, 'worktree', 'unlock', t);
  git(repo, 'worktree', 'lock', t, '--reason', 'claude session x (pid 999999999 start 1)'); assert.ok((await sweep())[0].gone);
});
test('a running session in it keeps it, and one that has ended does not', async () => {
  const t = merged(); fs.mkdirSync(path.join(t, 'src')); agents([{ id: 'cccccccc', pid: 1, cwd: path.join(t, 'src') }]); await stays(t, /another session/);
  agents([{ id: 'cccccccc', cwd: t }]); assert.ok((await sweep())[0].gone);
});
test('a shell or server running in it keeps it', async () => {
  const t = merged(), p = spawn('sleep', ['30'], { cwd: t }); try { await new Promise(ok => p.once('spawn', ok)); await stays(t, /sleep \(process \d+\) is running/); } finally { p.kill(); }
});
test('an office that runs from a tree keeps it, even when its worker is fired with the shotgun', async () => {
  const w = await hire({ project: repo }), t = merged(), file = path.join(t, 'bin/office.js'); fs.mkdirSync(path.dirname(file)); fs.writeFileSync(file, 'setTimeout(() => {}, 30_000);'); job(w.id, { worktreePath: t });
  const p = spawn(process.execPath, [file, 'dev', '--port', '1'], { cwd: dir }); try {
    await new Promise(ok => p.once('spawn', ok)); await stays(t, /an office runs from it/); assert.match((await fire(w.id, undefined, [t])).kept, /an office runs from it/); assert.ok(fs.existsSync(file));
  } finally { p.kill(); }
});
test('another tree inside it keeps it', async () => { const t = merged(), inner = path.join(t, '.claude/worktrees/inner'); git(t, 'worktree', 'add', '-q', '-b', 'inner', inner); assert.match((await survey()).find(x => x.dir === t).why, /another tree is inside/); });
test('trees outside .claude/worktrees are not looked at', async () => {
  const t = path.join(dir, 'projects/one-dev'); git(repo, 'worktree', 'add', '-q', '-b', 'dev', t); pr('dev', { number: 1, state: 'MERGED', headRefOid: git(t, 'rev-parse', 'HEAD') }); merged();
  assert.deepEqual((await survey()).map(x => x.name), ['one/done']); assert.equal(await removeTree(t, {}), null); assert.ok(fs.existsSync(t));
});
test('work in a submodule that was not pushed keeps the tree', async () => {
  const lib = makeRepo('lib'); git(repo, 'submodule', '--quiet', 'add', path.join(dir, 'lib.git'), 'lib'); git(repo, 'commit', '-qm', 'lib'); git(repo, 'push', '-q', 'origin', 'main');
  const t = merged(), sub = path.join(t, 'lib'); git(t, 'submodule', '--quiet', 'update', '--init'); assert.ok(lib); assert.equal(await why(), null, 'an untouched submodule is no reason');
  const was = git(sub, 'rev-parse', 'HEAD'); commit(sub, 'only here'); git(sub, 'branch', 'spare'); git(sub, 'checkout', '-q', was); assert.equal(git(t, 'status', '--porcelain'), '', 'git itself sees nothing');
  await stays(t, /submodule/); git(sub, 'branch', '-D', 'spare'); fs.writeFileSync(path.join(sub, '.gitignore'), 'z'); git(sub, 'stash'); await stays(t, /submodule/);
  git(sub, 'stash', 'drop', '-q'); assert.ok((await sweep())[0].gone); assert.ok(!fs.existsSync(t));
});
test('what changed since the look is noticed before removing', async () => {
  const t = merged(); let asked = 0; const lookup = async () => { if (!asked++) setImmediate(() => fs.writeFileSync(path.join(t, 'late.txt'), 'x')); return prs.done; };
  const [r] = await sweep({ lookup }); assert.ok(!r.gone); assert.match(r.why, /uncommitted/); assert.ok(fs.existsSync(path.join(t, 'late.txt')));
});
test('when git will not let go of a tree, it is put back', async () => {
  const t = merged(), bin = path.join(dir, 'bin'), real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim(), old = process.env.PATH; fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\ncase "$*" in *"worktree remove"*) echo no >&2; exit 1;; esac\nexec ${real} "$@"\n`, { mode: 0o755 });
  process.env.PATH = `${bin}:${old}`; try { const [r] = await sweep(); assert.equal(r.why, 'no'); } finally { process.env.PATH = old; }
  assert.ok(fs.existsSync(path.join(t, '.gitignore'))); assert.deepEqual(await contents(), []); assert.equal(git(t, 'status', '--porcelain'), '');
});
test('the trash is emptied after two weeks, and holds only what the office put there', async () => {
  merged(); await sweep(); const root = path.join(dir, 'projects/.office-trash'), day = 86_400_000; fs.mkdirSync(path.join(root, 'mine')); 
  assert.equal(await purge(Date.now() + 13 * day), 0); assert.equal((await contents()).length, 1); assert.equal(await purge(Date.now() + 15 * day), 1); assert.deepEqual(fs.readdirSync(root), ['mine']);
});

const job = (id, data) => { const at = path.join(dir, 'claude/jobs', id); fs.mkdirSync(at, { recursive: true }); fs.writeFileSync(path.join(at, 'state.json'), JSON.stringify(data)); };
const calls = () => fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n').map(l => JSON.parse(l).args[0]);
test('firing moves both of a worker\'s trees to the trash before Claude can delete them', async () => {
  const w = await hire({ project: repo }), home = path.join(repo, '.claude/worktrees', w.name); git(repo, 'worktree', 'add', '-q', '-b', `worktree-${w.name}`, home); const now = merged('moved-to'); fs.writeFileSync(path.join(now, '.env'), 'secret');
  // Real Claude forgets where a session sat once it stops, and only its own file still says so.
  agents([{ id: w.id, cwd: repo }]); job(w.id, { worktreePath: now });
  assert.equal((await fire(w.id)).kept, null); assert.deepEqual((await contents()).map(c => path.basename(c.dir)).sort(), [w.name, 'moved-to'].sort()); assert.ok(calls().includes('rm'));
  assert.ok((await contents()).some(c => fs.existsSync(path.join(c.entry, 'tree/.env')))); assert.equal(git(repo, 'branch', '--list', '--format=%(refname:short)'), 'main');
});
test('firing with unsaved work keeps the tree and the session, and sweeping does not touch it', async () => {
  const w = await hire({ project: repo }), now = merged('moved-to'); fs.writeFileSync(path.join(now, 'note.txt'), 'x'); job(w.id, { worktreePath: now });
  assert.match((await fire(w.id)).kept, /uncommitted changes, in .*moved-to/); assert.ok(!calls().includes('rm')); assert.ok((await survey())[0].leaving); assert.ok(!(await sweep())[0].gone); assert.ok(fs.existsSync(now));
});
test('a fired worker\'s pushed branch stays while its pull request is open', async () => {
  const w = await hire({ project: repo }), now = merged('feature'); git(now, 'push', '-q', 'origin', 'feature'); pr('feature', { number: 9, state: 'OPEN', headRefOid: 'x' }); job(w.id, { worktreePath: now });
  assert.equal((await fire(w.id)).kept, null); assert.ok(!fs.existsSync(now)); assert.match(git(repo, 'branch', '--list', 'feature'), /feature/);
});

test('a worker whose process will not end by itself is ended, and then removed', async () => {
  const w = await hire({ project: repo }), p = spawn('sleep', ['60']); agents([{ id: w.id, pid: p.pid, cwd: repo }]); const ended = new Promise(ok => p.once('exit', ok));
  assert.equal((await fire(w.id)).kept, null); await ended; assert.ok(calls().includes('rm'));
});
test('nobody can join a worker that is leaving, which would start it again', async () => {
  const w = await hire({ project: repo }); assert.ok(canJoin(w.id)); record('leaving', w.id); assert.ok(!canJoin(w.id));
  fs.appendFileSync(path.join(dir, 'state/ledger.jsonl'), `${JSON.stringify({ type: 'leaving', id: w.id, at: new Date(Date.now() - 200_000).toISOString() })}\n`); assert.ok(canJoin(w.id), 'a firing that broke off');
  await fire(w.id); assert.ok(!canJoin(w.id)); assert.ok(canJoin('unknown'));
});

const office = (...args) => execFileSync(process.execPath, [path.join(HERE, '../bin/office.js'), ...args], { encoding: 'utf8' });
test('office trim --dry-run says what would go and why the rest stays; office trim does it', async () => {
  const t = merged(), busy = merged('busy'); fs.writeFileSync(path.join(busy, 'note.txt'), 'x');
  const dry = office('trim', '--dry-run'); assert.match(dry, /Would go to the trash:\n  one\/done  \(done\)\nStays:\n  one\/busy  uncommitted changes\nTrash: 0 trees, 0 MB/); assert.match(dry, /"sweep": true/); assert.ok(fs.existsSync(t));
  const real = office('trim'); assert.match(real, /Moved to the trash:\n  one\/done/); assert.match(real, /Trash: 1 tree, 1 MB/); assert.ok(!fs.existsSync(t) && fs.existsSync(busy));
  fs.mkdirSync(path.join(dir, 'config/agent-office'), { recursive: true }); fs.writeFileSync(path.join(dir, 'config/agent-office/config.json'), '{"sweep":true}'); assert.match(office('trim', '--dry-run'), /by itself every hour/);
});
