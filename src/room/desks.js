// Where desks are. Even desks are in the front row, odd ones face them across the corridor. Desks below zero are in the server
// room, the other way through the door: -1 is its first one, in the front row next to the wall between. No drawing here.
export const GAP = 2.9, BACK_Z = 4.4, MIN_PAIRS = 2;
const EYE = { x: 0.42, y: 1.85, z: 1.75 }, YAW = Math.atan2(0.12, 2.5), PITCH = Math.atan2(-0.25, 2.5);

export const isFar = n => n < 0;
const inRoom = n => (isFar(n) ? -1 - n : n), pairOf = n => Math.floor(inRoom(n) / 2);
export const deskPose = n => { const turned = inRoom(n) % 2 === 1; return { x: isFar(n) ? -(pairOf(n) + 2) * GAP : pairOf(n) * GAP, z: turned ? BACK_Z : 0, turned }; };

// Where you stand to read a desk's monitor over the worker's shoulder.
export function viewOf(n) {
  const d = deskPose(n), s = d.turned ? -1 : 1;
  return { x: d.x + s * EYE.x, y: EYE.y, z: d.z + s * EYE.z, yaw: d.turned ? Math.PI + YAW : YAW, pitch: PITCH };
}

// Enough pairs for everyone, and never fewer than reach the desk you are standing at.
const reach = (taken, standing, far) => Math.max(0, ...[...taken, standing ?? 0].filter(n => isFar(n) === far).map(n => pairOf(n) + 1));
export const pairsFor = (taken, standing = 0) => Math.max(MIN_PAIRS, reach(taken, standing, false));
// The server room is only there once somebody works in it.
export const farPairsFor = (taken, standing = 0) => reach(taken, standing, true);

// Along the front row, back along the other one, and then round the server room in the same way, which ends at the door again.
const rank = n => { const i = inRoom(n), back = i % 2 === 1; return isFar(n) ? (back ? 2e6 + i : 4e6 - i) : back ? 1e6 - i : i; };
export const walk = taken => [...taken].sort((a, b) => rank(a) - rank(b));
export function neighbour(taken, from, step) {
  const all = walk(taken); if (!all.length) return null;
  const i = all.indexOf(from); if (i >= 0) return all[(i + step + all.length) % all.length];
  // Standing at an empty desk: carry on from where it is in the row.
  const after = all.findIndex(n => rank(n) > rank(from)), next = after < 0 ? 0 : after;
  return step > 0 ? all[next] : all[(next - 1 + all.length) % all.length];
}

// High enough above the middle to fit every pair in both rooms.
export function overviewOf(pairs, aspect, fov, farPairs = 0) {
  const from = farPairs ? -(farPairs + 1) * GAP : 0, to = (pairs - 1) * GAP, width = to - from + (farPairs ? 7 : 5), half = Math.tan((fov * Math.PI) / 360);
  const d = Math.max(width / 2 / (half * aspect), 6.2) + 2.5, tilt = 0.95;
  return { x: (from + to) / 2, y: d * Math.sin(tilt), z: BACK_Z / 2 + d * Math.cos(tilt), yaw: 0, pitch: -tilt };
}
