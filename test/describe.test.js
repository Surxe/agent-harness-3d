import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { activity } from '../src/core/claude.js';
import { describe, heading } from '../src/shared/describe.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-')); process.env.CLAUDE_CONFIG_DIR = dir;
const put = text => { fs.mkdirSync(path.join(dir, 'jobs/aaaaaaaa'), { recursive: true }); fs.writeFileSync(path.join(dir, 'jobs/aaaaaaaa/state.json'), typeof text === 'string' ? text : JSON.stringify(text)); return activity('aaaaaaaa'); };
const none = { title: null, doing: null, asking: null, fresh: false, resting: false };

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
  assert.deepEqual(put({ detail: ' porting\n  overrides ', needs: 'approve it' }), { title: null, doing: 'porting overrides', asking: 'approve it', fresh: false, resting: false }); assert.equal(put({ detail: 'x'.repeat(999) }).doing.length, 300);
});
test('a session with no task yet has nothing to say', () => { for (const detail of ['starting…', '(idle — send a prompt to start)', 'stuck on a startup dialog']) assert.deepEqual(put({ detail, needs: 'send a prompt to start' }), { ...none, fresh: true }); });
test('a missing, broken or changed file is not an error', () => {
  assert.deepEqual(activity('bbbbbbbb'), none); for (const bad of ['{"deta', 'null', '[]', { detail: { new: 'shape' }, needs: 7 }, { detail: null }]) assert.deepEqual(put(bad), none);
});
test('one that rests in the middle of its work is waiting for you, unless it left something running', () => {
  assert.ok(put({ detail: 'x', tempo: 'idle' }).resting); assert.ok(put({ detail: 'x', tempo: 'idle', inFlight: { tasks: 0 } }).resting); assert.ok(!put({ detail: 'x', tempo: 'idle', inFlight: { tasks: 1 } }).resting); assert.ok(!put({ detail: 'x', tempo: 'active' }).resting);
});
test('a title counts only once Claude or the user has given one', () => {
  // Real Claude shows a piece of the prompt, or the name of the tree, until it has written a title.
  assert.equal(put({ name: 'Reply with only', detail: 'x' }).title, null); assert.equal(put({ name: 'HTTP caching', nameSource: 'auto', detail: 'x' }).title, 'HTTP caching');
  assert.equal(put({ name: 'my name', nameSource: 'user', detail: 'starting…' }).title, 'my name'); assert.equal(put({ name: 7, nameSource: 'auto', detail: 'x' }).title, null);
});
test('a worker goes by its title, or its short name until there is one', () => { assert.equal(heading({ name: 'boris', title: null }), 'Boris'); assert.equal(heading({ name: 'boris', title: 'fix iOS build' }), 'fix iOS build'); });
