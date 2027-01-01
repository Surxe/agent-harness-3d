// What a worker is called on its own: Claude's title for the session, or the short name until there is one.
export const heading = w => w.title ?? `${w.name[0].toUpperCase()}${w.name.slice(1)}`;

// The one line that says what a worker is up to, for the list in the page and in the shell.
export function describe(w) {
  if (w.status === 'fired') return w.kept.split('\n')[0];
  // The question itself says more than "permission prompt".
  if (w.status === 'needs' && (w.asking || w.waitingFor)) return w.asking || w.waitingFor;
  // The prompt from the hire form is only the first task, and is empty when the task was typed in the terminal.
  return w.doing || w.prompt || (w.running === 'busy' ? 'Working' : 'No prompt yet');
}
