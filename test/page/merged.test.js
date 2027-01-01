import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { start, until } from './office.js';
let o, id, after_; const url = n => `https://github.com/me/game/pull/${n}`, views = {};
const view = (n, state) => { views[url(n)] = { state, baseRefName: 'main', body: 'Closes-todo: t-0007' }; fs.writeFileSync(path.join(o.dir, 'views.json'), JSON.stringify(views)); };
// A todo command that fails until there is a file named "ok".
const configure = () => { const todo = path.join(o.dir, 'todo'); fs.writeFileSync(todo, `#!/bin/sh\nsleep 0.3; [ -f ${o.dir}/ok ] || { echo "no todo store" >&2; exit 1; }\n`, { mode: 0o755 }); fs.mkdirSync(path.join(o.dir, 'config/agent-office'), { recursive: true }); fs.writeFileSync(path.join(o.dir, 'config/agent-office/config.json'), JSON.stringify({ todo })); };
before(async () => { o = await start({ prompts: ['finish the login', 'write docs'] }); [id] = o.ids; after_ = await import('../../src/core/after.js'); configure(); fs.writeFileSync(path.join(o.dir, 'claude/jobs', id, 'state.json'), JSON.stringify({ name: 'Login page', nameSource: 'auto', children: [1, 2].map(n => ({ kind: 'pr', href: url(n) })) })); });
after(() => o.stop());
const marks = () => o.page.locator('nav .merged').allTextContents(), box = () => o.page.locator('#unfinished').innerText(), sign = () => o.eval(() => office.room.debug.seated[0].sign.at(-1));

test('nothing is marked while nothing is merged', async () => { view(1, 'OPEN'); view(2, 'OPEN'); await after_.afterMerges(); await o.page.waitForTimeout(1800); assert.deepEqual(await marks(), []); assert.equal(await sign(), 'boris'); assert.equal(await box(), ''); });
test('a merge marks the worker in the list and on its sign, and it stays at its desk', async () => {
  view(1, 'MERGED'); await after_.afterMerges(); await until(async () => (await marks())[0] === '✓ 1 of 2 pull requests merged', 'the first mark'); await until(async () => (await sign()) === 'boris · ✓ 1 of 2 merged', 'the sign');
  view(2, 'MERGED'); await after_.afterMerges(); await until(async () => (await marks())[0] === '✓ all 2 pull requests merged', 'both'); assert.equal((await marks()).length, 1); assert.equal((await o.eval(() => office.workers[0])).status, 'done');
  assert.match(await o.page.locator(`nav [data-id="${id}"]`).getAttribute('title'), /game #1: merged\ngame #2: merged/); await o.shot('merged-mark');
});
test('what could not be finished is shown, and can be tried again', async () => {
  await after_.afterMerges({ act: true }); await until(async () => /game, after merging #1, #2:/.test(await box()), 'the problem'); assert.match(await box(), /t-0007 was not closed: no todo store/); await o.shot('merged-stuck');
  const retry = o.page.locator('#unfinished button').first(); await retry.click(); await until(async () => (await retry.textContent()) === 'Working on it…' && (await retry.isDisabled()), 'the button to say so');
  await until(async () => (await retry.textContent()) === 'Try again', 'the failure'); fs.writeFileSync(path.join(o.dir, 'ok'), ''); await retry.click(); await until(async () => (await box()) === '', 'the problem to go');
});
test('or dismissed, and it stays away over a reload', async () => {
  fs.rmSync(path.join(o.dir, 'ok')); view(3, 'MERGED'); fs.writeFileSync(path.join(o.dir, 'claude/jobs', id, 'state.json'), JSON.stringify({ children: [{ kind: 'pr', href: url(3) }] })); await after_.afterMerges({ act: true }); await until(async () => /after merging #3:/.test(await box()), 'the problem');
  await o.page.locator('#unfinished button').nth(1).click(); await until(async () => (await box()) === '', 'it to go'); await o.page.reload(); await until(() => o.cur()); assert.equal(await box(), ''); assert.equal((await marks())[0], '✓ all 3 pull requests merged');
});
test('no page errors', () => assert.deepEqual(o.errors, []));
