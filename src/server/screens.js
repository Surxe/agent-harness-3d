// Keeps a recent picture of every worker's screen for the monitors, without attaching to them.
// Reading one costs a short CLI run, so they are read one at a time with a rest between.
import headless from '@xterm/headless';
import * as claude from '../core/claude.js';
import { hostOf } from '../core/server.js';
import { load, save } from '../core/saved.js';
import { snapshot } from '../shared/snapshot.js';

const REST_MS = 1000, FIRST_MS = 100, WORKING_MS = 5000;

// A session nobody has opened draws at Claude's own size. Its input box spans the full width, which gives it away.
export const widthOf = raw => raw.match(/─{40,}/g)?.at(-1).length ?? 200;

export async function replay(raw, size) {
  const term = new headless.Terminal({ cols: size?.cols ?? widthOf(raw), rows: size?.rows ?? 50, allowProposedApi: true, scrollback: 0 });
  await new Promise(done => term.write(raw, done));
  const s = snapshot(term); term.dispose(); return s;
}

export class Screens {
  latest = new Map(); #read = new Map(); #sizes = new Map(Object.entries(load('sizes.json') ?? {})); #open = new Map(); #timers = {};
  constructor({ workers, onScreen }) { this.workers = workers; this.onScreen = onScreen; this.#next(false); this.#next(true); }
  // The page copies the monitor from its own terminal while one is open.
  attached(id, term) { this.#open.set(term, id); }
  // A terminal the page has open for this worker, and the size its screen was last drawn at.
  joined(id) { return [...this.#open].find(([, x]) => x === id)?.[0] ?? null; }
  sizeOf(id) { return this.#sizes.get(id) ?? { cols: 200, rows: 50 }; }
  detached(id, term) { this.#sizes.set(id, { cols: term.cols, rows: term.rows }); this.#open.delete(term); this.#read.delete(id); save('sizes.json', Object.fromEntries(this.#sizes)); }
  stop() { for (const t of Object.values(this.#timers)) clearTimeout(t); this.stopped = true; }
  // Those on a server take turns of their own, so a slow connection does not hold up the ones here.
  #next(far) { if (!this.stopped) this.#timers[far] = setTimeout(() => this.#step(far).catch(() => {}).finally(() => this.#next(far)), this.workers().some(w => !!hostOf(w) === far && w.status !== 'away' && w.desk !== null && !this.#read.has(w.id)) ? FIRST_MS : REST_MS); }
  async #step(far) {
    const all = this.workers(), here = new Set(all.map(w => w.id)), open = new Set(this.#open.values()), now = Date.now();
    for (const id of this.latest.keys()) if (!here.has(id)) { this.latest.delete(id); this.#read.delete(id); this.#sizes.delete(id); }
    const due = all.filter(w => !!hostOf(w) === far && !['fired', 'missing', 'away'].includes(w.status) && !open.has(w.id)).map(w => ({ w, was: this.#read.get(w.id) }))
      .filter(({ w, was }) => !was || was.status !== w.status || (w.status === 'working' && now - was.at > WORKING_MS))
      .sort((a, b) => (a.was?.at ?? 0) - (b.was?.at ?? 0))[0]?.w;
    if (!due) return;
    this.#read.set(due.id, { status: due.status, at: now });
    const screen = await replay(await claude.logs(due.id, hostOf(due)), this.#sizes.get(due.id));
    if (JSON.stringify(screen) === JSON.stringify(this.latest.get(due.id))) return;
    this.latest.set(due.id, screen); this.onScreen(due.id, screen);
  }
}
