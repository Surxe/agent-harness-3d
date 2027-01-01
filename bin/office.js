#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { contextOf } from '../src/core/context.js';
import { fire, hire, list } from '../src/core/workers.js';
import { trim } from '../src/core/trim.js';
import { describe, heading } from '../src/shared/describe.js';

const HELP = `office: run Claude Code sessions as workers

  office spawn [--project <path>] [--model <name>] "<prompt>"
                       start a worker in its own tree. Use - to read the prompt from stdin
      --base <branch>  start the tree from this branch instead of the default one
      --permission-mode <mode>
  office context [--window <tokens>]
                       how much context the session running this has used
  office list [--json] show workers
  office fire <id>     end a worker; its tree goes too unless it holds unsaved work
  office trim          retry trees kept from fired workers (serve does this for you)
  office serve [--port 4173]
                       open the browser page
  office dev [--port 4173]
                       the same, and swap in changes to this repo as they are saved
  office up            start "office dev" in the background if needed, and print its link
  office down          stop it; workers keep going`;
const { values: o, positionals: [cmd, ...rest] } = parseArgs({ allowPositionals: true, options: {
  project: { type: 'string' }, model: { type: 'string' }, base: { type: 'string' }, 'permission-mode': { type: 'string' }, window: { type: 'string' }, port: { type: 'string' }, json: { type: 'boolean' }, standby: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });

try {
  if (o.help || !cmd) console.log(HELP);
  // Inside a worker, this variable names the session doing the hiring.
  else if (cmd === 'spawn') { const w = await hire({ project: o.project, model: o.model, base: o.base, permissionMode: o['permission-mode'], prompt: rest.join(' ') === '-' ? readFileSync(0, 'utf8').trim() : rest.join(' '), parent: process.env.CLAUDE_CODE_SESSION_ID ?? null }); console.log(`${w.name} hired in ${w.project} (${w.id})`); }
  else if (cmd === 'context') { const window = Number(o.window ?? 1_000_000), used = contextOf(process.env.CLAUDE_CODE_SESSION_ID); console.log(`${used} tokens, ${(100 * used / window).toFixed(1)}% of ${window}`); }
  else if (cmd === 'list') { const all = await list(); console.log(o.json ? JSON.stringify(all, null, 2) : all.map(w => `${w.id}  ${w.status.padEnd(8)} ${w.name.padEnd(9)} ${w.title ? `${heading(w)}: ` : ''}${describe(w).slice(0, 60)}${w.parentName ? `  (hired by ${w.parentName})` : ''}`).join('\n') || 'No workers'); }
  else if (cmd === 'fire') { const r = await fire(rest[0]); console.log(r.kept ? `Session ended. Tree kept:\n${r.kept}` : 'Session ended and tree removed'); }
  else if (cmd === 'trim') { const gone = await trim(); console.log(gone.length ? `Trimmed ${gone.join(', ')}` : 'Nothing to trim'); }
  // Loaded only here, so the other commands work in a fresh tree with no node_modules.
  else if (cmd === 'serve') await (await import('../src/server/run.js')).run({ port: Number(o.port ?? 4173), standby: o.standby });
  else if (cmd === 'dev') await (await import('../src/server/dev.js')).dev({ port: Number(o.port ?? 4173) });
  else if (cmd === 'up') console.log(await (await import('../src/server/up.js')).up({ port: Number(o.port ?? 4173) }));
  else if (cmd === 'down') console.log((await (await import('../src/server/up.js')).down({ port: Number(o.port ?? 4173) })) ? 'Office stopped. Workers keep going.' : 'The office is not running in the background.');
  else { console.error(HELP); process.exitCode = 2; }
} catch (e) { console.error(e.message); process.exitCode = 1; }
