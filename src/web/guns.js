import { el } from './list.js';

// What each gun does. The keys are their order.
export const GUNS = [
  { id: 'dart', name: 'Dart', act: 'Interrupt', about: 'Stops what the worker is doing. It stays at its desk.' },
  { id: 'pistol', name: 'Pistol', act: 'Fire', about: 'Ends the session. Trees with unsaved work are kept.' },
  { id: 'shotgun', name: 'Shotgun', act: 'Fire and discard', about: 'Ends the session and discards its trees, unsaved work included. Asks first.' },
];

// The buttons above the room. The one in hand is pressed in.
export function drawGuns(at, held, onPick) {
  if (!at.children.length) at.append(...GUNS.map((g, i) => { const b = el('button', { title: g.about, onclick: () => { b.blur(); onPick(g.id); } }, el('kbd', { className: 'room-only' }, String(i + 1)), ` ${g.name}`); b.dataset.gun = g.id; return b; }));
  for (const b of at.children) b.setAttribute('aria-pressed', String(b.dataset.gun === held));
}

// Shows everything the shotgun would throw away, and asks. Gives the trees that were agreed to, or null.
export function askLosses(dialog, w, busy) {
  const form = dialog.querySelector('form'), list = dialog.querySelector('#loss-list'), go = form.querySelector('.danger'), note = dialog.querySelector('#loss-note'); let trees = null;
  const some = (title, { count, some }) => (count ? [el('h3', {}, `${count} ${title}${count === 1 ? '' : 's'}`), el('pre', {}, some.join('\n') + (count > some.length ? `\nand ${count - some.length} more` : ''))] : []);
  const tree = t => {
    const lost = [...some('uncommitted file', t.files), ...some('commit only here', t.commits), ...(t.submodule ? [el('h3', {}, 'Commits in a submodule that are not pushed')] : [])];
    return el('section', {}, el('h2', {}, t.dir.split('/').slice(-4).join('/').replace('/.claude/worktrees/', ': '), ...(t.branch ? [el('small', {}, ` on ${t.branch}`)] : [])), ...(t.stays ? [el('p', {}, `This tree stays: ${t.stays}.`)] : lost.length ? lost : [el('p', {}, 'Nothing unsaved.')]));
  };
  dialog.querySelector('h1').textContent = `Fire ${w.name} and discard its trees?`; note.textContent = ''; go.disabled = true; list.replaceChildren(el('p', {}, 'Looking for unsaved work…')); dialog.showModal(); form.querySelector('[value=no]').focus();
  return new Promise(done => {
    let open = true; const end = v => { open = false; dialog.close(); document.activeElement?.blur(); done(v); };
    fetch(`api/losses?id=${w.id}`).catch(() => { throw new Error('The office did not answer. Close this and try again.'); }).then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; }).then(found => {
      if (!open) return; trees = found.filter(t => !t.stays).map(t => t.dir); list.replaceChildren(...(found.length ? found.map(tree) : [el('p', {}, `It has no tree of its own. Files it changed in ${w.project} stay.`)])); go.disabled = false;
      note.textContent = [busy && 'It is in the middle of something.', trees.length && 'Discarded trees stay in the trash for 14 days.'].filter(Boolean).join(' ');
    }).catch(e => { if (open) list.replaceChildren(el('p', { className: 'bad' }, e.message)); });
    dialog.oncancel = e => { e.preventDefault(); end(null); }; form.querySelector('[value=no]').onclick = () => end(null);
    form.onsubmit = e => { e.preventDefault(); if (trees) end(trees); };
  });
}
