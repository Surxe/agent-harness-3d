// Hiring, listing and firing. The CLI and the web server both go through here.
import fs from 'node:fs';
import path from 'node:path';
import { findPrs, noticePrs } from './after.js';
import * as claude from './claude.js';
import * as ledger from './ledger.js';
import { pullRequestsFor } from './merged.js';
import { defaultProject, git, resolveProject } from './projects.js';
import { holding } from './saved.js';
import { hostOf, lastLook, locate, look, visit } from './server.js';
import { readTodos, summary, withTodos } from './todos.js';
import { addTree, dropTree, homeTree, lossesIn, removeTree, treeAt } from './trees.js';

const NAMES = ['boris', 'mabel', 'otto', 'pixel', 'gus', 'wanda', 'clyde', 'nori', 'fitz', 'juno', 'brick', 'tofu', 'marge', 'zed', 'pip', 'olga'];

// Short names are the office's own. Claude titles the session itself. They become branch and folder names, so one is never used twice, even when several workers are hired at once.
// Without a `project` the trees are on a server, which looks for itself.
export function claimName(project) {
  for (let round = 1; ; round++) for (const n of NAMES) {
    const name = round === 1 ? n : `${n}-${round}`;
    if (!(project && fs.existsSync(path.join(project, '.claude/worktrees', name))) && ledger.claim(name)) return name;
  }
}

// Starts the session, on whichever computer this runs. `unused` on an error says the name can be given to someone else.
export async function place({ dir, name, base, model, permissionMode, prompt }) {
  const at = await resolveProject(dir).catch(e => { throw Object.assign(e.code === 'ENOENT' ? new Error(`There is no folder ${dir}`) : e, { unused: true }); });
  if (base && !at.git) throw Object.assign(new Error(`${at.path} is not a git repo, so there is no branch ${base} to start from`), { unused: true });
  if (at.git && fs.existsSync(path.join(at.path, '.claude/worktrees', name))) throw Object.assign(new Error(`There already is a tree ${name}`), { taken: true });
  // Claude refreshes the default branch at most once a day, which could miss a merge from an hour ago.
  if (at.git) await git(at.path, 'fetch', '--quiet', 'origin').catch(() => {});
  // Every worker in a git project gets its own tree. A plain folder has nothing to branch.
  let made = null;
  try { if (base) made = await addTree(at.path, name, base); return { id: await claude.startBackground({ cwd: at.path, tree: at.git && name, model, permissionMode, prompt }), project: at.path, tree: at.git }; }
  catch (e) { if (made) await dropTree(at.path, name); throw Object.assign(e, { unused: !!(e.untrusted || (base && !made)) }); }
}

export async function hire({ project, prompt = '', model, permissionMode, base, todos: asked = [], parent = null }) {
  const { host, dir } = locate(project ?? (await defaultProject())), todos = await readTodos(asked), task = todos.length ? withTodos(prompt, todos) : prompt, local = host ? null : (await resolveProject(dir)).path;
  for (;;) {
    const name = claimName(local), order = { dir: local ?? dir, name, base, model, permissionMode, prompt: task }; let at;
    try { at = await (host ? visit(host, { act: 'hire', ...order }) : place(order)); } catch (e) {
      if (e.taken) continue; // The name stays claimed, so the next round takes another.
      if (e.unused || e.unreachable) ledger.release(name);
      throw e.lost ? new Error(`${e.message}. ${name} may have been hired there all the same. Check with "claude agents" on ${host}`) : e;
    }
    const entry = { name, project: at.project, tree: at.tree, host: host ?? 'local', model: model ?? null, prompt: summary(prompt, todos), parent, ...(base && { base }), ...(todos.length && { todos: todos.map(t => t.id) }) };
    ledger.record('hired', at.id, entry); if (host) await look(host);
    return { id: at.id, ...entry };
  }
}

const STATUS = { blocked: 'needs', done: 'done', working: 'working', failed: 'failed', stopped: 'stopped' };

// Without `fresh` it uses the last look at a server, so a slow or missing one holds nobody up.
export async function list({ fresh = true } = {}) {
  const book = [...ledger.read().values()], there = [...new Set(book.filter(w => hostOf(w) && !w.firedAt).map(hostOf))];
  const [mine] = await Promise.all([claude.list(), ...(fresh ? there.map(look) : [])]), looks = new Map(there.map(h => [h, lastLook(h)])), live = new Map(mine.map(s => [s.id, s]));
  // The short id is the start of the full session id.
  const nameOf = session => book.find(w => [w.id, ...(w.was ?? [])].some(id => session?.startsWith(id)))?.name ?? null;
  return book.filter(w => !w.firedAt || w.kept).map(w => {
    const host = hostOf(w), at = host && looks.get(host), s = host ? at?.sessions?.find(x => x.id === w.id) : live.get(w.id), { title, doing, asking, fresh: started, resting } = claude.activity(w.id);
    // For a moment after the start Claude has not written down anything.
    const fresh = started || !(title || doing || asking);
    // Brought back, it waits to be told what to do. Its old task is not what it is doing. At first Claude does not say that it is idle.
    const back = fresh && !!w.rehiredAt;
    // Claude counts a new worker in its own tree as working, even while it sits there without a task.
    const quiet = s?.state === 'working' && (s.status === 'idle' || (back && !s.status)), over = quiet && resting && !fresh && claude.turnEnded(w.id), state = over ? 'done' : quiet && (fresh || resting) ? 'blocked' : s?.state, paused = quiet && resting && !over && (!fresh || !!w.prompt);
    return {
      // Workers hired by an older office have their short name as their title.
      ...w, title: (title === w.name ? null : title) ?? w.title ?? null, doing, asking: paused ? null : asking, parentName: nameOf(w.parent), cwd: s?.cwd ?? null, startedAt: s?.startedAt ?? null, waitingFor: back ? 'Back with its conversation. Tell it what to do next' : paused ? `Waiting for you${doing ? `. Last: ${doing}` : ''}` : (s?.waitingFor ?? null),
      running: s?.pid ? (s.status ?? 'idle') : null, // What its process is doing: busy, waiting or idle.
      status: w.firedAt ? 'fired' : host && (at?.away ?? true) ? 'away' : (STATUS[state] ?? 'missing'),
    };
  });
}

// GitHub is asked from this computer, also about trees on a server.
export const answers = lookup => ({ origin, branch }) => (lookup ?? pullRequestsFor)(origin, branch);

// A worker that can be asked to do something now, and the server it is on.
async function present(id) {
  const w = ledger.read().get(id), host = hostOf(w); if (!w) throw new Error(`No worker with id ${id}`);
  if (host && (await look(host)).away) throw new Error(lastLook(host).why);
  return { w, host, order: { id, home: w.tree ? homeTree(w) : null } };
}

// What firing with `discard` would throw away, for each of its trees.
export async function losses(id, lookup) {
  const { host, order } = await present(id);
  return host ? visit(host, { act: 'losses', ...order }, answers(lookup)) : lossesOf(order, lookup);
}
export const lossesOf = async ({ id, home }, lookup) => lossesIn(await treesOf(id, home), { lookup, leaving: id });
// The tree it was hired into, and the one it is in.
async function treesOf(id, home) { return [...new Set([home, claude.treeOf(id, (await claude.list()).find(s => s.id === id))].filter(Boolean))]; }

// Ends the session, then removes its trees if nothing in them would be lost. Those in `discard` go with everything in them: only trees
// that someone was shown the losses of.
export const fire = (id, lookup, discard = []) => holding(`worker-${id}`, 'It is being fired or brought back already', async () => {
  const { w, host, order } = await present(id);
  // Claude forgets the title along with the session.
  const { title } = claude.activity(id);
  noticePrs(w); await findPrs(w); ledger.record('leaving', id);
  const { kept, ...rest } = await (host ? visit(host, { act: 'end', ...order, discard }, answers(lookup)) : end({ ...order, discard }, lookup));
  ledger.record('fired', id, { kept, ...rest, ...(title && { title }) });
  return { id, kept };
});
// The same, on whichever computer this runs. Where the worker sat is forgotten as soon as it stops. Its conversation and its last tree are
// kept for when it is hired again, see rehire.js.
export async function end({ id, home, discard }, lookup) {
  const trees = await treesOf(id, home), session = claude.conversationOf(id, (await claude.list()).find(s => s.id === id)), at = (await Promise.all(trees.map(t => treeAt(t).catch(() => null)))).findLast(Boolean), last = at ? { repo: at.repo, dir: at.dir, branch: at.branch } : null;
  await claude.stop(id); return { trees, session, last, kept: await clear(id, trees, lookup, discard) };
}

// Tries again what was kept. Returns why something still is, or null once the session and its trees are gone.
export async function release(id, lookup) {
  const w = ledger.read().get(id), host = hostOf(w), trees = w.trees ?? [homeTree(w)];
  return host ? visit(host, { act: 'clear', id, trees }, answers(lookup)).then(r => r.kept, e => e.message) : clear(id, trees, lookup);
}
export async function clear(id, trees, lookup, discard = []) {
  const kept = [];
  for (const dir of trees) { const why = await removeTree(dir, { lookup, leaving: id, discard: discard.includes(dir) }); if (why) kept.push(`Tree kept: ${why}, in ${dir}`); }
  if (kept.length) return kept.join('\n');
  // Last, because Claude deletes the tree too, and ignored files with it, without a word.
  try { await claude.remove(id); } catch (e) { if (!/no (session|job) matching/i.test(e.message)) return e.message; }
  return null;
}
