// What the page remembers across a reload, a restart of the office or a reboot. This tab's own memory comes first,
// so two tabs can stand at different desks. A new tab starts from whatever was saved last.
const read = store => { try { return JSON.parse(store.office ?? 'null'); } catch { return null; } };
export function load() {
  const own = read(sessionStorage); if (own) return own;
  // Answering a trust prompt ends in a hire. Only the tab that asked may carry on with that.
  return { ...read(localStorage), trust: null };
}
export function save(state) { try { sessionStorage.office = localStorage.office = JSON.stringify(state); } catch { /* Storage is full or off. The office works without it. */ } }
