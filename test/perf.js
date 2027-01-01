// Frame rate with many workers on this machine's real GPU, still headless. Not part of the GitHub check.
import fs from 'node:fs';
import path from 'node:path';
import { makeFar } from './far.js';
import { start } from './page/office.js';
import { monitorReads } from './page/pixels.js';
const count = Number(process.argv[2] ?? 20), o = await start({ prompts: Array.from({ length: count }, (_, i) => `${i % 3 ? 'work' : 'finish'} ${i}`), motion: 'smooth', gpu: true }), s = makeFar(o.dir);
// Some of them on a server, so both rooms are drawn.
fs.mkdirSync(path.join(o.dir, 'config/agent-office'), { recursive: true }); fs.writeFileSync(path.join(o.dir, 'config/agent-office/config.json'), JSON.stringify({ server: s.config })); const far = []; for (let i = 0; i < 6; i++) far.push((await o.core.hire({ project: 'far:', prompt: `finish there ${i}` })).id);
await o.page.waitForFunction(() => window.office.room.debug.far.desks === 6, null, { polling: 100 });
const rate = async (name, act) => {
  const run = o.eval(() => new Promise(done => { const gaps = []; let was = performance.now(); const end = was + 4000; (function tick() { requestAnimationFrame(now => { gaps.push(now - was); was = now; now < end ? tick() : done(gaps.slice(5).sort((a, b) => a - b)); }); })(); }));
  await act(); const gaps = await run, worst = gaps[Math.floor(gaps.length * 0.99)], fps = Math.round((gaps.length / gaps.reduce((a, b) => a + b, 0)) * 1000);
  console.log(`${worst <= 17 ? 'PASS' : 'FAIL'}  ${name}: ${fps} frames a second, slowest 1% take ${worst.toFixed(1)} ms`); if (worst > 17) process.exitCode = 1;
};
console.log(`${count} workers here and 6 on a server, drawn by ${await o.eval(() => { const g = document.createElement('canvas').getContext('webgl2'); return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL); })}`);
await o.atDesk(0);
// Real graphics have shown black monitors that software graphics did not.
for (const id of [...o.ids.slice(0, 6), ...far.slice(0, 2)]) { await o.page.click(`nav [data-id="${id}"]`); await monitorReads(o.page); } console.log('PASS  monitors are readable');
await rate('standing still', async () => {});
await rate('walking', async () => { for (let i = 0; i < 6; i++) { await o.key('Tab'); await o.page.waitForTimeout(650); } });
await o.key('o'); await rate('overview', async () => {}); await o.shot('perf-overview');
console.log(`${(await o.debug()).calls} draw calls`); await o.stop(); process.exit();
