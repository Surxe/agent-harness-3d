import * as THREE from 'three';
import { heading, merges } from '../shared/describe.js';
import { STATUS } from '../web/status.js';

const FONT = '"DejaVu Sans Mono", "Liberation Mono", monospace', W = 1000, H = 600;
// Kept in normal memory: a GPU-backed canvas can reach the 3D scene as solid black.
export function canvasTexture(w, h) {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }), map };
}

// The worker's real screen, as large as its width allows. If it is too tall the bottom stays in view, because
// that is where the prompt is. Before the first screen arrives it shows the task.
export function drawScreen({ ctx, map }, worker, screen) {
  ctx.fillStyle = '#16161a'; ctx.fillRect(0, 0, W, H); ctx.textBaseline = 'top'; map.needsUpdate = true;
  if (!worker) return;
  if (!screen) { ctx.font = `26px ${FONT}`; ctx.fillStyle = '#85817a'; wrap(worker.prompt || 'No prompt yet', 58).slice(0, 14).forEach((l, i) => ctx.fillText(l, 30, 30 + i * 36)); return; }
  const cw = Math.max((W - 30) / screen.cols, 6.5), ch = cw * 2, end = screen.rows.findLastIndex(r => r.length) + 1;
  const rows = screen.rows.slice(Math.max(0, end - Math.floor((H - 24) / ch)), end);
  ctx.font = `${cw / 0.602}px ${FONT}`;
  rows.forEach((runs, y) => { for (const [x, text, fg, bg, dim] of runs) {
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(15 + x * cw, 12 + y * ch, text.length * cw, ch); }
    ctx.globalAlpha = dim ? 0.6 : 1; ctx.fillStyle = fg ?? '#d6d3cd'; ctx.fillText(text, 15 + x * cw, 12 + y * ch + ch * 0.1); ctx.globalAlpha = 1;
  } });
}
const wrap = (s, n) => s.split('\n').flatMap(l => l.match(new RegExp(`.{1,${n}}(\\s|$)|.{1,${n}}`, 'g')) ?? ['']);

// Claude's title, on two lines if it needs them, over the short name and who hired this worker.
export function drawSign({ ctx, map }, worker) {
  const s = STATUS[worker?.status], font = (px, bold) => { ctx.font = `${bold ? 'bold ' : ''}${px}px "DejaVu Sans", sans-serif`; };
  ctx.clearRect(0, 0, 512, 160); map.needsUpdate = true; if (!s) return [];
  ctx.fillStyle = s.color; ctx.beginPath(); ctx.roundRect(2, 2, 508, 156, 22); ctx.fill();
  ctx.fillStyle = '#101014'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const text = `${s.icon} ${heading(worker)}`, fits = t => ctx.measureText(t).width <= 480, mark = merges(worker), under = [worker.title && worker.name, mark ? `✓ ${mark.replace(' pull requests', '')}` : worker.parentName && `hired by ${worker.parentName}`].filter(Boolean).join(' · ');
  let px = 50, lines = [text]; font(px, true);
  while (!fits(text) && px > 38) font(--px, true);
  if (!fits(text)) { font(px = 36, true); lines = twoLines(text, fits); }
  const middle = under ? 62 : 82; lines.forEach((l, i) => ctx.fillText(l, 256, middle + (i - (lines.length - 1) / 2) * 42, 480));
  if (under) { font(28); ctx.fillText(under, 256, 130, 480); }
  return under ? [...lines, under] : lines;
}
export function twoLines(text, fits) {
  if (fits(text)) return [text];
  const words = text.split(' '); let n = words.length; while (n > 1 && !fits(words.slice(0, n).join(' '))) n--;
  const cut = t => { if (fits(t)) return t; while (t && !fits(`${t}…`)) t = t.slice(0, -1); return `${t.trimEnd()}…`; };
  // The icon alone on a line would say nothing.
  if (n === 1) return [cut(text)];
  return [words.slice(0, n).join(' '), cut(words.slice(n).join(' '))];
}
