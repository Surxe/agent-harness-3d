// A real worker on the real server, over real ssh, on a page of its own. OFFICE_E2E_SERVER names a repo there that Claude trusts.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { sweepThere } from '../../src/core/sweep.js';
import { gunsReal } from './guns.js';
import { rehireReal } from './rehire.js';
import { trim } from '../../src/core/trim.js';

const TARGET = process.env.OFFICE_E2E_SERVER ?? 'home-server:/srv/dev/repos/home-server', [host, repo] = TARGET.split(/:(.*)/), root = path.dirname(repo), trash = path.join(root, `.office-e2e-${Date.now().toString(36)}`);
export const serverConfig = { host, project: path.dirname(root), projectsDir: root, trash };

const ssh = script => execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', host, script], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
let used = false;
// After the last worker was fired, also when a check failed halfway. Only this run's own trash.
export function tidyServer() { if (used) try { ssh(`rm -rf ${trash}`); } catch { console.log(`NOTE  ${trash} is still on ${host}`); } }

export async function serverReal({ office, browser, core, claude, hired, ok, until, skip }) {
  try { ssh('true'); } catch { return skip(`workers on a server: ${host} cannot be reached`); }
  // Only a real answer shows that its login still works. Without one every worker there would just sit still.
  const answer = ssh(`bash -lc 'claude -p --model haiku --no-session-persistence "Reply with only the word: ready" 2>&1; true'`); if (/authenticat|log ?in/i.test(answer)) return skip(`workers on a server: Claude is signed out on ${host}`);
  used = true;
  const before = ssh(`git -C ${repo} worktree list`), others = ssh(`bash -lc 'claude agents --json --all'`), page = await (await browser.newContext()).newPage(); await page.addInitScript(() => { localStorage.motion ??= 'instant'; });
  await page.goto(office.link); const text = () => page.evaluate(() => window.office?.panes.get(window.office.cur)?.text() ?? ''), sees = (re, ms) => until(async () => re.test(await text()), ms), me = id => page.evaluate(i => window.office.workers.find(w => w.id === i), id);
  ok('the server\'s repos can be picked', await until(() => page.evaluate(v => [...document.querySelectorAll('#hire option')].some(o => o.value === v), TARGET)));
  const r = await page.evaluate(b => fetch('/api/hire', { method: 'POST', body: JSON.stringify(b) }).then(x => x.json()), { project: TARGET, model: 'haiku', permissionMode: 'manual', prompt: 'Use the Bash tool to run exactly: hostname > office-e2e.txt' }); if (!r.id) return ok('a worker is hired on the server', false, r.error); hired.push(r.id);
  const resting = core.hire({ project: TARGET, model: 'haiku', permissionMode: 'manual', prompt: 'Reply with only the word: ready' }).then(w => { hired.push(w.id); return w; }); resting.catch(() => {});
  const guns = gunsReal({ page, core, hired, ok, until, project: TARGET, run: ssh, where: 'on the server' }).catch(e => { ok('the guns on the server', false, e.message); });
  const rehired = rehireReal({ browser, office, core, claude, hired, ok, until, project: TARGET, where: 'on the server', run: ssh }).catch(e => { ok('bringing one back on the server', false, e.message); });
  const home = `${repo}/.claude/worktrees/${r.name}`; ok('a worker is hired on the server, in its own tree', ssh(`git -C ${repo} worktree list`).includes(home) && !(await claude.list()).some(s => s.id === r.id));
  ok('its question shows here', await until(async () => (await me(r.id))?.status === 'needs', 40_000)); await page.click(`nav [data-id="${r.id}"]`); await until(() => page.evaluate(() => !window.office.room.moving)); await page.keyboard.press('Enter');
  ok('and can be answered in its terminal', await sees(/do you want to proceed/i, 10_000)); await page.keyboard.press('Enter'); ok('it shows as finished, with its title', await until(async () => { const w = await me(r.id); return w?.status === 'done' && w.title; }, 40_000), (await me(r.id))?.title); ok('and its conversation there says so too', await until(() => claude.turnEnded(r.id))); ok('it ran on the server', ssh(`cat ${home}/office-e2e.txt`) === ssh('hostname'));
  // ssh ends with 255 when told to stop, as it does when the connection breaks.
  const viewers = () => fs.readdirSync('/proc').filter(p => /^\d+$/.test(p)).filter(p => { try { const c = fs.readFileSync(`/proc/${p}/cmdline`, 'utf8'); return c.startsWith('ssh\0') && c.includes(`claude attach ${r.id}`); } catch { return false; } }).map(Number), [was] = viewers(); process.kill(was, 'SIGTERM');
  ok('a broken connection joins again by itself', await until(() => viewers().some(p => p !== was) && page.evaluate(() => window.office.panes.get(window.office.cur).ready), 15_000) && (await sees(/[❯>]/)) && (await me(r.id)).status === 'done');
  // Nobody opens this one. Its branch is only said to be merged, and everything else in the repo is said not to be.
  const other = await resting, its = `${repo}/.claude/worktrees/${other.name}`, head = ssh(`git -C ${its} rev-parse HEAD`), lookup = async (_, branch) => (branch === `worktree-${other.name}` ? [{ number: 1, state: 'MERGED', headRefOid: head }] : []), one = async id => (await core.list()).find(w => w.id === id);
  ok('a second one there finishes', await until(async () => (await one(other.id)).status === 'done', 40_000)); const dry = await sweepThere(host, { dry: true }); ok('office trim --dry-run looks at every repo there, asking GitHub from here', dry.trees.some(t => t.dir === its && /^no pull request/.test(t.why)) && dry.trees.every(t => t.dir.includes('/.claude/worktrees/')) && ssh(`test -d ${its} && echo yes`) === 'yes', `${dry.trees.length} trees`);
  const swept = (await sweepThere(host, { projects: [repo], lookup })).trees.find(t => t.dir === its), moved = await until(async () => { const w = await one(other.id); return w.cwd === repo && w.running && w; }); ok('once merged, its tree goes there and it stays at its desk', swept.gone && moved?.desk < 0 && !ssh(`git -C ${repo} worktree list`).includes(its), swept.why ?? moved?.status); ok('its conversation is still there', /ready/i.test(await claude.logs(other.id, host))); ok('and it can be fired', !(await core.fire(other.id)).kept);
  await rehired; const shot = await guns; ok('what was discarded there is in the trash there', !!shot && ssh(`ls ${trash}/*-${shot}`).includes('commits.bundle'));
  const kept = await core.fire(r.id); ok('unsaved work there keeps its tree', /uncommitted/.test(kept.kept), kept.kept); ssh(`rm ${home}/office-e2e.txt`); const left = (await trim({ at: host })).includes(r.name) ? '' : (await one(r.id)).kept;
  ok('without it the tree goes to the trash there, and the repo is as it was', !left && ssh(`git -C ${repo} worktree list`) === before && ssh(`ls ${trash}`).includes(r.name), left ?? '');
  const ids = j => JSON.parse(j).map(s => s.id ?? s.sessionId).sort().join(); ok('the sessions that were there are untouched', ids(ssh(`bash -lc 'claude agents --json --all'`)) === ids(others)); await page.context().close();
}
