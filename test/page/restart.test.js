import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { start, until } from './office.js';
// The server is loaded by start(), after the fake Claude is in place.
let o, port, serve; before(async () => { o = await start({ prompts: ['work one', 'work two', 'finish three'] }); port = Number(new URL(o.server.link).port); ({ serve } = await import('../../src/server/index.js')); }); after(() => o.stop());
const marks = () => o.eval(() => office.marks), stamp = () => o.eval(() => { window.stamp = true; }), stamped = () => o.eval(() => !!window.stamp);
const again = async (during = () => {}) => { await o.server.close(); await during(); o.server = await serve({ port, log: () => {} }); };
const loaded = () => o.page.waitForFunction(() => window.office?.cur, null, { polling: 50 });

test('an open terminal joins again by itself, with what was typed meanwhile', async () => {
  await o.atDesk(0); await o.page.click(`nav [data-id="${o.ids[1]}"]`); await o.atDesk(1); await o.key('Enter'); await o.sees(/work two/); await o.page.keyboard.type('before '); await o.sees(/❯ before/);
  await stamp(); const link = o.server.link;
  await again(async () => { await until(() => o.eval(() => !office.panes.get(office.cur).ws), 'the terminal to drop'); await o.page.keyboard.type('hello'); assert.match(await o.screen(), /work two/); });
  await o.sees(/❯ .*hello/); assert.equal(o.server.link, link); assert.equal(await o.cur(), o.ids[1]); assert.ok(await stamped(), 'the page was not reloaded');
  assert.equal(o.agent(o.ids[1]).state, 'working');
});
test('keys typed long before the office is back are dropped', async () => {
  await again(async () => { await until(() => o.eval(() => !office.panes.get(office.cur).ws), 'the terminal to drop'); await o.page.keyboard.type('stale'); await o.page.locator('#notice', { hasText: 'restarting' }).waitFor(); await o.page.waitForTimeout(5100); });
  await o.sees(/✻ Working/); await until(() => o.eval(() => office.panes.get(office.cur).ready), 'the terminal'); await o.page.keyboard.type('!'); await o.sees(/❯ .*!/); assert.doesNotMatch(await o.screen(), /stale/); assert.ok(await o.page.locator('#notice').isHidden());
});
test('a hire under way is finished before the office stops', async () => {
  const hiring = o.eval(() => fetch('/api/hire', { method: 'POST', body: JSON.stringify({ project: document.querySelector('select[name=project]').value, prompt: 'finish slowly' }) }).then(r => r.status));
  // The request has to have reached the office, not just left the browser.
  const calls = () => fs.readFileSync(path.join(o.dir, 'calls'), 'utf8'), count = async () => (await o.core.list()).length, before = await count();
  await until(() => calls().includes('finish slowly'), 'the hire to start'); assert.equal(await count(), before); await again(); assert.equal(await hiring, 200); assert.equal(await count(), before + 1); await until(() => o.eval(() => office.workers.length === 4), 'the new worker');
});
test('a reload brings back the desk, terminal, form, order and unread marks', async () => {
  await o.key('Control+Shift+ArrowUp'); await o.page.fill('textarea', 'half a thou'); await o.page.selectOption('select[name=model]', 'haiku'); await o.page.focus('textarea'); await o.key('ArrowLeft', 'ArrowLeft');
  const was = await marks(); await o.page.waitForTimeout(50); await o.page.reload(); await loaded();
  assert.equal(await o.cur(), o.ids[1]); assert.equal(await o.desk(), 1); assert.equal(await o.eval(() => office.typing), false); assert.deepEqual(await marks(), was);
  await o.page.keyboard.type('XX'); assert.equal(await o.page.inputValue('textarea'), 'half a thXXou'); assert.equal(await o.page.inputValue('select[name=model]'), 'haiku'); await o.page.fill('textarea', ''); await o.key('Escape');
  await o.key('Enter'); await o.sees(/work two/); await o.page.reload(); await loaded(); await o.sees(/work two/); await o.page.keyboard.type('?'); await o.sees(/❯ .*\?/);
  await o.key('Control+Shift+ArrowUp', 'o'); await o.page.reload(); await loaded(); assert.equal(await o.eval(() => office.room.overview), true); await o.key('o'); await o.atDesk(1);
});
test('a new tab starts where the last one was, from the plain address', async () => {
  const tab = await o.page.context().newPage(); await tab.goto(`http://127.0.0.1:${port}/`); await tab.waitForFunction(() => window.office?.cur, null, { polling: 50 }); assert.equal(await tab.evaluate(() => office.cur), o.ids[1]); await tab.close();
});
test('new page code waits for a quiet moment, then loads', async () => {
  await stamp(); const css = path.join(o.dir, 'dist/style.css'), old = fs.statSync(css); await o.key('Enter'); await o.sees(/work two/);
  try {
    fs.utimesSync(css, new Date(), new Date(old.mtimeMs + 5000));
    for (let i = 0; i < 12; i++) { await o.page.keyboard.type('a'); await o.page.waitForTimeout(250); } assert.ok(await stamped(), 'not while typing');
    await until(async () => !(await stamped().catch(() => true)), 'the reload'); await loaded(); await o.sees(/work two/); assert.equal(await o.eval(() => office.typing), true);
  } finally { fs.utimesSync(css, old.atime, old.mtime); }
});
test('a trust prompt comes back too', async () => {
  o.setState({ untrusted: true }); await o.key('Control+Shift+ArrowUp'); await o.page.fill('textarea', 'finish trust'); await o.page.click('#hire button'); await o.page.locator('#bar b', { hasText: 'Trust this project' }).waitFor();
  await o.page.reload(); await o.page.locator('#bar b', { hasText: 'Trust this project' }).waitFor(); const before = (await o.core.list()).length;
  o.setState({}); await until(async () => (await o.core.list()).length === before + 1, 'the hire'); await o.page.waitForTimeout(500); assert.equal((await o.core.list()).length, before + 1);
});
test('typing and resizing as a terminal ends does not take the office down', async () => {
  const seen = []; for (let i = 0; i < 15; i++) seen.push(await o.eval(() => new Promise(done => {
    const ws = new WebSocket(`ws://${location.host}/attach/00000000?cols=80&rows=24`), t = setInterval(() => { if (ws.readyState === 1) for (let n = 0; n < 40; n++) ws.send(JSON.stringify(n % 2 ? { d: 'x' } : { cols: 80 + n, rows: 24 })); }, 1);
    ws.onclose = e => { clearInterval(t); done(e.code); };
  })));
  assert.deepEqual([...new Set(seen)], [4000]);
});
test('no page errors', () => assert.deepEqual(o.errors, []));
