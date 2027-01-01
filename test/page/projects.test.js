import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { start, until } from './office.js';
let o; before(async () => { o = await start(); }); after(() => o.stop());
const pick = () => o.page.locator('#hire select[name=project]'), names = async () => (await pick().locator('option').allInnerTexts()).map(t => t.trim()), repo = (name, root = 'projects') => fs.mkdirSync(path.join(o.dir, root, name, '.git'), { recursive: true });

test('a new repo shows in the form without a restart, and the choice stays', async () => {
  assert.deepEqual(await names(), ['demo']); repo('mine'); await until(async () => (await names()).includes('mine'), 'the new repo'); await pick().selectOption({ label: 'mine' });
  repo('another'); await until(async () => (await names()).length === 3, 'the second one'); assert.equal(await pick().inputValue(), path.join(o.dir, 'projects/mine'));
});
test('so does another projects folder in the settings, and a mistake there changes nothing', async () => {
  const at = path.join(o.dir, 'config/agent-office/config.json'); repo('elsewhere', 'more'); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, JSON.stringify({ projectsDir: path.join(o.dir, 'more') }));
  await until(async () => (await names()).join() === 'demo,elsewhere', 'the other folder'); fs.writeFileSync(at, '{ "projectsDir": '); await new Promise(r => setTimeout(r, 7000)); assert.deepEqual(await names(), ['demo', 'elsewhere']);
  const w = await o.core.hire({ project: o.project, prompt: 'work' }).catch(e => e); await until(async () => (await o.cur()) === w.id, 'a worker hired meanwhile');
});
test('no page errors', () => assert.deepEqual(o.errors, []));
