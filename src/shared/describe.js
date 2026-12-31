// The one line that says what a worker is up to, for the list in the page and in the shell.
export function describe(w) {
  if (w.status === 'fired') return w.kept.split('\n')[0];
  // The question itself says more than "permission prompt".
  if (w.status === 'needs' && (w.asking || w.waitingFor)) return w.asking || w.waitingFor;
  // The prompt from the hire form is only the first task, and is empty when the task was typed in the terminal.
  return w.doing || w.prompt || (w.running === 'busy' ? 'Working' : 'No prompt yet');
}
