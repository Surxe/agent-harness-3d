// One office server as its own process. With `standby`, `office dev` tells it when the port is free.
import { serve } from './index.js';

export async function run({ port, standby }) {
  let office, stopping;
  // Before it is open there is nothing to finish. After that, finish what is under way.
  const stop = () => (stopping ??= office ? office.close().finally(() => process.exit(0)) : process.exit(0));
  for (const sign of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sign, stop);
  if (!standby) { office = await serve({ port }); return; }
  process.on('disconnect', stop); // `office dev` is gone.
  let problem = null; const go = new Promise(ok => process.on('message', m => { if (m.go) ok(); if ('problem' in m) { problem = m.problem; office?.setProblem(problem); } }));
  office = await serve({ port, standby: () => { process.send('ready'); return go; } });
  office.setProblem(problem); process.send('open');
}
