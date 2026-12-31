import '@xterm/xterm/css/xterm.css';
import { Pane } from './terminal.js';

const $ = s => document.querySelector(s), form = $('#hire');
const GROUPS = [['needs', 'Needs you', '!'], ['done', 'Finished', '✓'], ['working', 'Working', '⋯'], ['failed', 'Failed', '×'], ['stopped', 'Stopped', '×'], ['missing', 'Missing', '?'], ['fired', 'Fired, tree kept', '×']];
const KEEP = 8; // Open terminals kept warm, so going back to one is instant.
let workers = [], cur = null, trust = null; const panes = new Map(), seen = new Map();

const post = async (url, body) => { const r = await fetch(url, { method: 'POST', body: JSON.stringify(body) }), j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error), j); return j; };
const say = text => { $('#error').textContent = text; };
const order = () => GROUPS.flatMap(([k]) => workers.filter(w => w.status === k)).filter(w => w.status !== 'fired');
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

function draw() {
  $('#workers').replaceChildren(...GROUPS.flatMap(([key, label, icon]) => {
    const group = workers.filter(w => w.status === key); if (!group.length) return [];
    return [el('h2', {}, `${label} `, el('em', {}, String(group.length))), ...group.map(w => {
      const note = w.status === 'fired' ? w.kept.split('\n')[0] : w.waitingFor ?? (w.prompt || 'No prompt yet');
      const b = el('button', { className: `${key} ${unread(w) ? 'unread' : ''}`, title: w.status === 'fired' ? w.kept : w.prompt, disabled: w.status === 'fired', onclick: () => open(w.id) },
        el('i', {}, icon), el('span', {}, el('b', {}, w.name), el('small', {}, note), ...(w.parentName ? [el('small', {}, `Hired by ${w.parentName}`)] : [])));
      b.dataset.id = w.id; if (w.id === cur) b.setAttribute('aria-current', 'true'); return b;
    })];
  }));
  const w = workers.find(x => x.id === cur); $('#bar b').textContent = w?.name ?? (trust ? 'Trust this project' : ''); $('#bar small').textContent = w ? w.project.split('/').pop() : trust ? 'Answer Claude below. The worker starts once you accept.' : '';
  $('#fire').hidden = !w; $('#empty').hidden = !!(w || trust);
  document.title = `${workers.filter(unread).length ? `(${workers.filter(unread).length}) ` : ''}Agent office`;
}
const unread = w => ['needs', 'done', 'failed'].includes(w.status) && w.id !== cur && seen.get(w.id) !== w.status;

function open(id) {
  const w = workers.find(x => x.id === id); if (!w) return;
  closeTrust(); panes.get(cur)?.hide(); cur = id; seen.set(id, w.status);
  let p = panes.get(id);
  if (!p) p = new Pane($('#terms'), `/attach/${id}`, { onShortcut: shortcut, onClosed: code => closed(id, code) });
  panes.delete(id); panes.set(id, p); // Most recent last.
  for (const [old, q] of panes) { if (panes.size <= KEEP) break; q.dispose(); panes.delete(old); }
  p.show(); draw();
}
// Ctrl+Z and /exit detach. The session is still running, so join it again.
function closed(id, code) {
  const p = panes.get(id); if (!p) return; const now = Date.now();
  if (code !== 4000) return p.term.write('\r\n\x1b[31mLost the office server. Restart it, then open its new link.\x1b[0m\r\n');
  if (now - (p.joined ?? 0) < 3000) return p.term.write('\r\n\x1b[31mThis terminal keeps closing. Select the worker again to retry.\x1b[0m\r\n');
  p.joined = now; if (id === cur) p.connect();
}
function shortcut(key) {
  const all = order(), i = all.findIndex(w => w.id === cur); if (!all.length) return;
  if (key === 'ArrowRight') open(all[(i + 1) % all.length].id);
  if (key === 'ArrowLeft') open(all[(i - 1 + all.length) % all.length].id);
  if (key === 'ArrowDown') { const w = all.find(unread) ?? all.find(x => x.id !== cur && x.status === 'needs'); if (w) open(w.id); }
}
addEventListener('keydown', e => { if (e.ctrlKey && e.shiftKey && e.key.startsWith('Arrow') && !e.defaultPrevented) { e.preventDefault(); shortcut(e.key); } });

function closeTrust() { trust?.pane.dispose(); if (trust) clearInterval(trust.timer); trust = null; }
function askTrust(body) {
  panes.get(cur)?.hide(); cur = null; closeTrust();
  const pane = new Pane($('#terms'), `/trust?project=${encodeURIComponent(body.project)}`, { onShortcut: shortcut, onClosed: () => {} });
  let busy = false;
  const timer = setInterval(async () => { if (busy) return; busy = true; try { const w = await post('/api/hire', body); if (trust?.timer === timer) closeTrust(); else clearInterval(timer); await arrived(w); } catch (e) { if (!e.untrusted) { clearInterval(timer); say(e.message); } } busy = false; }, 2000);
  trust = { pane, timer }; pane.show(); draw();
}
const arrived = async w => { say(''); form.prompt.value = ''; for (let i = 0; i < 40 && !workers.some(x => x.id === w.id); i++) await new Promise(r => setTimeout(r, 50)); open(w.id); };

form.addEventListener('submit', async e => {
  e.preventDefault(); const body = { prompt: form.prompt.value, project: form.project.value, model: form.model.value }, b = form.querySelector('button'); b.disabled = true; say('');
  try { await arrived(await post('/api/hire', body)); } catch (err) { err.untrusted ? askTrust(body) : say(err.message); }
  b.disabled = false;
});
$('#fire').addEventListener('click', async () => {
  const w = workers.find(x => x.id === cur); if (!w) return;
  if (w.status === 'working' || w.status === 'needs') { const d = $('#ask'); d.querySelector('p').textContent = `${w.name} is in the middle of something. Fire anyway?`; d.returnValue = 'no'; d.showModal(); await new Promise(r => d.addEventListener('close', r, { once: true })); if (d.returnValue !== 'yes') return panes.get(cur)?.term.focus(); }
  const next = order().find(x => x.id !== w.id); panes.get(w.id)?.dispose(); panes.delete(w.id); cur = null;
  try { const r = await post('/api/fire', { id: w.id }); say(r.kept ? `${w.name}'s tree was kept because it holds unsaved work.` : ''); } catch (e) { say(e.message); }
  next ? open(next.id) : draw();
});
function listen() {
  const ws = new WebSocket(`ws://${location.host}/events`);
  ws.onmessage = e => {
    const m = JSON.parse(e.data); workers = m.workers; const now = workers.find(w => w.id === cur); if (now) seen.set(cur, now.status);
    for (const w of workers) if (w.status === 'working') seen.delete(w.id);
    if (!form.project.options.length) form.project.append(...m.projects.map(p => new Option(p.split('/').pop(), p)));
    draw(); if (!cur && !trust && order().length) open(order()[0].id);
  };
  ws.onclose = () => setTimeout(listen, 1500);
}
listen();
window.office = { panes, get cur() { return cur; }, get workers() { return workers; } }; // Used by the end-to-end test.
