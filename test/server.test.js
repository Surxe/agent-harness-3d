// Workers on a server, with a stand-in for ssh. The server has its own home, repos and fake Claude.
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
const { fire, hire, list } = await import('../src/core/workers.js'), { trim } = await import('../src/core/trim.js'), ledger = await import('../src/core/ledger.js'), { afterMerges } = await import('../src/core/after.js');
const { lastLook, locate, look, projectsThere, quote } = await import('../src/core/server.js'), { purgeThere, survey, sweepThere } = await import('../src/core/sweep.js'), { slug } = await import('../src/core/merged.js');

let dir, s, game; const one = async o => (await list(o))[0], trashed = () => { try { return fs.readdirSync(path.join(s.projects, '.office-trash')); } catch { return []; } };
const configure = c => { fs.mkdirSync(path.join(dir, 'config/agent-office'), { recursive: true }); fs.writeFileSync(path.join(dir, 'config/agent-office/config.json'), JSON.stringify(c)); };
const prs = all => fs.writeFileSync(path.join(dir, 'prs.json'), JSON.stringify(all)), office = (...a) => execFileSync(process.execPath, [path.join(HERE, '../bin/office.js'), ...a], { encoding: 'utf8' });
// The fake Claude makes no trees, so this puts one where the real one would.
const treeOf = w => { const at = path.join(game, '.claude/worktrees', w.name); git(game, 'worktree', 'add', '-q', '-b', `worktree-${w.name}`, at, 'origin/main'); return at; };
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'office-far-'))); fs.mkdirSync(path.join(dir, 'agents')); fs.mkdirSync(path.join(dir, 'here'));
  Object.assign(process.env, { FAKE: dir, OFFICE_STATE_DIR: path.join(dir, 'state'), XDG_CONFIG_HOME: path.join(dir, 'config'), CLAUDE_CONFIG_DIR: path.join(dir, 'claude') });
  fs.writeFileSync(path.join(dir, 'state.json'), '{"live":true}'); s = makeFar(dir); game = path.join(s.projects, 'game'); configure({ project: path.join(dir, 'here'), server: s.config });
});

test('a worker is hired on the server, in its own tree, and nothing of the office is left there', async () => {
  const prompt = 'finish it\'s "quoted" $HOME `tick`\n\nsecond line é ✓', w = await hire({ project: `far:${game}`, prompt, model: 'haiku', permissionMode: 'auto' }), [c] = s.calls().filter(x => x.args[0] === '--bg');
  assert.deepEqual([w.host, w.project, w.tree, w.name], ['far', game, true, 'boris']); assert.equal(c.cwd, game); assert.equal(c.args.at(-1), prompt); assert.equal(c.args[c.args.indexOf('--worktree') + 1], 'boris'); assert.equal(c.args[c.args.indexOf('--model') + 1], 'haiku');
  assert.ok(!c.args.some(a => /plugin|settings/.test(a)), 'there is no office there to hire into'); assert.ok(!fs.existsSync(path.join(dir, 'calls')) || !fs.readFileSync(path.join(dir, 'calls'), 'utf8').includes('--bg'), 'not here');
  assert.deepEqual(fs.readdirSync(path.join(s.far, 'tmp')), []); assert.deepEqual(fs.readdirSync(path.join(s.far, 'home')).filter(f => f !== '.cache').sort(), ['.bash_profile', '.claude', '.gitconfig', 'bin']);
});
test('it is listed with its title and what it does, like one here', async () => {
  const w = await hire({ project: `far:${game}`, prompt: 'finish it' }); const me = await one(); assert.deepEqual([me.status, me.title, me.doing, me.desk], ['done', 'About finish it', 'Doing: finish it', -1]); assert.match(office('list'), new RegExp(`${w.id}  done +boris +on far About finish it`));
  const here = await hire({ project: path.join(dir, 'here'), prompt: 'work here' }); assert.deepEqual((await list()).map(x => [x.host, x.status, x.name]), [['far', 'done', 'boris'], ['local', 'working', 'mabel']]); assert.equal(here.desk, undefined);
});
test('one there that finished while it says someone else is still working is finished, and one that was interrupted is not', async () => {
  const w = await hire({ project: `far:${game}`, prompt: 'hand over' }); assert.equal(s.agent(w.id).state, 'working'); assert.equal((await one()).status, 'done'); const talk = path.join(s.far, 'claude/projects/demo', `${s.agent(w.id).sessionId}.jsonl`);
  fs.appendFileSync(talk, '{"type":"user","message":{"content":[{"type":"text","text":"[Request interrupted by user] é"}]}}\n'); assert.equal((await one()).status, 'needs'); fs.rmSync(talk); assert.deepEqual([(await one()).status, (await one()).title], ['needs', 'About hand over']);
});
test('only sessions the office hired are shown', async () => { fs.writeFileSync(path.join(s.far, 'agents/12345678.json'), JSON.stringify({ id: '12345678', state: 'done', cwd: s.far })); await hire({ project: 'far:', prompt: 'x' }); assert.equal((await list()).length, 1); assert.equal(lastLook('far').sessions.length, 1); });
test('the default folder there, and its repos, can be hired into', async () => {
  const w = await hire({ project: 'far:' }); assert.deepEqual([w.project, w.tree], [s.projects, false]); assert.deepEqual(projectsThere(), [`far:${s.projects}`, `far:${game}`]); await assert.rejects(hire({ project: 'far:/no/such' }), /no folder \/no\/such/); assert.equal((await hire({ project: 'far:' })).name, 'mabel', 'the name was given back');
});
test('a branch there can be the base', async () => {
  git(game, 'branch', 'step'); git(game, 'push', '-q', path.join(s.far, 'hub/me/game.git'), 'step'); const w = await hire({ project: `far:${game}`, base: 'step' }); assert.equal(git(path.join(game, '.claude/worktrees', w.name), 'branch', '--show-current'), 'worktree-boris');
  await assert.rejects(hire({ project: `far:${game}`, base: 'nope' }), /no branch nope/); await assert.rejects(hire({ project: 'far:', base: 'step' }), /not a git repo/);
});
test('trees in the folder the office runs in do not matter to a server', async () => { const was = process.cwd(), at = path.join(dir, 'elsewhere'); fs.mkdirSync(path.join(at, '.claude/worktrees/boris'), { recursive: true }); process.chdir(at); try { assert.equal((await hire({ project: `far:${game}` })).name, 'boris'); } finally { process.chdir(was); } });
test('a name whose tree is already there is skipped', async () => { fs.mkdirSync(path.join(game, '.claude/worktrees/boris'), { recursive: true }); assert.equal((await hire({ project: `far:${game}` })).name, 'mabel'); });
test('an untrusted project there is reported as one', async () => { s.state({ untrusted: true }); await assert.rejects(hire({ project: `far:${game}` }), e => e.untrusted); assert.equal(ledger.read().size, 0); });

test('firing ends it there and moves its tree to the trash there, ignored files too', async () => {
  const w = await hire({ project: `far:${game}`, prompt: 'finish' }), at = treeOf(w); fs.writeFileSync(path.join(at, '.env'), 'KEY=1'); assert.deepEqual(await fire(w.id), { id: w.id, kept: null });
  assert.ok(!fs.existsSync(at)); assert.deepEqual(await list(), []); const [t] = trashed(); assert.equal(fs.readFileSync(path.join(s.projects, '.office-trash', t, 'tree/.env'), 'utf8'), 'KEY=1'); assert.equal(git(game, 'branch', '--list', 'worktree-*'), '');
  assert.deepEqual(s.calls().map(c => c.args[0]).filter(a => a === 'stop' || a === 'rm'), ['stop', 'rm']); assert.equal(ledger.read().get(w.id).title, 'About finish');
});
test('unsaved work there keeps the tree, and trim retries once it is merged. GitHub is asked from here', async () => {
  const w = await hire({ project: `far:${game}`, prompt: 'finish' }), at = treeOf(w); fs.writeFileSync(path.join(at, 'new.txt'), 'x'); assert.match((await fire(w.id)).kept, /uncommitted changes, in /); assert.equal((await one()).status, 'fired'); assert.deepEqual(await trim(), []);
  git(at, 'add', '.'); git(at, 'commit', '-qm', 'work'); prs({}); assert.deepEqual(await trim(), []); assert.match((await survey({ projects: [] })).length.toString(), /0/, 'it is not taken for a tree here');
  prs({ 'worktree-boris': [{ number: 3, state: 'MERGED', headRefOid: git(at, 'rev-parse', 'HEAD') }] }); assert.deepEqual(await trim(), ['boris']); assert.ok(!fs.existsSync(at)); assert.deepEqual(await list(), []);
});
test('GitHub out of reach keeps the tree', async () => { const w = await hire({ project: `far:${game}`, prompt: 'finish' }), at = treeOf(w); git(at, 'commit', '-q', '--allow-empty', '-m', 'work'); assert.match((await fire(w.id)).kept, /GitHub could not be asked/); assert.ok(fs.existsSync(at)); });
test('a pull request made there is noticed', async () => {
  const w = await hire({ project: `far:${game}`, prompt: 'finish' }), url = 'https://github.com/me/game/pull/3'; fs.writeFileSync(s.file(w.id), JSON.stringify({ children: [{ kind: 'pr', href: url }] })); await look('far');
  fs.writeFileSync(path.join(dir, 'views.json'), JSON.stringify({ [url]: { state: 'MERGED', baseRefName: 'main', body: '' } })); await afterMerges(); assert.ok((await one()).prs[0].mergedAt);
});

// Trees nobody hired: one merged, one with a file that was not committed.
const stray = (name, { note, at = game } = {}) => { const t = path.join(at, '.claude/worktrees', name); git(at, 'worktree', 'add', '-q', '-b', name, t, 'origin/main'); git(t, 'commit', '-q', '--allow-empty', '-m', name); if (note) fs.writeFileSync(path.join(t, 'note.txt'), 'x'); return { dir: t, pr: [{ number: 4, state: 'MERGED', headRefOid: git(t, 'rev-parse', 'HEAD') }] }; };
test('stray trees there go to the trash there once merged, and the rest say why they stay', async () => {
  const a = stray('done'), b = stray('busy', { note: true }), c = stray('alone'); fs.writeFileSync(path.join(a.dir, '.env'), 'KEY=1'); prs({ done: a.pr, busy: b.pr }); const says = r => Object.fromEntries(r.trees.map(t => [t.name, t.why ?? 'goes']));
  const dry = await sweepThere('far', { dry: true }); assert.deepEqual(says(dry), { 'far:game/alone': 'no pull request for alone', 'far:game/busy': 'uncommitted changes', 'far:game/done': 'goes' }); assert.ok(fs.existsSync(a.dir)); assert.equal(dry.trash.trees, 0);
  const did = await sweepThere('far'); assert.deepEqual(did.trees.filter(t => t.gone).map(t => t.name), ['far:game/done']); assert.deepEqual([a, b, c].map(t => fs.existsSync(t.dir)), [false, true, true]); assert.equal(did.trash.trees, 1); assert.ok(did.trash.root.startsWith(s.projects));
  assert.equal(fs.readFileSync(path.join(s.projects, '.office-trash', trashed()[0], 'tree/.env'), 'utf8'), 'KEY=1'); assert.deepEqual(fs.readdirSync(path.join(s.far, 'tmp')), []);
});
test('many trees there are asked about at once, and each gets its own answer', async () => {
  const all = Array.from({ length: 9 }, (_, i) => stray(`s${i}`)), lookup = async (origin, branch) => { const i = Number(branch.slice(1)); await new Promise(r => setTimeout(r, (9 - i) * 20)); return i % 2 ? all[i].pr : []; };
  assert.deepEqual((await sweepThere('far', { lookup })).trees.filter(t => t.gone).map(t => t.name).sort(), [1, 3, 5, 7].map(i => `far:game/s${i}`));
});
test('a finished worker there moves out of its merged tree and keeps its desk; one at work is left alone', async () => {
  const w = await hire({ project: `far:${game}`, prompt: 'finish' }), at = treeOf(w), busy = await hire({ project: `far:${game}`, prompt: 'work' }), there = treeOf(busy), sit = (id, cwd) => { const f = path.join(s.far, 'agents', `${id}.json`); fs.writeFileSync(f, JSON.stringify({ ...s.agent(id), cwd })); };
  for (const [x, t] of [[w, at], [busy, there]]) { git(t, 'commit', '-q', '--allow-empty', '-m', 'work'); sit(x.id, t); } prs(Object.fromEntries([at, there].map(t => [git(t, 'branch', '--show-current'), [{ number: 5, state: 'MERGED', headRefOid: git(t, 'rev-parse', 'HEAD') }]])));
  const { trees } = await sweepThere('far'); assert.deepEqual(trees.map(t => [t.name, t.why]), [['far:game/boris', null], ['far:game/mabel', 'mabel is not finished']]); assert.ok(!fs.existsSync(at) && fs.existsSync(there));
  const mine = s.calls().filter(c => c.args[1] === w.id), woken = mine.at(-1); assert.deepEqual(mine.map(c => c.args[0]).filter(a => a !== 'logs'), ['stop', 'respawn']); assert.ok(!woken.path.includes('plugin'), woken.path); assert.equal((await one()).desk, -1);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'state/ledger.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(e => e.id === w.id).map(e => e.type), ['hired', 'moving', 'moved'], 'nobody could join it meanwhile');
});
test('a session there that is not the office\'s keeps its tree', async () => { const a = stray('done'); prs({ done: a.pr }); fs.writeFileSync(path.join(s.far, 'agents/12345678.json'), JSON.stringify({ id: '12345678', pid: 1, state: 'done', status: 'idle', cwd: a.dir })); assert.match((await sweepThere('far')).trees[0].why, /another session/); });
test('a connection that breaks during a sweep loses nothing, and a worker on the move is woken', async () => {
  const w = await hire({ project: `far:${game}`, prompt: 'finish' }), at = treeOf(w); git(at, 'commit', '-q', '--allow-empty', '-m', 'work'); fs.writeFileSync(path.join(s.far, 'agents', `${w.id}.json`), JSON.stringify({ ...s.agent(w.id), cwd: at })); const pr = [{ number: 5, state: 'MERGED', headRefOid: git(at, 'rev-parse', 'HEAD') }];
  let asked = 0; await assert.rejects(sweepThere('far', { lookup: () => { if (!asked++) return pr; s.set('down'); return new Promise(() => {}); } }), /lost halfway/); for (let i = 0; i < 200 && fs.readdirSync(path.join(s.far, 'tmp')).length; i++) await new Promise(r => setTimeout(r, 50));
  assert.deepEqual(fs.readdirSync(path.join(s.far, 'tmp')), []); assert.ok(fs.existsSync(at)); assert.deepEqual(s.calls().filter(c => c.args[1] === w.id).map(c => c.args[0]), ['stop', 'respawn']);
});
test('the trash there is emptied after two weeks, also without the sweep', async () => {
  const a = stray('done'), b = stray('later'); prs({ done: a.pr, later: b.pr }); await sweepThere('far'); const root = path.join(s.projects, '.office-trash'), old = path.join(root, trashed().find(n => n.endsWith('done')), 'info.json'); fs.writeFileSync(old, JSON.stringify({ ...JSON.parse(fs.readFileSync(old)), at: new Date(Date.now() - 15 * 86_400_000) }));
  await purgeThere('far'); assert.equal(trashed().length, 1); assert.match(trashed()[0], /later$/);
});
test('office trim covers both computers, and says so when one cannot be reached', async () => {
  const a = stray('done'), b = stray('busy', { note: true }); prs({ done: a.pr, busy: b.pr }); const dry = office('trim', '--dry-run'); assert.match(dry, /Would go to the trash:\n  far:game\/done  \(done\)\nStays:\n  far:game\/busy  uncommitted changes\nTrash: 0 trees.*\nTrash on far: 0 trees/); assert.ok(fs.existsSync(a.dir));
  assert.match(office('trim'), /Moved to the trash:\n  far:game\/done[^]*Trash on far: 1 tree/); assert.ok(!fs.existsSync(a.dir)); s.set('down'); assert.match(office('trim', '--dry-run'), /Stays:\n  nothing\nNot looked at: far cannot be reached/);
});

test('out of reach, its workers say so, keep their title, and come back', async () => {
  const w = await hire({ project: `far:${game}`, prompt: 'finish' }), here = await hire({ project: path.join(dir, 'here'), prompt: 'work' }); s.set('down');
  const [a, b] = await list(); assert.deepEqual([a.status, a.title, b.status, b.id], ['away', 'About finish', 'working', here.id]); assert.match(lastLook('far').why, /far cannot be reached: .*No route to host/); assert.match(office('list'), /away +boris +on far About finish/);
  await assert.rejects(fire(w.id), /cannot be reached/); assert.ok(!ledger.read().get(w.id).leavingAt, 'its terminal can still be joined'); await assert.rejects(hire({ project: 'far:' }), e => e.unreachable); assert.equal((await hire({ project: path.join(dir, 'here') })).name, 'otto', 'the name was given back');
  s.set('down', false); assert.equal((await one()).status, 'done'); assert.equal(lastLook('far').why, null);
});
test('a server that does not answer does not hold up the list of an office', async () => {
  await hire({ project: 'far:', prompt: 'finish' }); await hire({ project: path.join(dir, 'here'), prompt: 'work' }); s.set('silent'); const t = Date.now(); assert.deepEqual((await list({ fresh: false })).map(w => w.status), ['done', 'working']); assert.ok(Date.now() - t < 1000);
});
test('a connection that breaks during a hire says the worker may be there', async () => {
  const going = hire({ project: 'far:', prompt: 'slowly' }); for (let i = 0; i < 200 && !s.calls().some(c => c.args[0] === '--bg'); i++) await new Promise(r => setTimeout(r, 20)); s.set('down'); await assert.rejects(going, /lost halfway.*boris may have been hired/); for (let i = 0; i < 100 && fs.readdirSync(path.join(s.far, 'tmp')).length; i++) await new Promise(r => setTimeout(r, 50)); assert.deepEqual(fs.readdirSync(path.join(s.far, 'tmp')), [], 'it cleaned up after itself');
});
test('looking reuses one connection, and never waits for a password', async () => {
  await look('far'); const { options } = s.ssh().at(-1), has = o => options.includes(o); assert.ok(has('ControlMaster=auto') && has('BatchMode=yes') && has('ConnectTimeout=5') && options.some(o => o.startsWith('ControlPath=/')));
});
test('a look that started before a hire does not hide the new worker', async () => {
  s.set('silent'); const early = look('far'); await new Promise(r => setTimeout(r, 300)); await new Promise(r => setTimeout(r, 5)); s.set('silent', false); const w = await hire({ project: 'far:', prompt: 'finish' }); await early; assert.equal(lastLook('far').sessions[0]?.id, w.id);
});
test('an unknown server is refused, and a folder is never taken for one', () => {
  assert.throws(() => locate('elsewhere:/x'), /no server elsewhere/); assert.deepEqual(locate('/a:b/c'), { host: null, dir: '/a:b/c' }); assert.deepEqual(locate('far:/x:y'), { host: 'far', dir: '/x:y' }); configure({ server: { host: '-oProxyCommand=x' } }); assert.throws(() => projectsThere(), /needs a "host"/); configure({}); assert.deepEqual(projectsThere(), []);
});
test('quoting survives a shell', () => { const s = 'a\'b"c$d`e\\f\n-g *'; assert.equal(execFileSync('bash', ['-c', `printf %s ${quote(s)}`], { encoding: 'utf8' }), s); });
test('GitHub addresses are read in every form', () => { for (const u of ['https://github.com/Me/Game.git', 'git@github.com:me/game.git', 'ssh://git@github.com/me/game']) assert.equal(slug(u), 'me/game'); assert.equal(slug('/some/folder'), undefined); });
