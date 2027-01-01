import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { start, until } from './office.js';
let o; before(async () => { o = await start({ prompts: ['finish one', 'work two', 'finish unsaved three', 'finish four'] }); }); after(() => o.stop());
const names = async () => (await o.debug()).seated.map(s => s.name);

test('a finished worker is fired at once and drops', async () => {
  await o.atDesk(0); await o.key('f'); await until(async () => (await o.debug()).bits > 0, 'the pieces'); await o.shot('fired');
  assert.ok(!fs.existsSync(`${o.dir}/agents/${o.ids[0]}.json`)); assert.ok(!(await names()).includes('boris')); assert.equal(await o.eval(() => office.room.standing), 0);
});
test('Tab carries on from the empty desk', async () => { await o.key('Tab'); await o.atDesk(2); });
test('unsaved work keeps the tree and says so', async () => {
  await o.key('f'); await o.page.locator('#error', { hasText: 'unsaved work' }).waitFor(); await o.page.locator('nav h2', { hasText: 'Fired, tree kept' }).waitFor(); assert.ok(!(await names()).includes('otto'));
});
test('a busy worker needs a yes', async () => {
  await o.key('Tab'); await o.atDesk(3); await o.key('Tab'); await o.atDesk(1); await o.key('f'); await o.page.locator('#ask[open]').waitFor(); await o.key('Escape');
  await o.page.waitForTimeout(300); assert.equal(o.agent(o.ids[1]).state, 'working');
  await o.key('f'); await o.page.click('#ask .danger'); await until(async () => !(await names()).includes('mabel'), 'mabel to go');
});
test('firing with its terminal open does not start it again', async () => {
  const w = await o.core.hire({ prompt: 'finish open' }); await until(() => o.page.locator(`nav [data-id="${w.id}"]`).count()); await o.page.click(`nav [data-id="${w.id}"]`); await until(async () => (await o.cur()) === w.id && !(await o.eval(() => office.room.moving))); await o.key('Enter'); await o.sees(/finish open/);
  o.setState({ slowStop: true }); await o.page.click('#fire'); await until(async () => !(await o.core.list()).some(x => x.id === w.id), 'it to go'); o.setState({}); assert.ok(!fs.existsSync(`${o.dir}/woken`));
});
test('a fired desk is used by the next hire', async () => { await o.core.hire({ prompt: 'finish' }); await until(async () => (await o.debug()).seated.some(s => s.desk === 0), 'desk 0 to fill'); });
test('no page errors', () => assert.deepEqual(o.errors, []));
