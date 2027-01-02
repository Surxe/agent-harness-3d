// Starting a worker from todos, with a stand-in for the todo command.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), FAKE_TODO = path.join(HERE, 'fake-todo.js');
Object.assign(process.env, { OFFICE_CLAUDE: path.join(HERE, 'fake-claude.js'), OFFICE_GH: path.join(HERE, 'fake-gh.js') });
for (const k of ['OFFICE_PROJECT', 'OFFICE_PROJECTS_DIR', 'OFFICE_CONFIG']) delete process.env[k]; // A worker running this can inherit these.
const { openTodos, withTodos } = await import('../src/core/todos.js'), { todosIn } = await import('../src/core/after.js'), { hire, list } = await import('../src/core/workers.js'), ledger = await import('../src/core/ledger.js');

let dir;
const TODOS = [
  { id: 't-0001', text: 'the login page   is slow\nsee "notes" & $HOME', title: 'Speed up the login page', type: 'task', tags: ['web', 'two words'], repo: 'game' },
  { id: 't-0002', text: 'raw  one\nwith a C:\\new path' }, { id: 't-0003', text: 'old', status: 'done' },
];
const configure = c => { fs.mkdirSync(path.join(dir, 'config/agent-office'), { recursive: true }); fs.writeFileSync(path.join(dir, 'config/agent-office/config.json'), JSON.stringify(c)); };
const hires = () => { try { return fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n').map(l => JSON.parse(l).args).filter(a => a[0] === '--bg'); } catch { return []; } };
const ran = () => fs.readFileSync(path.join(dir, 'todo.calls'), 'utf8').trim().split('\n');
const office = (...a) => spawnSync(process.execPath, [path.join(HERE, '../bin/office.js'), ...a], { encoding: 'utf8' });
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'office-todos-')));
  Object.assign(process.env, { FAKE: dir, OFFICE_STATE_DIR: path.join(dir, 'state'), XDG_CONFIG_HOME: path.join(dir, 'config'), CLAUDE_CONFIG_DIR: path.join(dir, 'claude') });
  fs.writeFileSync(path.join(dir, 'state.json'), '{"nextId":"aaaaaaaa"}'); fs.writeFileSync(path.join(dir, 'todos.json'), JSON.stringify(TODOS)); configure({ todo: FAKE_TODO });
});

test('open todos are read from the table, newest first', async () => assert.deepEqual(await openTodos(), [
  { id: 't-0002', type: 'raw', tags: [], title: 'raw  one with a C:\\new path' }, { id: 't-0001', type: 'task', tags: ['web', 'two words'], title: 'Speed up the login page' }]));
test('no open todos is an empty list', async () => { fs.writeFileSync(path.join(dir, 'todos.json'), '[]'); assert.deepEqual(await openTodos(), []); });
test('a worker gets the full text, after what was typed', async () => {
  const w = await hire({ project: dir, prompt: '/office:hire go', todos: ['t-0001', 't-0002'] }), prompt = hires()[0].at(-1);
  assert.ok(prompt.startsWith('/office:hire go\n\n<todos>\nt-0001: Speed up the login page\nRepo: game\n') && TODOS.slice(0, 2).every(t => prompt.includes(t.text)), prompt); assert.deepEqual(todosIn(prompt), ['t-0001', 't-0002'], 'the example is in the form the office reads');
  const [me] = await list(); assert.equal(me.prompt, '/office:hire go\nt-0001: Speed up the login page\nt-0002: raw  one'); assert.deepEqual(me.todos, ['t-0001', 't-0002']); assert.equal(w.name, 'boris');
});
test('starting from a todo changes nothing about it', async () => { await hire({ project: dir, todos: ['t-0001'] }); assert.deepEqual(ran(), ['show t-0001']); assert.deepEqual((await list())[0].prs, []); });
test('without a prompt the todo is the task, and a title is not said twice', () => {
  assert.match(withTodos('', [{ id: 't-1', title: 'Fix it', text: 'Fix it', repo: null }]), /^Work on this todo\.\n\n<todos>\nt-1: Fix it\n<\/todos>/); assert.match(withTodos('', [{ id: 't-1', title: 'a', text: 'a' }, { id: 't-2', title: 'b', text: 'b' }]), /^Work on these todos\./);
});
test('a worker hired without todos gets its prompt untouched', async () => { await hire({ project: dir, prompt: 'just this' }); assert.equal(hires()[0].at(-1), 'just this'); assert.ok(!('todos' in ledger.read().get('aaaaaaaa'))); });
test('office hire takes one or more, once each, and still answers to spawn', () => {
  const r = office('hire', '--project', dir, '--todo', 't-0001', '--todo', 'T-0002,t-0001', 'be quick'); assert.match(r.stdout, /boris hired/, r.stderr); assert.match(hires()[0].at(-1), /^be quick\n/); assert.deepEqual(ledger.read().get('aaaaaaaa').todos, ['t-0001', 't-0002']);
  assert.match(office('spawn', '--project', dir, '--todo', 't-0002').stdout, /hired/); assert.match(hires()[1].at(-1), /^Work on this todo/);
});
test('a todo that is done, unknown or not an id hires nobody', async () => {
  for (const [id, why] of [['t-0003', /t-0003 is not open: it is done/], ['t-0099', /no such todo: t-0099/], ['latest', /latest is not a todo id/], ['--all', /not a todo id/]]) await assert.rejects(hire({ project: dir, todos: ['t-0001', id] }), why);
  assert.deepEqual(hires(), []); assert.equal(ledger.read().size, 0); assert.ok(!ran().some(c => /latest|--all/.test(c)));
  const r = office('hire', '--project', dir, '--todo', 't-0003'); assert.equal(r.status, 1); assert.match(r.stderr, /not open/); assert.equal((await hire({ project: dir })).name, 'boris', 'no name was used up');
});
test('without the setting it says what to add, and hiring without todos still works', async () => {
  configure({}); await assert.rejects(openTodos(), /add "todo": .*config\.json/); await assert.rejects(hire({ project: dir, todos: ['t-0001'] }), /add "todo"/); await hire({ project: dir, prompt: 'x' });
});
test('a todo command that is missing or broken is reported', async () => {
  configure({ todo: '/no/such/todo' }); await assert.rejects(openTodos(), /ENOENT/); configure({ todo: '/bin/echo' }); await assert.rejects(hire({ project: dir, todos: ['t-0001'] }), /did not answer with JSON/);
});
