#!/usr/bin/env node
// Stands in for the Claude CLI. Behaviour comes from $FAKE/state.json; calls are appended to $FAKE/calls.
import fs from 'node:fs';
import path from 'node:path';
const dir = process.env.FAKE, args = process.argv.slice(2), state = JSON.parse(fs.readFileSync(path.join(dir, 'state.json')));
fs.appendFileSync(path.join(dir, 'calls'), JSON.stringify({ args, cwd: process.cwd(), session: process.env.CLAUDE_CODE_SESSION_ID ?? null }) + '\n');
if (args[0] === 'agents') console.log(JSON.stringify(state.agents ?? []));
else if (args[0] === '--bg') { if (state.untrusted) { console.error('Workspace not trusted. Run `claude` there once.'); process.exit(1); } console.log(`backgrounded · ${state.nextId} · x`); }
else if (args[0] === 'rm' && state.refuse && !args.includes('--discard-unpushed')) { console.error(state.refuse); process.exit(1); }
