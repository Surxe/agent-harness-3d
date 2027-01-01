// Real workers started from todos in a store of their own, with the real todo command. Their gh is a stand-in that keeps what it was given, so nothing reaches GitHub.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export async function todosReal({ tmp, core, hired, ok, until, tool = '/srv/dev/repos/todo/bin/todo' }) {
  if (!fs.existsSync(tool)) return console.log('SKIP  starting from todos: no todo command here');
  const { openTodos } = await import('../../src/core/todos.js'), { todosIn } = await import('../../src/core/after.js'), { homeTree } = await import('../../src/core/trees.js');
  const store = path.join(tmp, 'todo-store'), todo = path.join(tmp, 'todo'), config = process.env.OFFICE_CONFIG; fs.mkdirSync(store);
  fs.writeFileSync(todo, `#!/bin/sh\nexport TODO_STORE_DIR='${store}' TODO_NO_SYNC=1\nexec '${tool}' "$@"\n`, { mode: 0o755 }); fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')), todo }));
  const add = text => execFileSync(todo, ['add', text], { encoding: 'utf8' }).match(/t-\d+/)[0], whole = add('Create a file named one.txt\nwith the text  hi'), half = add('Create two files: first.txt and second.txt, each with the text hi');
  ok('open todos are read from the real command', JSON.stringify((await openTodos()).map(t => t.id)) === JSON.stringify([half, whole]));
  const start = async (id, more) => {
    const gh = path.join(tmp, `gh-${id}`), body = `${gh}.body`; fs.writeFileSync(gh, `#!/bin/sh\nprintf '%s\\n' "$@" > '${body}'\necho opened\n`, { mode: 0o755 });
    const w = await core.hire({ model: 'haiku', permissionMode: 'auto', todos: [id], prompt: `Work on this todo. ${more}Do not commit or push anything. This is a test without GitHub: when the files are there, open the pull request by running ${gh} pr create --title <title> --body <description>, once.` }); hired.push(w.id);
    const said = await until(() => { try { return fs.readFileSync(body, 'utf8'); } catch { return null; } }, 60_000);
    await until(async () => (await core.list()).find(x => x.id === w.id).status === 'done', 20_000);
    const at = homeTree(w), made = fs.readdirSync(at).filter(f => /^(one|first|second)\.txt$/.test(f)); for (const f of made) fs.rmSync(path.join(at, f)); await core.fire(w.id); return { said, made };
  };
  const [a, b] = await Promise.all([start(whole, ''), start(half, 'Make only first.txt now; second.txt is for someone else later. ')]);
  ok('a worker that completes its todo says so in the pull request', a.said && a.made.includes('one.txt') && todosIn(a.said).join() === whole, a.said?.trim().split('\n').at(-1));
  ok('one that does only part of it does not', b.said && b.made.join() === 'first.txt' && !todosIn(b.said).length, b.said?.trim().split('\n').at(-1));
  ok('neither changed the todo itself', (await openTodos()).length === 2);
}
