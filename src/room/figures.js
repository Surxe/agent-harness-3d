import * as THREE from 'three';

// Shared shapes and materials, so a room of forty costs little more than a room of four.
const cube = new THREE.BoxGeometry(1, 1, 1), sphere = new THREE.SphereGeometry(1, 16, 12), tube = new THREE.CylinderGeometry(1, 1, 1, 14), paints = new Map();
export function paint(color, extra = {}) {
  const key = new THREE.Color(color).getHexString() + JSON.stringify(extra);
  if (!paints.has(key)) paints.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra }));
  return paints.get(key);
}
function solid(shape, w, h, d, color, x = 0, y = 0, z = 0, extra) {
  const m = new THREE.Mesh(shape, paint(color, extra)); m.scale.set(w, h, d); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; return m;
}
export const box = (...a) => solid(cube, ...a);
export const ball = (r, ...a) => solid(sphere, r, r, r, ...a);
export const post = (r, h, ...a) => solid(tube, r, h, r, ...a);

export const TEAL = '#35c4b5';
const hash = s => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
const pick = (list, n) => list[n % list.length];

// Faces -z. The arms pivot at the shoulder. Those on a server wear a headset and a dark vest.
export function person(name, { far = false } = {}) {
  const n = hash(name), g = new THREE.Group(), shirt = new THREE.Color().setHSL((n % 360) / 360, 0.55, 0.5);
  const skin = pick(['#f0c8a0', '#c98e62', '#8a5a3b', '#e6b48c'], n >> 4), hair = pick(['#2b1d14', '#6b3f1d', '#c9a24a', '#1c1c22', '#8a3b1d'], n >> 7);
  g.add(box(0.5, 0.08, 0.5, '#2a2c33', 0, 0.52, 0.05), box(0.46, 0.6, 0.08, '#2a2c33', 0, 0.9, 0.3), box(0.08, 0.5, 0.08, '#555555', 0, 0.26, 0.05));
  const body = new THREE.Group(); body.position.y = 0.56; g.add(body);
  body.add(box(0.42, 0.52, 0.26, shirt, 0, 0.28, 0.05), box(0.17, 0.15, 0.45, '#33405c', -0.11, 0.05, -0.2), box(0.17, 0.15, 0.45, '#33405c', 0.11, 0.05, -0.2));
  const head = new THREE.Group(); head.position.set(0, 0.56, 0.03); body.add(head);
  head.add(box(0.27, 0.28, 0.27, skin, 0, 0.16, 0), box(0.3, 0.11, 0.3, hair, 0, 0.32, 0.01), box(0.3, 0.2, 0.07, hair, 0, 0.21, 0.14));
  if (far) {
    body.add(box(0.45, 0.46, 0.3, '#23303a', 0, 0.29, 0.05), box(0.46, 0.06, 0.31, TEAL, 0, 0.24, 0.05));
    head.add(box(0.36, 0.05, 0.08, '#1b2228', 0, 0.4, 0), box(0.06, 0.2, 0.08, '#1b2228', -0.17, 0.3, 0), box(0.06, 0.2, 0.08, '#1b2228', 0.17, 0.3, 0), box(0.07, 0.14, 0.15, TEAL, -0.18, 0.16, 0), box(0.07, 0.14, 0.15, TEAL, 0.18, 0.16, 0), box(0.03, 0.03, 0.18, '#1b2228', -0.18, 0.09, -0.12));
  }
  const arm = x => { const p = new THREE.Group(); p.position.set(x, 0.49, 0.03); p.add(box(0.12, 0.46, 0.13, shirt, 0, -0.2, 0), box(0.11, 0.1, 0.12, skin, 0, -0.47, 0)); body.add(p); return p; };
  return { g, body, head, L: arm(-0.28), R: arm(0.28), shirt };
}

const POSES = {
  working: t => [1.15 + Math.sin(t * 17) * 0.13, 1.15 + Math.cos(t * 19) * 0.13, 0, -0.08, -0.05 + Math.sin(t * 2) * 0.05, Math.sin(t * 0.7) * 0.2],
  needs: t => [0.5, 3.0, Math.sin(t * 7) * 0.3, 0, 0.15, Math.sin(t * 1.5) * 0.45],
  // Hit by a dart: hands off the keyboard, looking up.
  hit: t => [0.7, 0.7, 0, 0.12, -0.25, Math.sin(t * 22) * 0.12],
  shot: t => [3.0, 3.0, 0, 0, 0.1, Math.sin(t * 30) * 0.05],
  rest: t => [0.15, 0.15, 0, 0.22, 0.12 + Math.sin(t * 1.2) * 0.05, 0],
};
export function animate(f, pose, t, dt) {
  const [L, R, wave, lean, nod, look] = (POSES[pose] ?? POSES.rest)(t), k = 1 - Math.exp(-dt * 9), to = (o, p, v) => { o[p] += (v - o[p]) * k; };
  to(f.L.rotation, 'x', L); to(f.R.rotation, 'x', R); to(f.R.rotation, 'z', wave); to(f.body.rotation, 'x', lean); to(f.head.rotation, 'x', nod); to(f.head.rotation, 'y', look);
}

const metal = { metalness: 0.2, roughness: 0.5 }, inHand = (g, scale) => { g.children.forEach(m => { m.castShadow = false; }); g.scale.setScalar(scale); return g; };
export function pistol() {
  const g = new THREE.Group();
  g.add(box(0.06, 0.09, 0.38, '#8d939c', 0, 0.03, -0.05, metal), box(0.055, 0.05, 0.3, '#3a3d44', 0, -0.03, -0.02, metal), box(0.06, 0.2, 0.09, '#5a3a24', 0, -0.13, 0.1, metal));
  return inHand(g, 0.62);
}
// Lies along z, tip at -z, and is also what sticks out of whoever was hit.
export function dart() {
  const g = new THREE.Group(), foam = post(0.022, 0.13, '#ff7a1a', 0, 0, 0.03), tip = post(0.024, 0.035, '#2f6fd0', 0, 0, -0.05); foam.rotation.x = tip.rotation.x = Math.PI / 2;
  g.add(foam, tip); return inHand(g, 1);
}
// A toy, so nobody takes it for the one that ends a session.
export function dartGun() {
  const g = new THREE.Group(), barrel = post(0.04, 0.16, '#ff7a1a', 0, 0.04, -0.3), loaded = dart(); barrel.rotation.x = Math.PI / 2; loaded.position.set(0, 0.04, -0.37);
  g.add(box(0.09, 0.14, 0.34, '#2f8fe0', 0, 0.03, -0.05), box(0.095, 0.035, 0.3, '#ffd23f', 0, 0.05, -0.05), barrel, loaded, box(0.065, 0.2, 0.09, '#ff7a1a', 0, -0.13, 0.08), box(0.04, 0.05, 0.1, '#ffd23f', 0, 0.12, 0.02));
  return inHand(g, 0.62);
}
export function shotgun() {
  const g = new THREE.Group(); for (const x of [-0.032, 0.032]) { const b = post(0.03, 0.62, '#6f757e', x, 0.045, -0.3, metal); b.rotation.x = Math.PI / 2; g.add(b); }
  const stock = box(0.075, 0.13, 0.34, '#7a4a26', 0, -0.055, 0.25); stock.rotation.x = -0.3;
  g.add(box(0.11, 0.12, 0.2, '#3a3d44', 0, 0.01, 0.05, metal), box(0.1, 0.07, 0.24, '#7a4a26', 0, -0.02, -0.28), stock); return inHand(g, 0.68);
}
