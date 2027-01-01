import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start, until } from './office.js';
let o, id; before(async () => { o = await start({ prompts: [''] }); [id] = o.ids; }); after(() => o.stop());
const who = () => o.page.evaluate(i => [...document.querySelector(`nav [data-id="${i}"] .who`).children].map(n => n.textContent).join(' | '), id);
const shown = (read, want) => until(async () => (await read()) === want, want).catch(async e => { throw new Error(`${e.message}, but it shows ${await read()}`); });
const bar = () => o.page.locator('#bar > div').first().evaluate(d => [...d.children].map(n => n.textContent).join(' | '));
const sign = () => o.eval(() => office.room.debug.seated[0]?.sign.join(' / '));
const type = async text => { await o.page.keyboard.type(text); await o.key('Enter'); };

test('without a title the short name stands in', async () => { await o.atDesk(0); await shown(who, 'Boris'); await shown(bar, 'Boris | demo · no tree of its own'); await shown(sign, '! Boris'); await o.shot('title-none'); });
test('the first typed task gives it a title, with the short name beside it', async () => {
  await o.key('Enter'); await o.sees(/❯/); await type('iOS builds'); await shown(who, 'About iOS builds | boris'); await shown(bar, 'About iOS builds | boris · demo · no tree of its own'); await shown(sign, '⋯ About iOS builds / boris');
});
test('the title stays when the task changes, also over a reload', async () => {
  await type('write docs'); await until(async () => /write docs/.test(await o.page.locator('nav small').first().textContent())); await o.page.reload(); await until(() => o.cur()); await shown(who, 'About iOS builds | boris');
});
test('a long title is cut in the list and wraps on the sign, and the short name stays visible', async () => {
  const w = await o.core.hire({ prompt: 'the strange flickering of monitors in the three dimensional office whenever a new worker is hired', parent: `${id}-0000` });
  await until(() => o.page.locator(`nav [data-id="${w.id}"] em`).count()); await o.page.keyboard.press('Control+Shift+ArrowUp'); await o.page.click(`nav [data-id="${w.id}"]`); await o.atDesk(1); await o.shot('title-long');
  const fit = await o.page.evaluate(i => { const nav = document.querySelector('nav').getBoundingClientRect(), em = document.querySelector(`nav [data-id="${i}"] em`).getBoundingClientRect(), top = document.querySelector('#bar').getBoundingClientRect(), fire = document.querySelector('#fire').getBoundingClientRect(); const b = document.querySelector('#bar b'), small = document.querySelector('#bar small').getBoundingClientRect(); return b.scrollWidth > b.clientWidth && small.right <= document.querySelector('#toggle').getBoundingClientRect().left && em.width > 10 && em.right <= nav.right && fire.right <= top.right && document.documentElement.scrollWidth <= innerWidth; }, w.id); assert.ok(fit);
  const lines = await o.eval(() => office.room.debug.seated[1].sign); assert.equal(lines.length, 3); assert.match(lines[0], /^⋯ About the/); assert.match(lines[1], /…$/); assert.equal(lines[2], 'mabel · hired by boris');
  await o.key('o'); await until(() => o.eval(() => office.room.overview && !office.room.moving)); await o.page.waitForTimeout(300); await o.shot('title-overview');
});
test('no page errors', () => assert.deepEqual(o.errors, []));
