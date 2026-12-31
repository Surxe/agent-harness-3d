import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start, until } from './office.js';
let o; before(async () => { o = await start({ prompts: ['work one'] }); }); after(() => o.stop());

test('a second "Fire anyway?" is not answered by the first one', async () => {
  await o.atDesk(0);
  // Ask again the moment the dialog closes, before the browser reports that it closed. A real key can
  // arrive then too, because input goes ahead of other events on a busy page.
  await o.key('f'); await o.page.locator('#ask[open]').waitFor();
  await o.eval(() => { const d = document.querySelector('#ask'); new MutationObserver((_, me) => { if (d.open) return; me.disconnect(); document.activeElement.blur(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true })); }).observe(d, { attributes: true }); });
  await o.key('Escape'); await o.page.locator('#ask[open]').waitFor();
  await o.page.waitForTimeout(300); assert.equal(o.agent(o.ids[0]).state, 'working');
  await o.page.click('#ask .danger'); await until(async () => (await o.debug()).seated.length === 0, 'boris to go', 5000);
});
