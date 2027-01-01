// The three guns, by key and by button.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { git, makeFar } from '../far.js';
import { start, until } from './office.js';
let o, repo; const row = id => o.page.locator(`nav [data-id="${id}"]`), said = re => until(async () => re.test(await o.page.textContent('#error')), `the page to say ${re}`), held = () => o.page.locator('#guns [aria-pressed=true]').innerText();
const group = i => o.page.evaluate(x => { let h = document.querySelector(`nav [data-id="${x}"]`); while (h && h.tagName !== 'H2') h = h.previousElementSibling; return h?.firstChild.textContent.trim(); }, i), goTo = async id => { await row(id).click(); await until(async () => (await o.cur()) === id && !(await o.eval(() => office.room.moving))); };
// A worker in a real repo, with the tree the real Claude would have made.
async function inTree(prompt, at = repo, project = at) { const w = await o.core.hire({ project, prompt }), t = path.join(at, '.claude/worktrees', w.name); git(at, 'worktree', 'add', '-q', '-b', `worktree-${w.name}`, t); await until(() => row(w.id).count(), 'its row'); return { ...w, t }; }
before(async () => {
  o = await start({ prompts: ['work one', 'ask two', 'finish three'] }); repo = path.join(o.dir, 'projects/game'); fs.mkdirSync(repo); git(repo, 'init', '-q', '-b', 'main'); git(repo, 'commit', '-q', '--allow-empty', '-m', 'start');
}); after(() => o.stop());

test('it starts with the pistol, and 1, 2 and 3 change the gun', async () => {
  await o.atDesk(0); const now = async () => [await held(), await o.page.textContent('#fire'), (await o.debug()).gun], shows = async want => { await until(async () => JSON.stringify(await now()) === JSON.stringify(want), want.join()).catch(async e => { throw new Error(`${e.message}, but it is ${await now()}`); }); await o.shot(`gun-${want[2]}`); };
  await shows(['2 Pistol', 'Fire', 'pistol']); await o.key('1'); await shows(['1 Dart', 'Interrupt', 'dart']); await o.key('3'); await shows(['3 Shotgun', 'Fire and discard', 'shotgun']); await o.key('2'); await shows(['2 Pistol', 'Fire', 'pistol']); await o.page.click('#guns [data-gun=dart]'); await shows(['1 Dart', 'Interrupt', 'dart']);
});
test('the dart interrupts a worker that nobody has open, and it stays at its desk', async () => {
  await o.key('f'); await until(async () => (await o.debug()).darts[0] === 'stuck', 'the dart to hit'); await o.shot('dart-hit'); await until(async () => (await group(o.ids[0])) === 'Needs you', 'its status'); assert.match(await row(o.ids[0]).innerText(), /Waiting for you\. Last: Doing: work one/);
  const a = o.agent(o.ids[0]); assert.deepEqual([a.status, a.escapes], ['idle', 1]); assert.deepEqual((await o.debug()).seated.map(s => s.desk), [0, 1, 2]); assert.equal((await o.debug()).bits, 0); await until(async () => !(await o.debug()).darts.length, 'the dart to go');
});
test('on a worker that rests it does nothing, and says so', async () => { await o.key('f'); await said(/boris was not interrupted: it is not doing anything/); assert.equal(o.agent(o.ids[0]).escapes, 1); });
test('a question about permission is turned down', async () => { await goTo(o.ids[1]); await o.key('f'); await until(async () => /Waiting for you/.test(await row(o.ids[1]).innerText()), 'the interruption'); assert.ok(!o.agent(o.ids[1]).waitingFor); });
test('with its terminal open it goes through that one, and the keys stay there', async () => {
  await goTo(o.ids[0]); await o.key('Enter'); await o.sees(/❯/); await o.page.keyboard.type('work again'); await o.key('Enter'); await o.sees(/You said: work again/); await until(async () => (await group(o.ids[0])) === 'Working'); await o.shot('guns-terminal');
  await o.page.click('#fire'); await o.sees(/Interrupted/); await until(async () => (await group(o.ids[0])) === 'Needs you'); assert.ok(await o.eval(() => office.typing)); await o.page.keyboard.type('123f'); await o.sees(/❯ 123f/); assert.equal(await held(), '1 Dart'); await o.key('Control+u');
});
test('when the first Escape only closes a menu, it presses once more', async () => {
  const n = o.agent(o.ids[0]).escapes; o.setState({ deaf: n + 2 }); await o.page.keyboard.type('work on'); await o.key('Enter'); await until(async () => (await group(o.ids[0])) === 'Working'); await o.page.click('#fire'); await until(async () => (await group(o.ids[0])) === 'Needs you', 'the interruption'); assert.equal(o.agent(o.ids[0]).escapes, n + 2); o.setState({}); await o.key('Control+Shift+ArrowUp');
});

test('the shotgun lists what will be lost, and Cancel loses nothing', async () => {
  const w = await inTree('work in a tree'); git(w.t, 'commit', '-q', '--allow-empty', '-m', 'half of it'); fs.writeFileSync(path.join(w.t, 'draft.txt'), 'x'); await goTo(w.id); await o.key('3', 'f'); const list = o.page.locator('#loss-list'); await list.locator('section').waitFor();
  assert.match(await o.page.textContent('#losses h1'), new RegExp(`^Fire ${w.name} and discard its trees\\?$`)); const text = await list.innerText(); for (const re of [new RegExp(`game: ${w.name} on worktree-${w.name}`), /1 uncommitted file\n\?\? draft\.txt/, /1 commit only here\n\w+ half of it/]) assert.match(text, re); assert.match(await o.page.textContent('#loss-note'), /in the middle of something\. Discarded trees stay in the trash for 14 days/); await o.shot('losses');
  for (const leave of [() => o.key('Escape'), () => o.page.click('#losses [value=no]')]) { await leave(); await o.page.locator('#losses').waitFor({ state: 'hidden' }); await o.page.waitForTimeout(200); assert.equal(o.agent(w.id).state, 'working'); assert.ok(fs.existsSync(w.t)); await o.key('f'); await list.locator('section').waitFor(); }
  await o.key('Enter'); await o.page.locator('#losses').waitFor({ state: 'hidden' }); assert.equal(o.agent(w.id).state, 'working', 'Enter does not agree by itself');
  await o.key('f'); await list.locator('section').waitFor(); await o.page.click('#losses .danger'); await until(async () => (await o.debug()).bits > 60, 'the pieces'); await o.shot('shotgun-hit'); await until(async () => !(await row(w.id).count()), 'it to go'); assert.ok(!fs.existsSync(w.t)); assert.equal(git(repo, 'branch', '--list', 'worktree-*'), ''); assert.equal(await o.page.textContent('#error'), '');
});
test('it asks for a finished worker with nothing unsaved too, and for one without a tree', async () => {
  const w = await inTree('finish in a tree'); await goTo(w.id); await o.key('f'); await o.page.locator('#loss-list', { hasText: 'Nothing unsaved.' }).waitFor(); await o.key('Escape'); await goTo(o.ids[2]); await o.key('f'); await o.page.locator('#loss-list', { hasText: 'It has no tree of its own.' }).waitFor(); await o.page.click('#losses .danger'); await until(async () => !(await row(o.ids[2]).count()), 'it to go');
  git(repo, 'worktree', 'lock', w.t, '--reason', 'mine'); await goTo(w.id); await o.key('f'); await o.page.locator('#loss-list', { hasText: 'This tree stays: locked: mine.' }).waitFor(); await o.key('Escape');
});
test('a refresh puts the pistol back in hand', async () => { await o.page.reload(); await until(() => o.cur()); assert.equal(await held(), '2 Pistol'); });
test('without the room the buttons do the same', async () => {
  const at = new URL(o.server.link); await o.page.goto(`${at.origin}/?flat`); await until(() => o.cur()); const w = await inTree('work flat'); await row(w.id).click(); await until(async () => (await o.cur()) === w.id); assert.equal((await held()).trim(), 'Pistol'); await o.page.click('#guns [data-gun=dart]'); await o.page.click('#fire'); await until(async () => /Waiting for you/.test(await row(w.id).innerText()), 'the interruption'); await o.shot('guns-flat');
  await o.page.click('#guns [data-gun=shotgun]'); await o.page.click('#fire'); await o.page.locator('#loss-list section').waitFor(); await o.page.click('#losses .danger'); await until(async () => !(await row(w.id).count()), 'it to go'); assert.ok(!fs.existsSync(w.t)); await o.page.goto(at.origin); await until(() => o.cur()); await o.key('Control+Shift+ArrowUp'); // The flat page always has a terminal open, and that is remembered.
});
test('both work on a server, and say so when it is out of reach', async () => {
  const s = makeFar(o.dir), game = path.join(s.projects, 'game'); fs.mkdirSync(path.join(o.dir, 'config/agent-office'), { recursive: true }); fs.writeFileSync(path.join(o.dir, 'config/agent-office/config.json'), JSON.stringify({ server: s.config })); const w = await inTree('work there', game, `far:${game}`); fs.writeFileSync(path.join(w.t, 'draft.txt'), 'x');
  await goTo(w.id); await o.key('1', 'f'); await until(async () => /Waiting for you/.test(await row(w.id).innerText()), 'the interruption', 20_000); assert.equal(s.agent(w.id).escapes, 1); await o.key('3', 'f'); await o.page.locator('#loss-list', { hasText: '?? draft.txt' }).waitFor(); await o.key('Escape');
  s.set('down'); await o.key('f'); await o.page.locator('#loss-list .bad', { hasText: 'far cannot be reached' }).waitFor(); assert.ok(await o.page.locator('#losses .danger').isDisabled()); await o.key('Escape'); await o.key('1', 'f'); await said(/was not interrupted: far cannot be reached/);
  s.set('down', false); await until(async () => (await group(w.id)) === 'Needs you', 'it to be back', 20_000); await o.key('3', 'f'); await o.page.locator('#loss-list section').waitFor(); await o.page.click('#losses .danger'); await until(async () => !(await row(w.id).count()), 'it to go'); assert.ok(!fs.existsSync(w.t));
});
test('no page errors', () => assert.deepEqual(o.errors, []));
