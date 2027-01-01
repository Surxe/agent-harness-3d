// Starts the real server and page against the fake CLI, in a headless browser with software 3D.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const until = async (fn, what = String(fn), ms = 15_000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`Timed out waiting for: ${what}`); await new Promise(r => setTimeout(r, 40)); } };

export function browserPath() {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = path.join(os.homedir(), '.cache/ms-playwright');
  return fs.readdirSync(cache).filter(d => /^chromium-\d+$/.test(d)).sort().reverse().flatMap(d => fs.readdirSync(path.join(cache, d)).map(s => path.join(cache, d, s, 'chrome'))).find(fs.existsSync);
}
export function launch(gpu = false) {
  // A DISPLAY this user cannot open stops Chrome from starting its graphics, even headless.
  const env = { ...process.env }; delete env.DISPLAY; delete env.WAYLAND_DISPLAY;
  return chromium.launch({ executablePath: browserPath(), env, args: gpu ? ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
}

export async function start({ prompts = [], motion = 'instant', query = '', gpu = false, state = {} } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'office-page-'))), project = path.join(dir, 'projects/demo');
  fs.mkdirSync(project, { recursive: true }); fs.mkdirSync(path.join(dir, 'agents'));
  // Its own copy of the built page: a test that changes it must not reload the pages of tests running beside it.
  fs.cpSync(path.join(HERE, '../../dist'), path.join(dir, 'dist'), { recursive: true });
  const setState = s => fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ live: true, ...s })); setState(state);
  for (const k of ['OFFICE_PROJECTS_DIR', 'OFFICE_CONFIG']) delete process.env[k]; // A worker running these tests can inherit them.
  Object.assign(process.env, { FAKE: dir, OFFICE_CLAUDE: path.join(HERE, '../fake-claude.js'), OFFICE_GH: path.join(HERE, '../fake-gh.js'), OFFICE_STATE_DIR: path.join(dir, 'state'), OFFICE_DIST: path.join(dir, 'dist'), OFFICE_PROJECT: project, XDG_CONFIG_HOME: path.join(dir, 'config'), CLAUDE_CONFIG_DIR: path.join(dir, 'claude') });
  const core = await import('../../src/core/workers.js'), { serve } = await import('../../src/server/index.js');
  const ids = []; for (const p of prompts) ids.push((await core.hire({ prompt: p })).id);
  const server = await serve({ port: 0, log: () => {} }), browser = await launch(gpu), page = await (await browser.newContext({ viewport: { width: 1280, height: 760 } })).newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); await page.addInitScript(m => { localStorage.motion ??= m; }, motion);
  await page.goto(server.link); if (query) await page.goto(new URL(query, server.link).href);
  const office = {
    dir, project, core, ids, page, errors, server, setState,
    eval: fn => page.evaluate(fn), key: (...ks) => ks.reduce((p, k) => p.then(() => page.keyboard.press(k)), Promise.resolve()),
    cur: () => page.evaluate(() => window.office?.cur), debug: () => page.evaluate(() => window.office.room.debug),
    desk: () => page.evaluate(() => { const o = window.office; return o.room.moving || o.room.overview ? null : o.room.standing; }),
    atDesk: n => until(async () => (await office.desk()) === n, `standing at desk ${n}`),
    screen: () => page.evaluate(() => { const o = window.office; return o.typing ? (o.panes.get(o.cur)?.text() ?? '') : ''; }),
    sees: re => until(async () => re.test(await office.screen()), `the terminal to show ${re}`),
    agent: i => JSON.parse(fs.readFileSync(path.join(dir, 'agents', `${i}.json`))),
    shot: name => (process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) }) : null),
    async stop() { await browser.close(); await office.server.close(); fs.rmSync(dir, { recursive: true, force: true }); },
  };
  await page.waitForFunction(() => window.office?.workers && document.querySelector('select[name=project] option'), null, { polling: 50 });
  if (ids.length) await until(() => office.cur(), 'a worker to be selected');
  return office;
}
