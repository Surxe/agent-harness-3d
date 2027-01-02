// What `npm run test:e2e` tells GitHub, and when it must not.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { docsOnly, unfit, verdict } from './e2e/report.js';

test('only documents pass without a run', () => {
  assert.ok(docsOnly(['README.md', 'docs/a.md']));
  for (const files of [[], ['README.md', 'src/core/workers.js'], ['plugin/skills/hire/SKILL.md'], ['test/e2e/run.js']]) assert.ok(!docsOnly(files), files.join());
});
test('the result says what was skipped', () => {
  assert.deepEqual(verdict({ failed: 0, passed: 96, skipped: [], seconds: 101 }), { state: 'success', description: '96 passed in 101s' });
  assert.deepEqual(verdict({ failed: 2, passed: 50, skipped: ['workers on a server: signed out'], seconds: 90 }), { state: 'failure', description: '2 failed, 50 passed in 90s. Skipped: workers on a server: signed out' });
});
test('a result only counts for the commit that is on GitHub', () => {
  const fine = { began: 'a', head: 'a', dirty: false, pushed: true }; assert.equal(unfit(fine), null);
  assert.match(unfit({ ...fine, dirty: true }), /not committed/); assert.match(unfit({ ...fine, head: 'b' }), /another commit/); assert.match(unfit({ ...fine, pushed: false }), /Push it/);
});
