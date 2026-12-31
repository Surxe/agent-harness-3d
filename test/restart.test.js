import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

process.env.OFFICE_CLAUDE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-claude.js');
const { recover, remember } = await import('../src/core/recover.js');
const { linkToken } = await import('../src/core/saved.js');
let dir; const state = () => path.join(dir, 'state');
const live = {
  busy: { id: 'aaaaaaaa', state: 'working', running: 'busy' }, asking: { id: 'bbbbbbbb', state: 'blocked', running: 'waiting' }, idle: { id: 'cccccccc', state: 'done', running: 'idle' },
  asleep: { id: 'dddddddd', state: 'done', running: null },
};
const put = (id, a) => fs.writeFileSync(path.join(dir, 'agents', `${id}.json`), JSON.stringify({ id, sessionId: `${id}-1111`, name: id, cwd: dir, prompt: '', log: [], ...a }));
const calls = () => { try { return fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n').map(l => JSON.parse(l).args).filter(a => a[0] !== 'agents'); } catch { return []; } };
beforeEach(() => { dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'office-'))); fs.mkdirSync(path.join(dir, 'agents')); process.env.FAKE = dir; process.env.OFFICE_STATE_DIR = state(); process.env.CLAUDE_CONFIG_DIR = path.join(dir, 'claude'); fs.writeFileSync(path.join(dir, 'state.json'), '{"live":true}'); });

test('after a reboot, cut-off workers carry on and idle ones only wake up', async () => {
  remember(Object.values(live)); for (const w of Object.values(live)) put(w.id, { state: w.running ? 'failed' : 'done' });
  assert.deepEqual((await recover()).sort(), ['aaaaaaaa', 'bbbbbbbb', 'cccccccc']);
  const by = id => calls().find(a => a.join(' ').includes(id));
  assert.deepEqual(by('aaaaaaaa').slice(0, 3), ['--bg', '--resume', 'aaaaaaaa-1111']); assert.equal(by('bbbbbbbb')[1], '--resume'); assert.deepEqual(by('cccccccc'), ['respawn', 'cccccccc']); assert.equal(by('dddddddd'), undefined);
});
test('a worker Claude is still running, or restarting by itself, is left alone', async () => {
  remember(Object.values(live)); put('aaaaaaaa', { state: 'working', pid: 1 }); put('bbbbbbbb', { state: 'working' }); put('cccccccc', { state: 'stopped' });
  assert.deepEqual(await recover(), []); assert.deepEqual(calls(), []);
});
test('a worker that had failed before is not started', async () => { remember([]); put('aaaaaaaa', { state: 'failed' }); assert.deepEqual(await recover(), []); });
test('two offices starting together bring a worker back once', async () => {
  remember([live.busy]); put('aaaaaaaa', { state: 'failed' }); const both = await Promise.all([recover(), recover()]);
  assert.equal(both.flat().length, 1); assert.equal(calls().length, 1);
});
test('one worker that cannot come back does not stop the others', async () => {
  remember([live.busy, live.idle]); put('aaaaaaaa', { state: 'failed', cwd: '/no/such/folder' }); put('cccccccc', { state: 'failed' });
  const said = []; assert.deepEqual(await recover(m => said.push(m)), ['cccccccc']); assert.match(said[0], /aaaaaaaa/);
});
test('the link stays the same, and only this user can read it', () => {
  const t = linkToken(); assert.equal(linkToken(), t); assert.equal(fs.statSync(path.join(state(), 'token')).mode & 0o777, 0o600);
  fs.rmSync(path.join(state(), 'token')); assert.notEqual(linkToken(), t);
});
