// Bringing a worker back from the page.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { makeFar } from '../far.js';
import { start, until } from './office.js';
let o, s, far; const box = () => o.page.locator('#former'), rows = () => box().locator('[data-former]'), note = () => o.page.textContent('#former-note'), list = n => until(async () => (await rows().count()) === n, `${n} to choose from`), closed = () => until(async () => !(await box().isVisible()), 'the list to close'), row = id => o.page.locator(`nav [data-id="${id}"]`);
const resumed = () => fs.readFileSync(path.join(o.dir, 'calls'), 'utf8').trim().split('\n').filter(l => l.includes('--resume')).length, change = (id, x) => { const f = path.join(o.dir, 'agents', `${id}.json`); fs.writeFileSync(f, JSON.stringify({ ...o.agent(id), ...x })); };
before(async () => { o = await start({ prompts: ['work one', 'finish the legs', 'finish the map', 'work four'] }); }); after(() => o.stop());

test('with nobody gone it says so, and Escape closes it', async () => { await o.atDesk(0); await o.key('r'); await until(async () => /Nobody to bring back/.test(await box().innerText()), 'it to say so'); await o.key('Escape'); await closed(); await o.key('Tab'); await o.atDesk(2); });
test('R lists those who failed, then those who were fired, by title', async () => {
  await o.core.fire(o.ids[1]); await o.core.fire(o.ids[2]); change(o.ids[3], { state: 'failed', status: undefined, pid: undefined }); await until(async () => /Failed/.test(await o.page.locator('#workers').innerText()) && !(await row(o.ids[2]).count())); await o.key('r'); await list(3);
  const all = await rows().allInnerTexts(); assert.match(all[0], /^About work four\s+pixel\s+work four\s+Failed · demo/); assert.match(all[1], /^About finish the map\s+otto\s+finish the map\s+Fired just now · demo/); assert.match(all[2], /^About finish the legs/); await o.shot('rehire-list');
});
test('typing finds one, and Enter there brings nobody back', async () => { await o.page.keyboard.type('LEGS demo'); await list(1); await o.key('Enter'); await o.page.waitForTimeout(200); assert.ok(await box().isVisible()); assert.equal(resumed(), 0); });
test('picking one brings it back to a desk, with its terminal open on the old conversation', async () => {
  o.setState({ slowly: true }); await rows().first().click(); await until(async () => /Bringing mabel back/.test(await note()), 'it to say so'); await o.key('Escape'); assert.ok(await box().isVisible(), 'it cannot be called off'); await rows().first().click({ force: true }).catch(() => {}); await o.shot('rehire-going'); await closed(); o.setState({});
  await until(async () => (await o.cur()) === o.ids[1]); await o.sees(/❯ finish the legs/); assert.equal(resumed(), 1); await o.shot('rehire-back'); assert.match(await row(o.ids[1]).innerText(), /About finish the legs[^]*Back with its conversation/); await o.page.keyboard.type('and the arms'); await o.sees(/❯ and the arms/); await o.key('Enter'); await o.sees(/You said: and the arms/);
  await o.key('Control+Shift+ArrowUp'); await until(async () => (await o.debug()).seated.some(w => w.name === 'mabel'), 'its figure');
});
test('one that failed comes back to its own desk', async () => { await o.page.click('#from-former'); await list(2); await rows().first().click(); await closed(); await until(async () => (await o.cur()) === o.ids[3]); assert.equal(await o.eval(() => office.workers.find(w => w.id === office.cur).desk), 3); await o.sees(/❯ work four/); await o.key('Control+Shift+ArrowUp'); });
test('one whose conversation is open elsewhere cannot be picked, and the reason is there', async () => {
  const at = path.join(o.dir, 'claude/sessions'); fs.mkdirSync(at); fs.writeFileSync(path.join(at, '1.json'), JSON.stringify({ pid: process.pid, sessionId: `${o.ids[2]}-0000-4000-8000-000000000000` })); await o.key('r'); await list(1); assert.ok(await rows().first().isDisabled()); assert.match(await rows().first().innerText(), /Not now: still open in process \d+/); await o.shot('rehire-blocked'); await o.key('Escape'); await closed(); fs.rmSync(at, { recursive: true });
});
test('what goes wrong is said there, and it can be tried again', async () => { o.setState({ copies: true }); await o.key('r'); await list(1); await rows().first().click(); await until(async () => /otto is not back: .*Claude made a copy/.test(await note()), 'the reason'); await o.shot('rehire-failed'); o.setState({}); await rows().first().click(); await closed(); await until(async () => (await o.cur()) === o.ids[2]); await o.key('Control+Shift+ArrowUp'); });
test('without the room the button does the same', async () => { const { origin } = new URL(o.server.link); await o.core.fire(o.ids[2]); await o.page.goto(`${origin}/?flat`); await until(() => o.cur()); await o.page.click('#from-former'); await list(1); await rows().first().click(); await closed(); await until(async () => (await o.cur()) === o.ids[2]); await o.sees(/❯ finish the map/); await o.shot('rehire-flat'); await o.page.goto(origin); await until(() => o.cur()); await o.key('Control+Shift+ArrowUp'); });
test('one from a server comes back there', async () => {
  s = makeFar(o.dir); fs.mkdirSync(path.join(o.dir, 'config/agent-office'), { recursive: true }); fs.writeFileSync(path.join(o.dir, 'config/agent-office/config.json'), JSON.stringify({ server: s.config })); far = (await o.core.hire({ project: `far:${path.join(s.projects, 'game')}`, prompt: 'finish there' })).id; await o.core.fire(far);
  await o.key('r'); await list(1); assert.match(await rows().first().innerText(), /About finish there\s+boris-?\d*|About finish there/); assert.match(await rows().first().innerText(), /\bfar\b/); await o.shot('rehire-server'); await rows().first().click(); await closed(); await until(async () => (await o.cur()) === far); await o.sees(/❯ finish there/); assert.equal(await o.eval(() => office.workers.find(w => w.id === office.cur).desk), -1);
});
test('the list needs the token', async () => { assert.equal((await fetch(`${new URL(o.server.link).origin}/api/former`)).status, 403); });
test('no page errors', () => assert.deepEqual(o.errors, []));
