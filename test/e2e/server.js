// A real worker on the real server, over real ssh, on a page of its own. OFFICE_E2E_SERVER names a repo there that Claude trusts.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.OFFICE_E2E_SERVER ?? 'home-server:/srv/dev/repos/home-server', [host, repo] = TARGET.split(/:(.*)/), root = path.dirname(repo), trash = path.join(root, `.office-e2e-${Date.now().toString(36)}`);
export const serverConfig = { host, project: path.dirname(root), projectsDir: root, trash };

export async function serverReal({ office, browser, core, claude, hired, ok, until }) {
  const ssh = script => execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', host, script], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try { ssh('true'); } catch { return console.log(`SKIP  workers on a server: ${host} cannot be reached`); }
  const before = ssh(`git -C ${repo} worktree list`), others = ssh(`bash -lc 'claude agents --json --all'`), page = await (await browser.newContext()).newPage(); await page.addInitScript(() => { localStorage.motion ??= 'instant'; });
  await page.goto(office.link); const text = () => page.evaluate(() => window.office?.panes.get(window.office.cur)?.text() ?? ''), sees = (re, ms) => until(async () => re.test(await text()), ms), me = id => page.evaluate(i => window.office.workers.find(w => w.id === i), id);
  ok('the server\'s repos can be picked', await until(() => page.evaluate(v => [...document.querySelectorAll('#hire option')].some(o => o.value === v), TARGET)));
  const r = await page.evaluate(b => fetch('/api/hire', { method: 'POST', body: JSON.stringify(b) }).then(x => x.json()), { project: TARGET, model: 'haiku', permissionMode: 'manual', prompt: 'Use the Bash tool to run exactly: hostname > office-e2e.txt' }); if (!r.id) return ok('a worker is hired on the server', false, r.error); hired.push(r.id);
  const home = `${repo}/.claude/worktrees/${r.name}`; ok('a worker is hired on the server, in its own tree', ssh(`git -C ${repo} worktree list`).includes(home) && !(await claude.list()).some(s => s.id === r.id));
  ok('its question shows here', await until(async () => (await me(r.id))?.status === 'needs', 40_000)); await page.click(`nav [data-id="${r.id}"]`); await until(() => page.evaluate(() => !window.office.room.moving)); await page.keyboard.press('Enter');
  ok('and can be answered in its terminal', await sees(/do you want to proceed/i, 10_000)); await page.keyboard.press('Enter'); ok('it shows as finished, with its title', await until(async () => { const w = await me(r.id); return w?.status === 'done' && w.title; }, 40_000), (await me(r.id))?.title); ok('it ran on the server', ssh(`cat ${home}/office-e2e.txt`) === ssh('hostname'));
  // ssh ends with 255 when told to stop, as it does when the connection breaks.
  const viewers = () => fs.readdirSync('/proc').filter(p => /^\d+$/.test(p)).filter(p => { try { const c = fs.readFileSync(`/proc/${p}/cmdline`, 'utf8'); return c.startsWith('ssh\0') && c.includes(`claude attach ${r.id}`); } catch { return false; } }).map(Number), [was] = viewers(); process.kill(was, 'SIGTERM');
  ok('a broken connection joins again by itself', await until(() => viewers().some(p => p !== was) && page.evaluate(() => window.office.panes.get(window.office.cur).ready), 15_000) && (await sees(/[❯>]/)) && (await me(r.id)).status === 'done');
  const kept = await core.fire(r.id); ok('unsaved work there keeps its tree', /uncommitted/.test(kept.kept), kept.kept); ssh(`rm ${home}/office-e2e.txt`); const left = await core.release(r.id);
  ok('without it the tree goes to the trash there, and the repo is as it was', !left && ssh(`git -C ${repo} worktree list`) === before && ssh(`ls ${trash}`).includes(r.name), left ?? ''); ssh(`rm -rf ${trash}`);
  const ids = j => JSON.parse(j).map(s => s.id ?? s.sessionId).sort().join(); ok('the sessions that were there are untouched', ids(ssh(`bash -lc 'claude agents --json --all'`)) === ids(others)); await page.context().close();
}
