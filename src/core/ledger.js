// Append-only record of who was hired, by whom, and how it ended. Claude does not store the parent itself.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const stateDir = () =>
  process.env.OFFICE_STATE_DIR ?? path.join(process.env.XDG_STATE_HOME ?? path.join(os.homedir(), '.local/state'), 'agent-office');
const file = () => path.join(stateDir(), 'ledger.jsonl');

export function record(type, id, data = {}) {
  fs.mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  fs.appendFileSync(file(), JSON.stringify({ type, id, at: new Date().toISOString(), ...data }) + '\n', { mode: 0o600 });
}

// Creating a folder either succeeds or fails, so two processes can never claim the same name.
const claimed = name => path.join(stateDir(), 'names', name);
export function claim(name) {
  fs.mkdirSync(path.dirname(claimed(name)), { recursive: true, mode: 0o700 });
  try { fs.mkdirSync(claimed(name)); return true; } catch (e) { if (e.code === 'EEXIST') return false; throw e; }
}
export const release = name => fs.rmdirSync(claimed(name));

// Joining a stopped session starts it again. Done while it is being fired or moved out of its tree, that leaves a process nobody can see, so
// terminals ask this first. A firing that broke off does not count for long.
export const canJoin = id => { const w = read().get(id); const recent = at => !!at && Date.now() - Date.parse(at) < 120_000; return !recent(w?.leavingAt) && !recent(w?.movingAt) && !w?.firedAt; };

// Folds the events into one entry per worker, in hiring order. A worker takes the lowest free desk and keeps it
// until fired, so replaying the events always gives the same seating. Those on a server have a room of their own, where desks
// count down from -1.
export const read = () => fold().workers;
// Pull requests by address, whoever made them. Two sessions can share one after a resume, so merges belong to the address.
export const prs = () => fold().prs;
function fold() {
  const workers = new Map(), taken = new Set(), prs = new Map(), sit = far => { let desk = far ? -1 : 0; while (taken.has(desk)) desk += far ? -1 : 1; taken.add(desk); return desk; };
  let text = '';
  try { text = fs.readFileSync(file(), 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  for (const line of text.split('\n')) {
    if (!line) continue;
    const { type, id, at, ...data } = JSON.parse(line);
    if (type === 'hired') { workers.set(id, { id, hiredAt: at, desk: sit(data.host && data.host !== 'local'), prs: [], ...data }); }
    else if (type === 'leaving' && workers.has(id)) workers.get(id).leavingAt = at;
    // Back after being fired, or after its session failed. Its id is new if its conversation was another one by then.
    else if (type === 'rehired' && workers.has(data.from)) {
      const w = workers.get(data.from), far = w.host && w.host !== 'local'; if (w.id !== id) { workers.delete(w.id); w.was = [...(w.was ?? []), w.id]; for (const p of w.prs) p.by.push(id); }
      Object.assign(w, { id, rehiredAt: at, session: data.session, firedAt: null, leavingAt: null, movingAt: null, kept: null, desk: w.desk ?? sit(far) }); workers.set(id, w);
    }
    else if (type === 'moving' && workers.has(id)) workers.get(id).movingAt = at;
    else if (type === 'moved' && workers.has(id)) workers.get(id).movingAt = null;
    else if (type === 'pr') {
      const [, repo, number] = data.url.match(/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/), pr = prs.get(data.url) ?? { url: data.url, repo, number: Number(number), by: [], closedTodos: [] }; prs.set(data.url, pr); if (data.branch) pr.branch = data.branch;
      // Nobody is named when only GitHub knows of it. A worker can still turn out to have made it.
      if (id && !pr.by.includes(id)) { pr.by.push(id); workers.get(id)?.prs.push(pr); }
    } else if (prs.has(data.url)) {
      const pr = prs.get(data.url), { todo, url, ...rest } = data;
      if (type === 'todo') pr.closedTodos.push(todo); else Object.assign(pr, { [`${type}At`]: at }, rest);
    } else if (type === 'fired' && workers.has(id)) { const w = workers.get(id); if (w.desk !== null) taken.delete(w.desk); Object.assign(w, { firedAt: w.firedAt ?? at, desk: null, ...data }); }
  }
  return { workers, prs };
}
