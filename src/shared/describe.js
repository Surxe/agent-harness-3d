// What a worker is called on its own: Claude's title for the session, or the short name until there is one.
export const heading = w => w.title ?? `${w.name[0].toUpperCase()}${w.name.slice(1)}`;

// What became of its pull requests, once any of them is merged.
export function merges({ prs = [] }) {
  const done = prs.filter(p => p.mergedAt).length;
  return !done ? null : prs.length === 1 ? `#${prs[0].number} merged` : done === prs.length ? `all ${done} pull requests merged` : `${done} of ${prs.length} pull requests merged`;
}
export const prLines = ({ prs = [] }) => prs.map(p => `${p.repo.split('/')[1]} #${p.number}: ${p.mergedAt ? ['merged', ...(p.settledAt ? (p.notes ?? []) : (p.stuck ?? []))].join('; ') : p.closed ? 'closed' : 'open'}`);

// The one line that says what a worker is up to, for the list in the page and in the shell.
export function describe(w) {
  if (w.status === 'fired') return w.kept.split('\n')[0];
  // The question itself says more than "permission prompt".
  if (w.status === 'needs' && (w.asking || w.waitingFor)) return w.asking || w.waitingFor;
  // The prompt from the hire form is only the first task, and is empty when the task was typed in the terminal.
  return w.doing || w.prompt || (w.running === 'busy' ? 'Working' : 'No prompt yet');
}
