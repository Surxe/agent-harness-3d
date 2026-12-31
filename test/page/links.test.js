import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { start, until } from './office.js';
let o, site, address; const asked = [];
before(async () => {
  site = http.createServer((_, res) => res.end('pull request')).listen(0, '127.0.0.1'); await new Promise(r => site.once('listening', r)); address = `http://127.0.0.1:${site.address().port}/pull/7`;
  o = await start({ prompts: ['work one'] }); o.page.on('dialog', d => { asked.push(d.message()); d.dismiss(); });
  const link = (to, text) => `\x1b]8;;${to}\x07${text}\x1b]8;;\x07`, a = o.agent(o.ids[0]);
  a.log.push(`See ${link(address, 'PR-SEVEN')}`, `See ${link('file:///etc/hostname', 'LOCAL-FILE')}`); fs.writeFileSync(path.join(o.dir, 'agents', `${a.id}.json`), JSON.stringify(a));
  await o.atDesk(0); await o.key('Enter'); await o.sees(/PR-SEVEN[\s\S]*LOCAL-FILE/);
  await until(() => o.eval(() => document.querySelector('#terms').getAnimations().length === 0), 'the terminal to finish opening');
});
after(async () => { await o.stop(); site.closeAllConnections(); site.close(); });
const point = async text => {
  const at = await o.page.evaluate(t => { const p = office.panes.get(office.cur), rows = p.text().split('\n'), y = rows.findIndex(r => r.includes(t)), box = p.el.querySelector('.xterm-screen').getBoundingClientRect(); return { x: box.x + (rows[y].indexOf(t) + 2.5) * (box.width / p.term.cols), y: box.y + (y + 0.5) * (box.height / p.term.rows) }; }, text);
  await o.page.mouse.move(at.x - 60, at.y); await o.page.mouse.move(at.x, at.y, { steps: 3 }); return at;
};
const title = () => o.eval(() => office.panes.get(office.cur).el.title);

test('a labelled link shows its address, and Ctrl+click opens it without asking', async () => {
  const at = await point('PR-SEVEN'); await until(async () => (await title()) === address, 'the address');
  const opened = o.page.context().waitForEvent('page', { timeout: 5000 }); await o.page.keyboard.down('Control'); await o.page.mouse.click(at.x, at.y); await o.page.keyboard.up('Control');
  const tab = await opened; await tab.waitForLoadState(); assert.equal(tab.url(), address); assert.equal(await tab.evaluate(() => window.opener), null); assert.deepEqual(asked, []); await tab.close();
  await o.page.mouse.move(at.x, at.y + 200, { steps: 3 }); await until(async () => (await title()) === '', 'the address to go');
});
test('a link to a file on this computer does nothing', async () => {
  const at = await point('LOCAL-FILE'); await o.page.keyboard.down('Control'); await o.page.mouse.click(at.x, at.y); await o.page.keyboard.up('Control'); await o.page.waitForTimeout(400);
  assert.equal(o.page.context().pages().length, 1); assert.equal(await title(), ''); assert.deepEqual(asked, []);
});
test('no page errors', () => assert.deepEqual(o.errors, []));
