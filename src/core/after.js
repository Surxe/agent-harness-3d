// What happens once a worker's pull request is merged: close its todos, update the main checkout, and bring other computers
// up to date. Its tree is left to the sweep, and the worker stays. This runs as a process of its own, `office merged`, so
// that restarting the office never cuts a deploy off halfway. The ledger says how far each pull request got.
import { execFile } from 'node:child_process';
import * as claude from './claude.js';
import { defaultBranch, findCheckout, update } from './checkout.js';
import { config } from './config.js';
import * as ledger from './ledger.js';
import { mergedSince, openedSince, pullRequest } from './merged.js';
import { git } from './projects.js';
import { load, lock, save } from './saved.js';
import { hostOf } from './server.js';
import { treeAt } from './trees.js';

const RETRY_MS = 60 * 60_000, OVERLAP_MS = 24 * 60 * 60_000, SEEN = 'merges.json';
// Off until the config says otherwise, because it can deploy. `office merged` works either way.
export const settles = () => config().merged === true;

// Claude forgets a session's pull requests when the session is removed, so they go in the ledger as soon as they are seen.
export function noticePrs(w) { const known = new Set((w.prs ?? []).map(p => p.url)); for (const url of claude.pullRequestsOf(w.id)) if (!known.has(url)) ledger.record('pr', w.id, { url }); }
// Claude misses one that was opened by a background command, or together with another. So GitHub is also asked about the branch of the
// worker's own tree, once it is pushed and until one is known for it. Older ones are someone else's that it looked at. This PC only.
export async function findPrs(w) {
  const t = hostOf(w) ? null : await treeAt(claude.treeOf(w.id)).catch(() => null); if (!t?.branch || (w.prs ?? []).some(p => p.branch === t.branch && !p.closed)) return;
  if (!(await git(t.dir, 'rev-parse', '--verify', '--quiet', `refs/remotes/origin/${t.branch}`).catch(() => null))) return;
  for (const url of await openedSince(t.dir, t.branch, w.hiredAt).catch(() => [])) ledger.record('pr', w.id, { url, branch: t.branch });
}

// Both can miss one, so GitHub is also asked for everything its user had merged, whoever here opened it. Only while the config has this on, and only
// for merges since it was switched on: older ones were finished by hand. Each look goes back a day further than it has to, as a search can lag behind.
async function findMerged(recent) {
  const now = new Date(), seen = load(SEEN); if (!seen) return save(SEEN, { from: now, asked: now });
  const from = Date.parse(seen.from), since = new Date(Math.max(from, Date.parse(seen.asked) - OVERLAP_MS)), known = new Map([...ledger.prs().values()].map(p => [p.url.toLowerCase(), p]));
  for (const { url, baseRefName, body } of await recent(since)) {
    const p = known.get(url.toLowerCase()); if (p?.mergedAt) continue;
    if (!p) ledger.record('pr', null, { url }); ledger.record('merged', null, { url: p?.url ?? url, base: baseRefName, todos: todosIn(body) });
  }
  save(SEEN, { from: seen.from, asked: now });
}

// Only a line of its own counts, so a sentence about a todo does not close it.
export const todosIn = body => [...new Set([...(body ?? '').matchAll(/^[ \t]*Closes-todo:[ \t]*(t-\d+(?:[ \t]*,?[ \t]*t-\d+)*)[ \t]*\r?$/gim)].flatMap(m => m[1].match(/t-\d+/gi)).map(t => t.toLowerCase()))];

const run = (cmd, args) => new Promise(ok => execFile(cmd, args, { timeout: 20 * 60_000, maxBuffer: 16 << 20, env: claude.cleanEnv() }, (e, out, err) => ok({ failed: !!e, lines: `${out}\n${err}`.split('\n').map(l => l.trim()).filter(Boolean), why: e?.message })));
// The script's own STOP lines say what is wrong. It can also fail without one.
const stops = r => { const said = r.lines.filter(l => /\bSTOP:/.test(l)); return said.length ? said : r.failed ? [r.lines.at(-1) ?? r.why] : []; };

// Looks for merges, and with `act` does what comes after them. `repo` tries that repo again now, or `all` of them; otherwise one that is stuck waits an hour.
// Returns null if another process is at it.
export async function afterMerges({ act = settles(), repo = null, all = false, lookup = pullRequest, recent = mergedSince } = {}) {
  const book = [...ledger.read().values()]; for (const w of book) if (!w.firedAt || w.kept) noticePrs(w); await Promise.all(book.filter(w => !w.firedAt).map(w => findPrs(w)));
  const wide = settles(); if (!wide && load(SEEN)) save(SEEN, null); // Switched off, so the next time counts from then.
  if (!wide && ![...ledger.prs().values()].some(p => !p.mergedAt || (act && !p.settledAt))) return [];
  const unlock = lock('merging'); if (!unlock) return null;
  try {
    const notes = []; if (wide) await findMerged(recent).catch(e => notes.push(e.message));
    // One that was closed can be opened again, but after its worker is gone nobody will.
    const employed = new Set(book.filter(w => !w.firedAt).map(w => w.id)), asked = [...ledger.prs().values()].filter(p => !p.mergedAt && (!p.closed || p.by.some(id => employed.has(id))));
    await Promise.all(Array.from({ length: 4 }, async () => { for (let p; (p = asked.shift());) try {
      const now = await lookup(p.url);
      if (now.state === 'MERGED') ledger.record('merged', null, { url: p.url, base: now.baseRefName, todos: todosIn(now.body) });
      else if ((now.state === 'CLOSED') !== !!p.closed) ledger.record('closed', null, { url: p.url, closed: now.state === 'CLOSED' });
    } catch (e) { notes.push(`${name(p)}: ${e.message}`); } }));
    if (act) {
      const groups = Map.groupBy([...ledger.prs().values()].filter(p => p.mergedAt && !p.settledAt), p => p.repo);
      for (const [of, prs] of groups) if (all || of === repo || prs.some(p => !p.stuck || Date.now() - Date.parse(p.stuckAt) > RETRY_MS)) notes.push(...(await settle(of, prs)));
    }
    return notes;
  } finally { unlock(); }
}
const name = p => `${p.repo.split('/')[1]} #${p.number}`;

async function settle(repo, prs) {
  const { todo, syncBox } = config(), dir = await findCheckout(repo), problems = [], did = [], own = new Map(prs.map(p => [p, []]));
  for (const p of prs) for (const id of p.todos.filter(t => !p.closedTodos.includes(t))) {
    if (!todo) { own.get(p).push(`${id} not closed: the config names no "todo" command`); continue; }
    const r = await run(todo, ['done', id]); if (r.failed) problems.push(`${id} was not closed: ${r.lines.at(-1) ?? r.why}`); else { ledger.record('todo', null, { url: p.url, todo: id }); own.get(p).push(`closed ${id}`); }
  }
  let live = [];
  if (!dir) did.push('no checkout of it on this computer');
  else try {
    // Work merged into another branch is not live anywhere yet.
    const main = await defaultBranch(dir); live = prs.filter(p => p.base === main); for (const p of prs) if (p.base !== main) own.get(p).push(`merged into ${p.base}, not ${main}`);
    if (live.length) did.push(`main checkout ${await update(dir, main)}`);
  } catch (e) { problems.push(`The main checkout was not updated: ${e.message}`); live = prs; }
  // Other computers get the code from GitHub, so they do not depend on the checkout here.
  if (live.length && syncBox) { const r = await run(syncBox, [dir]), bad = stops(r); if (bad.length) problems.push(...bad); else if (r.lines.length) did.push(r.lines.at(-1)); }
  return prs.map(p => {
    const notes = [...own.get(p), ...(own.get(p).some(n => n.startsWith('merged into')) ? [] : did)];
    ledger.record(problems.length ? 'stuck' : 'settled', null, { url: p.url, ...(problems.length ? { stuck: problems } : { notes }) });
    return `${name(p)}: ${[...notes, ...problems].join('; ')}`;
  });
}

// What is unfinished, one entry per repo, for the page.
export function unfinished() {
  const groups = Map.groupBy([...ledger.prs().values()].filter(p => p.stuck && !p.settledAt), p => p.repo);
  return [...groups].map(([repo, prs]) => ({ repo, prs: prs.map(p => p.number), lines: [...new Set(prs.flatMap(p => p.stuck))] }));
}
export function dismiss(repo) { for (const p of ledger.prs().values()) if (p.repo === repo && p.stuck && !p.settledAt) ledger.record('settled', null, { url: p.url, notes: ['dismissed'] }); }
