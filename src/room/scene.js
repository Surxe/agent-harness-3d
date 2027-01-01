// Draws the Bullpen. It is told who works here and where to look, and owns nothing else.
import * as THREE from 'three';
import { BACK_Z, GAP, deskPose, farPairsFor, isFar, overviewOf, pairsFor, viewOf } from './desks.js';
import { animate, ball, box, dart, dartGun, person, pistol, post, shotgun } from './figures.js';
import { canvasTexture, drawScreen, drawSign } from './monitors.js';
import { createServerRoom } from './server.js';
import { SPEEDS, plan } from './travel.js';

const SCREEN = { x: 0.35, y: 1.72, z: -0.75, w: 1.9, h: 1.14 }, SEAT = { x: -0.72, z: 0.25 }, TALL = 5, FRONT = -3, REAR = BACK_Z + 3;

export function createRoom(parent, { onPick, onArrive }) {
  const gl = new THREE.WebGLRenderer({ antialias: true }); // Throws without WebGL; the page then stays flat.
  gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFShadowMap; gl.toneMapping = THREE.ACESFilmicToneMapping; parent.append(gl.domElement);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.05, 400); scene.background = new THREE.Color('#b9c4cc'); scene.add(camera);
  scene.add(new THREE.HemisphereLight('#ffffff', '#8a7a66', 1.5));
  const sun = new THREE.DirectionalLight('#fff1d8', 2.2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, far: 50 }); scene.add(sun, sun.target);

  // ---- the building. One-sided walls, so the overview can look in from outside.
  const slab = (color, w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ color, roughness: 0.9 })); m.scale.set(w, h, 1); m.receiveShadow = true; scene.add(m); return m; };
  const floor = slab('#6d7f86', 1, REAR - FRONT), aisle = slab('#c08a4a', 1, 1.5), front = slab('#e8e0d0', 1, TALL), rear = slab('#e8e0d0', 1, TALL), plain = new THREE.Color('#d8cfbd'), left = slab('#d8cfbd', REAR - FRONT, TALL), right = slab('#d8cfbd', REAR - FRONT, TALL);
  floor.rotation.x = aisle.rotation.x = -Math.PI / 2; rear.rotation.y = Math.PI; left.rotation.y = Math.PI / 2; right.rotation.y = -Math.PI / 2;
  const plants = [0, 1].map(() => { const g = new THREE.Group(); for (const z of [FRONT + 0.8, REAR - 0.8]) { g.add(post(0.28, 0.6, '#b5563a', 0, 0.3, z)); for (let i = 0; i < 5; i++) g.add(ball(0.32, '#3f8a4c', Math.sin(i * 1.3) * 0.25, 0.9 + i * 0.18, z + Math.cos(i * 1.3) * 0.25)); } scene.add(g); return g; });
  const START = -2.9, there = createServerRoom(scene, slab, { start: START, front: FRONT, rear: REAR, tall: TALL }); let wall = 0, wallTo = 0, end = START, endTo = START;
  // Each room grows at its own far end, so neither ever moves the other's desks.
  function buildFar(x) { end = x; there.build(x); left.position.x = x; left.material.color.copy(x < START ? there.wallColor : plain); }
  function build(x) {
    const w = x - START, mid = (x + START) / 2, z = (FRONT + REAR) / 2; wall = x;
    for (const m of [floor, aisle, front, rear]) { m.scale.x = w; m.position.x = mid; }
    floor.position.set(mid, 0, z); aisle.position.set(mid, 0.01, BACK_Z / 2); front.position.set(mid, TALL / 2, FRONT); rear.position.set(mid, TALL / 2, REAR); left.position.set(end, TALL / 2, z); right.position.set(x, TALL / 2, z);
    plants[0].position.x = START + 0.7; plants[1].position.x = x - 0.7;
  }

  // ---- desks
  const windowShape = new THREE.PlaneGeometry(2.2, 1.7), windowPaint = new THREE.MeshStandardMaterial({ color: '#bfe2f5', emissive: '#9fd4f0', emissiveIntensity: 0.5 });
  const near = [], far = [], all = () => [...near, ...far];
  function addDesk(n) {
    const g = new THREE.Group(), p = deskPose(n); g.position.set(p.x, 0, p.z); g.rotation.y = p.turned ? Math.PI : 0;
    const [top, leg] = isFar(n) ? ['#7d8a94', '#4d5963'] : ['#c79a63', '#8d6a40'];
    g.add(box(2.5, 0.07, 0.95, top, 0, 0.76, -0.55), box(0.08, 0.76, 0.85, leg, -1.18, 0.38, -0.55), box(0.08, 0.76, 0.85, leg, 1.18, 0.38, -0.55), box(0.1, 0.4, 0.08, '#333333', 0.35, 0.95, -0.82), box(0.55, 0.03, 0.2, '#30333a', SEAT.x, 0.81, -0.25), post(0.05, 0.12, '#d9534f', -1.05, 0.86, -0.5));
    if (isFar(n)) g.add(there.racks()); else { const pane = new THREE.Mesh(windowShape, windowPaint); pane.position.set(0, 3.3, -2.98); g.add(pane); }
    g.add(box(SCREEN.w + 0.1, SCREEN.h + 0.1, 0.07, '#17181c', SCREEN.x, SCREEN.y, SCREEN.z - 0.045));
    const screen = canvasTexture(1000, 600), sign = canvasTexture(512, 160);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN.w, SCREEN.h), new THREE.MeshBasicMaterial({ map: screen.map, toneMapped: false })); face.position.set(SCREEN.x, SCREEN.y, SCREEN.z);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.375), new THREE.MeshBasicMaterial({ map: sign.map, toneMapped: false, transparent: true, side: THREE.DoubleSide })); plate.position.set(SCREEN.x, SCREEN.y + 0.83, SCREEN.z);
    g.add(face, plate); g.traverse(o => { o.userData.desk = n; }); scene.add(g); g.updateMatrixWorld();
    const d = { n, g, screen, sign, face, plate, worker: null, figure: null, drop: 0, drawn: '', signed: '' }; drawScreen(screen, null); return d;
  }
  function removeDesk(d) { scene.remove(d.g); for (const m of [d.face, d.plate]) { m.geometry.dispose(); m.material.map.dispose(); m.material.dispose(); } }

  let standing = 0, workers = [], fresh = true; const screens = new Map(), shot = new Map();
  function sync(list) {
    workers = list.filter(w => w.desk !== null);
    const taken = workers.map(w => w.desk), pairs = pairsFor(taken, standing), farPairs = farPairsFor(taken, standing), away = workers.filter(w => isFar(w.desk));
    while (near.length < pairs * 2) near.push(addDesk(near.length));
    while (near.length > pairs * 2) removeDesk(near.pop());
    while (far.length < farPairs * 2) far.push(addDesk(-1 - far.length));
    while (far.length > farPairs * 2) removeDesk(far.pop());
    wallTo = (pairs - 1) * GAP + 2.9; endTo = farPairs ? START - farPairs * GAP - 2.9 : START; if (fresh) { build(wallTo); buildFar(endTo); }
    there.sync({ name: [...new Set(away.map(w => w.host))].join(', '), on: away.some(w => w.status !== 'away') });
    for (const d of all()) {
      const w = workers.find(x => x.desk === d.n) ?? null;
      if (d.worker?.id !== w?.id) {
        if (d.figure) { const by = shot.get(d.worker.id); if (by) burst(d, by); shot.delete(d.worker.id); d.g.remove(d.figure.g); d.figure = null; }
        if (w) { d.figure = person(w.name, { far: isFar(d.n) }); d.figure.g.position.set(SEAT.x, 0, SEAT.z); d.figure.g.traverse(o => { o.userData.desk = d.n; }); d.g.add(d.figure.g); d.drop = fresh ? 0 : 1; }
        d.drawn = '';
      }
      d.worker = w; const s = JSON.stringify([w?.id, w?.status, w?.title, w?.parentName, w?.prs]); if (s !== d.signed) { d.signed = s; d.says = drawSign(d.sign, w); } redraw(d);
    }
    fresh = false;
    for (const id of screens.keys()) if (!workers.some(w => w.id === id)) screens.delete(id);
  }
  function redraw(d) { const s = d.worker && screens.get(d.worker.id), key = `${d.worker?.id}${s?.stamp ?? ''}`; if (key !== d.drawn) { d.drawn = key; drawScreen(d.screen, d.worker, s); } }
  let stamp = 0;
  function setScreen(id, screen) { screens.set(id, { ...screen, stamp: ++stamp }); const d = all().find(x => x.worker?.id === id); if (d) redraw(d); }

  // ---- camera
  const pose = {}; let trip = null, overview = true, speed = 'smooth', busy = false;
  const above = () => overviewOf(near.length / 2, camera.aspect, camera.fov, far.length / 2);
  function travel(to, blend) { const p = plan({ ...pose }, to, speed, blend); trip = { p, t: 0 }; if (!p.duration) step(0); }
  function goTo(n) { const blend = overview; overview = false; standing = n; sync(workers); travel(viewOf(n), blend); }
  function look(on) { overview = on; travel(on ? above() : viewOf(standing), true); }
  function step(dt) { if (!trip) return; trip.t += dt; Object.assign(pose, trip.p.at(trip.t)); if (trip.t >= trip.p.duration) { trip = null; if (!overview) onArrive(standing); } }

  // ---- guns
  const guns = { dart: dartGun(), pistol: pistol(), shotgun: shotgun() }, KICK = { dart: 0.35, pistol: 1, shotgun: 1.9 }, darts = []; let held = 'pistol';
  const flash = new THREE.PointLight('#ffc070', 0, 8), bits = []; let recoil = 0; flash.position.set(0.2, -0.1, -1); camera.add(...Object.values(guns), flash);
  const bitShape = new THREE.BoxGeometry(1, 1, 1);
  function shoot(id, by) {
    recoil = KICK[by]; if (by !== 'dart') { shot.set(id, by); flash.intensity = by === 'shotgun' ? 70 : 30; return; }
    const f = all().find(d => d.worker?.id === id)?.figure; if (!f) return;
    // It flies to the head and hangs there for a moment.
    const m = dart(); camera.updateMatrixWorld(); m.position.copy(camera.localToWorld(new THREE.Vector3(0.28, -0.14, -0.9))); scene.add(m); darts.push({ m, f, from: m.position.clone(), t: 0 });
  }
  const FLY = 0.28, STUCK = 2.6, aim = new THREE.Vector3();
  function fly(dt) {
    for (let i = darts.length - 1; i >= 0; i--) {
      const d = darts[i], was = d.t; d.t += dt; if (d.t > FLY + STUCK || !d.f.g.parent) { d.m.removeFromParent(); darts.splice(i, 1); continue; }
      if (d.t < FLY) { d.f.head.getWorldPosition(aim).y += 0.2; d.m.position.lerpVectors(d.from, aim, d.t / FLY); d.m.position.y += Math.sin((d.t / FLY) * Math.PI) * 0.12; d.m.lookAt(d.m.position.clone().multiplyScalar(2).sub(aim)); }
      else if (was < FLY || d.m.parent === scene) { const side = d.f.head.worldToLocal(d.from.clone()).setY(0).normalize().multiplyScalar(0.2).setY(0.22); d.f.head.add(d.m); d.m.position.copy(side); d.m.rotation.set(0, Math.atan2(side.x, side.z), 0); }
    }
  }
  function spare(id) { shot.delete(id); }
  function burst(d, by) {
    const at = d.figure.g.localToWorld(new THREE.Vector3(0, 0.9, 0)), away = at.clone().sub(camera.position).setY(0).normalize();
    const mats = [d.figure.shirt, '#f4efe2'].map(color => new THREE.MeshStandardMaterial({ color }));
    for (let i = 0; i < (by === 'shotgun' ? 110 : 46); i++) { const m = new THREE.Mesh(bitShape, mats[i % 3 ? 0 : 1]); m.position.copy(at).add(new THREE.Vector3().randomDirection().multiplyScalar(0.3)); scene.add(m); bits.push({ m, v: new THREE.Vector3().randomDirection().multiplyScalar(by === 'shotgun' ? 3.6 : 2.4).addScaledVector(away, by === 'shotgun' ? 3.2 : 1.5).setY(1 + Math.random() * 3), life: 1.6, size: 0.05 + Math.random() * 0.09 }); }
  }

  // ---- input
  const mouse = new THREE.Vector2(), drift = new THREE.Vector2(), ray = new THREE.Raycaster();
  const point = e => { const r = gl.domElement.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2); };
  gl.domElement.addEventListener('pointermove', e => mouse.copy(point(e)));
  gl.domElement.addEventListener('pointerdown', e => { ray.setFromCamera(point(e), camera); const hit = ray.intersectObjects(all().map(d => d.g)).find(h => h.object.userData.desk !== undefined); if (hit) onPick(hit.object.userData.desk, overview); });

  function resize() { const { clientWidth: w, clientHeight: h } = parent; if (!w || !h) return; gl.setPixelRatio(Math.min(devicePixelRatio, 2)); gl.setSize(w, h); camera.aspect = w / h; camera.fov = camera.aspect < 1.3 ? 72 : 60; camera.updateProjectionMatrix(); if (overview && !trip) Object.assign(pose, above()); }
  new ResizeObserver(resize).observe(parent);
  build(wallTo = (pairsFor([]) - 1) * GAP + 2.9);
  while (near.length < pairsFor([]) * 2) near.push(addDesk(near.length)); buildFar(START);
  resize(); Object.assign(pose, above());

  let last = performance.now(), frames = 0, skipped = 0;
  gl.setAnimationLoop(now => {
    // With a terminal in front there is little to see, so save the GPU.
    if (busy && !trip && now - skipped < 100) return; skipped = now;
    const passed = Math.min(1, (now - last) / 1000), dt = Math.min(0.1, passed), t = now / 1000; last = now; frames++;
    step(dt); if (Math.abs(wall - wallTo) > 0.01) build(speed === 'instant' ? wallTo : wall + (wallTo - wall) * (1 - Math.exp(-dt * 6)));
    if (end !== endTo) { const x = end + (endTo - end) * (1 - Math.exp(-dt * 6)); buildFar(speed === 'instant' || Math.abs(endTo - x) < 0.01 ? endTo : x); }
    const still = SPEEDS[speed] === 0 || busy || overview; drift.lerp(still ? new THREE.Vector2() : mouse, 1 - Math.exp(-dt * 6));
    camera.position.set(pose.x, pose.y, pose.z); camera.rotation.set(pose.pitch + drift.y * 0.05, pose.yaw - drift.x * 0.08, 0, 'YXZ');
    sun.target.position.set(pose.x, 0, BACK_Z / 2); sun.position.set(pose.x - 4, 14, BACK_Z / 2 + 2);
    for (const d of all()) {
      if (d.figure) { animate(d.figure, shot.has(d.worker.id) ? 'shot' : darts.some(x => x.f === d.figure && x.t > FLY && x.t < FLY + 0.9) ? 'hit' : d.worker.status, t + d.n * 7, dt); d.drop = Math.max(0, d.drop - dt * 2.2); d.figure.g.position.y = d.drop * d.drop * 3; }
      // Signs turn to face you from above, where the monitors cannot be read.
      if (overview) { d.plate.quaternion.copy(d.g.quaternion).invert().multiply(camera.quaternion); d.plate.scale.setScalar(Math.min(2.3, Math.max(1.5, pose.y / 6))); } else { d.plate.quaternion.identity(); d.plate.scale.setScalar(1); }
    }
    fly(passed); recoil *= Math.exp(-dt * 9); flash.intensity *= Math.exp(-dt * 22); const gun = guns[held]; for (const g of Object.values(guns)) g.visible = g === gun && !overview && !busy; gun.rotation.set(0.05 + recoil * 0.5, 0.42, 0); gun.position.set(0.3, -0.17 + Math.sin(t * 1.4) * 0.003, -0.62 + recoil * 0.12);
    for (let i = bits.length - 1; i >= 0; i--) { const b = bits[i]; b.life -= dt; b.v.y -= 7 * dt; b.m.position.addScaledVector(b.v, dt); b.m.rotation.x += 6 * dt; b.m.rotation.y += 8 * dt; b.m.scale.setScalar(Math.max(0.001, b.size * Math.min(1, b.life * 3))); if (b.life <= 0) { scene.remove(b.m); bits.splice(i, 1); } }
    gl.render(scene, camera);
  });

  return {
    sync, setScreen, goTo, look, shoot, spare,
    set speed(v) { speed = v; }, set busy(v) { busy = v; }, set gun(v) { held = v; },
    get overview() { return overview; }, get standing() { return standing; }, get moving() { return !!trip; },
    // What the headless tests look at.
    get debug() { return { pose: { ...pose }, desks: near.length, far: { desks: far.length, wall: end, wallTo: endTo, ...there.debug }, seated: all().filter(d => d.figure).map(d => ({ desk: d.n, name: d.worker.name, sign: d.says, far: isFar(d.n) })), where: n => { const p = all().find(d => d.n === n).face.getWorldPosition(new THREE.Vector3()).project(camera); return { x: (p.x + 1) / 2, y: (1 - p.y) / 2 }; }, screens: [...screens.keys()], wall, wallTo, frames, bits: bits.length, gun: Object.keys(guns).filter(k => guns[k].visible).join(), darts: darts.map(d => (d.m.parent === scene ? 'flying' : 'stuck')), calls: gl.info.render.calls }; },
  };
}
