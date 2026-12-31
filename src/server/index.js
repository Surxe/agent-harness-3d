// Serves the page and connects each browser terminal to `claude attach`. A terminal here is a shell as this
// user, so everything needs the token, a local Host and a matching Origin.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pty from 'node-pty';
import { WebSocketServer } from 'ws';
import { CLAUDE, cleanEnv } from '../core/claude.js';
import { listProjects } from '../core/projects.js';
import { trim } from '../core/trim.js';
import { fire, hire, list } from '../core/workers.js';
import { Screens } from './screens.js';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const POLL_MS = 1500, TRIM_MS = 5 * 60_000;

export async function serve({ port = 4173, log = console.log } = {}) {
  const token = crypto.randomBytes(24).toString('base64url'), cookie = `office_${port}`;
  const same = v => { const a = Buffer.from(v ?? ''), b = Buffer.from(token); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  const hosts = () => { const p = server.address().port; return [`127.0.0.1:${p}`, `localhost:${p}`]; };
  const allowed = (req, needOrigin) => {
    if (!hosts().includes(req.headers.host)) return false;
    if (needOrigin && req.headers.origin !== `http://${req.headers.host}`) return false;
    return same(req.headers.cookie?.match(new RegExp(`(?:^|; )${cookie}=([^;]+)`))?.[1]);
  };
  const watchers = new Set();
  const tell = m => { const s = JSON.stringify(m); for (const ws of watchers) if (!ws.hidden) ws.send(s); };
  const screens = new Screens({ workers: () => (([...watchers].some(ws => !ws.hidden)) ? JSON.parse(last) : []), onScreen: (id, screen) => tell({ screen: { id, ...screen } }) });
  let last = '[]', projects = await listProjects();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local'), send = (code, body, type = 'application/json') => res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
    try {
      if (hosts().includes(req.headers.host) && url.pathname === '/' && same(url.searchParams.get('token')))
        return res.writeHead(302, { location: '/', 'set-cookie': `${cookie}=${token}; HttpOnly; SameSite=Strict; Path=/` }).end();
      if (!allowed(req, req.method !== 'GET')) return send(403, 'Open the link that `office serve` printed.', 'text/plain');
      if (req.method === 'GET') {
        const name = url.pathname === '/' ? 'index.html' : path.basename(url.pathname), full = path.join(DIST, name);
        return fs.existsSync(full) ? send(200, fs.readFileSync(full), TYPES[path.extname(name)] ?? 'application/octet-stream') : send(404, '{}');
      }
      let raw = ''; for await (const chunk of req) { raw += chunk; if (raw.length > 1e6) return send(413, '{}'); }
      const body = JSON.parse(raw || '{}');
      if (url.pathname === '/api/hire') {
        if (!projects.includes(body.project)) return send(400, JSON.stringify({ error: 'Unknown project' }));
        const w = await hire({ project: body.project, prompt: body.prompt?.trim(), model: body.model || undefined, permissionMode: body.permissionMode || undefined });
        await refresh(); return send(200, JSON.stringify(w));
      }
      if (url.pathname === '/api/fire') { const r = await fire(body.id); await refresh(); return send(200, JSON.stringify(r)); }
      send(404, '{}');
    } catch (e) { send(e.untrusted ? 409 : 500, JSON.stringify({ error: e.message, untrusted: !!e.untrusted })); }
  });

  const push = ws => ws.send(`{"projects":${JSON.stringify(projects)},"workers":${last}}`);
  async function refresh() { const now = JSON.stringify(await list()); if (now !== last) { last = now; watchers.forEach(push); } }
  let polling = false;
  const poll = setInterval(async () => { if (polling || !watchers.size) return; polling = true; try { await refresh(); } catch (e) { log(`Could not read sessions: ${e.message}`); } polling = false; }, POLL_MS);
  const sweep = async () => { try { const gone = await trim(); if (gone.length) { log(`Trimmed: ${gone.join(', ')}`); await refresh(); } } catch (e) { log(`Trim failed: ${e.message}`); } };
  const trimmer = setInterval(sweep, TRIM_MS); sweep();

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
  server.on('upgrade', (req, socket, head) => {
    if (!allowed(req, true)) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    wss.handleUpgrade(req, socket, head, ws => {
      const url = new URL(req.url, 'http://local'), [, kind, id] = url.pathname.split('/');
      if (kind === 'events') { watchers.add(ws); ws.on('close', () => watchers.delete(ws)); push(ws); for (const [id, s] of screens.latest) ws.send(JSON.stringify({ screen: { id, ...s } })); ws.on('message', m => { const was = ws.hidden; ws.hidden = !!JSON.parse(m).hidden; if (was && !ws.hidden) { push(ws); for (const [id, s] of screens.latest) ws.send(JSON.stringify({ screen: { id, ...s } })); } }); return refresh().catch(() => {}); }
      if (kind === 'attach' && /^[0-9a-f]{8}$/.test(id)) return terminal(ws, url, ['attach', id], process.cwd(), id);
      // Claude's own trust prompt, answered by the person at the keyboard.
      if (kind === 'trust' && projects.includes(url.searchParams.get('project'))) return terminal(ws, url, [], url.searchParams.get('project'));
      ws.close(4004, 'Unknown terminal');
    });
  });
  function terminal(ws, url, args, cwd, id) {
    const size = (v, d) => Math.min(500, Math.max(2, Number(v) || d));
    const term = pty.spawn(CLAUDE, args, { name: 'xterm-256color', cwd, env: { ...cleanEnv(), COLORTERM: 'truecolor' }, cols: size(url.searchParams.get('cols'), 100), rows: size(url.searchParams.get('rows'), 30), encoding: null });
    let open = true; if (id) screens.attached(id, term);
    term.onData(d => { ws.send(d); if (ws.bufferedAmount > 1 << 20) { term.pause(); const t = setInterval(() => { if (ws.bufferedAmount < 1 << 18) { clearInterval(t); if (open) term.resume(); } }, 20); } });
    term.onExit(() => { open = false; ws.close(4000, 'Terminal closed'); });
    ws.on('message', m => { if (!open) return; const { d, cols, rows } = JSON.parse(m); if (d !== undefined) term.write(d); else term.resize(size(cols, 100), size(rows, 30)); });
    ws.on('close', () => { if (id) screens.detached(id, term); });
    // Closing the viewer only detaches. The session belongs to Claude's background service.
    ws.on('close', () => { if (open) term.kill('SIGHUP'); });
  }

  await new Promise((ok, bad) => server.once('error', bad).listen(port, '127.0.0.1', ok));
  const link = `http://127.0.0.1:${server.address().port}/?token=${token}`; log(`Office open: ${link}`);
  return { link, close: () => { clearInterval(poll); clearInterval(trimmer); screens.stop(); wss.clients.forEach(c => c.terminate()); server.close(); } };
}
