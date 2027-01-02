import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), PORT = String(41_000 + (process.pid % 10_000));
let dir, env;
const office = (...args) => new Promise(done => execFile(process.execPath, [path.join(REPO, 'bin/office.js'), ...args, '--port', PORT], { env, timeout: 40_000 }, (e, out, err) => done({ code: e?.code ?? 0, out: out.trim(), err })));
const runners = () => { try { return execFileSync('pgrep', ['-f', `office.js dev --port ${PORT}`], { encoding: 'utf8' }).trim().split('\n').length; } catch { return 0; } };
before(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'office-up-'))); fs.mkdirSync(path.join(dir, 'agents')); fs.writeFileSync(path.join(dir, 'state.json'), '{"live":true}');
  env = { ...process.env, FAKE: dir, OFFICE_CLAUDE: path.join(REPO, 'test/fake-claude.js'), OFFICE_STATE_DIR: path.join(dir, 'state'), XDG_CONFIG_HOME: path.join(dir, 'config') };
});
after(async () => { await office('down'); fs.rmSync(dir, { recursive: true, force: true }); });

test('two clicks start one office, and both get a link that works', async () => {
  const [a, b] = await Promise.all([office('up'), office('up')]); assert.equal(a.code, 0, a.err); assert.equal(a.out, b.out); assert.equal(runners(), 1);
  assert.equal((await fetch(a.out, { redirect: 'manual' })).status, 302);
});
test('a later click finds the running office', async () => { const r = await office('up'); assert.equal(r.code, 0); assert.doesNotMatch(r.err, /Starting/); assert.equal(runners(), 1); });
test('down stops it, and says so when there is nothing to stop', async () => { assert.match((await office('down')).out, /stopped/); assert.equal(runners(), 0); assert.match((await office('down')).out, /not running/); });
test('the page can close it, and a click right after opens it again', async () => {
  const link = (await office('up')).out, { origin } = new URL(link), cookie = (await fetch(link, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0], close = headers => fetch(`${origin}/api/close`, { method: 'POST', body: '{}', headers });
  assert.equal((await close({ origin })).status, 403); assert.equal((await close({ origin: 'http://evil.test', cookie })).status, 403); assert.equal(runners(), 1);
  assert.equal((await close({ origin, cookie })).status, 200); for (let i = 0; i < 100 && runners(); i++) await new Promise(r => setTimeout(r, 100)); assert.equal(runners(), 0);
  await office('up'); await close({ origin, cookie }); await new Promise(r => setTimeout(r, 50)); const r = await office('up'); assert.equal(r.code, 0, r.err); assert.equal(runners(), 1); await office('down');
});
test('a port used by something else is reported', async () => {
  const other = (await import('node:http')).createServer((_, res) => res.writeHead(404).end()).listen(PORT, '127.0.0.1'); await new Promise(r => other.once('listening', r));
  const r = await office('up'); other.close(); assert.equal(r.code, 1); assert.match(r.err, /used by something else/); assert.equal(runners(), 0);
});
