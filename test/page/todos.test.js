import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { start, until } from './office.js';
let o; const TODO = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fake-todo.js');
const TODOS = [{ id: 't-0001', text: 'the login page is slow', title: 'Speed up the login page', type: 'task', tags: ['web'] }, { id: 't-0002', text: 'Draw a map of the office <b>soon</b>', type: 'idea', tags: ['room', 'art'] }, { id: 't-0003', text: 'Old thing', status: 'done' }, ...Array.from({ length: 40 }, (_, i) => ({ id: `t-${1000 + i}`, text: `Filler number ${i}, with a description long enough that it has to wrap onto a second line in the list of todos`, type: 'task' }))];
const write = all => fs.writeFileSync(path.join(o.dir, 'todos.json'), JSON.stringify(all)), configure = c => { const at = path.join(o.dir, 'config/agent-office'); fs.mkdirSync(at, { recursive: true }); fs.writeFileSync(path.join(at, 'config.json'), JSON.stringify(c)); };
before(async () => { o = await start({ prompts: ['work one'] }); write(TODOS); fs.mkdirSync(path.join(o.dir, 'projects/other/.git'), { recursive: true }); }); after(() => o.stop());
const box = () => o.page.locator('#todos'), rows = () => box().locator('label').allInnerTexts(), loaded = n => until(async () => (await rows()).length === n, `${n} todos`), go = () => box().locator('.go');
const hired = () => fs.readFileSync(path.join(o.dir, 'calls'), 'utf8').trim().split('\n').map(l => JSON.parse(l).args).filter(a => a[0] === '--bg');
const closed = () => until(async () => !(await box().isVisible()), 'the picker to close');

test('without the setting it says what to add', async () => { await o.atDesk(0); await o.key('t'); await until(async () => /add "todo": .*config\.json/.test(await box().innerText()), 'the hint'); assert.ok(await go().isDisabled()); await o.key('Escape'); await closed(); assert.equal(hired().length, 1); });
test('T lists the open ones, newest first', async () => {
  configure({ todo: TODO }); await o.key('t'); await loaded(42); const all = await rows(); assert.match(all.at(-1), /t-0001\s+Speed up the login page\s+task · web/); assert.match(all.at(-2), /<b>soon<\/b>/); assert.ok(!all.some(r => /Old thing/.test(r)));
  assert.equal(await o.eval(() => document.activeElement.name), 'find'); assert.ok(await go().isDisabled());
});
test('typing finds one, and ticked ones stay in sight', async () => {
  await o.page.keyboard.type('LOGIN web'); await loaded(1); await box().locator('label').click(); await o.page.fill('#todos [name=find]', 'map art'); await loaded(2); await box().locator('label', { hasText: 'map' }).click();
  assert.equal(await go().textContent(), 'Hire for 2 todos'); await o.shot('todos-picked'); await o.page.fill('#todos [name=find]', 'nothing like it'); await loaded(2); await o.page.fill('#todos [name=find]', ''); await loaded(42); await o.shot('todos-all');
});
test('Enter in the search box does not hire', async () => { await o.page.focus('#todos [name=find]'); await o.key('Enter'); await o.page.waitForTimeout(200); assert.ok(await box().isVisible()); assert.equal(hired().length, 1); });
test('hiring gives one worker both, with what was added', async () => {
  await o.page.fill('#todos [name=extra]', 'Draft it first'); await go().click(); await until(() => o.eval(() => office.workers.length === 2), 'the worker'); await closed(); const prompt = hired()[1].at(-1);
  assert.match(prompt, /^Draft it first\n\n<todos>/); assert.match(prompt, /the login page is slow/); assert.match(prompt, /map of the office <b>soon<\/b>/); await o.atDesk(1); assert.deepEqual(await o.eval(() => office.workers[1].todos), ['t-0002', 't-0001'].sort());
});
test('the list shows who started from one, and Cancel hires nobody', async () => {
  await o.page.click('#from-todos'); await loaded(42); assert.match((await rows()).at(-1), /mabel started from this/); assert.ok(!/started/.test((await rows())[0])); assert.equal(await box().locator('input:checked').count(), 0); assert.equal(await box().locator('textarea').inputValue(), '');
  await box().locator('label').first().click(); await box().getByText('Cancel').click(); await closed(); await o.page.waitForTimeout(200); assert.equal(hired().length, 2); await o.key('Tab'); await o.atDesk(0);
});
test('a todo closed in the meantime hires nobody and says why', async () => {
  await o.key('t'); await loaded(42); await box().locator('label').last().click(); write(TODOS.map(t => ({ ...t, status: 'done' }))); await go().click();
  await until(async () => /t-0001 is not open/.test(await o.page.textContent('#error')), 'the reason'); assert.equal(hired().length, 2); assert.ok(await o.page.locator('#from-todos').isEnabled());
});
test('nothing open says so', async () => { await o.key('t'); await until(async () => /No open todos/.test(await box().innerText()), 'it to say so'); await o.key('Escape'); await closed(); });
test('a project can be chosen there, and trusting it first keeps the todos', async () => {
  write(TODOS); await o.server.close(); const { serve } = await import('../../src/server/index.js'); process.env.OFFICE_PROJECTS_DIR = path.join(o.dir, 'projects'); o.server = await serve({ port: 0, log: () => {} }); await o.page.goto(o.server.link); await until(() => o.cur()); await o.page.waitForTimeout(300);
  await o.page.click('#from-todos'); await loaded(42); await box().locator('label').last().click(); await box().locator('select').selectOption({ label: 'other' }); o.setState({ untrusted: true }); await go().click(); await o.page.locator('#bar b', { hasText: 'Trust this project' }).waitFor();
  o.setState({}); await until(() => o.eval(() => office.workers.length === 3), 'the hire'); const me = await o.eval(() => office.workers[2]); assert.deepEqual(me.todos, ['t-0001']); assert.match(me.project, /other$/); assert.equal(await o.page.locator('#hire select').inputValue(), me.project);
});
test('the list needs the token', async () => { const { origin } = new URL(o.server.link); assert.equal((await fetch(`${origin}/api/todos`)).status, 403); });
test('no page errors', () => assert.deepEqual(o.errors, []));
