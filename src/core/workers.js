// Hiring, listing and firing. The CLI and the web server both go through here.
import fs from 'node:fs';
import path from 'node:path';
import * as claude from './claude.js';
import * as ledger from './ledger.js';
import { mergedCommit } from './merged.js';
import { defaultProject, git, resolveProject } from './projects.js';
import { addTree, dropTree, removeHome } from './trees.js';

const NAMES = ['boris', 'mabel', 'otto', 'pixel', 'gus', 'wanda', 'clyde', 'nori', 'fitz', 'juno', 'brick', 'tofu', 'marge', 'zed', 'pip', 'olga'];

// Short names are the office's own. Claude titles the session itself. They become branch and folder names, so one is never used twice, even when several workers are hired at once.
export function claimName(project) {
  for (let round = 1; ; round++) for (const n of NAMES) {
    const name = round === 1 ? n : `${n}-${round}`;
    if (!fs.existsSync(path.join(project, '.claude/worktrees', name)) && ledger.claim(name)) return name;
  }
}

export async function hire({ project, prompt = '', model, permissionMode, base, parent = null }) {
  const at = await resolveProject(project ?? (await defaultProject()));
  // Claude refreshes the default branch at most once a day, which could miss a merge from an hour ago.
  if (at.git) await git(at.path, 'fetch', '--quiet', 'origin').catch(() => {});
  if (base && !at.git) throw new Error(`${at.path} is not a git repo, so there is no branch ${base} to start from`);
  const name = claimName(at.path);
  // Every worker in a git project gets its own tree. A plain folder has nothing to branch.
  let id, made = null;
  try { if (base) made = await addTree(at.path, name, base); id = await claude.startBackground({ cwd: at.path, tree: at.git && name, model, permissionMode, prompt }); }
  catch (e) { if (made) await dropTree(at.path, name); if (e.untrusted || (base && !made)) ledger.release(name); throw e; }
  const entry = { name, project: at.path, tree: at.git, host: 'local', model: model ?? null, prompt, parent, ...(base && { base }) };
  ledger.record('hired', id, entry);
  return { id, ...entry };
}

const STATUS = { blocked: 'needs', done: 'done', working: 'working', failed: 'failed', stopped: 'stopped' };

export async function list() {
  const book = [...ledger.read().values()], live = new Map((await claude.list()).map(s => [s.id, s]));
  // The short id is the start of the full session id.
  const nameOf = session => book.find(w => session?.startsWith(w.id))?.name ?? null;
  return book.filter(w => !w.firedAt || w.kept).map(w => {
    const s = live.get(w.id), { title, doing, asking, fresh } = claude.activity(w.id);
    // Claude counts a new worker in its own tree as working, even while it sits there without a task.
    const state = fresh && s?.state === 'working' && s.status === 'idle' ? 'blocked' : s?.state;
    return {
      // Workers hired by an older office have their short name as their title.
      ...w, title: (title === w.name ? null : title) ?? w.title ?? null, doing, asking, parentName: nameOf(w.parent), cwd: s?.cwd ?? null, startedAt: s?.startedAt ?? null, waitingFor: s?.waitingFor ?? null,
      running: s?.pid ? (s.status ?? 'idle') : null, // What its process is doing: busy, waiting or idle.
      status: w.firedAt ? 'fired' : (STATUS[state] ?? 'missing'),
    };
  });
}

// Ends the session, then removes its trees if nothing in them would be lost.
export async function fire(id, lookup) {
  if (!ledger.read().has(id)) throw new Error(`No worker with id ${id}`);
  const { title } = claude.activity(id); // Claude forgets it along with the session.
  await claude.stop(id).catch(() => {}); // Already stopped is fine; release() reports anything that matters.
  const kept = await release(id, lookup);
  ledger.record('fired', id, { kept, ...(title && { title }) });
  return { id, kept };
}

// Returns why something was kept, or null once the session and its trees are gone.
export async function release(id, lookup) {
  const w = ledger.read().get(id), gone = e => /no (session|job) matching/i.test(e.message);
  const cwd = (await claude.list()).find(s => s.id === id)?.cwd;
  try { await claude.remove(id); } catch (e) {
    if (!gone(e)) {
      // Claude cannot tell that a squash-merged branch is safe. We can, but only for that exact commit.
      const offer = e.message.match(/--discard-unpushed\s+(([0-9a-f]{7,40})@\S+)/);
      const head = offer && w.tree && cwd && (await mergedCommit(cwd, lookup).catch(() => null));
      if (!head?.startsWith(offer[2])) return e.message;
      try { await claude.remove(id, ['--discard-unpushed', offer[1]]); } catch (again) { if (!gone(again)) return again.message; }
    }
  }
  return removeHome(w, lookup);
}
