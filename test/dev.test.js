// Runs `office dev` on a copy of this repo and changes the code under it.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), PORT = 20_000 + (process.pid % 20_000);
let dir, copy, dev, out = '', base, cookie;
const until = async (fn, what, ms = 15_000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`Timed out waiting for ${what}\n${out}`); await new Promise(r => setTimeout(r, 50)); } };
const edit = (f, fn) => { const p = path.join(copy, f); fs.writeFileSync(p, fn(fs.readFileSync(p, 'utf8'))); };
const opens = () => out.match(/Office open/g)?.length ?? 0;
const build = () => fetch(`${base}/build`, { headers: { cookie } }).then(r => (r.ok ? r.text() : null), () => null);
before(async () => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'office-dev-'))); copy = path.join(dir, 'repo'); fs.mkdirSync(path.join(dir, 'agents')); fs.writeFileSync(path.join(dir, 'state.json'), '{"live":true}');
  for (const f of ['bin', 'src', 'package.json']) fs.cpSync(path.join(REPO, f), path.join(copy, f), { recursive: true });
  // A worker's tree borrows the main checkout's modules in the same way.
  fs.symlinkSync(fs.realpathSync(path.join(REPO, 'node_modules')), path.join(copy, 'node_modules'));
  dev = spawn(process.execPath, [path.join(copy, 'bin/office.js'), 'dev', '--port', PORT], { env: { ...process.env, FAKE: dir, OFFICE_CLAUDE: path.join(REPO, 'test/fake-claude.js'), OFFICE_STATE_DIR: path.join(dir, 'state'), OFFICE_PROJECT: copy, XDG_CONFIG_HOME: path.join(dir, 'config') } });
  for (const s of [dev.stdout, dev.stderr]) s.on('data', d => { out += d; });
  await until(() => opens() === 1, 'the first start'); const link = out.match(/http:\S+/)[0]; base = new URL(link).origin; cookie = (await fetch(link, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
});
after(async () => { dev.kill('SIGTERM'); if (dev.exitCode === null) await new Promise(r => dev.once('exit', r)); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

test('a page change is built without restarting the office', async () => { const was = await build(); edit('src/web/style.css', s => `${s}\n/* new */`); await until(async () => (await build()) !== was, 'the build'); assert.equal(opens(), 1); });
test('broken server code never replaces the office that works', async () => {
  edit('src/core/workers.js', s => `syntax error here\n${s}`); await until(() => /old office is still running/.test(out), 'the refusal'); assert.ok(await build()); assert.equal(opens(), 1);
  edit('src/core/workers.js', s => s.replace('syntax error here\n', '')); await until(() => opens() === 2, 'the swap'); assert.ok(await build(), 'the old sign-in still works');
});
test('broken page code leaves the built page alone', async () => {
  const was = await build(); edit('src/web/list.js', s => `${s}\nconst = 1;`); await until(() => /was not rebuilt/.test(out), 'the refusal'); assert.equal(await build(), was); edit('src/web/list.js', s => s.replace('\nconst = 1;', ''));
});
test('a crash is followed by a new start', async () => {
  const n = opens(), pid = Number(execFileSync('pgrep', ['-P', dev.pid, '-f', 'serve --standby'], { encoding: 'utf8' })); await new Promise(r => setTimeout(r, 5200)); process.kill(pid, 'SIGKILL'); await until(() => opens() === n + 1, 'the new start'); assert.ok(await build());
});
