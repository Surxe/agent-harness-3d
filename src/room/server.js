// What makes the server room look like one: racks instead of windows, a darker floor, and a glass wall with a door to the office.
import * as THREE from 'three';
import { BACK_Z } from './desks.js';
import { box } from './figures.js';
import { canvasTexture } from './monitors.js';

const DOOR = { from: 0.9, to: 3.5, h: 2.5 }, RACK = { w: 0.95, h: 2.35, d: 0.6 }, LOW = 1, THICK = 0.1, NAME = { w: 4, h: 0.62 };

// The front of a rack. No colour here is one that stands for a status.
function rackFront() {
  const t = canvasTexture(256, 640), { ctx } = t; ctx.fillStyle = '#12171b'; ctx.fillRect(0, 0, 256, 640);
  for (let i = 0; i < 15; i++) {
    const y = 14 + i * 41; ctx.fillStyle = i % 4 === 3 ? '#1b2329' : '#27323a'; ctx.fillRect(12, y, 232, 35);
    ctx.fillStyle = '#10161a'; for (let x = 0; x < 9; x++) ctx.fillRect(84 + x * 16, y + 9, 9, 17);
    ctx.fillStyle = '#8ff5ea'; for (let x = 0; x < 3; x++) if ((i * 7 + x * 5) % 4) ctx.fillRect(24 + x * 17, y + 13, 9, 9);
  }
  return t.map;
}

export function createServerRoom(scene, slab, { start, front, rear, tall }) {
  const wallColor = new THREE.Color('#8fa3ad'), deep = rear - front, mid = (front + rear) / 2, shell = new THREE.Group(); scene.add(shell);
  const floor = slab('#3d4a54', 1, deep), aisle = slab('#55707a', 1, 1.5), walls = [slab('#8fa3ad', 1, tall), slab('#8fa3ad', 1, tall)];
  floor.rotation.x = aisle.rotation.x = -Math.PI / 2; walls[1].rotation.y = Math.PI; shell.add(floor, aisle, ...walls);

  // ---- the wall between. Walking along the aisle goes through the door, as the camera does.
  const glass = new THREE.MeshStandardMaterial({ color: '#a9dbe8', transparent: true, opacity: 0.22, roughness: 0.1, depthWrite: false });
  for (const [a, b] of [[front, DOOR.from], [DOOR.to, rear]]) {
    const z = (a + b) / 2, pane = new THREE.Mesh(new THREE.BoxGeometry(THICK / 3, DOOR.h - LOW, b - a), glass); pane.position.set(start, (DOOR.h + LOW) / 2, z);
    shell.add(box(THICK, LOW, b - a, '#5b6b75', start, LOW / 2, z), pane);
  }
  for (const z of [DOOR.from, DOOR.to]) shell.add(box(THICK * 1.4, DOOR.h, 0.1, '#2c363d', start, DOOR.h / 2, z));
  shell.add(box(THICK * 1.4, 0.22, deep, '#2c363d', start, DOOR.h + 0.11, mid));

  // ---- its name, painted on the aisle, where the overview reads it
  const sign = canvasTexture(1000, 155), plate = new THREE.Mesh(new THREE.PlaneGeometry(NAME.w, NAME.h), new THREE.MeshBasicMaterial({ map: sign.map, transparent: true, toneMapped: false }));
  plate.rotation.x = -Math.PI / 2; plate.position.set(start - 2.9, 0.02, BACK_Z / 2); shell.add(plate);
  let name = null, on = true;
  function write() {
    const { ctx, map } = sign; ctx.clearRect(0, 0, 1000, 155); ctx.fillStyle = on ? '#e9fbf9' : '#a5b0b6'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = 'bold 120px "DejaVu Sans", sans-serif'; ctx.fillText(name, 500, 80, 960); map.needsUpdate = true;
  }

  const front2 = rackFront(), lights = new THREE.MeshStandardMaterial({ map: front2, emissive: '#ffffff', emissiveMap: front2, emissiveIntensity: 1, roughness: 0.6 }), face = new THREE.PlaneGeometry(RACK.w - 0.08, RACK.h - 0.1);
  return {
    wallColor,
    // Two racks against the wall, left of the desk, where the monitor does not hide them.
    racks() { const g = new THREE.Group(); for (const x of [-1.93, -0.96]) { const f = new THREE.Mesh(face, lights); f.position.set(x, RACK.h / 2, -2.94 + RACK.d + 0.01); g.add(box(RACK.w, RACK.h, RACK.d, '#1d252b', x, RACK.h / 2, -2.94 + RACK.d / 2), f); } return g; },
    build(x) {
      shell.visible = x < start; const w = Math.max(0.001, start - x), m = (x + start) / 2;
      for (const s of [floor, aisle, ...walls]) { s.scale.x = w; s.position.x = m; }
      floor.position.set(m, 0, mid); aisle.position.set(m, 0.01, BACK_Z / 2); walls[0].position.set(m, tall / 2, front); walls[1].position.set(m, tall / 2, rear);
      plate.visible = w > NAME.w + 0.8;
    },
    // While the server is out of reach, its lights are out.
    sync(now) { if (!now.name || (now.name === name && now.on === on)) return; ({ name, on } = now); lights.emissiveIntensity = on ? 1 : 0; write(); },
    get debug() { return { shown: shell.visible, name, on }; },
  };
}
