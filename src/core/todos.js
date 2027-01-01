// Starting a worker from todos. They live in another tool: the "todo" command in the config, which also closes them after a
// merge (after.js). Nothing here changes a todo, and having started from one never closes it.
import { execFile } from 'node:child_process';
import { cleanEnv } from './claude.js';
import { config, configFile } from './config.js';

function ask(...args) {
  const { todo } = config(); if (!todo) throw new Error(`To use todos, add "todo": "/path/to/todo" to ${configFile()}`);
  return new Promise((ok, bad) => execFile(todo, args, { timeout: 30_000, maxBuffer: 16 << 20, env: cleanEnv() }, (e, out, err) => (e ? bad(new Error(err.trim().split('\n').at(-1) || e.message)) : ok(out))));
}

// The open ones, newest first. `todo list` prints a table with at least two spaces between columns; only the title can hold more. Line breaks in it are written as \n.
export const openTodos = async () => (await ask('list')).split('\n').map(l => l.match(/^(t-\d+) {2,}(\S.*?) {2,}(\S.*?) {2,}(.*\S)/)).filter(Boolean)
  .map(([, id, type, tags, title]) => ({ id, type, tags: tags === '-' ? [] : tags.split(','), title: title.replace(/\\([nrt\\])/g, (_, c) => (c === '\\' ? c : ' ')) })).reverse();

// Takes what was typed, such as ["t-1,t-2", "T-3"], and reads each in full.
export async function readTodos(asked) {
  const ids = [...new Set(asked.flatMap(a => String(a).split(/[\s,]+/)).filter(Boolean).map(a => a.toLowerCase()))], found = [];
  // The command takes other words than ids too, so nothing else may reach it.
  for (const id of ids) if (!/^t-\d+$/.test(id)) throw new Error(`${id} is not a todo id, such as t-0279`);
  for (const id of ids) {
    let t; const out = await ask('show', id); try { t = JSON.parse(out); } catch { throw new Error(`${id} could not be read: the todo command did not answer with JSON`); }
    if (t.status !== 'open') throw new Error(`${id} is not open: it is ${t.status}`);
    const text = (t.text ?? '').trim(); found.push({ id, text, title: (t.title || text).trim().split('\n')[0], repo: t.repo ?? null });
  }
  return found;
}

// What you typed goes first, so a command such as /office:hire still works.
export function withTodos(prompt, todos) {
  const one = todos.length === 1, item = t => [`${t.id}: ${t.title}`, t.repo && `Repo: ${t.repo}`, t.text !== t.title && t.text].filter(Boolean).join('\n');
  return [prompt || `Work on ${one ? 'this todo' : 'these todos'}.`, `<todos>\n${todos.map(item).join('\n\n')}\n</todos>`,
    `When you open a pull request, add this line to its description for ${one ? 'the todo' : 'each todo'}, but only if you know the pull request completes all of it:`, todos.map(t => `Closes-todo: ${t.id}`).join('\n'),
    `Each such line stands alone, without a bullet or backticks. Merging then closes the todo. If part of a todo is left or you are not sure, leave its line out. If a later commit completes it, add the line then. Do not close todos in any other way.`].join('\n\n');
}
// The short form, for the list and the monitor.
export const summary = (prompt, todos) => [prompt, ...todos.map(t => `${t.id}: ${t.title}`)].filter(Boolean).join('\n');
