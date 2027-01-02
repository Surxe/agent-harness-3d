// Drives the page with real Claude workers (Haiku, tiny prompts). Uses OFFICE_E2E_PROJECT, which must be trusted.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunsReal } from './guns.js';
import { rehireReal } from './rehire.js';
import { reporter } from './report.js';
import { serverConfig, serverReal, tidyServer } from './server.js';
import { todosReal } from './todos.js';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'office-e2e-')), shots = process.env.OFFICE_E2E_SHOTS;
process.env.OFFICE_STATE_DIR = path.join(tmp, 'state'); process.env.OFFICE_PROJECT = process.env.OFFICE_E2E_PROJECT ?? process.cwd();
// Nothing here may touch real trees or the real trash. Moving needs the same disk, so this sits next to the repos.
const { resolveProject } = await import('../../src/core/projects.js'), near = fs.mkdtempSync(path.join(path.dirname((await resolveProject(process.env.OFFICE_PROJECT)).path), '.office-e2e-'));
process.env.OFFICE_TRASH_DIR = path.join(near, 'trash'); process.env.OFFICE_CONFIG = path.join(tmp, 'config.json'); fs.writeFileSync(process.env.OFFICE_CONFIG, JSON.stringify({ sweep: false, server: serverConfig }));
const { launch } = await import('../page/office.js'); const { serve } = await import('../../src/server/index.js'); const core = await import('../../src/core/workers.js'), claude = await import('../../src/core/claude.js'); const { homeTree, treeAt, vacate, whyKept } = await import('../../src/core/trees.js'), { afterMerges } = await import('../../src/core/after.js'), { defaultBranch, update } = await import('../../src/core/checkout.js'), { survey, sweep } = await import('../../src/core/sweep.js'), { contents } = await import('../../src/core/trash.js');

let failed = 0, passed = 0; const t0 = Date.now(), hired = [], skipped = [], report = reporter(), skip = what => { skipped.push(what); console.log(`SKIP  ${what}`); };
const ok = (name, pass, extra = '') => { if (pass) passed++; else failed++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); return pass; };
const until = async (fn, ms = 20_000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await new Promise(r => setTimeout(r, 100)); } };

let office = await serve({ port: 0, log: () => {} }); const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } }); await page.addInitScript(() => { localStorage.motion ??= 'instant'; }); page.on('pageerror', e => ok('no page errors', false, e.message));
const base = new URL(office.link).origin;
const screen = () => page.evaluate(() => office.panes.get(office.cur)?.text() ?? '');
const sees = (re, ms) => until(async () => re.test(await screen()), ms);
const status = (id, want, ms = 40_000) => until(() => page.evaluate(([i, s]) => office.workers.find(w => w.id === i && w.status === s), [id, want]), ms);
const pick = async id => { await page.click(`nav [data-id="${id}"]`); return openTerm(); };
const openTerm = async () => { await until(() => page.evaluate(() => office.cur && !office.room.moving)); if (!(await page.evaluate(() => office.typing))) await page.keyboard.press('Enter'); return sees(/\S/); };
const hire = async (prompt, permissionMode) => { const r = await page.evaluate(b => fetch('/api/hire', { method: 'POST', body: JSON.stringify(b) }).then(x => x.json()), { prompt, permissionMode, model: 'haiku', project: await page.locator('select[name=project]').inputValue() }); if (!r.id) throw new Error(r.error); hired.push(r.id); return r.id; };

// A pull request that was really squash-merged, in a throwaway clone.
async function sweepsReal() {
  const run = (cmd, ...a) => execFileSync(cmd, a, { encoding: 'utf8' }).trim(), clone = path.join(near, 'clone');
  const [pr] = JSON.parse(run('gh', 'pr', 'list', '--state', 'merged', '--limit', '1', '--json', 'number,headRefName,headRefOid')), g = (...a) => run('git', '-C', clone, ...a);
  run('git', 'clone', '-q', run('git', 'remote', 'get-url', 'origin'), clone); g('fetch', '-q', 'origin', `refs/pull/${pr.number}/head`);
  const tree = path.join(clone, '.claude/worktrees/real'); g('worktree', 'add', '-q', '-b', pr.headRefName, tree, pr.headRefOid); let squashed = false; try { g('merge-base', '--is-ancestor', pr.headRefOid, 'origin/main'); } catch { squashed = true; }
  const [look] = await survey({ projects: [clone] }); ok('a tree GitHub squash-merged would go', squashed && look.why === null, `#${pr.number}, ${look.why ?? pr.headRefName}`);
  run('git', '-C', tree, '-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '--allow-empty', '-m', 'later'); ok('not with a later commit', /not the ones merged/.test((await sweep({ projects: [clone] }))[0].why)); run('git', '-C', tree, 'reset', '-q', '--hard', pr.headRefOid);
  const [done] = await sweep({ projects: [clone] }); ok('it goes to the trash, and its branch goes', done.gone && !fs.existsSync(tree) && !g('branch', '--list', pr.headRefName) && (await contents()).some(c => c.head === pr.headRefOid), done.why ?? '');
  const main = await defaultBranch(clone), now = g('rev-parse', 'HEAD'); g('reset', '-q', '--hard', 'HEAD~1'); ok('a checkout is brought up to date from GitHub', main === 'main' && (await update(clone, main)) === 'updated' && g('rev-parse', 'HEAD') === now);
}

// On a page of its own, because the other checks move this one about.
async function gunsHere() {
  const own = await (await browser.newContext()).newPage(); await own.goto(office.link); const name = await gunsReal({ page: own, core, hired, ok, until, where: 'here', run: c => execFileSync('bash', ['-c', c], { encoding: 'utf8' }) });
  ok('what was discarded is in the trash', (await contents()).some(c => path.basename(c.dir) === name && ['commits.bundle', 'tree/office-e2e-draft.txt'].every(f => fs.existsSync(path.join(c.entry, f))))); await own.context().close();
}

// A worker "opens" a pull request that was merged long ago: its gh is a stand-in, so nothing is made on GitHub. Then its tree goes from under it.
async function mergesReal() {
  const bin = path.join(tmp, 'bin'), [pr] = JSON.parse(execFileSync('gh', ['pr', 'list', '--state', 'merged', '--limit', '1', '--json', 'number,url'], { encoding: 'utf8' })); fs.mkdirSync(bin); fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\necho ${pr.url}\n`, { mode: 0o755 });
  const w = await core.hire({ model: 'haiku', permissionMode: 'manual', prompt: `Use the Bash tool to run exactly: PATH=${bin}:$PATH gh pr create --title test --body test` }); hired.push(w.id); const me = async () => (await core.list()).find(x => x.id === w.id);
  await status(w.id, 'needs'); await pick(w.id); await sees(/do you want to proceed/i); await page.keyboard.press('Enter'); await status(w.id, 'done');
  ok('Claude lists the pull request a worker opened', await until(() => claude.pullRequestsOf(w.id).includes(pr.url), 10_000)); ok('its merge is noticed on GitHub', await until(async () => { await afterMerges(); return (await me()).prs[0]?.mergedAt; })); // The office looks by itself too, and only one can at a time. ok('the worker is marked as merged', await until(() => page.locator(`nav [data-id="${w.id}"] .merged`).count(), 5000));
  const tree = await treeAt(homeTree(w)), lookup = async () => [{ number: pr.number, state: 'MERGED', headRefOid: tree?.head }]; if (!tree) return core.fire(w.id);
  ok('its tree stays while its terminal is open', /open in a terminal/.test(await whyKept(tree, { lookup }))); await page.goto(`${base}/build`); await until(async () => !(await whyKept(tree, { lookup })), 8000);
  const kept = (await whyKept(tree, { lookup })) ?? (await vacate(tree, { lookup })), { desk, cwd } = await me(); ok('once closed, the tree goes and the worker stays', !kept && !fs.existsSync(tree.dir) && desk !== null && cwd === tree.repo, kept ?? '');
  // Nothing is written: if it did not make itself a tree, it would be asking to write in the main checkout.
  await page.goto(office.link); await page.waitForFunction(() => window.office?.cur); await pick(w.id); await sees(/[❯>]/); await page.keyboard.type('Use the Write tool to create note.txt in the current directory with the text hi.'); await page.waitForTimeout(400); await page.keyboard.press('Enter');
  const asks = await until(async () => { const m = await me(); return m.status === 'needs' && m.asking; }, 45_000); ok('before it changes anything it makes itself a new tree', /\.claude\/worktrees\//.test(asks), asks); const { kept: left } = await core.fire(w.id); ok('and can be fired', !left, left ?? '');
}

try {
  await sweepsReal();
  ok('page refuses requests without the token', (await fetch(base)).status === 403);
  ok('hiring refuses other origins', (await page.request.post(`${base}/api/hire`, { data: '{}', headers: { origin: 'http://evil.test' } })).status() === 403);
  await page.goto(office.link); await page.waitForSelector('select[name=project] option', { state: 'attached' });
  const target = path.join(tmp, 'approved.txt');
  const extra = `e2e-${Date.now().toString(36)}`;
  const [mover, asker, typist, talker] = await Promise.all([hire(`Call the ExitWorktree tool with action "keep". Then call the EnterWorktree tool with name "${extra}". Then say done.`), hire(`Use the Bash tool to run exactly: touch ${target}`, 'manual'), hire('Reply with only the word: ready', 'manual'), hire('Without tools, write the numbers from 1 to 600 in words, one per line.', 'manual')]);

  ok('workers hired together get their own names', new Set((await core.list()).map(w => w.name)).size === 4);
  const homes = (await core.list()).filter(w => w.tree).map(homeTree); if (homes.length) ok('each worker starts in its own tree', homes.length === 4 && homes.every(h => fs.existsSync(h)));
  await status(talker, 'working'); await pick(talker); ok('Esc interrupts a running prompt', await (async () => { await sees(/one hundred|twenty|thirty/i, 25_000); await page.keyboard.press('Escape'); return sees(/interrupted/i, 8000); })());
  ok('a permission prompt shows as "needs you"', (await status(asker, 'needs'))?.waitingFor === 'permission prompt');
  await pick(asker); ok('the permission prompt is readable', await sees(/do you want to proceed/i)); if (shots) await page.screenshot({ path: path.join(shots, 'permission.png') });
  await page.keyboard.press('Enter'); ok('approving in the browser runs the command', await until(() => fs.existsSync(target)));
  ok('a finished worker shows as finished', await status(asker, 'done')); ok('and its conversation says so too', await until(() => claude.turnEnded(asker)));

  // This reads a file Claude makes no promises about, so check the real one.
  const about = id => page.evaluate(i => office.workers.find(w => w.id === i), id), note = id => page.locator(`nav [data-id="${id}"] small`).first().textContent();
  const blank = await hire('', 'manual'); ok('a worker with no task yet needs you, and says so', (await status(blank, 'needs', 15_000)) && (await note(blank)) === 'No prompt yet', await note(blank));
  const who = id => page.locator(`nav [data-id="${id}"] .who`).innerText(), shortName = (await about(blank)).name; ok('it goes by its short name', (await about(blank)).title === null && new RegExp(`^${shortName}$`, 'i').test(await who(blank)), await who(blank));
  await pick(blank); await page.keyboard.type('Reply with only a question asking which colour I prefer.'); await page.waitForTimeout(400); await page.keyboard.press('Enter');
  ok('a task typed in the terminal shows in the list', await until(async () => (await about(blank)).doing && /colou?r|question/i.test(await note(blank)), 25_000), await note(blank));
  ok('its question shows when it needs you', await until(async () => (await about(blank)).status === 'needs' && /colou?r/i.test(await note(blank)), 25_000), await note(blank));
  ok('Claude titles it after its first typed task', await until(async () => (await about(blank)).title && (await who(blank)).includes(shortName), 15_000), (await who(blank)).replace(/\s+/g, ' '));
  // Not the one that was interrupted: Claude may leave that without a title until its next turn.
  const titles = () => Promise.all([mover, asker, typist].map(async i => (await about(i)).title)); ok('workers hired with a task have titles too', await until(async () => (await titles()).every(Boolean), 15_000), (await titles()).join(', '));
  const kept = (await about(asker)).title, sessionId = (await claude.list()).find(s => s.id === asker).sessionId; await claude.stop(asker); await claude.carryOn({ sessionId, cwd: (await about(asker)).cwd }, 'Reply with only the word: back');
  ok('a worker brought back keeps its title', await until(async () => /back/i.test((await about(asker)).doing ?? '') && (await about(asker)).status === 'done', 25_000) && (await about(asker)).title === kept, kept);
  await core.fire(blank); if (homes.length) await Promise.all([mergesReal(), gunsHere(), rehireReal({ browser, office, core, claude, hired, ok, until, where: 'here', run: c => execFileSync('bash', ['-c', c], { encoding: 'utf8' }) }).catch(e => ok('bringing one back here', false, e.stack.split('\n').slice(0, 3).join(' '))), todosReal({ tmp, core, hired, ok, until, skip }), serverReal({ office, browser, core, claude, hired, ok, until, skip })]);

  // Real Claude has to accept a tree made from another branch, and load the plugin that lets workers hire.
  const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8' }).trim(), here = git(process.cwd(), 'branch', '--show-current');
  if (homes.length && here) {
    const stacked = await core.hire({ base: here, model: 'haiku', permissionMode: 'auto', prompt: '/office:hire Use the haiku model, in this project. Its whole task: reply with only the word ready.' }); hired.push(stacked.id);
    ok('a worker can start from an unmerged branch', git(homeTree(stacked), 'rev-parse', 'HEAD') === git(process.cwd(), 'rev-parse', `origin/${here}`));
    const child = await until(async () => (await core.list()).find(w => w.parentName === stacked.name), 45_000); ok('a worker can hire another with /office:hire', /haiku/.test(child?.model) && child?.tree, `${child?.name}, ${child?.model}`);
    if (child) { hired.push(child.id); await core.fire(child.id); } await core.fire(stacked.id);
  }

  await status(typist, 'done'); await pick(typist); await sees(/ready/i);
  const before = await screen(); await page.keyboard.press('Shift+Tab'); ok('Shift+Tab changes the permission mode', await until(async () => /accept edits|plan mode|auto mode/i.test(await screen()) && (await screen()) !== before, 5000));
  await page.keyboard.type('/mod'); ok('typing / opens the command menu', await sees(/\/model/, 5000)); await page.keyboard.press('Tab'); ok('Tab completes a command', await sees(/[❯>]\s*\/mod\w+/, 4000));
  await page.keyboard.press('Control+u'); await page.keyboard.type('first line'); await page.keyboard.press('Shift+Enter'); await page.keyboard.type('second line');
  ok('Shift+Enter adds a line without sending', await until(async () => /first line\s*\n\s*second line/.test(await screen()), 5000));
  if (shots) await page.screenshot({ path: path.join(shots, 'typing.png') });
  await page.keyboard.press('Control+u'); await page.keyboard.press('Backspace'); await page.keyboard.press('Control+u'); await page.waitForTimeout(400);
  await page.evaluate(() => { const d = new DataTransfer(); d.setData('text/plain', 'pasted é ✓ 日本'); document.querySelector('.pane:not([hidden]) textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true })); });
  ok('paste keeps accents and wide characters', await sees(/pasted é ✓ 日本/, 5000)); await page.keyboard.press('Control+u'); await page.waitForTimeout(2500);
  const leaves = async act => {
    const n = await page.evaluate(() => office.panes.get(office.cur).rejoined); await act();
    const left = await until(() => page.evaluate(m => office.panes.get(office.cur).rejoined > m, n), 8000);
    const back = left && (await sees(/ready[\s\S]*[❯>]/, 8000)) && !/New sessions:/.test(await screen()); if (!back) console.log(`rejoined: ${!!left}, and it shows:\n${(await screen()).split('\n').filter(Boolean).slice(-14).join('\n')}`); return back;
  };
  ok('Left on an empty prompt comes back to the worker', await leaves(() => page.keyboard.press('ArrowLeft'))); await page.waitForTimeout(1000);
  ok('/exit comes back to the worker', await leaves(async () => { await page.keyboard.type('/exit'); await page.waitForTimeout(400); await page.keyboard.press('Enter'); }));

  const cols = () => page.evaluate(() => office.panes.get(office.cur).term.cols), wide = await cols();
  await page.setViewportSize({ width: 900, height: 600 }); const narrow = await until(async () => (await cols()) < wide && cols()); await page.waitForTimeout(800);
  ok('resizing redraws at the new width', narrow && Math.max(...(await screen()).split('\n').map(l => l.length)) >= narrow - 6, `${wide} to ${narrow} columns`); await page.setViewportSize({ width: 1280, height: 760 });

  const first = await page.evaluate(() => office.cur); let s = Date.now(); await page.keyboard.press('Control+Shift+ArrowRight');
  await page.waitForFunction(id => office.cur !== id, first); await sees(/\S/); ok('the swap shortcut works inside a terminal', true, `${Date.now() - s} ms to a worker already opened`);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(300); ok('Ctrl+Z rejoins the worker', await until(async () => (await page.evaluate(() => office.panes.get(office.cur).ws?.readyState === 1)) && /[❯>]/.test(await screen()), 8000));
  s = Date.now(); await page.reload(); await page.waitForFunction(() => window.office?.cur); await openTerm(); ok('workers survive a page refresh', await sees(/[❯>]/), `${Date.now() - s} ms to a usable terminal`);

  await office.close(); office = await serve({ port: 0, log: () => {} }); await page.goto(office.link); await page.waitForFunction(() => window.office?.cur); await openTerm();
  ok('workers survive a server restart', (await page.evaluate(() => office.workers.length)) === 4 && !!(await sees(/[❯>]/)));

  if (homes.length) {
    await status(mover, 'done'); const second = path.join(path.dirname(homes[0]), extra), home = homeTree((await core.list()).find(w => w.id === mover));
    ok('a worker can move to a second tree', fs.existsSync(second) && fs.existsSync(home)); fs.mkdirSync(path.join(second, 'node_modules')); fs.writeFileSync(path.join(second, 'node_modules/kept.txt'), 'x'); const { kept } = await core.fire(mover);
    ok('firing it removes both trees', !kept && !fs.existsSync(second) && !fs.existsSync(home), kept ?? '');
    ok('its ignored files are in the trash', (await contents()).some(c => c.dir === second && fs.existsSync(path.join(c.entry, 'tree/node_modules/kept.txt')))); ok('Claude has forgotten it', !(await claude.list()).some(s => s.id === mover));
  }
  ok('monitors show real screens nobody has opened', await until(() => page.evaluate(() => office.room.debug.screens.length >= office.workers.length), 15_000));
  await page.keyboard.press('Control+Shift+ArrowUp'); if (shots) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(shots, 'real-room.png') }); }
  await pick(typist); page.once('dialog', d => d.dismiss()); await page.click('#fire'); ok('firing ends the worker', await until(async () => !(await core.list()).some(w => w.id === typist)), await page.textContent('#error'));
} catch (e) { ok('run completed', false, e.stack.split('\n').slice(0, 3).join(' ')); if (shots) await page.screenshot({ path: path.join(shots, 'failure.png') }).catch(() => {}); console.log((await screen().catch(() => '')).split('\n').filter(Boolean).slice(-14).join('\n')); }
for (const w of await core.list()) if (hired.includes(w.id)) { const { kept } = await core.fire(w.id); if (kept) ok(`${w.name} was cleaned up`, false, kept); }
const running = () => fs.readdirSync(path.join(os.homedir(), '.claude/sessions')).filter(f => /^\d+\.json$/.test(f)).map(f => { try { return JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude/sessions', f), 'utf8')); } catch { return {}; } }).filter(s => hired.some(id => s.sessionId?.startsWith(id)) && claude.alive(s.pid));
ok('no fired worker left a process behind', await until(() => !running().length, 8000), running().map(s => `${s.name} ${s.pid}`).join(', '));
tidyServer(); await browser.close(); await office.close(); for (const d of [tmp, near]) fs.rmSync(d, { recursive: true, force: true });
const seconds = Math.round((Date.now() - t0) / 1000); console.log(`${failed ? `${failed} failed` : 'All passed'} in ${seconds}s`); report({ failed, passed, skipped, seconds }); process.exit(failed ? 1 : 0);
