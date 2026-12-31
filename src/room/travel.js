// How the camera moves. To avoid motion sickness it never swings while travelling: it slides facing the way it
// already faces, and only then turns on the spot.
export const SPEEDS = { smooth: 1, fast: 0.45, instant: 0 };
export const ease = u => u * u * u * (u * (u * 6 - 15) + 10);
const mix = (a, b, t) => a + (b - a) * t;
export const shortest = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export function plan(from, to, speed = 'smooth', blend = false) {
  const turn = shortest(from.yaw, to.yaw), across = Math.hypot(to.x - from.x, to.z - from.z), rate = SPEEDS[speed];
  const slide = Math.min(1.8, 0.5 + across * 0.07), about = !blend && Math.abs(turn) > 1.5, sideways = Math.abs(to.x - from.x) > 1.2;
  const first = about ? (sideways ? slide : 0) : slide, second = about ? 0.75 : 0, duration = (first + second) * rate;
  return {
    duration,
    at(time) {
      if (time >= duration) return { ...to };
      const s = (time / duration) * (first + second), a = first ? ease(Math.min(1, s / first)) : 1, b = about ? ease(Math.max(0, (s - first) / second)) : a;
      const x = about && !first ? b : a;
      return { x: mix(from.x, to.x, x), y: mix(from.y, to.y, b), z: mix(from.z, to.z, b), yaw: from.yaw + turn * b, pitch: mix(from.pitch, to.pitch, b) };
    },
  };
}
