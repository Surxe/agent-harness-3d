import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { start, until } from './office.js';
let o, id; before(async () => { o = await start(); id = (await o.core.hire({ prompt: '' })).id; await until(async () => (await o.cur()) === id, 'the worker'); }); after(() => o.stop());
// The group heading above a worker, and the line under its name.
const shows = () => o.page.evaluate(i => { const b = document.querySelector(`nav [data-id="${i}"]`); let h = b; while (h && h.tagName !== 'H2') h = h.previousElementSibling; return `${h.firstChild.textContent.trim()}: ${b.querySelector('small').textContent}`; }, id);
const reads = want => until(async () => (await shows()) === want, want).catch(async e => { throw new Error(`${e.message}, but it shows ${await shows()}`); });
const say = async text => { await o.page.keyboard.type(text); await o.key('Enter'); };

test('a worker hired with an empty form has no prompt yet', async () => { await reads('Needs you: No prompt yet'); });
test('a task typed in its terminal shows in the list', async () => { await o.atDesk(0); await o.key('Enter'); await o.sees(/❯/); await say('fix the tests'); await reads('Working: Doing: fix the tests'); });
test('the next task replaces it', async () => { await say('write docs'); await reads('Working: Doing: write docs'); });
test('a question is shown, and goes once answered', async () => { await say('ask to push'); await reads('Needs you: approve ask to push'); await o.key('Enter'); await reads('Finished: Doing: finish'); });
test('it follows the worker over a restart of the page', async () => { await say('carry on'); await reads('Working: Doing: carry on'); await o.page.reload(); await o.page.waitForFunction(() => window.office?.cur, null, { polling: 50 }); assert.equal(await shows(), 'Working: Doing: carry on'); });
test('without Claude\'s file a busy worker still says it is working', async () => { fs.rmSync(path.join(o.dir, 'claude'), { recursive: true }); await reads('Working: Working'); });
test('no page errors', () => assert.deepEqual(o.errors, []));
