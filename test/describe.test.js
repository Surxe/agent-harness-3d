import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { activity } from '../src/core/claude.js';
import { describe } from '../src/shared/describe.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-')); process.env.CLAUDE_CONFIG_DIR = dir;
const put = text => { fs.mkdirSync(path.join(dir, 'jobs/aaaaaaaa'), { recursive: true }); fs.writeFileSync(path.join(dir, 'jobs/aaaaaaaa/state.json'), typeof text === 'string' ? text : JSON.stringify(text)); return activity('aaaaaaaa'); };
const none = { doing: null, asking: null, fresh: false };

test('what it does now is shown over what it was hired for', () => {
  assert.equal(describe({ status: 'working', running: 'busy', prompt: 'old task', doing: 'fixing tests' }), 'fixing tests');
  assert.equal(describe({ status: 'working', running: 'busy', prompt: 'old task' }), 'old task');
});
test('a busy worker never says it has no prompt', () => {
  assert.equal(describe({ status: 'working', running: 'busy', prompt: '' }), 'Working'); assert.equal(describe({ status: 'needs', running: 'idle', prompt: '' }), 'No prompt yet');
});
test('the question is shown over the kind of question, and only while it waits', () => {
  assert.equal(describe({ status: 'needs', waitingFor: 'permission prompt', asking: 'approve touch x', doing: 'd', prompt: '' }), 'approve touch x');
  assert.equal(describe({ status: 'needs', waitingFor: 'permission prompt', doing: 'd', prompt: '' }), 'permission prompt');
  assert.equal(describe({ status: 'working', running: 'busy', asking: 'approve touch x', doing: 'touching', prompt: '' }), 'touching');
});
test('a fired worker says why its tree was kept', () => assert.equal(describe({ status: 'fired', kept: 'unsaved work\nmore', doing: 'x', prompt: '' }), 'unsaved work'));
test('Claude\'s file is read, on one line and not too long', () => {
  assert.deepEqual(put({ detail: ' porting\n  overrides ', needs: 'approve it' }), { doing: 'porting overrides', asking: 'approve it', fresh: false }); assert.equal(put({ detail: 'x'.repeat(999) }).doing.length, 300);
});
test('a session with no task yet has nothing to say', () => { for (const detail of ['starting…', '(idle — send a prompt to start)']) assert.deepEqual(put({ detail, needs: 'send a prompt to start' }), { ...none, fresh: true }); });
test('a missing, broken or changed file is not an error', () => {
  assert.deepEqual(activity('bbbbbbbb'), none); for (const bad of ['{"deta', 'null', '[]', { detail: { new: 'shape' }, needs: 7 }, { detail: null }]) assert.deepEqual(put(bad), none);
});
