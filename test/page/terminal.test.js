import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start, until } from './office.js';
let o; before(async () => { o = await start({ prompts: ['work one', 'finish two', 'ask three'] }); }); after(() => o.stop());

test('Enter opens the terminal, and keys go to Claude', async () => {
  await o.atDesk(0); await o.key('Enter'); await o.sees(/❯/); await o.page.keyboard.type('no hire form'); await o.sees(/❯ no hire form/); assert.match(await o.page.textContent('#bar small'), /no tree of its own/); await o.shot('terminal');
  await o.key('Shift+Tab'); await o.sees(/accept edits/); assert.equal(await o.eval(() => office.room.standing), 0);
  await o.key('Shift+Enter'); await o.page.keyboard.type('more'); await o.sees(/no hire form\s*\n\s*more/); await o.key('Control+u');
});
test('Escape interrupts Claude and does not close the terminal', async () => { await o.key('Escape'); await o.sees(/Interrupted/); });
test('swapping keeps the terminal open', async () => {
  await o.key('Control+Shift+ArrowRight'); await o.atDesk(2); await o.sees(/Do you want to proceed/); await o.key('Enter'); await until(() => o.agent(o.ids[2]).state === 'done');
  await o.key('Control+Shift+ArrowLeft'); await o.atDesk(0); await o.sees(/work one/);
});
test('leaving Claude by any route comes back to the worker', async () => {
  for (const leave of [['ArrowLeft'], ['Control+z']]) { await o.page.waitForTimeout(300); await o.key(...leave); await until(async () => /work one[\s\S]*❯/.test(await o.screen()) && !/New sessions/.test(await o.screen())); }
});
test('also when Claude\'s list is longer than the terminal, so its header is out of sight', async () => {
  o.setState({ longList: true }); const n = await o.eval(() => office.panes.get(office.cur).rejoined); await o.page.waitForTimeout(300); await o.key('ArrowLeft');
  await until(() => o.page.evaluate(m => office.panes.get(office.cur).rejoined > m, n), 'the page to notice'); await o.sees(/work one[\s\S]*❯/); o.setState({});
});
test('Ctrl+Shift+Up closes it, and room keys work again', async () => {
  await o.key('Control+Shift+ArrowUp'); await until(() => o.eval(() => !office.typing)); await o.key('Tab'); await o.atDesk(2); assert.equal(await o.screen(), '');
});
test('hiring walks to the new desk and opens the terminal, ready for its task', async () => {
  await o.key('h', 'Enter'); await o.atDesk(3); assert.equal((await o.core.list()).length, 4); await o.sees(/❯/); await o.page.keyboard.type('first task'); await o.sees(/❯ first task/); await o.key('Control+Shift+ArrowUp');
});
test('the keys stay folded away until asked for, and leave the keyboard alone', async () => {
  const keys = o.page.getByText('next desk'), mark = o.page.locator('#help summary'); assert.equal(await keys.isVisible(), false); await o.shot('folded');
  await o.key('?'); assert.equal(await keys.isVisible(), true); await o.shot('unfolded'); await o.key('?'); assert.equal(await keys.isVisible(), false);
  await mark.click(); assert.equal(await keys.isVisible(), true); await o.key('Shift+Tab'); await o.atDesk(2);
  await o.key('Enter'); await o.sees(/❯/); await mark.click(); assert.equal(await keys.isVisible(), false); await o.page.keyboard.type('still here'); await o.sees(/still here/); await o.key('Control+Shift+ArrowUp');
});
test('an untrusted project asks in the page', async () => {
  o.setState({ untrusted: true }); await o.key('h', 'Enter'); await o.page.getByText('Answer Claude below').waitFor();
  o.setState({}); await until(async () => (await o.core.list()).length === 5, 'the hire to go through');
});
test('no page errors', () => assert.deepEqual(o.errors, []));
