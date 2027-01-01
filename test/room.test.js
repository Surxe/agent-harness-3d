import assert from 'node:assert/strict';
import { test } from 'node:test';
import { neighbour, overviewOf, pairsFor, viewOf, walk } from '../src/room/desks.js';
import { twoLines } from '../src/room/monitors.js';
import { SPEEDS, plan, shortest } from '../src/room/travel.js';
const range = n => Array.from({ length: n }, (_, i) => i);

test('the room has just enough pairs', () => {
  for (const [n, pairs] of [[0, 2], [1, 2], [4, 2], [5, 3], [8, 4], [9, 5], [40, 20]]) assert.equal(pairsFor(range(n)), pairs, `${n} workers`);
  assert.equal(pairsFor([0], 9), 5, 'never removes the desk you stand at'); assert.equal(pairsFor([17]), 9);
});
test('walking visits everyone once and returns', () => {
  for (const n of [1, 2, 7, 40]) { let at = 0; const seen = []; do { seen.push(at); at = neighbour(range(n), at, 1); } while (at !== 0); assert.equal(new Set(seen).size, n); assert.deepEqual(seen, walk(range(n))); assert.equal(neighbour(range(n), neighbour(range(n), 0, 1), -1), 0); }
});
test('walking on from an empty desk keeps its place', () => { assert.equal(neighbour([0, 4, 3], 2, 1), 4); assert.equal(neighbour([0, 4, 3], 2, -1), 0); assert.equal(neighbour([], 2, 1), null); });
test('the camera never turns while it slides', () => {
  for (const speed of ['smooth', 'fast']) for (const [a, b] of [[0, 2], [0, 1], [0, 7], [1, 38], [6, 0]]) {
    const from = viewOf(a), to = viewOf(b), p = plan(from, to, speed); let was = p.at(0);
    for (let i = 1; i <= 200; i++) { const now = p.at((p.duration * i) / 200), dx = Math.abs(now.x - was.x), turn = Math.abs(shortest(was.yaw, now.yaw)); assert.ok(!(dx > 0.02 && turn > 0.002 && Math.abs(from.x - to.x) > 1.2), `${a} to ${b} at ${i}: ${dx} ${turn}`); was = now; }
    assert.deepEqual(p.at(p.duration), to); assert.ok(p.duration <= 2.6 * SPEEDS[speed]);
  }
});
test('instant means instant', () => { const p = plan(viewOf(0), viewOf(9), 'instant'); assert.equal(p.duration, 0); assert.deepEqual(p.at(0), viewOf(9)); });
test('the overview fits rooms of any length', () => { for (const pairs of [2, 8, 30]) { const v = overviewOf(pairs, 1.5, 60), reach = Math.hypot(v.y, v.z - 2.2) * Math.tan(Math.PI / 6) * 1.5; assert.ok(reach > ((pairs - 1) * 2.9 + 3) / 2, `${pairs}`); } });
test('a long title takes two lines on the sign, and is cut after that', () => {
  const fits = t => t.length <= 12, lines = t => twoLines(t, fits);
  assert.deepEqual(lines('! Fix it'), ['! Fix it']); assert.deepEqual(lines('! Fix the iOS build'), ['! Fix the', 'iOS build']); assert.deepEqual(lines('! Fix the iOS build on macOS'), ['! Fix the', 'iOS build o…']);
  assert.deepEqual(lines('! Internationalization'), ['! Internati…']);
});
