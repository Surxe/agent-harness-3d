// What this computer says about a process.
import fs from 'node:fs';

export const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
// When it began. Numbers are given out again, so a number alone does not say it is still the same process. Null if this cannot be told.
export const begun = pid => { try { return fs.readFileSync(`/proc/${pid}/stat`, 'utf8').match(/^.*\) (.*)/s)[1].split(' ')[19]; } catch { return null; } };
// Whether the process that was `pid` when it was written down is still there.
export const still = (pid, began) => !!pid && alive(pid) && (!began || !begun(pid) || begun(pid) === String(began));
