// What happens after a pull request is merged. Every command it runs is a stand-in.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
Object.assign(process.env, { OFFICE_CLAUDE: path.join(HERE, 'fake-claude.js'), OFFICE_GH: path.join(HERE, 'fake-gh.js'), GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'protocol.file.allow', GIT_CONFIG_VALUE_0: 'always' });
for (const k of ['OFFICE_PROJECT', 'OFFICE_TRASH_DIR', 'OFFICE_CONFIG']) delete process.env[k]; // A worker running this can inherit these.
const { afterMerges, dismiss, todosIn, unfinished } = await import('../src/core/after.js'), ledger = await import('../src/core/ledger.js');
const { fire, hire, list } = await import('../src/core/workers.js'), { survey, sweep } = await import('../src/core/sweep.js'), { merges, prLines } = await import('../src/shared/describe.js');

let dir, repo, other, views, w;
const git = (at, ...a) => execFileSync('git', ['-C', at, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const url = (n, name = 'one') => `https://github.com/me/${name}/pull/${n}`;
const view = (u, state, more = {}) => { views[u] = { state, baseRefName: 'main', body: '', ...more }; fs.writeFileSync(path.join(dir, 'views.json'), JSON.stringify(views)); };
const made = (id, ...urls) => { const at = path.join(dir, 'claude/jobs', id); fs.mkdirSync(at, { recursive: true }); fs.writeFileSync(path.join(at, 'state.json'), JSON.stringify({ children: [...urls.map(href => ({ kind: 'pr', href })), { kind: 'issue', href: 'https://github.com/me/one/issues/1' }] })); };
const script = (name, body) => { const f = path.join(dir, name); fs.writeFileSync(f, `#!/bin/sh\necho "$@" >> ${dir}/${name}.calls\n${body}\n`, { mode: 0o755 }); return f; };
const ran = name => { try { return fs.readFileSync(path.join(dir, `${name}.calls`), 'utf8').trim().split('\n'); } catch { return []; } };
const configure = c => { fs.mkdirSync(path.join(dir, 'config/agent-office'), { recursive: true }); fs.writeFileSync(path.join(dir, 'config/agent-office/config.json'), JSON.stringify(c)); };
const settledOf = u => ledger.prs().get(u);
// A repo whose origin reads as GitHub but is a folder, and a second clone to push from, as GitHub's merge would.
function makeRepo(name) {
  const at = path.join(dir, 'projects', name), bare = path.join(dir, 'hub/me', `${name}.git`), them = path.join(dir, 'them', name); fs.mkdirSync(at, { recursive: true }); fs.mkdirSync(path.dirname(them), { recursive: true });
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]); git(at, 'init', '-q', '-b', 'main'); fs.writeFileSync(path.join(at, '.gitignore'), '.claude/worktrees/\n'); git(at, 'add', '.'); git(at, 'commit', '-qm', 'start');
  git(at, 'remote', 'add', 'origin', `https://github.com/me/${name}.git`); git(at, 'push', '-q', 'origin', 'main'); execFileSync('git', ['clone', '-q', bare, them]); return at;
}
function advance(name = 'one') { const at = path.join(dir, 'them', name); fs.writeFileSync(path.join(at, 'new.txt'), String(Math.random())); git(at, 'add', '.'); git(at, 'commit', '-qm', 'merged work'); git(at, 'push', '-q', 'origin', 'main'); return git(at, 'rev-parse', 'HEAD'); }
const head = at => git(at, 'rev-parse', 'HEAD');

beforeEach(async () => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'office-merged-'))); views = {}; fs.mkdirSync(path.join(dir, 'agents'));
  Object.assign(process.env, { FAKE: dir, OFFICE_STATE_DIR: path.join(dir, 'state'), OFFICE_PROJECTS_DIR: path.join(dir, 'projects'), XDG_CONFIG_HOME: path.join(dir, 'config'), CLAUDE_CONFIG_DIR: path.join(dir, 'claude'), GIT_CONFIG_KEY_1: `url.${dir}/hub/.insteadOf`, GIT_CONFIG_VALUE_1: 'https://github.com/' });
  fs.writeFileSync(path.join(dir, 'state.json'), '{"live":true,"kill":true}'); repo = makeRepo('one'); other = makeRepo('two'); process.env.OFFICE_PROJECT = repo;
  configure({ merged: true, syncBox: script('sync', 'echo "RESULT: synced"'), todo: script('todo', 'echo done') }); w = await hire({ project: repo, prompt: 'finish' });
});

test('every pull request of a worker is noticed, also in two repos, and the rest of the step runs once per repo', async () => {
  made(w.id, url(1), url(2), url(3, 'two')); view(url(1), 'MERGED'); view(url(2), 'MERGED'); view(url(3, 'two'), 'OPEN'); const now = advance(); await afterMerges();
  assert.equal(head(repo), now); assert.deepEqual(ran('sync'), [repo]); const [me] = await list(); assert.equal(merges(me), '2 of 3 pull requests merged'); assert.equal(me.status, 'done'); assert.ok(me.desk >= 0);
  assert.deepEqual(prLines(me), ['one #1: merged; main checkout updated; RESULT: synced', 'one #2: merged; main checkout updated; RESULT: synced', 'two #3: open']);
  const then = advance('two'); view(url(3, 'two'), 'MERGED'); await afterMerges(); await afterMerges(); assert.equal(head(other), then); assert.deepEqual(ran('sync'), [repo, other]); assert.equal(merges((await list())[0]), 'all 3 pull requests merged');
});
test('one that Claude did not list is found by the branch of the worker\'s tree, unless it is older than the worker', async () => {
  const t = path.join(repo, '.claude/worktrees', w.name), job = path.join(dir, 'claude/jobs', w.id, 'state.json'), prs = (...all) => fs.writeFileSync(path.join(dir, 'prs.json'), JSON.stringify({ feature: all })), at = days => new Date(Date.now() + days * 86_400_000).toISOString(), known = () => [...ledger.prs().keys()];
  git(repo, 'worktree', 'add', '-q', '-b', 'feature', t); fs.writeFileSync(job, JSON.stringify({ ...JSON.parse(fs.readFileSync(job)), worktreePath: t })); prs({ number: 1, url: url(1), state: 'OPEN', createdAt: at(1) }); await afterMerges(); assert.deepEqual(known(), [], 'not pushed, so not asked');
  git(t, 'push', '-q', 'origin', 'feature'); prs({ number: 1, url: url(1), createdAt: at(-1) }, { number: 2, url: url(2), createdAt: at(1), isCrossRepository: true }); await afterMerges(); assert.deepEqual(known(), []);
  prs({ number: 3, url: url(3), createdAt: at(1) }); view(url(3), 'OPEN'); await afterMerges(); assert.deepEqual(known(), [url(3)]); await afterMerges(); assert.equal((await list())[0].prs.length, 1);
  view(url(3), 'MERGED', { body: 'Closes-todo: t-0005' }); await afterMerges(); assert.deepEqual(ran('sync'), [repo]); assert.deepEqual(ran('todo'), ['done t-0005']);
});
test('one opened just before a firing is still found', async () => {
  const t = path.join(repo, '.claude/worktrees', w.name), job = path.join(dir, 'claude/jobs', w.id, 'state.json'); git(repo, 'worktree', 'add', '-q', '-b', 'feature', t); git(t, 'push', '-q', 'origin', 'feature'); fs.writeFileSync(job, JSON.stringify({ ...JSON.parse(fs.readFileSync(job)), worktreePath: t }));
  fs.writeFileSync(path.join(dir, 'prs.json'), JSON.stringify({ feature: [{ number: 4, state: 'OPEN', url: url(4), createdAt: new Date(Date.now() + 1000).toISOString() }] })); await fire(w.id); assert.deepEqual([...ledger.prs().keys()], [url(4)]);
});
// What GitHub's search finds, `ago` days back, and when the office last looked.
const found = (...all) => fs.writeFileSync(path.join(dir, 'merges.json'), JSON.stringify(all.map(([u, ago = -1, more]) => ({ url: u, mergedAt: new Date(Date.now() - ago * 86_400_000).toISOString(), baseRefName: 'main', body: '', ...more }))));
const searches = () => { try { return fs.readFileSync(path.join(dir, 'searches'), 'utf8').trim().split('\n').map(t => Date.parse(t)); } catch { return []; } }, mark = (from, asked) => fs.writeFileSync(path.join(dir, 'state/merges.json'), JSON.stringify({ from: new Date(Date.now() - from * 86_400_000), asked: new Date(Date.now() - asked * 86_400_000) }));
test('a merge nobody here is known for is finished once, and given to a worker only when it turns out to be theirs', async () => {
  await afterMerges(); found([url(1), -1, { body: 'Closes-todo: t-0006' }], [url(2, 'two'), -1]); const now = advance(); await afterMerges(); await afterMerges();
  assert.equal(head(repo), now); assert.deepEqual(ran('todo'), ['done t-0006']); assert.deepEqual(ran('sync'), [repo, other]); assert.deepEqual(settledOf(url(1)).by, []); assert.deepEqual((await list())[0].prs, []);
  made(w.id, url(1)); await afterMerges(); assert.equal(merges((await list())[0]), '#1 merged'); assert.equal(ran('sync').length, 2);
});
test('a known one found by the search needs no question of its own', async () => {
  await afterMerges(); made(w.id, url(1)); found([url(1)]); await afterMerges({ lookup: () => assert.fail('asked') }); assert.ok(settledOf(url(1)).settledAt); assert.equal(merges((await list())[0]), '#1 merged');
});
test('merges from before it was switched on are left alone, also when it was off for a while', async () => {
  found([url(1), 1]); await afterMerges(); await afterMerges(); assert.deepEqual([...ledger.prs().keys()], []);
  const c = { syncBox: path.join(dir, 'sync') }; configure(c); await afterMerges(); const asked = searches().length; found([url(1), 0]); await afterMerges({ act: true, all: true }); assert.equal(searches().length, asked, 'not asked while it is off');
  await new Promise(ok => setTimeout(ok, 5)); configure({ ...c, merged: true }); await afterMerges(); await afterMerges(); assert.deepEqual([...ledger.prs().keys()], []); assert.deepEqual(ran('sync'), []);
});
test('merges while the office was closed are found, and a failed look is made up for', async () => {
  mark(20, 10); found([url(1), 30], [url(2), 9]); const good = fs.readFileSync(path.join(dir, 'merges.json')); fs.writeFileSync(path.join(dir, 'merges.json'), '{'); assert.match((await afterMerges()).join(), /GitHub could not be asked/);
  fs.writeFileSync(path.join(dir, 'merges.json'), good); await afterMerges(); assert.deepEqual([...ledger.prs().keys()], [url(2)]); await afterMerges();
  const days = searches().map(t => Math.round((Date.now() - t) / 86_400_000)); assert.deepEqual(days, [11, 11, 1]);
});
test('without the setting a merge is noticed but nothing is run, until office merged asks for it', async () => {
  configure({ syncBox: script('sync', 'echo fine'), todo: script('todo', '') }); made(w.id, url(1)); view(url(1), 'MERGED', { body: 'Closes-todo: t-0001' }); const was = head(repo); advance(); await afterMerges();
  assert.equal(merges((await list())[0]), '#1 merged'); assert.equal(head(repo), was); assert.deepEqual([ran('sync'), ran('todo')], [[], []]);
  const office = (...a) => execFileSync(process.execPath, [path.join(HERE, '../bin/office.js'), 'merged', ...a], { encoding: 'utf8' });
  assert.match(office('--auto'), /Nothing new/); assert.deepEqual(ran('sync'), []); assert.match(office(), /one #1: closed t-0001; main checkout updated; fine/); assert.notEqual(head(repo), was);
});
test('a pull request still counts after its worker was fired', async () => {
  made(w.id, url(1)); view(url(1), 'OPEN'); await fire(w.id); assert.deepEqual(await list(), []); view(url(1), 'MERGED'); await afterMerges(); assert.ok(settledOf(url(1)).settledAt); assert.deepEqual(ran('sync'), [repo]);
});
test('a closed one is not merged, and can be opened again', async () => {
  made(w.id, url(1)); view(url(1), 'CLOSED'); await afterMerges(); assert.equal(merges((await list())[0]), null); assert.deepEqual(prLines((await list())[0]), ['one #1: closed']);
  view(url(1), 'OPEN'); await afterMerges(); assert.deepEqual(prLines((await list())[0]), ['one #1: open']); view(url(1), 'MERGED'); await afterMerges(); assert.ok(settledOf(url(1)).settledAt);
});
test('GitHub out of reach changes nothing', async () => { made(w.id, url(1)); assert.match((await afterMerges()).join(), /one #1: GitHub could not be asked/); assert.ok(!settledOf(url(1)).mergedAt); assert.deepEqual(unfinished(), []); });

test('the main checkout is left alone on another branch, with changes, or with commits of its own', async () => {
  const cases = [[() => git(repo, 'switch', '-qc', 'mine'), /on mine/, () => git(repo, 'switch', '-q', 'main')], [() => fs.writeFileSync(path.join(repo, '.gitignore'), 'x'), /uncommitted changes/, () => git(repo, 'checkout', '-q', '.')], [() => git(repo, 'commit', '-q', '--allow-empty', '-m', 'mine'), /not pushed/, () => {}]]; let n = 0;
  for (const [make, want, undo] of cases) { make(); const was = head(repo), u = url(++n); made(w.id, ...Array.from({ length: n }, (_, i) => url(i + 1))); view(u, 'MERGED'); advance(); await afterMerges(); assert.match(settledOf(u).notes.join(), want); assert.equal(head(repo), was); undo(); }
  assert.equal(ran('sync').length, 3, 'other computers do not depend on this checkout');
});
test('an untracked file is no reason to hold back, and is never overwritten', async () => {
  fs.writeFileSync(path.join(repo, 'note.md'), 'mine'); made(w.id, url(1)); view(url(1), 'MERGED'); const now = advance(); await afterMerges(); assert.equal(head(repo), now);
  git(repo, 'reset', '-q', '--hard', 'HEAD~1'); fs.writeFileSync(path.join(repo, 'new.txt'), 'mine'); made(w.id, url(2)); view(url(2), 'MERGED'); await afterMerges(); assert.match(unfinished()[0].lines[0], /main checkout was not updated/); assert.equal(fs.readFileSync(path.join(repo, 'new.txt'), 'utf8'), 'mine');
});
test('a submodule follows, unless someone worked in it', async () => {
  const them = path.join(dir, 'them/one'), lib = path.join(dir, 'them/two'); git(them, 'submodule', '--quiet', 'add', path.join(dir, 'hub/me/two.git'), 'lib'); git(them, 'commit', '-qm', 'lib'); git(them, 'push', '-q', 'origin', 'main'); git(repo, 'pull', '-q', 'origin', 'main'); git(repo, 'submodule', '--quiet', 'update', '--init');
  const bump = () => { const to = advance('two'); git(path.join(them, 'lib'), 'pull', '-q', 'origin', 'main'); git(them, 'commit', '-qam', 'bump'); git(them, 'push', '-q', 'origin', 'main'); return to; }; assert.ok(lib);
  const first = bump(); made(w.id, url(1)); view(url(1), 'MERGED'); await afterMerges(); assert.equal(head(path.join(repo, 'lib')), first); assert.equal(git(repo, 'status', '--porcelain'), '');
  git(path.join(repo, 'lib'), 'commit', '-q', '--allow-empty', '-m', 'mine'); const mine = head(path.join(repo, 'lib')); bump(); made(w.id, url(2)); view(url(2), 'MERGED'); await afterMerges(); assert.equal(head(path.join(repo, 'lib')), mine);
});
test('work merged into another branch is not deployed', async () => { made(w.id, url(1)); view(url(1), 'MERGED', { baseRefName: 'project' }); const was = head(repo); advance(); await afterMerges(); assert.equal(head(repo), was); assert.deepEqual(ran('sync'), []); assert.deepEqual(settledOf(url(1)).notes, ['merged into project, not main']); });
test('a repo that is not on this computer is left alone', async () => { made(w.id, url(1, 'three')); view(url(1, 'three'), 'MERGED'); await afterMerges(); assert.deepEqual(ran('sync'), []); assert.match(settledOf(url(1, 'three')).notes.join(), /no checkout/); });

test('STOP lines are kept until a retry works, and the repo is not tried again at once', async () => {
  const sync = ok => script('sync', ok ? 'echo "RESULT: fine"' : 'echo "[server] STOP: a run is active"; echo "STOP: one not synced"; exit 1'); sync(false); made(w.id, url(1)); view(url(1), 'MERGED', { body: 'Closes-todo: t-0001' }); await afterMerges();
  const stuck = [{ repo: 'me/one', prs: [1], lines: ['[server] STOP: a run is active', 'STOP: one not synced'] }]; assert.deepEqual(unfinished(), stuck); await afterMerges(); assert.equal(ran('sync').length, 1);
  await afterMerges({ act: true, repo: 'me/two' }); assert.equal(ran('sync').length, 1); sync(true); await afterMerges({ act: true, repo: 'me/one' }); assert.equal(ran('sync').length, 2); assert.deepEqual(unfinished(), []); assert.deepEqual(ran('todo'), ['done t-0001'], 'closed once only');
});
test('it is tried again by itself after an hour', async () => {
  script('sync', 'echo broken >&2; exit 1'); made(w.id, url(1)); view(url(1), 'MERGED'); await afterMerges(); assert.deepEqual(unfinished()[0].lines, ['broken'], 'a failure without a STOP line shows too');
  const f = path.join(dir, 'state/ledger.jsonl'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').split('\n').map(l => (l.includes('"stuck"') ? l.replace(/"at":"[^"]+"/, `"at":"${new Date(Date.now() - 3_700_000).toISOString()}"`) : l)).join('\n')); await afterMerges(); assert.equal(ran('sync').length, 2);
});
test('what is stuck can be dismissed', async () => { script('sync', 'exit 1'); made(w.id, url(1)); view(url(1), 'MERGED'); await afterMerges(); dismiss('me/one'); assert.deepEqual(unfinished(), []); await afterMerges({ act: true, all: true }); assert.equal(ran('sync').length, 1); });

test('only lines of their own name todos to close', () => {
  assert.deepEqual(todosIn('Fixes it.\r\n\r\nCloses-todo: t-0279\r\ncloses-todo: T-0280, t-0281\n'), ['t-0279', 't-0280', 't-0281']); assert.deepEqual(todosIn('Add `Closes-todo: t-0279` to close it. t-0001\nCloses-todo: t-1; rm -rf /\nCloses-todo: none'), []); assert.deepEqual(todosIn(null), []);
});
test('todos named in a merged pull request are closed, and one that fails is shown', async () => {
  made(w.id, url(1)); view(url(1), 'OPEN', { body: 'Closes-todo: t-0001\nCloses-todo: t-0002' }); await afterMerges(); assert.deepEqual(ran('todo'), []);
  script('todo', 'case "$2" in t-0002) echo "no todo t-0002" >&2; exit 1;; esac'); view(url(1), 'MERGED', { body: 'Closes-todo: t-0001\nCloses-todo: t-0002' }); await afterMerges(); assert.deepEqual(ran('todo'), ['done t-0001', 'done t-0002']); assert.deepEqual(unfinished()[0].lines, ['t-0002 was not closed: no todo t-0002']);
});
test('two offices do not do it at the same time, and a lock left by a crash does not count', async () => {
  made(w.id, url(1)); view(url(1), 'MERGED'); const lock = path.join(dir, 'state/merging.lock'); fs.writeFileSync(lock, String(process.pid)); assert.equal(await afterMerges(), null); assert.deepEqual(ran('sync'), []); fs.writeFileSync(lock, '999999999'); await afterMerges(); assert.equal(ran('sync').length, 1); assert.ok(!fs.existsSync(lock));
});

// The worker sits in a tree whose pull request was merged. Its process is a real one, so the locks and folders are real too.
async function seated(change = {}, job = {}) {
  const t = path.join(repo, '.claude/worktrees/done'); git(repo, 'worktree', 'add', '-q', '-b', 'done', t); git(t, 'commit', '-q', '--allow-empty', '-m', 'work'); fs.writeFileSync(path.join(dir, 'prs.json'), JSON.stringify({ done: [{ number: 1, state: 'MERGED', headRefOid: head(t) }] }));
  const p = spawn('sleep', ['60'], { cwd: t }); await new Promise(ok => p.once('spawn', ok)); const f = path.join(dir, 'agents', `${w.id}.json`); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f)), cwd: t, pid: p.pid, ...change }));
  fs.writeFileSync(path.join(dir, 'claude/jobs', w.id, 'state.json'), JSON.stringify(job)); git(repo, 'worktree', 'lock', t, '--reason', `claude session done (pid ${p.pid} start 1)`); return { t, p };
}
const asked = () => fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n').map(l => JSON.parse(l).args[0]);
test('a finished worker stays at its desk when its merged tree goes', async () => {
  const { t } = await seated(), { desk } = (await list())[0]; assert.equal((await survey())[0].why, null); assert.ok(fs.existsSync(t)); const [r] = await sweep(); assert.ok(r.gone, r.why); assert.ok(!fs.existsSync(t));
  const calls = asked(); assert.ok(calls.lastIndexOf('stop') < calls.lastIndexOf('respawn')); assert.ok(!calls.includes('rm')); assert.equal((await list())[0].desk, desk); assert.ok(ledger.canJoin(w.id));
});
test('so does one that finished while it says someone else is still working', async () => {
  const { t } = await seated({ state: 'working' }, { tempo: 'idle', detail: 'mabel is on the rest', resumeSessionId: `${w.id}-0000-4000-8000-000000000000` }); assert.equal((await list())[0].status, 'done'); const [r] = await sweep(); assert.ok(r.gone, r.why); assert.ok(!fs.existsSync(t));
});
for (const [what, change, job, want] of [['is working', { state: 'working', status: 'busy' }, {}, /not finished/], ['waits for an answer', { state: 'blocked', status: 'waiting' }, {}, /not finished/], ['left something running', {}, { inFlight: { tasks: 1 } }, /left something running/]])
  test(`its tree stays while it ${what}`, async () => { const { t, p } = await seated(change, job); const [r] = await sweep(); assert.match(r.why, want); assert.ok(fs.existsSync(t)); assert.ok(!asked().includes('stop')); p.kill(); });
test('its tree stays while someone has its terminal open', async () => { const { p } = await seated(), viewer = spawn('sh', ['-c', 'read x', 'claude', 'attach', w.id]); await new Promise(ok => viewer.once('spawn', ok)); const [r] = await sweep(); assert.match(r.why, /open in a terminal/); viewer.kill(); p.kill(); });
test('if its tree cannot go after all, the worker is started again in it', async () => {
  const { t } = await seated(); let n = 0; const lookup = async () => { if (!n++) setImmediate(() => fs.writeFileSync(path.join(t, 'late.txt'), 'x')); return JSON.parse(fs.readFileSync(path.join(dir, 'prs.json'))).done; };
  const [r] = await sweep({ lookup }); assert.match(r.why, /uncommitted/); assert.ok(fs.existsSync(t)); assert.equal(asked().at(-1), 'respawn');
});
test('nobody can join a worker while it is moved', async () => { ledger.record('moving', w.id); assert.ok(!ledger.canJoin(w.id)); ledger.record('moved', w.id); assert.ok(ledger.canJoin(w.id)); });
