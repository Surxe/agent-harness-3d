import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start, until } from './office.js';
let o, port, serve; before(async () => { o = await start({ prompts: ['work one'] }); port = Number(new URL(o.server.link).port); ({ serve } = await import('../../src/server/index.js')); }); after(() => o.stop());
const button = () => o.page.locator('#close-office'), notice = () => o.page.locator('#notice');
const answers = () => fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false);

test('it asks first, and Cancel leaves the office open', async () => {
  await button().click(); const d = o.page.locator('#ask'); assert.match(await d.textContent(), /workers keep going/); assert.equal(await d.locator('.danger').textContent(), 'Close office'); await o.shot('close-ask');
  await d.locator('button[value=no]').click(); await o.page.waitForTimeout(300); assert.ok(await answers()); assert.ok(await notice().isHidden());
});
test('it closes, says so, and the worker keeps going', async () => {
  await button().click(); await o.page.click('#ask .danger'); await until(async () => !(await answers()), 'the office to stop');
  await o.page.waitForTimeout(1000); assert.match(await notice().textContent(), /office is closed/); assert.ok(await button().isDisabled()); assert.equal(await o.page.textContent('#error'), ''); await o.shot('closed');
  assert.equal(o.agent(o.ids[0]).state, 'working');
});
test('the page comes back when the office is opened again', async () => {
  o.server = await serve({ port, log: () => {} }); await notice().waitFor({ state: 'hidden' }); assert.ok(await button().isEnabled()); assert.equal(await o.cur(), o.ids[0]);
});
test('no page errors', () => assert.deepEqual(o.errors, []));
