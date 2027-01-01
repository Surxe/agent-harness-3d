// Brings a fired or failed worker back with its conversation, and sees to it that no conversation ever has two workers.
//
// Firing deletes Claude's entry for a session but not its conversation, which can be resumed. If it is open somewhere, Claude would
// quietly start a copy instead, so that is checked before and after.
import path from 'node:path';
import * as claude from './claude.js';
import * as ledger from './ledger.js';
import { resolveProject } from './projects.js';
import { holding } from './saved.js';
import { hostOf, lastLook, look, visit } from './server.js';
import { closeTree, homeTree, reopenTree } from './trees.js';
import { answers, list } from './workers.js';

const ENDED = ['failed', 'stopped', 'missing'];
// Claude's own file says it for anyone it still knows, the ledger for those who were fired. Older entries have neither.
const talkOf = w => claude.conversationOf(w.id) ?? w.session ?? null;

// Whether each conversation is still there, on whichever computer this runs, with what it was about and who has it open.
export function talks(asked) {
  const files = claude.transcripts();
  return asked.map(({ id, session }) => {
    // The id of a worker is how its first conversation begins.
    const talk = session ?? [...files.keys()].find(s => s.startsWith(id)) ?? null; if (!files.has(talk)) return null;
    return { session: talk, ...claude.about(files.get(talk)), open: claude.openIn(talk) };
  });
}

// Who can be brought back: those who failed first, then those who were fired, latest first. `why` says why one cannot right now.
export async function former() {
  const staff = new Map((await list({ fresh: false })).map(w => [w.id, w])), all = [...ledger.read().values()];
  const ended = all.filter(w => w.firedAt || (ENDED.includes(staff.get(w.id)?.status) && ledger.canJoin(w.id))), taken = new Set(all.filter(w => !ended.includes(w)).map(talkOf).filter(Boolean)), rows = [];
  const names = new Set(all.map(w => w.name)); // An older office gave sessions these as their titles.
  await Promise.all([...Map.groupBy(ended, hostOf)].map(async ([host, ws]) => {
    const asked = ws.map(w => ({ id: w.id, session: talkOf(w) })); let found = [], why = null;
    if (host && lastLook(host)?.away !== false) why = lastLook(host)?.why ?? `${host} was not reached yet`;
    else try { found = host ? await visit(host, { act: 'talks', asked }) : talks(asked); } catch (e) { why = e.message; }
    ws.forEach((w, i) => {
      const t = found[i], seated = !w.firedAt, title = [staff.get(w.id)?.title, w.title, t?.title].find(x => x && !names.has(x)) ?? null, about = w.prompt || t?.about || null;
      if (!why && !seated && !w.kept && !(t && (title || about))) return; // Nothing was ever said in it, or Claude has cleaned it up.
      rows.push({ id: w.id, name: w.name, title, about, project: w.project, host: w.host, status: seated ? staff.get(w.id).status : 'fired', endedAt: w.firedAt ?? null, kept: !!w.kept, talk: t?.session ?? talkOf(w) ?? w.id, why: why ?? (t?.open ? `still open in process ${t.open}` : null) });
    });
  }));
  // A conversation that went through several hands comes back with the last one that had it.
  return rows.reverse().sort((a, b) => !!a.endedAt - !!b.endedAt || (b.endedAt ?? '').localeCompare(a.endedAt ?? '')).filter(({ talk }) => !taken.has(talk) && taken.add(talk)).map(({ talk, ...r }) => r);
}

// Returns the worker under its name, at a desk. Its id changes if its conversation was cleared or swapped in its terminal.
export async function rehire(id, lookup) {
  const known = ledger.read().get(id); if (!known) throw new Error(`No worker with id ${id}`);
  const busy = `${known.name} is being fired or brought back already`;
  return holding(`worker-${id}`, busy, () => holding(`talk-${(talkOf(known) ?? id).slice(0, 8)}`, busy, async () => {
    const w = ledger.read().get(id), host = w && hostOf(w); if (!w) throw new Error(`${known.name} is back already`);
    if (host && (await look(host)).away) throw new Error(lastLook(host).why);
    const staff = await list({ fresh: false }), session = talkOf(w);
    if (!w.firedAt && !ENDED.includes(staff.find(x => x.id === id).status)) throw new Error(`${w.name} is at its desk already`);
    const other = staff.find(x => x.id !== id && x.desk !== null && (session ? talkOf(x) === session : talkOf(x)?.startsWith(id))); if (other) throw new Error(`${other.name} has this conversation now`);
    const order = { id, session, name: w.name, dir: w.project, tree: w.tree, last: w.last ?? null }; let back;
    try { back = await (host ? visit(host, { act: 'rehire', ...order }, answers(lookup)) : bringBack(order, lookup)); }
    catch (e) { throw e.lost ? new Error(`${e.message}. ${w.name} may be back there all the same. Try again to see`) : e; }
    ledger.record('rehired', back.id, { from: id, session: back.session }); if (host) await look(host);
    return { id: back.id, name: w.name, title: w.title ?? null, project: w.project, host: w.host };
  }));
}

// The same, on whichever computer this runs.
export async function bringBack({ id, session, name, dir, tree, last }, lookup) {
  const all = await claude.list(), own = all.find(s => s.id === id), files = claude.transcripts();
  const talk = (own && claude.conversationOf(id, own)) ?? session ?? [...files.keys()].find(s => s.startsWith(id)) ?? null;
  const other = talk && all.find(s => s.id !== id && (s.id === talk.slice(0, 8) || claude.conversationOf(s.id, s) === talk)); if (other) throw new Error(`its conversation belongs to another session now, ${other.id}`);
  const pid = talk && claude.openIn(talk, own?.pid); if (pid) throw new Error(`its conversation is still open in process ${pid}`);
  // One whose tree was kept, or that failed, still has its session, and wakes up where it was.
  if (own) { if (!own.pid) await claude.wake(id); return { id, session: talk }; }
  if (!files.has(talk)) throw new Error('Claude no longer has its conversation');
  const at = await resolveProject(dir).catch(e => { throw e.code === 'ENOENT' ? new Error(`there is no folder ${dir} any more`) : e; }), home = homeTree({ project: at.path, name });
  // Claude goes back to the last tree by itself if that is there. Otherwise it gets a new one under its old name.
  const open = last && (await reopenTree(last, lookup)), cwd = open && last.dir !== home ? last.dir : tree && at.git ? home : null; let now;
  const undo = async () => { if (cwd && (open || cwd === home)) await closeTree(cwd === home ? at.path : last.repo, cwd); };
  try { now = await claude.startBackground({ cwd: at.path, tree: cwd === home && name, resume: talk }); } catch (e) { if (open) await undo(); throw e; }
  if (now === talk.slice(0, 8)) return { id: now, session: talk };
  await claude.stop(now); await claude.remove(now).catch(() => {}); await undo(); throw new Error('its conversation is open somewhere else, so Claude made a copy. The copy was removed');
}
