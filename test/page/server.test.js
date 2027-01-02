// Workers on a server, seen from the page. test/far.js stands in for the server and for ssh.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { makeFar } from '../far.js';
import { start, until } from './office.js';
import { monitorReads } from './pixels.js';
let o, s, serve, id; const game = () => `far:${path.join(s.projects, 'game')}`, port = () => Number(new URL(o.server.link).port);
before(async () => {
  o = await start({ prompts: ['work here'] }); s = makeFar(o.dir); fs.mkdirSync(path.join(o.dir, 'config/agent-office'), { recursive: true }); fs.writeFileSync(path.join(o.dir, 'config/agent-office/config.json'), JSON.stringify({ server: s.config }));
  ({ serve } = await import('../../src/server/index.js')); const p = port(); await o.server.close(); o.server = await serve({ port: p, log: () => {} }); await until(() => o.page.evaluate(() => document.querySelectorAll('#hire optgroup option').length === 3), 'the server\'s projects');
});
after(async () => { await o.stop(); });
const row = i => o.page.locator(`nav [data-id="${i}"]`), group = i => o.page.evaluate(x => { let h = document.querySelector(`nav [data-id="${x}"]`); while (h && h.tagName !== 'H2') h = h.previousElementSibling; return h?.firstChild.textContent.trim(); }, i);
// Where things are on the screen is only right once it has been drawn from there, which takes long on a busy machine.
const above = async () => { await o.key('o'); await until(() => o.eval(() => office.room.overview && !office.room.moving)); const { frames } = await o.debug(); await until(async () => (await o.debug()).frames > frames + 1, 'it to be drawn from above'); };
const pane = () => o.eval(() => office.panes.get(office.cur)?.text() ?? '');

test('the form lists this computer first, then the server with its repos', async () => {
  const all = await o.page.evaluate(() => [...document.querySelectorAll('#hire optgroup')].map(g => [g.label, [...g.children].map(c => c.text)])); assert.deepEqual(all, [['This computer', ['demo']], ['far', ['projects', 'game']]]); assert.equal(await o.page.inputValue('select[name=project]'), o.project);
});
test('a worker hired there sits in the room, and its terminal works like any other', async () => {
  await o.page.selectOption('select[name=project]', game()); await o.page.click('#hire button'); await until(() => o.eval(() => office.workers.length === 2), 'the worker'); id = await o.eval(() => office.workers[1].id); await until(async () => (await o.cur()) === id);
  assert.match(await o.page.textContent('#bar small'), /^far · game$/); assert.match(await row(id).innerText(), /far/); assert.ok(!/far/.test(await row(o.ids[0]).innerText()));
  await o.sees(/Claude Code/); await o.page.keyboard.type('finish the map'); await o.sees(/❯ finish the map/); await o.key('Enter'); await o.sees(/You said: finish the map/); await until(async () => (await group(id)) === 'Finished', 'its status'); assert.match(await row(id).innerText(), /About finish the map/); assert.equal(s.agent(id).state, 'done'); await o.shot('server-terminal');
});
test('its terminal follows the size of the page', async () => { const was = await o.eval(() => office.panes.get(office.cur).term.cols); await o.page.setViewportSize({ width: 900, height: 600 }); await until(async () => { const n = await o.eval(() => office.panes.get(office.cur).term.cols); return n < was && (await pane()).split('\n').some(l => l === '─'.repeat(n)); }, 'the new width'); await o.page.setViewportSize({ width: 1280, height: 760 }); });
test('the server room opens with it, and it looks a little different', async () => {
  await o.key('Control+Shift+ArrowUp'); await until(async () => { const { far } = await o.debug(); return far.wall === far.wallTo; }, 'the wall to move'); const { far, seated, desks } = await o.debug(); assert.deepEqual([far.desks, far.shown, far.name, far.on, desks], [2, true, 'far', true, 4]); assert.ok(far.wallTo < -8);
  assert.deepEqual(seated.map(w => [w.desk, w.far]), [[0, false], [-1, true]]); await o.atDesk(-1); await o.shot('server-room');
  await o.key('Tab'); await o.atDesk(0); await o.key('Shift+Tab'); await o.atDesk(-1); await above(); await o.shot('server-overview');
  const box = await o.page.locator('#room canvas').boundingBox(), at = await o.eval(() => office.room.debug.where(0)); await o.page.mouse.click(box.x + box.width * at.x, box.y + box.height * at.y); await o.atDesk(0); await above(); const far1 = await o.eval(() => office.room.debug.where(-1)); await o.page.mouse.click(box.x + box.width * far1.x, box.y + box.height * far1.y); await o.atDesk(-1);
});
test('its monitor shows its screen without opening it', async () => { await o.key('Control+Shift+ArrowUp'); const w = await o.core.hire({ project: game(), prompt: 'finish unopened' }); await until(async () => (await o.debug()).screens.includes(w.id), 'the monitor'); await row(w.id).click(); await o.atDesk(-2); await monitorReads(o.page); await o.shot('server-back-row'); });
test('when the connection breaks, the picture stays, workers here go on, and it says so', async () => {
  await row(id).click(); await o.atDesk(-1); await o.key('Enter'); await o.sees(/finish the map/); await o.page.waitForTimeout(300); s.set('down'); await until(async () => (await group(id)) === 'Out of reach', 'its status', 20_000);
  assert.match(await o.page.textContent('#notice'), /far is out of reach\. Its workers keep going/); assert.match(await pane(), /You said: finish the map/); assert.doesNotMatch(await pane(), /No route|ssh/); await o.shot('server-away'); assert.equal((await o.debug()).far.on, false, 'its lights are out');
  await row(o.ids[0]).click(); await o.sees(/work here/); await o.page.keyboard.type('hi'); await o.sees(/❯ hi/); await o.key('Control+u'); await until(async () => (await group(o.ids[0])) === 'Working'); await row(id).click(); assert.equal(await o.cur(), id);
});
test('firing one that is out of reach says so and leaves it at its desk', async () => { await o.page.click('#fire'); await until(async () => /was not fired: far cannot be reached/.test(await o.page.textContent('#error')), 'the reason'); assert.equal((await o.debug()).seated.length, 3); });
test('hiring there says so too', async () => { await o.page.selectOption('select[name=project]', game()); await o.page.click('#hire button'); await until(async () => /^far cannot be reached/.test(await o.page.textContent('#error')), 'the reason'); assert.ok(await o.page.locator('#hire button').first().isEnabled()); });
test('once it is back the terminal joins again by itself, and the worker never noticed', async () => {
  await row(id).click(); await o.key('Enter'); s.set('down', false); await until(async () => (await group(id)) === 'Finished', 'its status', 20_000); await until(() => o.eval(() => office.panes.get(office.cur)?.ready), 'the terminal', 10_000); await o.page.keyboard.type('still you'); await o.sees(/finish the map[^]*❯ still you/); await until(() => o.page.locator('#notice').isHidden(), 'the notice to go');
  assert.ok(!fs.existsSync(path.join(s.far, 'woken'))); await o.key('Control+u');
});
test('a server that does not answer slows nothing down here', async () => {
  s.set('silent'); try { const t = Date.now(), w = await o.core.hire({ prompt: 'finish at home' }); await until(() => row(w.id).count(), 'the new worker', 4000); assert.ok(Date.now() - t < 4000); await o.core.fire(w.id); await until(async () => !(await row(w.id).count()), 'it to go', 4000); } finally { s.set('silent', false); }
});
test('the office knows its workers there over a restart while the server is away', async () => {
  s.set('down'); const p = port(); await o.server.close(); o.server = await serve({ port: p, log: () => {} }); await until(async () => (await group(id)) === 'Out of reach', 'its status', 20_000); assert.match(await row(id).innerText(), /About finish the map/); s.set('down', false); await until(async () => (await group(id)) === 'Finished', 'it to be back', 20_000); await until(async () => (await o.debug()).far.on, 'the lights');
});
test('trusting a project there happens on the server, and then hires', async () => {
  s.state({ untrusted: true }); await o.key('Control+Shift+ArrowUp'); await o.page.selectOption('select[name=project]', game()); const n = (await o.core.list()).length; await o.page.click('#hire button'); await o.page.locator('#bar b', { hasText: 'Trust this project' }).waitFor();
  await until(() => s.ssh().some(c => c.options.includes('-tt') && /cd .*game.* && exec claude/.test(c.script)), 'its own prompt'); s.state({}); await until(async () => (await o.core.list()).length === n + 1, 'the hire'); await o.key('Control+Shift+ArrowUp');
});
test('firing one there ends it', async () => { await row(id).click(); await until(async () => (await o.cur()) === id); await o.page.click('#fire'); await until(async () => !(await row(id).count()), 'it to go'); assert.ok(!fs.existsSync(path.join(s.far, 'agents', `${id}.json`))); });
test('a page that was at a desk there comes back to it', async () => { const last = await o.eval(() => office.workers.filter(w => w.desk < 0).at(-1)); await row(last.id).click(); await o.atDesk(last.desk); await o.page.reload(); await until(async () => (await o.cur()) === last.id, 'the same worker'); await o.atDesk(last.desk); });
test('the server room closes after the last one has gone', async () => {
  for (const w of await o.eval(() => office.workers.filter(x => x.desk < 0))) await o.core.fire(w.id); await row(o.ids[0]).click(); await o.atDesk(0); await until(async () => { const { far } = await o.debug(); return !far.desks && !far.shown; }, 'the room to close'); await o.shot('server-room-gone');
});
test('no page errors', () => assert.deepEqual(o.errors, []));
