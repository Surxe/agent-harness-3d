import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start, until } from './office.js';
import { monitorReads } from './pixels.js';
let o; before(async () => { o = await start({ prompts: ['work one', 'finish two', 'ask three', 'work four', 'work five'] }); }); after(() => o.stop());

test('every worker gets a desk, and the room fits them', async () => {
  const d = await o.debug(); assert.deepEqual(d.seated.map(s => s.desk), [0, 1, 2, 3, 4]); assert.equal(d.desks, 6);
});
test('Tab walks one row, then back along the other', async () => {
  await o.atDesk(0); for (const n of [2, 4, 3, 1, 0]) { await o.key('Tab'); await o.atDesk(n); } await o.key('Shift+Tab'); await o.atDesk(1);
});
test('the camera ends up reading the chosen monitor', async () => {
  const { pose } = await o.debug(); assert.ok(Math.abs(pose.x + 0.42) < 0.01 && Math.abs(pose.z - 2.65) < 0.01 && Math.abs(Math.cos(pose.yaw) + 1) < 0.01, JSON.stringify(pose));
});
test('N goes to the worker who needs you, then to unread finished ones', async () => {
  await o.key('Tab'); await o.atDesk(0); await o.key('n'); await o.atDesk(2); await o.shot('room-needs');
});
test('the side list goes to a worker', async () => { await o.page.click(`nav [data-id="${o.ids[3]}"]`); await o.atDesk(3); });
test('O shows the whole room, and clicking a desk goes there', async () => {
  await o.key('o'); await until(() => o.eval(() => office.room.overview && !office.room.moving)); await o.page.waitForTimeout(300); await o.shot('room-overview');
  const box = await o.page.locator('#room canvas').boundingBox(); await o.page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.19); await o.atDesk(2);
});
test('monitors show each real screen', async () => {
  await until(async () => (await o.debug()).screens.length === 5, 'all five screens', 20_000);
  for (const id of o.ids) { await o.page.click(`nav [data-id="${id}"]`); await monitorReads(o.page); }
});
test('the room grows for a new worker, and one hired by another says so', async () => {
  const w = []; for (let i = 0; i < 3; i++) w.push(await o.core.hire({ prompt: 'work more', parent: `${o.ids[0]}-0000` }));
  await until(async () => (await o.debug()).desks === 8, '8 desks'); await until(async () => { const d = await o.debug(); return d.wall === d.wallTo; }, 'the wall to move');
  await until(async () => (await o.page.locator('nav small', { hasText: 'Hired by boris' }).count()) === 3, 'all three in the list'); // Eight desks are there from the second one on.
  for (const x of w) await o.core.fire(x.id); await until(async () => (await o.debug()).desks === 6, 'the room to shrink');
});
test('a refresh keeps you at the same desk', async () => {
  await o.page.click(`nav [data-id="${o.ids[4]}"]`); await o.atDesk(4); await o.page.reload(); await until(() => o.cur()); await o.atDesk(4);
});
test('no page errors', () => assert.deepEqual(o.errors, []));
