import { describe, heading, merges, prLines } from '../shared/describe.js';
import { STATUS } from './status.js';

export const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

// The server a worker is on, or null for this computer.
export const at = w => (w.host && w.host !== 'local' ? w.host : null);

// The side list, grouped by who needs you first.
export function drawList(nav, workers, { cur, unread, onPick }) {
  const focused = document.activeElement?.dataset?.id;
  nav.replaceChildren(...Object.entries(STATUS).flatMap(([key, { label, icon, color }]) => {
    const group = workers.filter(w => w.status === key); if (!group.length) return [];
    return [el('h2', {}, `${label} `, el('em', {}, String(group.length))), ...group.map(w => {
      const gone = key === 'fired', note = describe(w), title = gone ? w.kept : [w.title, note, w.prompt !== note && w.prompt && `Hired for: ${w.prompt}`, prLines(w).join('\n')].filter(Boolean).join('\n\n');
      const b = el('button', { className: unread(w) ? 'unread' : '', title, disabled: gone, onclick: () => { document.activeElement.blur(); onPick(w.id); } },
        el('i', {}, icon), el('span', {}, el('span', { className: 'who' }, el('b', {}, heading(w)), ...(w.title ? [el('em', {}, w.name)] : []), ...(at(w) ? [el('em', { className: 'at' }, at(w))] : [])), el('small', {}, note), ...(w.parentName ? [el('small', {}, `Hired by ${w.parentName}`)] : []), ...(merges(w) ? [el('small', { className: 'merged' }, `✓ ${merges(w)}`)] : [])));
      b.style.setProperty('--c', color); b.dataset.id = w.id; if (w.id === cur) b.setAttribute('aria-current', 'true'); return b;
    })];
  }));
  if (focused) nav.querySelector(`[data-id="${focused}"]`)?.focus();
}
