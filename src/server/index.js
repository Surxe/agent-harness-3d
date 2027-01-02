// Serves the page and connects each browser terminal to `claude attach`. A terminal here is a shell as this
// user, so everything needs the token, a local Host and a matching Origin.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { dismiss, unfinished } from '../core/after.js';
import { cleanEnv } from '../core/claude.js';
import { listProjects } from '../core/projects.js';
import { recover, remember } from '../core/recover.js';
import { canJoin, prs, read } from '../core/ledger.js';
import { linkToken } from '../core/saved.js';
import { purgeThere, sweep, sweepThere, sweeps } from '../core/sweep.js';
import { purge } from '../core/trash.js';
import { hostOf, hosts as servers, lastLook, locate, look as lookAt, projectsThere, quote, viewer } from '../core/server.js';
import { former, rehire } from '../core/rehire.js';
import { openTodos } from '../core/todos.js';
import { trim } from '../core/trim.js';
import { fire, hire, list, losses } from '../core/workers.js';
import { DIST, buildId } from './dist.js';
import { interrupt } from './interrupt.js';
import { joining, openTerminal } from './pty.js';
import { Screens } from './screens.js';

const OFFICE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../bin/office.js');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const POLL_MS = 1500, LIST_MS = 5000, ALONE_MS = 15_000, TRIM_MS = 5 * 60_000, SWEEP_MS = 60 * 60_000, MERGE_MS = 60_000, DRAIN_MS = 30_000, FAR_TICK_MS = 500, FAR_MS = 3000, FAR_AWAY_MS = 8000, FAR_IDLE_MS = 60_000, MONTH = 30 * 86_400;

// `standby` is awaited once everything is loaded and before the port is taken, so a new version can wait for the old.
// `quit` ends the whole office when the page asks for it, and not just this server.
export async function serve({ port = 4173, log = console.log, standby, quit } = {}) {
  const token = linkToken(), cookie = () => `office_${server.address().port}`;
  const same = v => { const a = Buffer.from(v ?? ''), b = Buffer.from(token); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  const hosts = () => { const p = server.address().port; return [`127.0.0.1:${p}`, `localhost:${p}`]; };
  const allowed = (req, needOrigin) => {
    if (!hosts().includes(req.headers.host)) return false;
    if (needOrigin && req.headers.origin !== `http://${req.headers.host}`) return false;
    return same(req.headers.cookie?.match(new RegExp(`(?:^|; )${cookie()}=([^;]+)`))?.[1]);
  };
  const watchers = new Set();
  const tell = m => { const s = JSON.stringify(m); for (const ws of watchers) if (!ws.hidden) ws.send(s); };
  const screens = new Screens({ workers: () => (([...watchers].some(ws => !ws.hidden)) ? workers ?? [] : []), onScreen: (id, screen) => tell({ screen: { id, ...screen } }) });
  // Null until Claude has answered once. The page must not take "not known yet" for "nobody works here".
  let workers = null, last = '', problem = null, projects = await listProjects();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local'), send = (code, body, type = 'application/json') => res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
    try {
      if (hosts().includes(req.headers.host) && url.pathname === '/' && same(url.searchParams.get('token')))
        return res.writeHead(302, { location: '/', 'set-cookie': `${cookie()}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${MONTH}` }).end();
      if (!allowed(req, req.method !== 'GET')) return send(403, 'Open the link that `office serve` printed.', 'text/plain');
      if (req.method === 'GET') {
        if (url.pathname === '/build') return send(200, buildId(), 'text/plain');
        if (url.pathname === '/api/todos') return send(200, JSON.stringify(await openTodos()));
        if (url.pathname === '/api/former') return send(200, JSON.stringify(await former()));
        if (url.pathname === '/api/losses') return send(200, JSON.stringify(await losses(url.searchParams.get('id'))));
        const name = url.pathname === '/' ? 'index.html' : path.basename(url.pathname), full = path.join(DIST, name);
        if (name === 'index.html' && fs.existsSync(full)) return send(200, fs.readFileSync(full, 'utf8').replaceAll('__BUILD__', buildId()), TYPES['.html']);
        return fs.existsSync(full) ? send(200, fs.readFileSync(full), TYPES[path.extname(name)] ?? 'application/octet-stream') : send(404, '{}');
      }
      let raw = ''; for await (const chunk of req) { raw += chunk; if (raw.length > 1e6) return send(413, '{}'); }
      const body = JSON.parse(raw || '{}');
      if (url.pathname === '/api/hire') {
        if (!known(body.project)) return send(400, JSON.stringify({ error: 'Unknown project' }));
        const w = await hire({ project: body.project, prompt: body.prompt?.trim(), todos: body.todos, model: body.model || undefined, permissionMode: body.permissionMode || undefined });
        await refresh(); return send(200, JSON.stringify(w));
      }
      if (url.pathname === '/api/rehire') { const w = await rehire(String(body.id)); await refresh(); return send(200, JSON.stringify(w)); }
      if (url.pathname === '/api/fire') { const w = read().get(body.id), r = await fire(body.id, undefined, Array.isArray(body.discard) ? body.discard : []); await refresh(); if (hostOf(w)) cleanThere(hostOf(w), [w.project]); else clean([w.project]); return send(200, JSON.stringify(r)); }
      if (url.pathname === '/api/interrupt') { await interrupt(body.id, screens); await refresh(); return send(200, '{}'); }
      if (url.pathname === '/api/merged') { if (body.action === 'dismiss') dismiss(body.repo); else afterMerges('--repo', String(body.repo)); await refresh(); return send(200, '{}'); }
      if (url.pathname === '/api/close') { for (const ws of watchers) ws.send('{"closed":true}'); send(200, '{}'); log('Closed from the page.'); return void (quit ?? close)(); }
      send(404, '{}');
    } catch (e) { send(e.untrusted ? 409 : 500, JSON.stringify({ error: e.message, untrusted: !!e.untrusted })); }
  });

  const there = () => { try { return projectsThere(); } catch (e) { log(e.message); return []; } }, all = () => [...projects, ...there()], known = p => all().includes(p);
  const away = () => { const gone = servers().filter(h => lastLook(h)?.away); return gone.length ? { name: gone[0], why: lastLook(gone[0]).why } : null; };
  const push = ws => ws.send(last);
  function publish() { const now = JSON.stringify({ build: buildId(), problem, projects: all(), server: away(), unfinished: unfinished(), settling: !!settling, workers }); if (now !== last) { last = now; watchers.forEach(push); } }
  // An answer that was asked for earlier can arrive later, and would bring a fired worker back for a moment.
  let asks = 0, shown = 0;
  async function refresh() { const ask = ++asks; try { const now = await list({ fresh: false }); if (ask > shown) { shown = ask; workers = now; if (recovered) remember(workers); } } finally { publish(); } }
  let polling = false, polled = 0, recovered = false; // Until then, the last office's record of who was running is still needed.
  // With no page open it still looks now and then, so it knows who was working if the computer goes down.
  let listed = Date.now(); // A repo that was just cloned shows up without a restart. Anything wrong with the folder or the config leaves the list as it was.
  const look = async () => { if (polling || (!watchers.size && Date.now() - polled < ALONE_MS)) return; polling = true; polled = Date.now(); if (polled - listed > LIST_MS) { listed = polled; projects = await listProjects().catch(() => projects); } try { await refresh(); } catch (e) { log(`Could not read sessions: ${e.message}`); } polling = false; };
  // Servers are looked at on the side, and `list` uses what was found. Seldom when there is nobody to see it or nobody works there.
  let looking = false, looked = 0, closing = false; const found = () => JSON.stringify(servers().map(h => ({ ...lastLook(h), began: 0 })));
  const restFar = () => (servers().some(h => lastLook(h)?.away) ? FAR_AWAY_MS : !(workers ?? []).some(w => hostOf(w) && !w.firedAt) ? FAR_IDLE_MS : watchers.size ? FAR_MS : ALONE_MS);
  async function lookFar() {
    if (looking || Date.now() - looked < restFar()) return; looking = true; const before = found();
    try { await Promise.all(servers().map(lookAt)); if (!closing && found() !== before) await refresh(); } catch (e) { log(`Could not read the server's sessions: ${e.message}`); }
    looking = false; looked = Date.now();
  }
  // One at a time. Every five minutes it retries the trees of fired workers; stray trees in all repos are looked for once
  // an hour, and in the repo of a worker that was just fired.
  let cleaning = Promise.resolve(), swept = 0;
  const clean = projects => (cleaning = cleaning.then(async () => {
    try {
      const gone = await trim({ at: null }); await purge();
      if (sweeps() && (projects || Date.now() - swept >= SWEEP_MS)) { if (!projects) swept = Date.now(); gone.push(...(await sweep({ projects })).filter(t => t.gone).map(t => t.name)); }
      if (gone.length) { log(`Trimmed: ${gone.join(', ')}`); await refresh(); }
    } catch (e) { log(`Trim failed: ${e.message}`); }
  }));
  // The same on each server, in a line of its own, because one that answers slowly must not hold up this computer.
  let cleaningThere = Promise.resolve(), sweptThere = new Map();
  const cleanThere = (host, projects) => (cleaningThere = cleaningThere.then(async () => {
    try {
      if (closing || lastLook(host)?.away) return; const gone = await trim({ at: host });
      if (projects ? sweeps() : Date.now() - (sweptThere.get(host) ?? 0) >= SWEEP_MS) { if (sweeps()) gone.push(...(await sweepThere(host, { projects })).trees.filter(t => t.gone).map(t => t.name)); else await purgeThere(host); if (!projects) sweptThere.set(host, Date.now()); }
      if (gone.length) { log(`Trimmed: ${gone.join(', ')}`); await refresh(); }
    } catch (e) { log(`Trim on ${host} failed: ${e.message}`); }
  }));
  const cleanAll = () => { clean(); for (const h of servers()) cleanThere(h); };

  // What follows a merge can take minutes and deploys to other computers, so it is a process of its own that outlives this one.
  let settling = null, merged = 0;
  function afterMerges(...more) {
    if (settling) return;
    settling = spawn(process.execPath, [OFFICE, 'merged', ...(more.length ? more : ['--auto'])], { env: cleanEnv(), detached: true, stdio: 'ignore' }); settling.unref();
    settling.once('error', e => { settling = null; log(`Could not look for merges: ${e.message}`); });
    settling.once('exit', () => {
      settling = null; const now = [...prs().values()].filter(p => p.mergedAt).length;
      refresh().catch(() => {}); if (now > merged) { swept = 0; sweptThere.clear(); cleanAll(); } merged = now; // Its tree can go now.
    });
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
  server.on('upgrade', (req, socket, head) => {
    if (!allowed(req, true)) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    wss.handleUpgrade(req, socket, head, ws => {
      const url = new URL(req.url, 'http://local'), [, kind, id] = url.pathname.split('/');
      if (kind === 'events') { watchers.add(ws); ws.on('close', () => watchers.delete(ws)); push(ws); for (const [id, s] of screens.latest) ws.send(JSON.stringify({ screen: { id, ...s } })); ws.on('message', m => { const was = ws.hidden; ws.hidden = !!JSON.parse(m).hidden; if (was && !ws.hidden) { push(ws); for (const [id, s] of screens.latest) ws.send(JSON.stringify({ screen: { id, ...s } })); } }); return refresh().catch(() => {}); }
      if (kind === 'attach' && !canJoin(id)) return ws.close(4000, 'This worker is being fired');
      if (kind === 'attach' && /^[0-9a-f]{8}$/.test(id)) return terminal(ws, url, joining(id), id);
      // Claude's own trust prompt, answered by the person at the keyboard.
      if (kind === 'trust' && known(url.searchParams.get('project'))) { const { host, dir } = locate(url.searchParams.get('project')); return terminal(ws, url, host ? { there: viewer(host, `cd ${quote(dir)} && exec claude`) } : { args: [], cwd: dir }, null); }
      ws.close(4004, 'Unknown terminal');
    });
  });
  function terminal(ws, url, what, id) {
    const size = (v, d) => Math.min(500, Math.max(2, Number(v) || d));
    const term = openTerminal(what, { cols: size(url.searchParams.get('cols'), 100), rows: size(url.searchParams.get('rows'), 30) });
    let open = true; if (id) screens.attached(id, term);
    term.onData(d => { ws.send(d); if (ws.bufferedAmount > 1 << 20) { term.pause(); const t = setInterval(() => { if (ws.bufferedAmount < 1 << 18) { clearInterval(t); if (open) term.resume(); } }, 20); } });
    // ssh itself ends with 255. The worker is still there, so the page tries again.
    term.onExit(({ exitCode }) => { open = false; ws.close(what.there && exitCode === 255 ? 4001 : 4000, 'Terminal closed'); });
    ws.on('message', m => { if (!open) return; const { d, cols, rows } = JSON.parse(m);
      // The process can be gone a moment before we hear that it ended.
      try { if (d !== undefined) term.write(d); else term.resize(size(cols, 100), size(rows, 30)); } catch (e) { log(`Terminal ${id ?? 'for trust'} has ended: ${e.message}`); } });
    ws.on('close', () => { if (id) screens.detached(id, term); });
    // Closing the viewer only detaches. The session belongs to Claude's background service.
    ws.on('close', () => { if (open) term.kill('SIGHUP'); });
  }

  await look(); if (standby) await standby();
  try { const back = await recover(log); if (back.length) log(`Brought back after a restart: ${back.join(', ')}`); } catch (e) { log(`Could not check for lost workers: ${e.message}`); }
  recovered = true; polled = 0; await look();
  await new Promise((ok, bad) => server.once('error', bad).listen(port, '127.0.0.1', ok));
  const poll = setInterval(look, POLL_MS), trimmer = setInterval(cleanAll, TRIM_MS), merger = setInterval(() => afterMerges(), MERGE_MS); merged = [...prs().values()].filter(p => p.mergedAt).length; cleanAll(); afterMerges();
  const far = setInterval(lookFar, FAR_TICK_MS); lookFar();
  const link = `http://127.0.0.1:${server.address().port}/?token=${token}`; log(`Office open: ${link}`);
  // Lets go of the port and the pages at once, but finishes a hire or a firing that is under way.
  async function close() {
    closing = true; clearInterval(far); clearInterval(poll); clearInterval(trimmer); clearInterval(merger); screens.stop();
    const done = new Promise(ok => server.close(ok)), idle = setInterval(() => server.closeIdleConnections(), 50), force = setTimeout(() => server.closeAllConnections(), DRAIN_MS);
    for (const c of wss.clients) { c.close(1012, 'Office restarting'); setTimeout(() => c.terminate(), 200); }
    await done; clearInterval(idle); clearTimeout(force); await cleaning; await Promise.race([cleaningThere, new Promise(ok => setTimeout(ok, 5000))]); // What is under way there finishes without us.
  }
  return { link, close, setProblem: text => { problem = text; publish(); } };
}
