import { heading } from '../shared/describe.js';
import { at, el } from './list.js';
import { STATUS } from './status.js';

const ago = t => { const m = Math.max(0, Math.round((Date.now() - Date.parse(t)) / 60_000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 60 * 24 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 60 / 24)} d ago`; };

// Lists who was fired or failed, by title, and brings back the one that is picked. Gives that worker, or null. It stays open until they are
// back, so what goes wrong is said next to the list.
export function pickFormer(dialog, rehire) {
  const form = dialog.querySelector('form'), list = dialog.querySelector('#former-list'), note = dialog.querySelector('#former-note'), { find } = form.elements; let all = null, going = false;
  const tell = (text, bad = false) => { note.textContent = text; note.className = bad ? 'bad' : ''; };
  form.reset(); tell(''); list.replaceChildren(el('p', {}, 'Loading…')); dialog.showModal(); find.focus();
  return new Promise(done => {
    let open = true; const end = v => { open = false; document.activeElement?.blur(); dialog.close(); document.activeElement?.blur(); done(v); }; // Else the next key can still go to the closed form.
    const pick = async w => {
      if (going) return; going = true; draw(); tell(`Bringing ${w.name} back…`);
      try { end(await rehire(w.id)); } catch (e) { going = false; draw(); tell(`${w.name} is not back: ${e.message}`, true); }
    };
    const row = w => {
      const b = el('button', { type: 'button', disabled: going || !!w.why, title: [w.title, w.about].filter(Boolean).join('\n\n'), onclick: () => pick(w) }, el('span', { className: 'who' }, el('b', {}, heading(w)), ...(w.title ? [el('em', {}, w.name)] : []), ...(at(w) ? [el('em', { className: 'at' }, at(w))] : [])),
        ...(w.about && w.about !== w.title ? [el('small', {}, w.about.split('\n')[0])] : []),
        el('small', {}, el('span', { className: w.endedAt ? '' : 'ended' }, w.endedAt ? `Fired ${ago(w.endedAt)}` : STATUS[w.status].label), ` · ${w.project.split('/').pop()}${w.kept ? ' · its tree was kept' : ''}`), ...(w.why ? [el('small', { className: 'why' }, `Not now: ${w.why}`)] : []));
      b.dataset.former = w.id; return b;
    };
    const draw = () => {
      if (!all) return; const words = find.value.toLowerCase().split(/\s+/).filter(Boolean), shown = all.filter(w => words.every(x => `${w.title ?? ''} ${w.name} ${w.about ?? ''} ${w.project} ${w.host}`.toLowerCase().includes(x)));
      list.replaceChildren(...(shown.length ? shown.map(row) : [el('p', {}, all.length ? 'Nobody matches.' : 'Nobody to bring back. Claude keeps a conversation for about 30 days.')]));
    };
    find.oninput = draw; find.onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };
    fetch('api/former').catch(() => { throw new Error('The office did not answer. Close this and try again.'); }).then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; })
      .then(found => { if (open) { all = found; draw(); } }, e => { if (open) list.replaceChildren(el('p', { className: 'bad' }, e.message)); });
    // Once it is on its way back it cannot be called off.
    dialog.oncancel = e => { e.preventDefault(); if (!going) end(null); }; form.querySelector('[value=no]').onclick = () => { if (!going) end(null); }; form.onsubmit = e => e.preventDefault();
  });
}
