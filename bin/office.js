#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { afterMerges, settles } from '../src/core/after.js';
import { contextOf } from '../src/core/context.js';
import { fire, hire, list } from '../src/core/workers.js';
import { former, rehire } from '../src/core/rehire.js';
import { survey, sweep, sweepThere, sweeps } from '../src/core/sweep.js';
import { KEEP_DAYS, purge, usage } from '../src/core/trash.js';
import { configFile } from '../src/core/config.js';
import { hosts } from '../src/core/server.js';
import { trim } from '../src/core/trim.js';
import { describe, heading } from '../src/shared/describe.js';

const HELP = `office: run Claude Code sessions as workers

  office hire [--project <path>] [--model <name>] "<prompt>"
                       hire a worker, in its own tree. Use - to read the prompt from stdin
                       --project <server>:<path> starts it on the server in the config, <server>: in its default folder
      --base <branch>  start the tree from this branch instead of the default one
      --todo <id>      give it this open todo, such as t-0279. Repeat it for more; the prompt is then optional
      --permission-mode <mode>
  office context [--window <tokens>]
                       how much context the session running this has used
  office list [--json] show workers
  office fire <id>     end a worker; its tree goes too unless it holds unsaved work
  office rehire        show workers who were fired or failed, and whose conversation is still there
  office rehire <id>   bring one back with its conversation. Its short name works too
  office trim          move trees that are merged and unused to the trash, in every repo here and on the server
      --dry-run        only say what would go, and why the rest stays
  office merged        look for merged pull requests of workers, and do what comes after: close their todos, update the
                       main checkout, and bring other computers up to date
      --repo <owner/name>  only this repo, without waiting to retry
  office serve [--port 4173]
                       open the browser page
  office dev [--port 4173]
                       the same, and swap in changes to this repo as they are saved
  office up            start "office dev" in the background if needed, and print its link
  office down          stop it; workers keep going
  office --version     which version this is`;
const { values: o, positionals: [cmd, ...rest] } = parseArgs({ allowPositionals: true, options: {
  project: { type: 'string' }, model: { type: 'string' }, base: { type: 'string' }, todo: { type: 'string', multiple: true }, 'permission-mode': { type: 'string' }, window: { type: 'string' }, port: { type: 'string' }, json: { type: 'boolean' }, 'dry-run': { type: 'boolean' }, standby: { type: 'boolean' }, repo: { type: 'string' }, auto: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } } });

async function tidy(dry) {
  const before = dry ? [] : await trim(), missed = [], trash = [];
  const [here, ...there] = await Promise.all([dry ? survey() : sweep(), ...hosts().map(h => sweepThere(h, { dry }).then(r => { trash.push({ on: h, ...r.trash }); return r.trees; }, e => { missed.push(`Not looked at: ${e.message}`); return []; }))]);
  const all = [here, ...there].flat(); if (!dry) await purge(); trash.unshift(await usage());
  const goes = [...before.map(n => `${n}, fired earlier`), ...all.filter(t => (dry ? !t.why : t.gone)).map(t => `${t.name}  (${t.branch})`)], stays = all.filter(t => !t.gone && t.why), width = Math.max(0, ...stays.map(t => t.name.length));
  console.log([`${dry ? 'Would go to the trash' : 'Moved to the trash'}:`, ...(goes.length ? goes : ['nothing']).map(l => `  ${l}`), 'Stays:', ...(stays.length ? stays.map(t => `${t.name.padEnd(width)}  ${t.why.split('\n')[0]}`) : ['nothing']).map(l => `  ${l}`),
    ...missed, ...trash.map(({ on, root, trees, mb }) => `Trash${on ? ` on ${on}` : ''}: ${trees} tree${trees === 1 ? '' : 's'}, ${mb} MB, each deleted after ${KEEP_DAYS} days. ${root}`), `The office ${sweeps() ? 'does this by itself every hour' : `does not do this by itself. To let it, set "sweep": true in ${configFile()}`}`].join('\n'));
}

try {
  if (o.version) console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  else if (o.help || !cmd) console.log(HELP);
  // Inside a worker, this variable names the session doing the hiring. `spawn` is the older name of the command.
  else if (cmd === 'hire' || cmd === 'spawn') { const w = await hire({ project: o.project, model: o.model, base: o.base, todos: o.todo, permissionMode: o['permission-mode'], prompt: rest.join(' ') === '-' ? readFileSync(0, 'utf8').trim() : rest.join(' '), parent: process.env.CLAUDE_CODE_SESSION_ID ?? null }); console.log(`${w.name} hired in ${w.project} (${w.id})`); }
  else if (cmd === 'context') { const window = Number(o.window ?? 1_000_000), used = contextOf(process.env.CLAUDE_CODE_SESSION_ID); console.log(`${used} tokens, ${(100 * used / window).toFixed(1)}% of ${window}`); }
  else if (cmd === 'list') { const all = await list(); console.log(o.json ? JSON.stringify(all, null, 2) : all.map(w => `${w.id}  ${w.status.padEnd(8)} ${w.name.padEnd(9)} ${w.host === 'local' ? '' : `on ${w.host} `}${w.title ? `${heading(w)}: ` : ''}${describe(w).slice(0, 60)}${w.parentName ? `  (hired by ${w.parentName})` : ''}`).join('\n') || 'No workers'); }
  else if (cmd === 'fire') { const r = await fire(rest[0]); console.log(r.kept ? `Session ended. Tree kept:\n${r.kept}` : 'Session ended and tree removed'); }
  else if (cmd === 'rehire') {
    const all = await former(), them = rest[0] ? all.filter(w => w.id === rest[0] || w.name === rest[0]) : [];
    if (them.length > 1) throw new Error(`There are ${them.length} called ${rest[0]}. Use an id`);
    if (rest[0]) { const w = await rehire(them[0]?.id ?? rest[0]); console.log(`${w.name} is back in ${w.project} (${w.id})`); }
    else console.log(all.map(w => `${w.id}  ${w.status.padEnd(8)} ${w.name.padEnd(9)} ${w.host === 'local' ? '' : `on ${w.host} `}${(w.title ?? w.about ?? 'No title').split('\n')[0].slice(0, 70)}${w.why ? `  (${w.why.split('\n')[0]})` : ''}`).join('\n') || 'Nobody to bring back');
  }
  else if (cmd === 'trim') await tidy(o['dry-run']);
  else if (cmd === 'merged') { const did = await afterMerges({ act: !o.auto || settles(), repo: o.repo, all: !o.auto && !o.repo }); console.log(did ? did.join('\n') || 'Nothing new was merged' : 'Another office is already doing this'); }
  // Loaded only here, so the other commands work in a fresh tree with no node_modules.
  else if (cmd === 'serve') await (await import('../src/server/run.js')).run({ port: Number(o.port ?? 4173), standby: o.standby });
  else if (cmd === 'dev') await (await import('../src/server/dev.js')).dev({ port: Number(o.port ?? 4173) });
  else if (cmd === 'up') console.log(await (await import('../src/server/up.js')).up({ port: Number(o.port ?? 4173) }));
  else if (cmd === 'down') console.log((await (await import('../src/server/up.js')).down({ port: Number(o.port ?? 4173) })) ? 'Office stopped. Workers keep going.' : 'The office is not running in the background.');
  else { console.error(HELP); process.exitCode = 2; }
} catch (e) { console.error(e.message); process.exitCode = 1; }
