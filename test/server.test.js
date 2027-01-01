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
const { lastLook, locate, look, projectsThere, quote } = await import('../src/core/server.js'), { survey } = await import('../src/core/sweep.js'), { slug } = await import('../src/core/merged.js');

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
  const w = await hire({ project: `far:${game}`, prompt: 'finish it' }); const me = await one(); assert.deepEqual([me.status, me.title, me.doing, me.desk], ['done', 'About finish it', 'Doing: finish it', 0]); assert.match(office('list'), new RegExp(`${w.id}  done +boris +on far About finish it`));
  const here = await hire({ project: path.join(dir, 'here'), prompt: 'work here' }); assert.deepEqual((await list()).map(x => [x.host, x.status, x.name]), [['far', 'done', 'boris'], ['local', 'working', 'mabel']]); assert.equal(here.desk, undefined);
});
test('only sessions the office hired are shown', async () => { fs.writeFileSync(path.join(s.far, 'agents/12345678.json'), JSON.stringify({ id: '12345678', state: 'done', cwd: s.far })); await hire({ project: 'far:', prompt: 'x' }); assert.equal((await list()).length, 1); assert.equal(lastLook('far').sessions.length, 1); });
test('the default folder there, and its repos, can be hired into', async () => {
  const w = await hire({ project: 'far:' }); assert.deepEqual([w.project, w.tree], [s.projects, false]); assert.deepEqual(projectsThere(), [`far:${s.projects}`, `far:${game}`]); await assert.rejects(hire({ project: 'far:/no/such' }), /no folder \/no\/such/); assert.equal((await hire({ project: 'far:' })).name, 'mabel', 'the name was given back');
});
test('a branch there can be the base', async () => {
  git(game, 'branch', 'step'); git(game, 'push', '-q', path.join(s.far, 'hub/me/game.git'), 'step'); const w = await hire({ project: `far:${game}`, base: 'step' }); assert.equal(git(path.join(game, '.claude/worktrees', w.name), 'branch', '--show-current'), 'worktree-boris');
  await assert.rejects(hire({ project: `far:${game}`, base: 'nope' }), /no branch nope/); await assert.rejects(hire({ project: 'far:', base: 'step' }), /not a git repo/);
});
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
