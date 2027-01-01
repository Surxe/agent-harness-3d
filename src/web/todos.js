import { el } from './list.js';

// Asks which open todos to start from. Gives what to hire with, or null. `busy` names the workers already on a todo.
export function pickTodos(dialog, projects, busy) {
  const form = dialog.querySelector('form'), list = dialog.querySelector('#todo-list'), go = form.querySelector('.go'), { find, extra, where } = form.elements, chosen = new Set(); let todos = null;
  const count = () => { go.disabled = !chosen.size; go.textContent = chosen.size > 1 ? `Hire for ${chosen.size} todos` : 'Hire'; };
  const row = t => {
    const on = busy(t.id), box = el('input', { type: 'checkbox', value: t.id, checked: chosen.has(t.id), onchange: () => { if (box.checked) chosen.add(t.id); else chosen.delete(t.id); count(); } });
    return el('label', {}, box, el('code', {}, t.id), el('span', {}, t.title, el('small', {}, [t.type, ...t.tags].join(' · '), ...(on.length ? [el('em', {}, ` · ${on.join(', ')} started from this`)] : []))));
  };
  // Ticked ones stay in sight, so nothing is hired for unseen.
  const draw = () => {
    if (!todos) return; const words = find.value.toLowerCase().split(/\s+/).filter(Boolean), hit = t => words.every(w => `${t.id} ${t.type} ${t.tags.join(' ')} ${t.title}`.toLowerCase().includes(w));
    const shown = todos.filter(t => chosen.has(t.id) || hit(t)); list.replaceChildren(...(shown.length ? shown.map(row) : [el('p', {}, todos.length ? 'No open todo matches.' : 'No open todos.')]));
  };
  form.reset(); where.replaceChildren(...[...projects.options].map(o => new Option(o.text, o.value))); where.value = projects.value; count();
  list.replaceChildren(el('p', {}, 'Loading…')); find.oninput = draw; dialog.showModal(); find.focus();
  // Enter in the search box would otherwise hire at once.
  find.onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };
  return new Promise(done => {
    let open = true; const end = v => { open = false; document.activeElement?.blur(); dialog.close(); document.activeElement?.blur(); done(v); }; // Else the next key can still go to the closed form.
    fetch('api/todos').catch(() => { throw new Error('The office did not answer. Close this and try again.'); }).then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; })
      .then(all => { if (open) { todos = all; draw(); } }, e => { if (open) list.replaceChildren(el('p', { className: 'bad' }, e.message)); });
    dialog.oncancel = e => { e.preventDefault(); end(null); }; form.querySelector('[value=no]').onclick = () => end(null);
    form.onsubmit = e => { e.preventDefault(); end({ project: where.value, todos: [...chosen], prompt: extra.value.trim() }); };
  });
}
