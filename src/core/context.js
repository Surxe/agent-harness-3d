// How full a session's context is, from its transcript. A session cannot ask Claude this itself.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function contextOf(session) {
  if (!session) throw new Error('Run this inside a Claude session');
  const root = path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude'), 'projects');
  const file = fs.readdirSync(root).map(d => path.join(root, d, `${session}.jsonl`)).filter(f => fs.existsSync(f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  if (!file) throw new Error(`No transcript for session ${session}`);
  for (const line of fs.readFileSync(file, 'utf8').split('\n').reverse()) {
    // The last line can be half written. A subagent's usage is its own.
    let o; try { o = JSON.parse(line); } catch { continue; }
    const u = o.type === 'assistant' && !o.isSidechain && o.message?.usage;
    if (u) return (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.output_tokens ?? 0);
  }
  throw new Error(`Session ${session} has not answered anything yet`);
}
