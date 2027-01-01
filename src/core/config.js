// Settings that belong to a machine rather than to this repo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const configFile = () => process.env.OFFICE_CONFIG ?? path.join(process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config'), 'agent-office/config.json');
export function config() {
  let text; try { text = fs.readFileSync(configFile(), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
  try { return JSON.parse(text); } catch (e) { throw new Error(`${configFile()} is not valid JSON: ${e.message}`); }
}
