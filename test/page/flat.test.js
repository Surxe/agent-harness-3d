import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start, until } from './office.js';
let o; before(async () => { o = await start({ prompts: ['work one', 'finish two'], query: '/?flat' }); }); after(() => o.stop());

test('without 3D the terminal fills the page and still works', async () => {
  assert.equal(await o.eval(() => office.room), null); await o.sees(/work one/); await o.page.keyboard.type('hello'); await o.sees(/❯ hello/);
  await o.key('Control+Shift+ArrowRight'); await o.sees(/finish two/); await o.shot('flat');
});
test('firing goes to the next worker', async () => { await o.page.click('#fire'); await until(async () => (await o.cur()) === o.ids[0], 'the other worker'); await o.sees(/work one/); });
test('no page errors', () => assert.deepEqual(o.errors, []));
