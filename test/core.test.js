import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
process.env.OFFICE_CLAUDE = path.join(HERE, 'fake-claude.js');
// A worker hired by the office can inherit these.
for (const k of ['OFFICE_PROJECT', 'OFFICE_PROJECTS_DIR', 'OFFICE_CONFIG']) delete process.env[k];
process.env.OFFICE_GH = path.join(HERE, 'fake-gh.js');
const { fire, hire, list } = await import('../src/core/workers.js');
const { trim } = await import('../src/core/trim.js');
const ledger = await import('../src/core/ledger.js');
const { defaultProject, listProjects } = await import('../src/core/projects.js');

let dir, repo;
const set = s => fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(s));
const calls = () => fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], { encoding: 'utf8' }).trim();
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'office-'))); repo = path.join(dir, 'repo');
  process.env.FAKE = dir; process.env.OFFICE_STATE_DIR = path.join(dir, 'state'); process.env.OFFICE_TRASH_DIR = path.join(dir, 'trash'); process.env.XDG_CONFIG_HOME = path.join(dir, 'config'); process.env.CLAUDE_CONFIG_DIR = path.join(dir, 'claude'); set({ nextId: 'aaaaaaaa' });
  fs.mkdirSync(repo); git('init', '-q', '-b', 'main'); git('commit', '-q', '--allow-empty', '-m', 'start');
});

test('a worker in a git project gets its own tree and does not inherit the hiring session', async () => {
  process.env.CLAUDE_CODE_SESSION_ID = 'parent';
  const w = await hire({ project: repo, prompt: '--looks-like-a-flag' }); delete process.env.CLAUDE_CODE_SESSION_ID;
  const [c] = calls();
  assert.equal(c.args[c.args.indexOf('--worktree') + 1], w.name); assert.deepEqual(c.args.slice(-2), ['--', '--looks-like-a-flag']);
  assert.equal(c.cwd, repo); assert.equal(c.session, null); assert.ok(!c.args.includes('--name'), 'it would replace the title Claude writes');
});
test('hiring from inside a tree uses the main checkout', async () => {
  git('worktree', 'add', '-q', path.join(repo, 'wt')); assert.equal((await hire({ project: path.join(repo, 'wt') })).project, repo);
});
test('a plain folder gets no tree', async () => { await hire({ project: dir }); assert.ok(!calls()[0].args.includes('--worktree')); });
test('an untrusted project is reported and not recorded', async () => {
  set({ untrusted: true }); await assert.rejects(hire({ project: repo }), e => e.untrusted); assert.equal(ledger.read().size, 0);
});
test('workers hired at the same moment get different names', async () => {
  const names = (await Promise.all(Array.from({ length: 20 }, () => hire({ project: repo })))).map(w => w.name); assert.equal(new Set(names).size, 20);
});
test('a refused hire gives its name back', async () => {
  set({ untrusted: true }); await assert.rejects(hire({ project: repo })); set({ nextId: 'aaaaaaaa' }); assert.equal((await hire({ project: repo })).name, 'boris');
});
test('a hired worker shows who hired it', async () => {
  await hire({ project: repo }); set({ nextId: 'bbbbbbbb' }); await hire({ project: repo, parent: 'aaaaaaaa-1111-2222' });
  assert.equal((await list())[1].parentName, 'boris');
});
test('firing stops first, then removes', async () => {
  await hire({ project: repo }); assert.equal((await fire('aaaaaaaa')).kept, null);
  assert.deepEqual(calls().map(c => c.args[0]).filter(a => a === 'stop' || a === 'rm'), ['stop', 'rm']); assert.deepEqual(await list(), []);
});
test('unsaved work keeps the tree, and trim retries later', async () => {
  await hire({ project: repo }); set({ refuse: 'kept: uncommitted changes' }); assert.match((await fire('aaaaaaaa')).kept, /uncommitted/);
  assert.equal((await list())[0].status, 'fired'); assert.deepEqual(await trim(), []);
  set({}); assert.deepEqual(await trim(), ['boris']); assert.deepEqual(await list(), []);
});

// Leaves the tree a worker was hired into on disk, as Claude does when the worker moved to another one.
async function movedAway() {
  const w = await hire({ project: repo }), dir = path.join(repo, '.claude/worktrees', w.name);
  const bare = path.join(path.dirname(repo), 'remote.git'); execFileSync('git', ['init', '-q', '--bare', bare]); git('remote', 'add', 'origin', bare); git('push', '-q', 'origin', 'main');
  git('worktree', 'add', '-q', '-b', `worktree-${w.name}`, dir); return dir;
}
test('the tree a worker was hired into goes too, even if it moved to another one', async () => {
  const home = await movedAway(); assert.equal((await fire('aaaaaaaa')).kept, null);
  assert.ok(!fs.existsSync(home)); assert.equal(git('branch', '--list', 'worktree-*'), '');
});
test('work left in that tree is kept until it is safe', async () => {
  const home = await movedAway(), note = path.join(home, 'note.txt'); fs.writeFileSync(note, 'x');
  assert.match((await fire('aaaaaaaa')).kept, /uncommitted/);
  execFileSync('git', ['-C', home, 'add', '.']); execFileSync('git', ['-C', home, '-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-qm', 'note']);
  assert.deepEqual(await trim(), []); assert.match(git('branch', '--list', 'worktree-*'), /boris/);
  git('push', '-q', 'origin', 'worktree-boris'); assert.deepEqual(await trim(), ['boris']); assert.ok(!fs.existsSync(home));
});
test('a tree another session is using is kept', async () => {
  const home = await movedAway(); set({ agents: [{ id: 'cccccccc', pid: 1, cwd: home }] }); assert.match((await fire('aaaaaaaa')).kept, /another session/); assert.ok(fs.existsSync(home));
});

test('a tree locked by a process that is just ending goes once it has ended', async () => {
  const home = await movedAway(), ending = spawn('sleep', ['0.5']); git('worktree', 'lock', home, '--reason', `claude session boris (pid ${ending.pid} start 1)`);
  assert.equal((await fire('aaaaaaaa')).kept, null); assert.ok(!fs.existsSync(home));
});
test('a tree someone else locked is kept', async () => {
  const home = await movedAway(); git('worktree', 'lock', home, '--reason', 'mine'); assert.match((await fire('aaaaaaaa')).kept, /locked/); assert.ok(fs.existsSync(home));
});

const merge = head => async () => [{ number: 7, state: 'MERGED', headRefOid: head }];
async function finished() {
  const tree = path.join(repo, '.claude/worktrees/wt'); await hire({ project: repo }); git('worktree', 'add', '-q', '-b', 'work', tree); commit(tree, 'work');
  set({ agents: [{ id: 'aaaaaaaa', state: 'done', cwd: tree }] }); return { tree, head: execFileSync('git', ['-C', tree, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() };
}
test('a finished worker stays at its desk after its pull request is merged', async () => {
  const { head } = await finished(); assert.deepEqual(await trim({ lookup: merge(head) }), []);
  assert.equal((await list())[0].status, 'done'); assert.ok(!calls().some(c => c.args[0] === 'rm'));
});
test('firing after a squash merge removes the tree', async () => { const { tree, head } = await finished(); assert.equal((await fire('aaaaaaaa', merge(head))).kept, null); assert.ok(!fs.existsSync(tree)); });
test('unmerged or newer work is never discarded', async () => {
  const { tree, head } = await finished(); assert.match((await fire('aaaaaaaa', merge('f'.repeat(40)))).kept, /not pushed/); assert.ok(fs.existsSync(tree));
  fs.writeFileSync(path.join(tree, 'new.txt'), 'x'); assert.deepEqual(await trim({ lookup: merge(head) }), []); fs.rmSync(path.join(tree, 'new.txt')); assert.deepEqual(await trim({ lookup: merge(head) }), ['boris']); assert.ok(!fs.existsSync(tree));
});
test('workers on a server have desks of their own, below zero', () => {
  for (const [id, host] of [['a', 'local'], ['b', 'far'], ['c', 'far'], ['d'], ['e', 'far']]) ledger.record('hired', id, { name: id, host }); ledger.record('fired', 'b', { kept: null }); ledger.record('hired', 'f', { name: 'f', host: 'far' });
  assert.deepEqual([...ledger.read().values()].map(w => w.desk), [0, null, -2, 1, -3, -1]);
});
test('desks are kept until fired, then reused lowest first', async () => {
  for (const id of ['a1', 'a2', 'a3']) ledger.record('hired', id, { name: id }); ledger.record('fired', 'a2', { kept: 'dirty' }); ledger.record('hired', 'a4', { name: 'a4' });
  ledger.record('fired', 'a2', { kept: null }); ledger.record('hired', 'a5', { name: 'a5' });
  assert.deepEqual([...ledger.read().values()].map(w => w.desk), [0, null, 2, 1, 3]);
});

const configure = text => { fs.mkdirSync(path.join(dir, 'config/agent-office'), { recursive: true }); fs.writeFileSync(path.join(dir, 'config/agent-office/config.json'), text); };
test('the machine config sets the default project, and repos are listed after it', async () => {
  const plain = path.join(dir, 'plain'); fs.mkdirSync(plain); configure(JSON.stringify({ project: plain, projectsDir: dir }));
  assert.deepEqual(await listProjects(), [plain, repo]); assert.equal((await hire({})).project, plain); assert.ok(!calls().at(-1).args.includes('--worktree'));
  process.env.OFFICE_PROJECT = repo; try { assert.equal(await defaultProject(), repo); } finally { delete process.env.OFFICE_PROJECT; }
});
test('without a config the default is this repo, and a broken one says where it is', async () => {
  assert.ok(fs.existsSync(path.join(await defaultProject(), '.git')));
  configure('{ nope'); await assert.rejects(defaultProject(), /config\.json is not valid JSON/);
  configure('{"project":"/no/such/place"}'); await assert.rejects(defaultProject(), /does not exist/);
});

const job = (id, data) => { const at = path.join(process.env.CLAUDE_CONFIG_DIR, 'jobs', id); fs.mkdirSync(at, { recursive: true }); fs.writeFileSync(path.join(at, 'state.json'), JSON.stringify(data)); };
test('a worker has Claude\'s title and its own short name', async () => {
  await hire({ project: repo }); const title = async () => (await list())[0].title; assert.equal(await title(), null);
  job('aaaaaaaa', { name: 'Fix the build', nameSource: 'auto' }); assert.equal(await title(), 'Fix the build'); assert.equal((await list())[0].name, 'boris'); assert.match(office(['list']), /boris +Fix the build: No prompt yet/);
  job('aaaaaaaa', { name: 'boris', nameSource: 'user' }); assert.equal(await title(), null, 'an older office named the session itself');
});
test('a fired worker keeps its title, though Claude forgets it', async () => {
  await hire({ project: repo }); job('aaaaaaaa', { name: 'Fix the build', nameSource: 'auto' }); set({ refuse: 'kept: uncommitted changes' }); await fire('aaaaaaaa'); fs.rmSync(process.env.CLAUDE_CONFIG_DIR, { recursive: true });
  assert.equal((await list())[0].title, 'Fix the build'); await trim(); assert.equal((await list())[0].title, 'Fix the build'); set({}); await trim(); assert.equal(ledger.read().get('aaaaaaaa').title, 'Fix the build');
});

test('a new worker without a task needs you, even when Claude says it is working', async () => {
  const w = await hire({ project: repo }), job = path.join(process.env.CLAUDE_CONFIG_DIR, 'jobs', w.id), shows = async (status, detail) => { set({ agents: [{ id: w.id, pid: 1, state: 'working', status }] }); fs.writeFileSync(path.join(job, 'state.json'), JSON.stringify({ detail })); return (await list())[0].status; };
  fs.mkdirSync(job, { recursive: true }); assert.equal(await shows('idle', 'starting…'), 'needs'); assert.equal(await shows('busy', 'starting…'), 'working'); assert.equal(await shows('idle', 'waiting for a build'), 'working');
});

const commit = (where, msg) => execFileSync('git', ['-C', where, '-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '--allow-empty', '-m', msg]);
test('a worker can start from a branch that is not merged yet', async () => {
  const bare = path.join(dir, 'remote.git'); execFileSync('git', ['init', '-q', '--bare', bare]); git('remote', 'add', 'origin', bare);
  git('checkout', '-q', '-b', 'step-1'); commit(repo, 'pushed'); git('push', '-q', 'origin', 'step-1'); const pushed = git('rev-parse', 'HEAD'); commit(repo, 'local only'); git('checkout', '-q', 'main');
  const w = await hire({ project: repo, base: 'step-1' }), tree = path.join(repo, '.claude/worktrees', w.name), at = (...a) => execFileSync('git', ['-C', tree, ...a], { encoding: 'utf8' }).trim();
  assert.equal(at('rev-parse', 'HEAD'), pushed); assert.equal(at('branch', '--show-current'), `worktree-${w.name}`);
  assert.throws(() => execFileSync('git', ['-C', tree, 'rev-parse', '@{upstream}'], { stdio: 'pipe' }), 'a plain push must not go to the base branch');
  const { args } = calls().at(-1); assert.equal(args[args.indexOf('--worktree') + 1], w.name); assert.equal((await list())[0].base, 'step-1');
});
test('a hire from a branch that fails leaves nothing behind', async () => {
  git('branch', 'step-1'); await assert.rejects(hire({ project: repo, base: 'nope' }), /no branch nope/); await assert.rejects(hire({ project: dir, base: 'step-1' }), /not a git repo/);
  set({ untrusted: true }); await assert.rejects(hire({ project: repo, base: 'step-1' }), e => e.untrusted);
  assert.equal(git('branch', '--list', 'worktree-*'), ''); assert.equal(git('worktree', 'list').split('\n').length, 1); assert.equal(ledger.read().size, 0);
  set({ nextId: 'aaaaaaaa' }); assert.equal((await hire({ project: repo, base: 'step-1' })).name, 'boris');
});

const office = (args, { input, env } = {}) => execFileSync(process.execPath, [path.join(HERE, '../bin/office.js'), ...args], { encoding: 'utf8', input, env: { ...process.env, ...env } });
test('every worker can hire another one, whatever project it is in', async () => {
  await hire({ project: dir }); const [c] = calls(), plugin = c.args[c.args.indexOf('--plugin-dir') + 1], bin = path.join(plugin, 'bin');
  assert.equal(c.path.split(':')[0], bin); const skill = fs.readFileSync(path.join(plugin, 'skills/hire/SKILL.md'), 'utf8');
  assert.doesNotMatch(skill, /^disable-model-invocation:/m, 'Claude has to know of it'); assert.match(skill, /^description: Hire a worker .*only when the user.*Not for subagents/m);
  assert.equal(JSON.parse(c.args[c.args.indexOf('--settings') + 1]).env.OFFICE_STATE_DIR, process.env.OFFICE_STATE_DIR, 'it must hire into the same office');
  // The command as a worker would run it, hiring with a long prompt from stdin.
  set({ nextId: 'bbbbbbbb' }); const prompt = 'First line\n\n"Quoted" $HOME `tick`';
  execFileSync(path.join(bin, 'office'), ['hire', '--project', repo, '--permission-mode', 'auto', '-'], { input: `${prompt}\n`, env: { ...process.env, CLAUDE_CODE_SESSION_ID: 'aaaaaaaa-1111' } });
  const { args } = calls().filter(x => x.args[0] === '--bg').at(-1); assert.equal(args.at(-1), prompt); assert.equal(args[args.indexOf('--permission-mode') + 1], 'auto'); assert.equal((await list()).at(-1).parentName, 'boris');
});
test('a session can see how full its context is', () => {
  const at = path.join(dir, 'claude/projects/p'), usage = (n, more) => JSON.stringify({ type: 'assistant', ...more, message: { usage: { input_tokens: 1, cache_read_input_tokens: n, cache_creation_input_tokens: 10, output_tokens: 9 } } });
  fs.mkdirSync(at, { recursive: true }); fs.writeFileSync(path.join(at, 's1.jsonl'), [usage(5), usage(199_980), usage(7, { isSidechain: true }), '{"type":"user"}', '{"half'].join('\n'));
  assert.match(office(['context'], { env: { CLAUDE_CODE_SESSION_ID: 's1' } }), /^200000 tokens, 20\.0% of 1000000/);
  assert.match(office(['context', '--window', '400000'], { env: { CLAUDE_CODE_SESSION_ID: 's1' } }), /50\.0%/);
  assert.throws(() => execFileSync(process.execPath, [path.join(HERE, '../bin/office.js'), 'context'], { stdio: 'pipe', env: { ...process.env, CLAUDE_CODE_SESSION_ID: 'nobody' } }), /No transcript/);
});
