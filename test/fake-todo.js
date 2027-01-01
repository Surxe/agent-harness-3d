#!/usr/bin/env node
// Stands in for the todo command, with the same output. $FAKE/todos.json holds the todos; $FAKE/todo.calls what was run.
import fs from 'node:fs';
import path from 'node:path';
const at = f => path.join(process.env.FAKE, f), [cmd, id] = process.argv.slice(2), fail = m => { console.error(`todo: ${m}`); process.exit(1); };
fs.appendFileSync(at('todo.calls'), `${process.argv.slice(2).join(' ')}\n`);
if (!fs.existsSync(at('todos.json'))) fail('no store');
const all = JSON.parse(fs.readFileSync(at('todos.json'))).map(t => ({ repo: null, type: null, tags: [], status: 'open', title: t.text, ...t })), tsv = s => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t');
if (cmd === 'list') {
  const rows = [['ID', 'TYPE', 'TAGS', 'TITLE'], ...all.filter(t => t.status === 'open').map(t => [t.id, t.type ?? 'raw', t.tags.join(',') || '-', tsv(t.title)])], wide = [0, 1, 2].map(i => Math.max(...rows.map(r => r[i].length)));
  console.log(rows.map(r => r.map((c, i) => (i < 3 ? c.padEnd(wide[i] + 2) : c)).join('')).join('\n'));
} else if (cmd === 'show') { const t = all.find(x => x.id === id); if (!t) fail(`no such todo: ${id}`); console.error('todo: sync: 1 commit(s) not on hub'); console.log(JSON.stringify(t, null, 2)); }
else fail(`unknown command: ${cmd}`);
