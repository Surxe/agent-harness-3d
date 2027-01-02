import '@xterm/xterm/css/xterm.css';
import { neighbour } from '../room/desks.js';
import { createRoom } from '../room/scene.js';
import { heading } from '../shared/describe.js';
import { snapshot } from '../shared/snapshot.js';
import { pickFormer } from './former.js';
import { GUNS, askLosses, drawGuns } from './guns.js';
import { at as hostOf, drawList, el } from './list.js';
import * as saved from './saved.js';
import { Pane } from './terminal.js';
import { pickTodos } from './todos.js';

const $ = s => document.querySelector(s), form = $('#hire'), hireButton = form.querySelector('button'), todosButton = $('#from-todos'), help = $('#help'), KEEP = 8; // Open terminals kept warm, so going back to one is instant.
let workers = [], cur = null, typing = false, trust = null, gun = 'pistol', motion = 'smooth';
const panes = new Map(), seen = new Map(), past = saved.load(); let restored = false, posting = 0;

let room = null;
try { if (!new URLSearchParams(location.search).has('flat')) room = createRoom($('#room'), { onArrive: settle, onPick: pickDesk }); } catch (e) { console.warn(`No 3D here, using the flat page: ${e.message}`); $('#room').replaceChildren(); }
document.body.classList.toggle('flat', !room);

// Waits out a restart of the office before asking. The office finishes what it was asked before it stops.
async function post(url, body) {
  posting++;
  try {
    for (let i = 0; i < 100 && events?.readyState !== 1; i++) await new Promise(r => setTimeout(r, 100));
    const r = await fetch(url, { method: 'POST', body: JSON.stringify(body) }).catch(() => { throw Object.assign(new Error('The office stopped before it answered. Look at the list before you try again.'), { offline: true }); }), j = await r.json();
    if (!r.ok) throw Object.assign(new Error(j.error), j); return j;
  } finally { posting--; }
}
const say = text => { $('#error').textContent = text; };
const worker = id => workers.find(w => w.id === id), at = desk => workers.find(w => w.desk === desk);
const sits = w => !!w && w.desk !== null, seated = () => workers.filter(sits);
const unread = w => ['needs', 'done', 'failed'].includes(w.status) && w.id !== cur && seen.get(w.id) !== w.status;

function draw() {
  drawList($('#workers'), workers, { cur, unread, onPick: id => select(id) });
  const w = worker(cur); $('#bar b').textContent = w ? heading(w) : (trust ? 'Trust this project' : ''); $('#bar small').textContent = w ? (w.title ? `${w.name} · ` : '') + (hostOf(w) ? `${hostOf(w)} · ` : '') + w.project.split('/').pop() + (w.tree ? '' : ' · no tree of its own') : trust ? 'Answer Claude below. The worker starts once you accept.' : '';
  $('#fire').hidden = $('#guns').hidden = $('#toggle').hidden = !w; drawGuns($('#guns'), gun, hold); $('#fire').textContent = GUNS.find(g => g.id === gun).act; $('#toggle').textContent = typing ? 'Close terminal' : 'Open terminal'; $('#empty').hidden = seated().length > 0 || !!trust;
  const waiting = workers.filter(unread).length; document.title = `${waiting ? `(${waiting}) ` : ''}Agent office`; remember();
}

// ---- moving and terminals
function select(id, { open = typing } = {}) {
  const w = worker(id); if (!w || w.desk === null) return;
  closeTrust(); if (cur !== id) panes.get(cur)?.hide(); cur = id; if (w.status !== 'away') seen.set(id, w.status);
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
  // The connection to a server broke. The worker never noticed, and the last picture stays until it is back.
  if (code === 4001) return setTimeout(() => { if (panes.get(id) === p && id === cur) rejoin(); }, 2000);
  if (code !== 4000) return rejoin(); // The office went away. The worker is still running.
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
  Tab: e => step(e.shiftKey ? -1 : 1), n: nextWaiting, o: () => room.look(!room.overview), f: () => shoot(), 1: () => hold('dart'), 2: () => hold('pistol'), 3: () => hold('shotgun'), h: () => hireButton.focus(), t: () => fromTodos(), r: () => bringBack(), '?': () => { help.open = !help.open; },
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
  const pane = new Pane($('#terms'), `/trust?project=${encodeURIComponent(body.project)}`, { onShortcut: shortcut, onClosed: code => { if (code !== 4000) setTimeout(rejoin, code === 4001 ? 2000 : 0); } });
  let busy = false;
  const timer = setInterval(async () => { if (busy) return; busy = true; try { const w = await post('/api/hire', body); if (trust?.timer === timer) closeTrust(); else clearInterval(timer); await arrived(w); } catch (e) { if (!e.untrusted && !e.offline) { clearInterval(timer); say(e.message); } } busy = false; }, 2000);
  trust = { pane, timer, body }; setTyping(true); settle(); pane.show(); draw();
}
async function arrived(w) { say(''); if (form.contains(document.activeElement)) document.activeElement.blur(); for (let i = 0; i < 40 && !worker(w.id); i++) await new Promise(r => setTimeout(r, 50)); select(w.id, { open: typing || !w.prompt }); }
async function hire(body) {
  hireButton.disabled = todosButton.disabled = true; say('');
  try { await arrived(await post('/api/hire', body)); } catch (err) { err.untrusted ? askTrust(body) : say(err.message); }
  hireButton.disabled = todosButton.disabled = false;
}
form.addEventListener('submit', e => { e.preventDefault(); hire({ project: form.project.value }); });
async function fromTodos() {
  if (todosButton.disabled) return;
  const picked = await pickTodos($('#todos'), form.project, id => seated().filter(w => w.todos?.includes(id)).map(w => w.name));
  if (picked) { form.project.value = picked.project; remember(); hire(picked); } else if (typing) (panes.get(cur) ?? trust?.pane)?.term.focus();
}
todosButton.addEventListener('click', () => { todosButton.blur(); fromTodos(); });

// Someone who was fired or failed, with their conversation.
let returning = false;
async function bringBack() {
  if (returning) return; returning = true; say('');
  const w = await pickFormer($('#former'), id => post('/api/rehire', { id })); returning = false; if (!w) return refocus();
  // One that failed can still have its old terminal here.
  panes.get(w.id)?.dispose(); panes.delete(w.id); seen.delete(w.id); await arrived(w);
}
$('#from-former').addEventListener('click', e => { e.currentTarget.blur(); bringBack(); });

// The current worker is gone. In the room you stay at the empty desk; the flat page has nothing else to show.
function leave(w) {
  panes.get(w.id)?.dispose(); panes.delete(w.id); cur = null; if (room) return typing && setTyping(false);
  const next = neighbour(seated().filter(x => x.id !== w.id).map(x => x.desk), w.desk, 1); if (next !== null) select(at(next).id);
}
// Answers come from the click or Escape itself. The dialog's own close event arrives late, and could answer the next question.
function ask(question, act = 'Fire') {
  const d = $('#ask'); d.querySelector('p').textContent = question; d.querySelector('.danger').textContent = act; d.showModal();
  return new Promise(done => { d.oncancel = () => done(false); d.querySelector('form').onsubmit = e => done(e.submitter?.value === 'yes'); });
}
const firing = new Set(), stopping = new Set(), refocus = () => { if (typing) (panes.get(cur) ?? trust?.pane)?.term.focus(); };
function hold(id) { gun = id; if (room) room.gun = id; draw(); refocus(); }
const shoot = () => (gun === 'dart' ? interrupt() : fire(gun === 'shotgun'));
async function interrupt() {
  const w = worker(cur); if (!w || firing.has(w.id) || stopping.has(w.id)) return; stopping.add(w.id); say(''); room?.shoot(w.id, 'dart'); refocus();
  try { await post('/api/interrupt', { id: w.id }); } catch (e) { if (sits(worker(w.id)) && !firing.has(w.id)) say(`${w.name} was not interrupted: ${e.message}`); }
  stopping.delete(w.id);
}
async function fire(all) {
  const w = worker(cur), busy = w && ['working', 'needs'].includes(w.status); if (!w || firing.has(w.id)) return; let discard = [];
  if (all) { discard = await askLosses($('#losses'), w, busy); if (!discard) return refocus(); }
  else if (busy && !(await ask(`${w.name} is in the middle of something. Fire anyway?`))) return refocus();
  // The question stays open for as long as it takes, and the worker can leave meanwhile.
  if (!sits(worker(w.id)) || firing.has(w.id)) return;
  // They put their hands up now, and only drop once the session has really ended.
  firing.add(w.id); closeTerminal(); room?.shoot(w.id, all ? 'shotgun' : 'pistol'); say('');
  try {
    const r = await post('/api/fire', { id: w.id, discard }); panes.get(w.id)?.dispose(); panes.delete(w.id);
    if (r.kept) say(all ? `${w.name} is fired, but not everything went. ${r.kept}` : `${w.name}'s tree was kept because it holds unsaved work.`);
    if (cur === w.id) leave(w);
  } catch (e) { room?.spare(w.id); say(`${w.name} was not fired: ${e.message}`); }
  firing.delete(w.id); draw();
}
$('#fire').addEventListener('click', e => { e.target.blur(); shoot(); });
$('#close-office').addEventListener('click', async e => {
  e.currentTarget.blur(); if (!(await ask('Close the office? Your workers keep going, and are here when you open it again.', 'Close office'))) return refocus();
  say(''); try { await post('/api/close', {}); } catch (err) { say(`The office was not closed: ${err.message}`); }
});
// Give the keys back at once: to the terminal if one is open, else to the room.
help.querySelector('summary').addEventListener('click', e => { e.currentTarget.blur(); refocus(); });
$('#toggle').addEventListener('click', e => { e.target.blur(); typing ? closeTerminal() : select(cur, { open: true }); });

// ---- news from the server
let events; const visibility = () => { if (events?.readyState === 1) events.send(JSON.stringify({ hidden: document.hidden })); };
document.addEventListener('visibilitychange', visibility);
function listen() {
  events = new WebSocket(`ws://${location.host}/events`); events.onopen = () => { visibility(); online(); rejoin(); };
  events.onmessage = e => {
    const m = JSON.parse(e.data); if (m.screen) return panes.get(m.screen.id)?.ws ? undefined : room?.setScreen(m.screen.id, m.screen);
    if (m.closed) { closedHere(true); return notice(); }
    if (m.build !== window.build) reload();
    problem = m.problem; gone = m.server; notice(); drawUnfinished(m.unfinished ?? [], m.settling); if (!m.workers) return;
    const before = new Map(workers.map(w => [w.id, w])); workers = m.workers;
    for (const w of workers) { const old = before.get(w.id); w.changedAt = old?.status === w.status ? old.changedAt : Date.now(); if (!restored) recall(w); if (w.status === 'working') seen.delete(w.id); }
    if (cur && !sits(worker(cur))) leave(before.get(cur));
    if (cur && worker(cur).status !== 'away') seen.set(cur, worker(cur).status);
    listProjects(m.projects);
    room?.sync(workers); if (!restored) return restore();
    draw(); if (!cur && !trust && !before.size && seated().length) select(seated()[0].id);
  };
  events.onclose = () => { offline ??= Date.now(); setTimeout(listen, Date.now() - offline < 10_000 ? 200 : 1500); setTimeout(notice, 800); };
}

// Folders here first, then those on the server, which are written host:/path. They can change while the page is open.
let listed = '';
function listProjects(all) {
  if (JSON.stringify(all) === listed || document.activeElement === form.project) return; listed = JSON.stringify(all);
  const was = form.project.value, split = p => p.match(/^([^/:]+):(.*)$/) ?? [null, '', p], groups = Map.groupBy(all, p => split(p)[1]), options = ps => ps.map(p => new Option(split(p)[2].split('/').pop(), p));
  form.project.replaceChildren(...(groups.size < 2 ? options(all) : [...groups].map(([host, ps]) => { const g = el('optgroup', { label: host || 'This computer' }); g.append(...options(ps)); return g; })));
  if (all.includes(was)) form.project.value = was;
}

// ---- what a merge left undone
let undone = '';
function drawUnfinished(all, settling) {
  const now = JSON.stringify([all, settling]); if (now === undone) return; undone = now;
  const act = (repo, action) => post('/api/merged', { repo, action }).catch(e => say(e.message));
  $('#unfinished').replaceChildren(...all.map(({ repo, prs, lines }) => el('section', {}, el('p', {}, el('b', {}, repo.split('/')[1]), `, after merging ${prs.map(n => `#${n}`).join(', ')}:`), ...lines.map(l => el('p', {}, l)),
    el('button', { disabled: settling, onclick: e => { e.target.blur(); act(repo, 'retry'); } }, settling ? 'Working on it…' : 'Try again'), el('button', { onclick: e => { e.target.blur(); act(repo, 'dismiss'); } }, 'Dismiss'))));
}

// ---- restarts. The office can be restarted, or its code changed, while you work in it.
let offline = null, shut = false, expired = false, problem = null, gone = null;
function closedHere(on) { shut = on; $('#close-office').disabled = on; }
function online() { closedHere(false); offline = null; expired = false; notice(); }
function rejoin() { if (events?.readyState !== 1) return; for (const p of [panes.get(cur), trust?.pane]) if (p && !p.ws && !p.el.hidden) p.connect({ keep: true }); }
async function notice() {
  if (offline && !expired) expired = await fetch('build').then(r => r.status === 403, () => false);
  const n = $('#notice'), away = offline && Date.now() - offline > 700;
  n.textContent = expired ? 'This page is no longer signed in. Open the link the office printed.' : shut ? 'The office is closed. Your workers keep going. This page comes back by itself when you open the office again.' : away ? 'The office is restarting. Your workers keep going.' : problem ? `New code has an error, so the last version that worked is still running. ${problem.split('\n').find(l => /error/i.test(l)) ?? problem.split('\n')[0]}` : gone && seated().some(w => hostOf(w) === gone.name) ? `${gone.name} is out of reach. Its workers keep going, and come back here by themselves.` : '';
  n.title = problem ?? gone?.why ?? ''; n.hidden = !n.textContent;
}

function remember() {
  if (!restored) return; const marks = {};
  for (const w of workers) marks[w.id] = { seen: seen.get(w.id), status: w.status, changedAt: w.changedAt };
  saved.save({ cur, typing, overview: !!room?.overview, marks, trust: trust?.body ?? null, project: form.project.value });
}
addEventListener('pagehide', remember); form.addEventListener('input', remember);
function recall(w) { const m = past.marks?.[w.id]; if (!m) return; if (m.status === w.status) w.changedAt = m.changedAt; if (m.seen && w.status !== 'working') seen.set(w.id, m.seen); }
// Puts everything back where it was, without the walk to the desk.
function restore() {
  restored = true; const { project, trust: asked } = past, was = sits(worker(past.cur)) ? past.cur : null;
  if ([...form.project.options].some(o => o.value === project)) form.project.value = project;
  if (asked) return askTrust(asked);
  if (was && room) room.speed = 'instant';
  if (was) select(was, { open: past.typing }); else if (seated().length) select(seated()[0].id);
  if (was && room) { if (past.overview && !past.typing) room.look(true); room.speed = motion; }
  draw();
}

// The page has new code. Load it at a quiet moment, never in the middle of typing, hiring or answering.
let touched = 0, reloading = false;
for (const kind of ['keydown', 'pointerdown', 'paste']) addEventListener(kind, () => { touched = Date.now(); }, true);
function reload() {
  if (reloading) return; reloading = true;
  const t = setInterval(() => { if (offline || posting || firing.size || $('dialog[open]') || Date.now() - touched < 2000) return; clearInterval(t); remember(); location.reload(); }, 100);
}
setTyping(false); listen();
window.office = { panes, room, get cur() { return cur; }, get workers() { return workers; }, get typing() { return typing && !document.body.classList.contains('travelling'); }, get marks() { return { seen: Object.fromEntries(seen), changedAt: Object.fromEntries(workers.map(w => [w.id, w.changedAt])) }; } }; // Used by the tests.
