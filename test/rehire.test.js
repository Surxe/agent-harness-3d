// Bringing back who was fired or failed, here and on a server, and never two on one conversation.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { git, makeFar } from './far.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
Object.assign(process.env, { OFFICE_CLAUDE: path.join(HERE, 'fake-claude.js'), OFFICE_GH: path.join(HERE, 'fake-gh.js') });
for (const k of ['OFFICE_PROJECT', 'OFFICE_PROJECTS_DIR', 'OFFICE_CONFIG', 'OFFICE_TRASH_DIR']) delete process.env[k]; // A worker running this can inherit these.
const { fire, hire, list } = await import('../src/core/workers.js'), { former, rehire } = await import('../src/core/rehire.js'), { trim } = await import('../src/core/trim.js'), ledger = await import('../src/core/ledger.js'), { begun } = await import('../src/core/process.js'), { lock } = await import('../src/core/saved.js');

let dir, s, game, repo; const write = (f, text) => { const at = path.join(dir, f); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, text); }, prs = all => write('prs.json', JSON.stringify(all)), set = x => write('state.json', JSON.stringify({ live: true, ...x }));
const agentFile = id => path.join(dir, 'agents', `${id}.json`), agent = id => JSON.parse(fs.readFileSync(agentFile(id))), change = (id, x) => fs.writeFileSync(agentFile(id), JSON.stringify({ ...agent(id), ...x })), one = async id => (await list()).find(w => w.id === id);
const calls = () => fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n').map(l => JSON.parse(l)), resumed = (all = calls()) => all.filter(c => c.args.includes('--resume')), office = (...a) => execFileSync(process.execPath, [path.join(HERE, '../bin/office.js'), ...a], { encoding: 'utf8' }).trim();
const talkOf = id => `${id}-0000-4000-8000-000000000000`;
// The fake Claude makes no trees, so this puts one where the real one would.
const treeOf = (w, at = repo) => { const t = path.join(at, '.claude/worktrees', w.name); git(at, 'worktree', 'add', '-q', '-b', `worktree-${w.name}`, t, 'origin/main'); return t; };
// What /clear or /resume in its terminal does: the session keeps its id, and is in another conversation.
function swap(id, talk) { const a = { ...agent(id), sessionId: talk, log: ['x'] }, job = path.join(dir, 'claude/jobs', id, 'state.json'); change(id, a); fs.writeFileSync(job, JSON.stringify({ ...JSON.parse(fs.readFileSync(job)), resumeSessionId: talk })); write(`claude/projects/demo/${talk}.jsonl`, `{"type":"user","message":{"content":"swapped"}}\n${JSON.stringify({ type: 'fake', agent: a })}\n`); }
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'office-rehire-'))); for (const d of ['agents', 'here', 'claude']) fs.mkdirSync(path.join(dir, d));
  Object.assign(process.env, { FAKE: dir, OFFICE_STATE_DIR: path.join(dir, 'state'), XDG_CONFIG_HOME: path.join(dir, 'config'), CLAUDE_CONFIG_DIR: path.join(dir, 'claude') }); set(); prs({});
  s = makeFar(dir); game = path.join(s.projects, 'game'); repo = path.join(dir, 'repos/one'); const bare = path.join(dir, 'one.git'); fs.mkdirSync(repo, { recursive: true }); execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]); git(repo, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, '.gitignore'), '.claude/worktrees/\n'); git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'start'); git(repo, 'remote', 'add', 'origin', bare); git(repo, 'push', '-q', 'origin', 'main'); write('config/agent-office/config.json', JSON.stringify({ project: repo, projectsDir: path.join(dir, 'repos'), server: s.config }));
});

test('a fired worker comes back with its name, title, conversation and a tree, at a desk', async () => {
  const w = await hire({ prompt: 'finish it', model: 'haiku' }), t = treeOf(w); assert.equal((await fire(w.id)).kept, null); assert.ok(!fs.existsSync(t)); assert.deepEqual(await list(), []);
  const [f, ...more] = await former(); assert.equal(more.length, 0); assert.deepEqual([f.id, f.name, f.title, f.status, f.why, f.kept], [w.id, 'boris', 'About finish it', 'fired', null, false]);
  assert.equal((await rehire(w.id)).id, w.id); const now = await one(w.id), [c] = resumed(); assert.deepEqual([now.name, now.title, now.desk, now.status, now.waitingFor], ['boris', 'About finish it', 0, 'needs', 'Back with its conversation. Tell it what to do next']);
  assert.equal(c.cwd, repo); assert.equal(c.args[c.args.indexOf('--worktree') + 1], 'boris'); assert.equal(c.args[c.args.indexOf('--resume') + 1], talkOf(w.id)); assert.ok(c.path.includes('plugin/bin')); assert.ok(!c.args.includes('--'), 'nothing is said to it'); assert.ok(!c.args.includes('--name')); assert.deepEqual(await former(), []);
  await fire(w.id); await rehire(w.id); assert.equal((await one(w.id)).name, 'boris', 'and a second time');
});
test('before Claude has written anything about it, it waits too', async () => { const w = await hire({ prompt: 'finish' }); await fire(w.id); await rehire(w.id); fs.rmSync(path.join(dir, 'claude/jobs', w.id, 'state.json')); const now = await one(w.id); assert.deepEqual([now.status, now.title, now.waitingFor], ['needs', 'About finish', 'Back with its conversation. Tell it what to do next']); });
test('it takes a free desk, and gets its parent and hires back', async () => {
  const a = await hire({ prompt: 'finish a' }), kid = await hire({ prompt: 'finish kid', parent: talkOf(a.id) }); await fire(a.id); const c = await hire({ prompt: 'work c' }); await rehire(a.id); const all = await list(); assert.deepEqual(new Set(all.map(w => `${w.name}${w.desk}`)), new Set(['otto0', 'mabel1', 'boris2'])); assert.equal(all.find(w => w.id === kid.id).parentName, 'boris'); assert.ok(c);
});
test('its tree is opened again on its branch while that is on GitHub and not merged', async () => {
  const w = await hire({ prompt: 'finish' }), t = treeOf(w); git(t, 'branch', '-m', 'feature'); git(t, 'commit', '-q', '--allow-empty', '-m', 'step'); git(t, 'push', '-q', 'origin', 'feature'); const head = git(t, 'rev-parse', 'HEAD'); prs({ feature: [{ number: 4, state: 'OPEN', headRefOid: head }] });
  await fire(w.id); assert.ok(!fs.existsSync(t)); await rehire(w.id); assert.deepEqual([git(t, 'branch', '--show-current'), git(t, 'rev-parse', 'HEAD')], ['feature', head]);
  prs({ feature: [{ number: 4, state: 'MERGED', headRefOid: head }] }); await fire(w.id); await rehire(w.id); assert.ok(!fs.existsSync(t), 'merged, so it is left to Claude to make a new one'); assert.equal(resumed().at(-1).args[resumed().at(-1).args.indexOf('--worktree') + 1], 'boris');
});
test('a branch that another tree has is left alone', async () => {
  const w = await hire({ prompt: 'finish' }), t = treeOf(w); git(t, 'push', '-q', 'origin', 'HEAD'); await fire(w.id); git(repo, 'worktree', 'add', '-q', path.join(dir, 'mine'), 'worktree-boris'); await rehire(w.id); assert.ok(!fs.existsSync(t)); assert.equal(resumed().length, 1);
});
test('a worker that had moved to another tree goes back to that one', async () => {
  const w = await hire({ prompt: 'finish' }); treeOf(w); const t = path.join(repo, '.claude/worktrees/second'); git(repo, 'worktree', 'add', '-q', '-b', 'second', t, 'origin/main'); git(t, 'push', '-q', 'origin', 'second'); change(w.id, { cwd: t }); await fire(w.id); assert.ok(!fs.existsSync(t));
  await rehire(w.id); assert.equal(git(t, 'branch', '--show-current'), 'second'); assert.ok(!resumed()[0].args.includes('--worktree'), 'Claude goes back there by itself');
});
test('before Claude says that it is idle, it waits too', async () => { const w = await hire({ prompt: 'finish' }); await fire(w.id); await rehire(w.id); change(w.id, { status: undefined }); assert.equal((await one(w.id)).status, 'needs'); });
test('one hired into a plain folder comes back there, without a tree', async () => { const w = await hire({ project: path.join(dir, 'here'), prompt: 'finish' }); await fire(w.id); await rehire(w.id); const [c] = resumed(); assert.equal(c.cwd, path.join(dir, 'here')); assert.ok(!c.args.includes('--worktree')); });
test('with its tree kept it wakes up in it, unsaved work and all', async () => {
  const w = await hire({ prompt: 'finish' }), t = treeOf(w); fs.writeFileSync(path.join(t, 'draft.txt'), 'x'); assert.match((await fire(w.id)).kept, /uncommitted/); assert.deepEqual((await former()).map(f => [f.name, f.kept]), [['boris', true]]);
  await rehire(w.id); assert.ok(fs.existsSync(path.join(t, 'draft.txt'))); assert.equal(calls().filter(c => c.args[0] === 'respawn').length, 1); assert.equal(resumed().length, 0); assert.equal((await one(w.id)).desk, 0); assert.deepEqual(await trim(), [], 'it is not up for trimming any more'); assert.ok(fs.existsSync(t));
});
test('a failed or stopped one comes back to its own desk', async () => {
  const a = await hire({ prompt: 'finish a' }), b = await hire({ prompt: 'work b' }); for (const state of ['failed', 'stopped']) { change(b.id, { state, status: undefined, pid: undefined }); const all = await former(); assert.deepEqual(all.map(f => [f.id, f.status, f.endedAt]), [[b.id, state, null]]); await rehire(b.id); const now = await one(b.id); assert.equal(now.desk, 1); assert.equal(now.running, 'idle'); }
  assert.equal(calls().filter(c => c.args[0] === 'respawn').length, 2); assert.ok(a);
});
test('one that Claude has lost comes back from its conversation', async () => { const w = await hire({ prompt: 'work' }); fs.rmSync(agentFile(w.id)); assert.equal((await one(w.id)).status, 'missing'); await rehire(w.id); assert.equal((await one(w.id)).desk, 0); assert.equal(resumed().length, 1); });
test('a worker at work is not brought back again', async () => { const w = await hire({ prompt: 'work' }); assert.deepEqual(await former(), []); await assert.rejects(rehire(w.id), /boris is at its desk already/); await fire(w.id); await rehire(w.id); await assert.rejects(rehire(w.id), /at its desk already/); await assert.rejects(rehire('ffffffff'), /No worker/); assert.equal(resumed().length, 1); });

test('after /clear it is the later conversation that comes back, under a new id', async () => {
  const w = await hire({ prompt: 'finish' }), kid = await hire({ prompt: 'work', parent: talkOf(w.id) }), talk = 'abcdef12-1111-4111-8111-111111111111'; ledger.record('pr', w.id, { url: 'https://github.com/me/one/pull/3' }); swap(w.id, talk); await fire(w.id); const back = await rehire(w.id);
  assert.equal(back.id, 'abcdef12'); assert.equal(resumed()[0].args.at(-1), talk); const now = await one('abcdef12'); assert.deepEqual([now.name, now.desk, now.prs.length], ['boris', 0, 1]); assert.equal(await one(w.id), undefined); assert.equal((await one(kid.id)).parentName, 'boris'); assert.deepEqual([...ledger.prs().values()][0].by, [w.id, 'abcdef12']);
  await assert.rejects(rehire(w.id), /No worker/); await fire('abcdef12'); assert.equal((await former()).length, 1);
});
test('a conversation someone else took over is not listed, and cannot get a second worker', async () => {
  const wanda = await hire({ prompt: 'finish w' }); await fire(wanda.id); const clyde = await hire({ prompt: 'work c' }); swap(clyde.id, talkOf(wanda.id)); assert.deepEqual(await former(), []); await assert.rejects(rehire(wanda.id), /mabel has this conversation now/); assert.equal(resumed().length, 0);
  // Once both are gone it comes back with the last one that had it.
  await fire(clyde.id); assert.deepEqual((await former()).map(f => f.name), ['mabel']); await rehire(clyde.id); await assert.rejects(rehire(wanda.id), /mabel|No worker/); assert.equal((await list()).length, 1);
});
test('one that is open in a process of its own is refused, but not for a number used again', async () => {
  const w = await hire({ prompt: 'finish' }); await fire(w.id); const open = procStart => write('claude/sessions/1.json', JSON.stringify({ pid: process.pid, sessionId: talkOf(w.id), procStart })); open(begun(process.pid));
  assert.match((await former())[0].why, new RegExp(`still open in process ${process.pid}`)); await assert.rejects(rehire(w.id), /still open in process/); assert.equal(resumed().length, 0); open('1'); assert.equal((await former())[0].why, null); await rehire(w.id);
});
test('one that Claude has in another session, outside the office, is refused', async () => { const w = await hire({ prompt: 'finish' }); const a = agent(w.id); await fire(w.id); fs.writeFileSync(agentFile('12345678'), JSON.stringify({ ...a, id: '12345678' })); await assert.rejects(rehire(w.id), /another session now, 12345678/); });
test('if Claude makes a copy after all, the copy goes and the worker stays fired', async () => { const w = await hire({ prompt: 'finish' }); await fire(w.id); set({ copies: true }); await assert.rejects(rehire(w.id), /Claude made a copy/); assert.deepEqual(fs.readdirSync(path.join(dir, 'agents')), []); assert.deepEqual(await list(), []); set(); await rehire(w.id); });
test('asked twice at once, here and in a shell, only one brings it back', async () => {
  const w = await hire({ prompt: 'finish' }); await fire(w.id); set({ slowly: true }); const all = await Promise.allSettled([rehire(w.id), rehire(w.id), (async () => office('rehire', 'boris'))()]); assert.deepEqual(all.map(r => r.status).sort(), ['fulfilled', 'rejected', 'rejected']); assert.equal(resumed().length, 1); assert.equal((await list()).length, 1);
});
test('firing, trimming and bringing back do not get in each other\'s way', async () => {
  const w = await hire({ prompt: 'finish' }), t = treeOf(w); fs.writeFileSync(path.join(t, 'x'), ''); await fire(w.id); fs.rmSync(path.join(t, 'x')); const free = lock(`worker-${w.id}`); assert.deepEqual(await trim(), []); assert.ok(fs.existsSync(t)); await assert.rejects(rehire(w.id), /being fired or brought back already/); await assert.rejects(fire(w.id), /already/); free(); assert.deepEqual(await trim(), ['boris']);
});
test('a lock of a process that is gone does not count', () => { write('state/x.lock', '999999999 5'); const free = lock('x'); assert.ok(free); assert.equal(lock('x'), null); free(); write('state/x.lock', `${process.pid} 1`); assert.ok(lock('x'), 'its number was given out again'); assert.deepEqual(fs.readdirSync(path.join(dir, 'state')), ['x.lock']); });

test('someone who never heard a word, or whose conversation is gone, is not listed', async () => {
  const a = await hire({}), b = await hire({ prompt: 'finish' }); await fire(a.id); await fire(b.id); fs.rmSync(path.join(dir, 'claude/projects/demo', `${talkOf(b.id)}.jsonl`)); assert.deepEqual(await former(), []); await assert.rejects(rehire(b.id), /no longer has its conversation/); assert.deepEqual(await list(), []);
});
test('those fired by an older office are found by their id, with a title from the conversation', async () => {
  ledger.record('hired', 'aaaa1111', { name: 'wanda', project: repo, tree: true, host: 'local', prompt: '' }); ledger.record('fired', 'aaaa1111', { kept: null }); ledger.record('hired', 'bbbb1111', { name: 'clyde', project: repo, tree: true, host: 'local', prompt: '' }); ledger.record('fired', 'bbbb1111', { kept: null });
  const talk = (id, rows) => write(`claude/projects/demo/${talkOf(id)}.jsonl`, rows.map(r => JSON.stringify(r)).join('\n')), said = (content, more) => ({ type: 'user', message: { content }, ...more }); talk('aaaa1111', [said('<command-name>/model'), said('a hint', { isMeta: true }), said([{ type: 'text', text: 'Draw  the\nlegs' }]), { type: 'ai-title', aiTitle: 'First' }, { type: 'ai-title', aiTitle: 'Leg animation' }]); talk('bbbb1111', [said('Fix it'), { type: 'custom-title', customTitle: 'clyde' }]);
  assert.deepEqual((await former()).map(f => [f.name, f.title, f.about]), [['clyde', null, 'Fix it'], ['wanda', 'Leg animation', 'Draw the legs']]);
});
test('a folder that is gone is said, and nothing changes', async () => { const at = path.join(dir, 'gone'); fs.mkdirSync(at); const w = await hire({ project: at, prompt: 'finish' }); await fire(w.id); fs.rmdirSync(at); await assert.rejects(rehire(w.id), /no folder .*gone any more/); assert.equal((await former()).length, 1); });
test('office rehire lists them, and brings one back by name or id', async () => {
  const a = await hire({ prompt: 'finish a' }), b = await hire({ prompt: 'finish b' }); await fire(a.id); await fire(b.id); assert.equal(office('rehire'), `${b.id}  fired    mabel     About finish b\n${a.id}  fired    boris     About finish a`); assert.equal(office('rehire', 'boris'), `boris is back in ${repo} (${a.id})`); office('rehire', b.id); assert.equal(office('rehire'), 'Nobody to bring back'); assert.equal((await list()).length, 2);
});

test('on a server it works the same, in its tree there', async () => {
  const w = await hire({ project: `far:${game}`, prompt: 'finish it' }), t = treeOf(w, game); git(t, 'push', '-q', path.join(s.far, 'hub/me/game.git'), 'HEAD:worktree-boris'); git(game, 'fetch', '-q', path.join(s.far, 'hub/me/game.git'), '+refs/heads/*:refs/remotes/origin/*'); prs({ 'worktree-boris': [{ number: 1, state: 'OPEN', headRefOid: 'x' }] }); assert.equal((await fire(w.id)).kept, null);
  assert.deepEqual((await former()).map(f => [f.title, f.host, f.why]), [['About finish it', 'far', null]]); await rehire(w.id); const now = await one(w.id), [c] = resumed(s.calls()); assert.deepEqual([now.desk, now.status, now.title], [-1, 'needs', 'About finish it']); assert.equal(git(t, 'branch', '--show-current'), 'worktree-boris'); assert.ok(!c.args.includes('--plugin-dir')); assert.equal(c.cwd, game); assert.deepEqual(fs.readdirSync(path.join(s.far, 'tmp')), []); assert.deepEqual(await former(), []);
  s.set('down'); const here = await hire({ prompt: 'finish here' }); await fire(here.id); await list(); assert.deepEqual((await former()).map(f => f.name), ['mabel'], 'one that is only out of reach did not fail');
});
test('out of reach, those fired there are still listed, and cannot come back yet', async () => { const w = await hire({ project: `far:${game}`, prompt: 'finish' }); await hire({ project: 'far:', prompt: 'work' }); await fire(w.id); s.set('down'); await list(); const [f] = await former(); assert.match(f.why, /far cannot be reached/); await assert.rejects(rehire(w.id), /cannot be reached/); s.set('down', false); await rehire(w.id); });
