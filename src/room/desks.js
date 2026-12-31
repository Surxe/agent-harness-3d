// Where desks are. Even desks are in the front row, odd ones face them across the corridor. No drawing here.
export const GAP = 2.9, BACK_Z = 4.4, MIN_PAIRS = 2;
const EYE = { x: 0.42, y: 1.85, z: 1.75 }, YAW = Math.atan2(0.12, 2.5), PITCH = Math.atan2(-0.25, 2.5);

export const deskPose = n => ({ x: Math.floor(n / 2) * GAP, z: n % 2 ? BACK_Z : 0, turned: n % 2 === 1 });

// Where you stand to read a desk's monitor over the worker's shoulder.
export function viewOf(n) {
  const d = deskPose(n), s = d.turned ? -1 : 1;
  return { x: d.x + s * EYE.x, y: EYE.y, z: d.z + s * EYE.z, yaw: d.turned ? Math.PI + YAW : YAW, pitch: PITCH };
}

// Enough pairs for everyone, and never fewer than reach the desk you are standing at.
export const pairsFor = (taken, standing = 0) => Math.max(MIN_PAIRS, ...[...taken, standing ?? 0].map(n => Math.floor(n / 2) + 1));

// Along the front row, then back along the other one.
const rank = n => (n % 2 ? 1e6 - n : n);
export const walk = taken => [...taken].sort((a, b) => rank(a) - rank(b));
export function neighbour(taken, from, step) {
  const all = walk(taken); if (!all.length) return null;
  const i = all.indexOf(from); if (i >= 0) return all[(i + step + all.length) % all.length];
  // Standing at an empty desk: carry on from where it is in the row.
  const after = all.findIndex(n => rank(n) > rank(from)), next = after < 0 ? 0 : after;
  return step > 0 ? all[next] : all[(next - 1 + all.length) % all.length];
}

// High enough above the middle to fit every pair.
export function overviewOf(pairs, aspect, fov) {
  const width = (pairs - 1) * GAP + 5, half = Math.tan((fov * Math.PI) / 360);
  const d = Math.max(width / 2 / (half * aspect), 6.2) + 2.5, tilt = 0.95;
  return { x: ((pairs - 1) * GAP) / 2, y: d * Math.sin(tilt), z: BACK_Z / 2 + d * Math.cos(tilt), yaw: 0, pitch: -tilt };
}
