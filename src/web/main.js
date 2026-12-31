import '@xterm/xterm/css/xterm.css';
import { neighbour } from '../room/desks.js';
import { createRoom } from '../room/scene.js';
import { snapshot } from '../shared/snapshot.js';
import { drawList } from './list.js';
import { Pane } from './terminal.js';

const $ = s => document.querySelector(s), form = $('#hire'), KEEP = 8; // Open terminals kept warm, so going back to one is instant.
let workers = [], cur = null, typing = false, trust = null, motion = 'smooth';
const panes = new Map(), seen = new Map();

let room = null;
try { if (!new URLSearchParams(location.search).has('flat')) room = createRoom($('#room'), { onArrive: settle, onPick: pickDesk }); } catch (e) { console.warn(`No 3D here, using the flat page: ${e.message}`); $('#room').replaceChildren(); }
document.body.classList.toggle('flat', !room);

const post = async (url, body) => { const r = await fetch(url, { method: 'POST', body: JSON.stringify(body) }), j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error), j); return j; };
const say = text => { $('#error').textContent = text; };
const worker = id => workers.find(w => w.id === id), at = desk => workers.find(w => w.desk === desk);
const seated = () => workers.filter(w => w.desk !== null);
const unread = w => ['needs', 'done', 'failed'].includes(w.status) && w.id !== cur && seen.get(w.id) !== w.status;

function draw() {
  drawList($('#workers'), workers, { cur, unread, onPick: id => select(id) });
  const w = worker(cur); $('#bar b').textContent = w?.name ?? (trust ? 'Trust this project' : ''); $('#bar small').textContent = w ? w.project.split('/').pop() + (w.tree ? '' : ' · no tree of its own') : trust ? 'Answer Claude below. The worker starts once you accept.' : '';
  $('#fire').hidden = $('#toggle').hidden = !w; $('#toggle').textContent = typing ? 'Close terminal' : 'Open terminal'; $('#empty').hidden = seated().length > 0 || !!trust;
  const waiting = workers.filter(unread).length; document.title = `${waiting ? `(${waiting}) ` : ''}Agent office`;
}

// ---- moving and terminals
function select(id, { open = typing } = {}) {
  const w = worker(id); if (!w || w.desk === null) return;
  closeTrust(); if (cur !== id) panes.get(cur)?.hide(); cur = id; seen.set(id, w.status); sessionStorage.cur = id;
  // Join the terminal right away, so it is ready by the time the camera arrives.
  setTyping(open); if (room && (room.overview || room.standing !== w.desk || !room.settled)) { document.body.classList.add('travelling'); room.settled = true; room.goTo(w.desk); }
  draw();
}
function settle() { document.body.classList.remove('travelling'); }
function setTyping(on) {
  typing = on || !room; document.body.classList.toggle('typing', typing); $('#terms').inert = !typing; if (room) room.busy = typing;
  if (!typing) { document.activeElement?.blur(); return; }
  if (!cur) return;
  let p = panes.get(cur); const id = cur;
  if (!p) p = new Pane($('#terms'), `/attach/${id}`, { onShortcut: shortcut, onClosed: code => closed(id, code) });
  panes.delete(id); panes.set(id, p); // Most recent last.
  for (const [old, q] of panes) { if (panes.size <= KEEP) break; q.dispose(); panes.delete(old); }
  p.show();
}
function closeTerminal() { if (!room) return; copyScreens(); setTyping(false); draw(); }
function pickDesk(desk, wasOverview) { const w = at(desk); if (w && w.id !== cur) select(w.id); else if (w && !wasOverview) select(w.id, { open: true }); else if (w) select(w.id); }
function step(by) { const from = worker(cur)?.desk ?? room?.standing ?? 0, next = neighbour(seated().map(w => w.desk), from, by); if (next !== null) select(at(next).id); }
function nextWaiting() {
  const all = seated().filter(w => w.id !== cur), since = (a, b) => (a.changedAt ?? 0) - (b.changedAt ?? 0);
  const w = [...all.filter(x => x.status === 'needs').sort(since), ...all.filter(x => unread(x) && x.status !== 'needs').sort(since)][0];
  if (w) select(w.id); else say('Nobody else is waiting on you.');
}
// Ctrl+Z and /exit detach. The session is still running, so join it again.
function closed(id, code) {
  const p = panes.get(id), red = s => p.term.write(`\r\n\x1b[31m${s}\x1b[0m\r\n`); if (!p) return; const now = Date.now();
  if (code !== 4000) return red('Lost the office server. Restart it, then open its new link.');
  if (now - (p.joined ?? 0) < 3000) return red('This terminal keeps closing. Select the worker again to retry.');
  p.joined = now; if (id === cur) p.connect();
}
// A worker with a joined terminal is not read by the server, so its monitor copies the terminal.
function copyScreens() { if (room) for (const [id, p] of panes) if (p.changed && p.ws && worker(id)) { p.changed = false; room.setScreen(id, snapshot(p.term)); } }
setInterval(copyScreens, 2000);

// ---- keys
function shortcut(key) { if (key === 'ArrowRight') step(1); if (key === 'ArrowLeft') step(-1); if (key === 'ArrowDown') nextWaiting(); if (key === 'ArrowUp') closeTerminal(); }
const MOTIONS = ['smooth', 'fast', 'instant'];
function setMotion(m) { motion = MOTIONS.includes(m) ? m : 'smooth'; $('#motion').value = motion; if (room) room.speed = motion; }
$('#motion').addEventListener('change', e => { localStorage.motion = e.target.value; setMotion(e.target.value); e.target.blur(); });
setMotion(localStorage.motion ?? (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'));
const KEYS = {
  Tab: e => step(e.shiftKey ? -1 : 1), n: nextWaiting, o: () => room.look(!room.overview), f: () => fire(), h: () => form.prompt.focus(),
  m: () => { localStorage.motion = MOTIONS[(MOTIONS.indexOf(motion) + 1) % 3]; setMotion(localStorage.motion); },
  Enter: () => { if (cur) select(cur, { open: true }); },
};
addEventListener('keydown', e => {
  if (e.defaultPrevented || $('dialog[open]')) return;
  if (e.ctrlKey && e.shiftKey && e.key.startsWith('Arrow')) { e.preventDefault(); return shortcut(e.key); }
  const inField = document.activeElement?.closest('form, footer, #terms');
  if (inField) { if (e.key === 'Escape' && !typing) document.activeElement.blur(); return; }
  if (!room || typing || e.ctrlKey || e.metaKey || e.altKey) return;
  const act = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (!act || (e.repeat && e.key !== 'Tab')) return;
  if (e.key === 'Enter' && document.activeElement?.closest('button')) return;
  e.preventDefault(); act(e);
});

// ---- hiring and firing
function closeTrust() { if (!trust) return; trust.pane.dispose(); clearInterval(trust.timer); trust = null; if (room) setTyping(false); }
function askTrust(body) {
  panes.get(cur)?.hide(); cur = null; closeTrust();
  const pane = new Pane($('#terms'), `/trust?project=${encodeURIComponent(body.project)}`, { onShortcut: shortcut, onClosed: () => {} });
  let busy = false;
  const timer = setInterval(async () => { if (busy) return; busy = true; try { const w = await post('/api/hire', body); if (trust?.timer === timer) closeTrust(); else clearInterval(timer); await arrived(w); } catch (e) { if (!e.untrusted) { clearInterval(timer); say(e.message); } } busy = false; }, 2000);
  trust = { pane, timer }; setTyping(true); settle(); pane.show(); draw();
}
async function arrived(w) { say(''); form.prompt.value = ''; form.prompt.blur(); for (let i = 0; i < 40 && !worker(w.id); i++) await new Promise(r => setTimeout(r, 50)); select(w.id, { open: typing || !w.prompt }); }
form.addEventListener('submit', async e => {
  e.preventDefault(); const body = { prompt: form.prompt.value, project: form.project.value, model: form.model.value }, b = form.querySelector('button'); b.disabled = true; say('');
  try { await arrived(await post('/api/hire', body)); } catch (err) { err.untrusted ? askTrust(body) : say(err.message); }
  b.disabled = false;
});
form.prompt.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });

// The current worker is gone. In the room you stay at the empty desk; the flat page has nothing else to show.
function leave(w) {
  panes.get(w.id)?.dispose(); panes.delete(w.id); cur = null; if (room) return typing && setTyping(false);
  const next = neighbour(seated().filter(x => x.id !== w.id).map(x => x.desk), w.desk, 1); if (next !== null) select(at(next).id);
}
// Answers come from the click or Escape itself. The dialog's own close event arrives late, and could answer the next question.
function ask(question) {
  const d = $('#ask'); d.querySelector('p').textContent = question; d.showModal();
  return new Promise(done => { d.oncancel = () => done(false); d.querySelector('form').onsubmit = e => done(e.submitter?.value === 'yes'); });
}
const firing = new Set();
async function fire() {
  const w = worker(cur); if (!w || firing.has(w.id)) return;
  if (w.status === 'working' || w.status === 'needs') {
    if (!(await ask(`${w.name} is in the middle of something. Fire anyway?`))) { if (typing) panes.get(cur)?.term.focus(); return; }
  }
  // They put their hands up now, and only drop once the session has really ended.
  firing.add(w.id); closeTerminal(); room?.shoot(w.id); say('');
  try {
    const r = await post('/api/fire', { id: w.id }); panes.get(w.id)?.dispose(); panes.delete(w.id);
    if (r.kept) say(`${w.name}'s tree was kept because it holds unsaved work.`);
    if (cur === w.id) leave(w);
  } catch (e) { room?.spare(w.id); say(`${w.name} was not fired: ${e.message}`); }
  firing.delete(w.id); draw();
}
$('#fire').addEventListener('click', e => { e.target.blur(); fire(); });
$('#toggle').addEventListener('click', e => { e.target.blur(); typing ? closeTerminal() : select(cur, { open: true }); });

// ---- news from the server
let events; const visibility = () => { if (events?.readyState === 1) events.send(JSON.stringify({ hidden: document.hidden })); };
document.addEventListener('visibilitychange', visibility);
function listen() {
  events = new WebSocket(`ws://${location.host}/events`); events.onopen = visibility;
  events.onmessage = e => {
    const m = JSON.parse(e.data); if (m.screen) return panes.get(m.screen.id)?.ws ? undefined : room?.setScreen(m.screen.id, m.screen);
    const before = new Map(workers.map(w => [w.id, w])); workers = m.workers;
    for (const w of workers) { const old = before.get(w.id); w.changedAt = old?.status === w.status ? old.changedAt : Date.now(); if (w.status === 'working') seen.delete(w.id); }
    if (cur && !(worker(cur)?.desk >= 0)) leave(before.get(cur));
    if (cur) seen.set(cur, worker(cur).status);
    if (!form.project.options.length) form.project.append(...m.projects.map(p => new Option(p.split('/').pop(), p)));
    room?.sync(workers); draw();
    if (!cur && !trust && !before.size && seated().length) select((worker(sessionStorage.cur) ?? seated()[0]).id);
  };
  events.onclose = () => setTimeout(listen, 1500);
}
setTyping(false); listen();
window.office = { panes, room, get cur() { return cur; }, get workers() { return workers; }, get typing() { return typing && !document.body.classList.contains('travelling'); } }; // Used by the tests.
